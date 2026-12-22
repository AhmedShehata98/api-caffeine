//! Spike: can we start an MCP-style stdio server and always take its whole process tree down?

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use process_wrap::tokio::{ChildWrapper, CommandWrap, KillOnDrop};

pub fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures").join(name)
}

/// The recommended wrapping: whole-tree containment plus cleanup when we die or drop the handle.
pub fn spawn_contained(pids_file: &Path, mode: &str) -> std::io::Result<Box<dyn ChildWrapper>> {
    let mut cmd = CommandWrap::with_new("node", |c| {
        c.arg(fixture("tree.mjs")).arg(pids_file).arg(mode);
        c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
    });
    #[cfg(windows)]
    cmd.wrap(process_wrap::tokio::JobObject);
    #[cfg(unix)]
    cmd.wrap(process_wrap::tokio::ProcessGroup::leader());
    cmd.wrap(KillOnDrop);
    cmd.spawn()
}

/// Plain tokio spawn, for the control case that shows the problem.
pub fn spawn_plain(pids_file: &Path, mode: &str) -> std::io::Result<tokio::process::Child> {
    tokio::process::Command::new("node")
        .arg(fixture("tree.mjs"))
        .arg(pids_file)
        .arg(mode)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
}

pub async fn read_pids(file: &Path) -> (u32, u32) {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Ok(text) = std::fs::read_to_string(file) {
            let mut it = text.split_whitespace().filter_map(|p| p.parse::<u32>().ok());
            if let (Some(a), Some(b)) = (it.next(), it.next()) {
                return (a, b);
            }
        }
        assert!(Instant::now() < deadline, "tree.mjs never wrote its pids");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

pub fn alive(pid: u32) -> bool {
    #[cfg(windows)]
    {
        let out = std::process::Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .output()
            .expect("tasklist");
        String::from_utf8_lossy(&out.stdout).contains(&format!("\"{pid}\""))
    }
    #[cfg(unix)]
    {
        // `kill -0` succeeds for a zombie (dead, but not yet collected by its parent), which
        // is not a process that is still running. `ps` shows its state: `Z` means dead.
        let out = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .stderr(Stdio::null())
            .output()
            .expect("ps");
        let state = String::from_utf8_lossy(&out.stdout);
        let state = state.trim();
        !state.is_empty() && !state.starts_with('Z')
    }
}

pub async fn wait_dead(pid: u32, within: Duration) -> bool {
    let deadline = Instant::now() + within;
    while Instant::now() < deadline {
        if !alive(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    !alive(pid)
}

/// Last resort used by the control test so it never leaves a stray process behind.
pub fn force_kill(pid: u32) {
    #[cfg(windows)]
    let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string(), "/F"]).output();
    #[cfg(unix)]
    let _ = std::process::Command::new("kill").args(["-9", &pid.to_string()]).status();
}
