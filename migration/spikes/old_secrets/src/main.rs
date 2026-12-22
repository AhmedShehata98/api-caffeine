//! Spike: can the new app read what Flutter v2.0 stored on this machine?
//!
//! Safety rules for this tool: it works on COPIES of the files, never writes to the
//! old profile, and never prints a secret value. Secret entries show key shape and
//! value length only. (The Flutter plugin deletes `flutter_secure_storage.dat` when it
//! cannot decrypt it, so the real importer must never hand the original to that plugin.)
//!
//! usage: old-secrets-spike <profile dir containing flutter_secure_storage.dat and shared_preferences.json>

use std::path::{Path, PathBuf};

use serde_json::Value;

/// `environment-secrets:<uuid>` -> `environment-secrets:<id>`
fn redact_key(key: &str) -> String {
    match key.split_once(':') {
        Some((prefix, rest)) => {
            let shape: Vec<&str> = rest.split(':').map(|_| "<id>").collect();
            format!("{prefix}:{}", shape.join(":"))
        }
        None => key.to_owned(),
    }
}

fn kind(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "bool",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "list",
        Value::Object(_) => "object",
    }
}

#[cfg(windows)]
fn dpapi_decrypt(data: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    use windows::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptUnprotectData};
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(&input, None, None, None, None, 0, &mut output).map_err(|e| format!("CryptUnprotectData: {e}"))?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(bytes)
    }
}

#[cfg(not(windows))]
fn dpapi_decrypt(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI exists only on Windows".into())
}

fn main() {
    let profile = PathBuf::from(std::env::args().nth(1).expect("profile dir"));
    let scratch = std::env::temp_dir().join(format!("old-secrets-spike-{}", std::process::id()));
    std::fs::create_dir_all(&scratch).unwrap();

    // 1. Secure storage: copy first, decrypt the copy.
    let dat = profile.join("flutter_secure_storage.dat");
    println!("== flutter_secure_storage.dat");
    match std::fs::copy(&dat, scratch.join("copy.dat")) {
        Err(e) => println!("  cannot copy: {e}"),
        Ok(n) => {
            println!("  size: {n} bytes");
            let blob = std::fs::read(scratch.join("copy.dat")).unwrap();
            match dpapi_decrypt(&blob) {
                Err(e) => println!("  decrypt failed: {e}"),
                Ok(plain) => match serde_json::from_slice::<Value>(&plain) {
                    Ok(Value::Object(map)) => {
                        println!("  decrypted: yes, JSON object with {} entries", map.len());
                        for (k, v) in &map {
                            let len = v.as_str().map(|s| s.chars().count());
                            let inner = v.as_str().and_then(|s| serde_json::from_str::<Value>(s).ok());
                            println!(
                                "  - {:<44} value: {} {} chars, holds JSON: {}",
                                redact_key(k),
                                kind(v),
                                len.map_or("?".into(), |l| l.to_string()),
                                inner.as_ref().map_or("no".into(), |i| format!("yes ({})", kind(i)))
                            );
                        }
                    }
                    Ok(other) => println!("  decrypted, but top level is {}", kind(&other)),
                    Err(e) => println!("  decrypted {} bytes, not JSON: {e}", plain.len()),
                },
            }
        }
    }

    // 2. Legacy storage the plugin migrates from.
    println!("== legacy files");
    let legacy: Vec<_> = std::fs::read_dir(&profile)
        .map(|d| d.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "secure")).collect())
        .unwrap_or_default();
    println!("  *.secure files: {}", legacy.len());

    // 3. Preferences: plain JSON with `flutter.` keys. Values shown only for plain settings.
    println!("== shared_preferences.json");
    let prefs = profile.join("shared_preferences.json");
    match std::fs::read_to_string(&prefs).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        Some(Value::Object(map)) => {
            println!("  {} entries", map.len());
            for (k, v) in &map {
                let shown = if k.starts_with("flutter.settings.") || k.starts_with("flutter.mcp-lab.") {
                    format!("= {}", v.to_string().chars().take(60).collect::<String>())
                } else {
                    format!("({}, {} chars)", kind(v), v.to_string().chars().count())
                };
                println!("  - {:<50} {shown}", redact_key(k.trim_start_matches("flutter.")));
            }
        }
        _ => println!("  missing or not a JSON object"),
    }
    let _ = std::fs::remove_dir_all(&scratch);
    let _: &Path = &profile;
}
