//! Ends a local server when the app dies without closing it (macOS, Linux). Windows
//! has the job object for this.
//!
//! A process group outlives the process that made it, so something else has to notice
//! that the app is gone. That is a small shell that waits on a pipe only the app holds:
//! the system closes the pipe however the app ends, and the shell kills the group.

use std::io::{PipeWriter, Write};
use std::process::Stdio;

use tokio::process::{Child, Command};

/// Reads the group, then waits. A second line never comes, so the second `read` ends
/// only when the pipe closes. Without a group there is no server to end.
const SCRIPT: &str = r#"read -r group || exit 0
read -r _
kill -s KILL -- "-$group""#;

/// Dropping it kills the group too; only [`Watchdog::disarm`] does not.
pub struct Watchdog {
    shell: Child,
    pipe: PipeWriter,
}

impl Watchdog {
    /// Start it before the server, so that the server is never without one for longer
    /// than [`Watchdog::guard`] takes. Must run inside a tokio runtime.
    pub fn start() -> std::io::Result<Self> {
        let (reader, pipe) = std::io::pipe()?;
        let shell = Command::new("/bin/sh")
            // The last argument is `$0`: the name `ps` shows.
            .args(["-c", SCRIPT, "api-caffeine-mcp-watchdog"])
            .env_clear()
            .current_dir("/")
            .stdin(reader)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            // Ctrl+C in the app's terminal must not reach it.
            .process_group(0)
            .spawn()?;
        Ok(Self { shell, pipe })
    }

    /// `group` is the process ID of the group's leader.
    pub fn guard(&mut self, group: u32) -> std::io::Result<()> {
        // A few bytes into an empty pipe: this does not block.
        self.pipe.write_all(format!("{group}\n").as_bytes())
    }

    /// Call once the group is gone: its number may then be given to another process.
    pub async fn disarm(mut self) {
        // Fails only when the shell has already ended, and then it does nothing either.
        // The pipe stays open until the shell is dead.
        let _ = self.shell.kill().await;
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    fn group() -> Child {
        Command::new("/bin/sh")
            .args(["-c", "sleep 30 & wait"])
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .unwrap()
    }

    async fn ends(child: &mut Child, within: Duration) -> bool {
        tokio::time::timeout(within, child.wait()).await.is_ok()
    }

    #[tokio::test]
    async fn it_kills_the_group_when_the_pipe_closes_and_not_after_disarm() {
        let mut server = group();
        let mut watchdog = Watchdog::start().unwrap();
        watchdog.guard(server.id().unwrap()).unwrap();
        assert!(!ends(&mut server, Duration::from_millis(300)).await);
        watchdog.disarm().await;
        assert!(!ends(&mut server, Duration::from_millis(300)).await);

        let mut watchdog = Watchdog::start().unwrap();
        watchdog.guard(server.id().unwrap()).unwrap();
        drop(watchdog);
        assert!(ends(&mut server, Duration::from_secs(5)).await);
    }

    #[tokio::test]
    async fn it_ends_by_itself_when_no_server_started() {
        let Watchdog { mut shell, pipe } = Watchdog::start().unwrap();
        drop(pipe);
        let status = tokio::time::timeout(Duration::from_secs(5), shell.wait()).await;
        assert!(status.unwrap().unwrap().success());
    }
}
