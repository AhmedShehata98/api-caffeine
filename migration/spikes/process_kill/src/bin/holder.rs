//! Starts a contained tree, prints "ready", then sleeps until it is killed from outside.
//! tests/tree_kill.rs kills this process hard to see whether the tree dies with it.
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    let pids: PathBuf = std::env::args().nth(1).expect("pids file").into();
    let _child = process_kill_spike::spawn_contained(&pids, "keep-alive").expect("spawn");
    println!("ready");
    tokio::time::sleep(std::time::Duration::from_secs(120)).await;
}
