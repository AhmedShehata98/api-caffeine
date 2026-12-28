//! Resolves and starts a local server. Ports `McpStdioLauncher`; a process group
//! or job object (D16) replaces `setsid` and `taskkill`, and on Unix a watchdog (D26)
//! ends the group when the app dies.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use process_wrap::tokio::{ChildWrapper, CommandWrap, KillOnDrop};

use super::error::McpError;
use super::trust::LaunchSnapshot;
#[cfg(unix)]
use super::watchdog::Watchdog;

/// Inherited variables a server gets. Everything else must be configured.
const ALLOWED: [&str; 21] = [
    "PATH",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "SYSTEMROOT",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "SHELL",
    "USER",
    "LOGNAME",
    "APPDATA",
    "LOCALAPPDATA",
    "HOMEDRIVE",
    "HOMEPATH",
    "COMSPEC",
    "TZ",
];

/// The `PATHEXT` endings a process can be started from; the rest, such as `.JS`, need
/// a script host.
const STARTABLE: [&str; 4] = [".COM", ".EXE", ".BAT", ".CMD"];

const NOT_STARTED: &str = "Could not start the MCP server process.";

#[cfg(unix)]
fn not_started() -> McpError {
    McpError::unreachable(NOT_STARTED)
}

/// `canonicalize` adds a `\\?\` prefix on Windows that Dart does not; the path is
/// part of the approval digest.
fn resolve_links(path: &Path) -> std::io::Result<String> {
    let text = std::fs::canonicalize(path)?
        .into_os_string()
        .into_string()
        .map_err(|_| std::io::ErrorKind::InvalidData)?;
    Ok(match text.strip_prefix(r"\\?\") {
        Some(rest) => match rest.strip_prefix(r"UNC\") {
            Some(share) => format!(r"\\{share}"),
            None => rest.to_owned(),
        },
        None => text,
    })
}

fn has_extension(command: &str) -> bool {
    command
        .rfind('.')
        .is_some_and(|at| at + 1 < command.len() && !command[at..].contains(['\\', '/']))
}

fn executable(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.is_file() && meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        meta.is_file()
    }
}

/// The user's login-shell `PATH`: a desktop app does not inherit it.
#[cfg(not(windows))]
async fn login_path(environment: &BTreeMap<String, String>) -> Option<String> {
    const MARKER: &str = "__API_CAFFEINE_PATH__";
    let shell = environment.get("SHELL").map_or("/bin/sh", String::as_str);
    let output = tokio::process::Command::new(shell)
        .args(["-lc", r#"printf '\n__API_CAFFEINE_PATH__%s' "$PATH""#])
        .env_clear()
        .envs(environment)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(std::time::Duration::from_secs(3), output)
        .await
        .ok()?
        .ok()?;
    let text = String::from_utf8(output.stdout).ok()?;
    let at = text.rfind(MARKER)?;
    output
        .status
        .success()
        .then(|| text[at + MARKER.len()..].trim().to_owned())
}

pub async fn resolve(
    command: &str,
    args: &[String],
    cwd: Option<&str>,
    environment: &BTreeMap<String, String>,
    inherited: &BTreeMap<String, String>,
) -> Result<LaunchSnapshot, McpError> {
    let failed = |_| McpError::unreachable("Could not resolve the server launch configuration.");
    let directory = match cwd {
        Some(cwd) => std::path::absolute(cwd),
        None => std::env::current_dir(),
    }
    .map_err(failed)?;
    if !directory.is_dir() {
        return Err(McpError::unreachable("Working directory not found."));
    }
    #[cfg_attr(windows, allow(unused_mut))]
    let mut effective: BTreeMap<String, String> = inherited
        .iter()
        .filter(|(key, _)| ALLOWED.contains(&key.to_uppercase().as_str()))
        .map(|(key, value)| {
            // Dart reports Windows names in upper case, and they are part of the
            // approval digest.
            let key = if cfg!(windows) {
                key.to_uppercase()
            } else {
                key.clone()
            };
            (key, value.clone())
        })
        .collect();
    #[cfg(not(windows))]
    if !environment.contains_key("PATH") {
        let path = login_path(&effective)
            .await
            .ok_or_else(|| McpError::unreachable("Could not load login-shell PATH."))?;
        effective.insert("PATH".to_owned(), path);
    }
    for (key, value) in environment {
        if cfg!(windows) {
            let lower = key.to_lowercase();
            effective.retain(|k, _| k.to_lowercase() != lower);
        }
        effective.insert(key.clone(), value.clone());
    }
    let value = |name: &str| {
        effective
            .iter()
            .find(|(key, _)| {
                if cfg!(windows) {
                    key.to_uppercase() == name
                } else {
                    key.as_str() == name
                }
            })
            .map(|(_, v)| v.as_str())
    };

    // The bare name comes last: next to `npx.cmd`, npm installs an `npx` that only a
    // POSIX shell can run (BUGS.md B23).
    let mut extensions = Vec::new();
    if cfg!(windows) && !has_extension(command) {
        extensions.extend(
            value("PATHEXT")
                .unwrap_or(".COM;.EXE;.BAT;.CMD")
                .split(';')
                .filter(|e| STARTABLE.iter().any(|s| s.eq_ignore_ascii_case(e))),
        );
    }
    extensions.push("");
    let separator = std::path::MAIN_SEPARATOR;
    let paths: Vec<PathBuf> = if Path::new(command).is_absolute() {
        vec![command.into()]
    } else if command.contains(['/', '\\']) {
        vec![directory.join(command)]
    } else {
        value("PATH")
            .unwrap_or("")
            .split(if cfg!(windows) { ';' } else { ':' })
            .filter(|p| !p.is_empty())
            .map(|p| format!("{}{separator}{command}", p.replace('"', "")).into())
            .collect()
    };
    for path in paths {
        for extension in &extensions {
            let mut file = path.clone().into_os_string();
            file.push(extension);
            let file = PathBuf::from(file);
            if !executable(&file) {
                continue;
            }
            return Ok(LaunchSnapshot {
                command: command.to_owned(),
                executable: resolve_links(&file).map_err(failed)?,
                cwd: resolve_links(&directory).map_err(failed)?,
                args: args.to_vec(),
                environment: effective,
            });
        }
    }
    Err(McpError::unreachable("Executable not found."))
}

/// A running server and what ends it if the app dies.
pub struct Launched {
    pub child: Box<dyn ChildWrapper>,
    #[cfg(unix)]
    pub(super) watchdog: Watchdog,
}

/// Starts exactly the approved snapshot, in its own process group or job. Must run
/// inside a tokio runtime.
pub fn start(snapshot: &LaunchSnapshot) -> Result<Launched, McpError> {
    if !Path::new(&snapshot.executable).is_absolute() || !Path::new(&snapshot.cwd).is_absolute() {
        return Err(McpError::unreachable(
            "Resolve absolute launch paths before approval.",
        ));
    }
    if !Path::new(&snapshot.cwd).is_dir() {
        return Err(McpError::unreachable("Working directory not found."));
    }
    let lower = snapshot.executable.to_lowercase();
    // `cmd.exe` parses the command line of a script. The standard library escapes the
    // arguments for it (`arguments_reach_a_windows_shim_unchanged` holds it to that),
    // but nothing can carry a line break.
    if cfg!(windows)
        && (lower.ends_with(".cmd") || lower.ends_with(".bat"))
        && snapshot.args.iter().any(|a| a.contains(['\r', '\n']))
    {
        return Err(McpError::unreachable(
            "A Windows script (.cmd or .bat) cannot take an argument with a line break.",
        ));
    }
    if !Path::new(&snapshot.executable).is_file() {
        return Err(McpError::unreachable("Executable not found."));
    }
    let mut command = CommandWrap::with_new(&snapshot.executable, |c| {
        c.args(&snapshot.args)
            .current_dir(&snapshot.cwd)
            .env_clear()
            .envs(&snapshot.environment)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    });
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.wrap(process_wrap::tokio::CreationFlags(CREATE_NO_WINDOW));
        command.wrap(process_wrap::tokio::JobObject);
    }
    #[cfg(unix)]
    command.wrap(process_wrap::tokio::ProcessGroup::leader());
    command.wrap(KillOnDrop);
    #[cfg(unix)]
    let mut watchdog = Watchdog::start().map_err(|_| not_started())?;
    let child = command.spawn().map_err(|error| {
        // Match Windows error codes, never localized exception text or argv.
        let code = error.raw_os_error().filter(|_| cfg!(windows));
        McpError::unreachable(match code {
            Some(577) => "Windows could not verify the MCP executable signature. Use a trusted signed build or contact your administrator.",
            Some(1260) => "Windows application policy blocked the MCP executable. Use an approved build or contact your administrator.",
            Some(225 | 226) => "Windows security blocked or removed the MCP executable. Review Protection history and use a trusted build.",
            _ => NOT_STARTED,
        })
    })?;
    // A failure drops the watchdog and the child, which ends the server.
    #[cfg(unix)]
    child
        .id()
        .ok_or_else(not_started)
        .and_then(|group| watchdog.guard(group).map_err(|_| not_started()))?;
    Ok(Launched {
        child,
        #[cfg(unix)]
        watchdog,
    })
}
