use std::io::BufRead;
use std::process::{Command, Stdio};
use std::time::Duration;

use process_kill_spike::*;

fn pids_file(name: &str) -> std::path::PathBuf {
    let p = std::env::temp_dir().join(format!("pk-spike-{}-{name}.txt", std::process::id()));
    let _ = std::fs::remove_file(&p);
    p
}

/// Control: without containment the grandchild survives. If this ever fails, the
/// harness cannot tell a working kill from a broken one.
#[tokio::test]
async fn control_plain_kill_leaves_the_grandchild_running() {
    let file = pids_file("control");
    let mut child = spawn_plain(&file, "keep-alive").unwrap();
    let (parent, grandchild) = read_pids(&file).await;
    child.kill().await.unwrap();
    assert!(wait_dead(parent, Duration::from_secs(3)).await);
    let survived = alive(grandchild);
    force_kill(grandchild);
    assert!(survived, "grandchild died on its own; the control proves nothing");
}

#[tokio::test]
async fn kill_takes_down_the_whole_tree() {
    let file = pids_file("kill");
    let mut child = spawn_contained(&file, "keep-alive").unwrap();
    let (parent, grandchild) = read_pids(&file).await;
    assert!(alive(parent) && alive(grandchild));
    Box::into_pin(child.kill()).await.unwrap();
    assert!(wait_dead(parent, Duration::from_secs(5)).await, "parent still running");
    assert!(wait_dead(grandchild, Duration::from_secs(5)).await, "grandchild still running");
}

/// Shutdown ladder: close stdin, give the server a moment, then kill the group.
/// The server exits politely but leaves its helper behind; the kill must still reach it.
#[tokio::test]
async fn kill_after_polite_exit_still_reaches_the_orphaned_helper() {
    let file = pids_file("polite");
    let mut child = spawn_contained(&file, "exit-on-eof").unwrap();
    let (parent, grandchild) = read_pids(&file).await;
    drop(child.stdin().take()); // EOF on the server's stdin
    assert!(wait_dead(parent, Duration::from_secs(5)).await, "server ignored stdin EOF");
    assert!(alive(grandchild), "helper should still be running before the kill");
    Box::into_pin(child.kill()).await.unwrap();
    assert!(wait_dead(grandchild, Duration::from_secs(5)).await, "helper survived the group kill");
}

#[tokio::test]
async fn dropping_the_handle_kills_the_tree() {
    let file = pids_file("drop");
    let child = spawn_contained(&file, "keep-alive").unwrap();
    let (parent, grandchild) = read_pids(&file).await;
    drop(child);
    assert!(wait_dead(parent, Duration::from_secs(5)).await, "parent survived the drop");
    assert!(wait_dead(grandchild, Duration::from_secs(5)).await, "grandchild survived the drop");
}

/// The app crashes (or is killed from Task Manager) while a server is running.
/// Windows: the job object has KILL_ON_JOB_CLOSE, so the tree must die.
/// Unix: a process group has no such guarantee, so this reports what happened
/// instead of asserting; the answer decides whether a watchdog is needed.
#[tokio::test]
async fn hard_kill_of_the_host_process() {
    let file = pids_file("crash");
    let mut holder = Command::new(env!("CARGO_BIN_EXE_holder"))
        .arg(&file)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    std::io::BufReader::new(holder.stdout.take().unwrap()).read_line(&mut line).unwrap();
    assert_eq!(line.trim(), "ready");
    let (parent, grandchild) = read_pids(&file).await;
    holder.kill().unwrap(); // TerminateProcess / SIGKILL: no destructors run
    holder.wait().unwrap();
    let parent_gone = wait_dead(parent, Duration::from_secs(5)).await;
    let grandchild_gone = wait_dead(grandchild, Duration::from_secs(5)).await;
    println!("CRASH-RESULT parent_gone={parent_gone} grandchild_gone={grandchild_gone}");
    force_kill(parent);
    force_kill(grandchild);
    #[cfg(windows)]
    assert!(parent_gone && grandchild_gone, "job object did not clean up after a host crash");
}
