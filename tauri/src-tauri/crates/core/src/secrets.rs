//! Device-local secret storage. Values never leave this machine: Supabase only
//! ever sees a placeholder (PRD §5.5, §7). The webview gets a value only when
//! the UI needs it.
//!
//! Windows seals each value with DPAPI (current user) in one JSON file, because
//! Credential Manager entries are limited to 2560 bytes and a Supabase session
//! is larger. macOS and Linux use the system keyring.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use base64::{Engine, engine::general_purpose::STANDARD};

use crate::failure::Failure;

/// Key/value secrets. Implementations must be safe to call from many threads.
pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, Failure>;
    fn set(&self, key: &str, value: &str) -> Result<(), Failure>;
    fn remove(&self, key: &str) -> Result<(), Failure>;
}

fn storage(message: impl Into<String>) -> Failure {
    Failure::Storage(message.into())
}

/// Turns bytes into something only this user can read, and back.
pub trait Sealer: Send + Sync {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure>;
    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, Failure>;
}

/// A JSON file of `key -> base64(sealed value)`. Writes are atomic (temp file
/// then rename), so a crash never leaves half a file.
pub struct SealedFileStore<S: Sealer> {
    path: PathBuf,
    sealer: S,
    lock: Mutex<()>,
}

impl<S: Sealer> SealedFileStore<S> {
    pub fn new(path: PathBuf, sealer: S) -> Self {
        Self {
            path,
            sealer,
            lock: Mutex::new(()),
        }
    }

    fn read_all(&self) -> Result<BTreeMap<String, String>, Failure> {
        match std::fs::read(&self.path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| storage("The saved secrets file is damaged.")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(_) => Err(storage("Could not read the saved secrets.")),
        }
    }

    fn write_all(&self, map: &BTreeMap<String, String>) -> Result<(), Failure> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|_| storage("Could not save the secrets."))?;
        }
        let tmp = self.path.with_extension("tmp");
        let bytes = serde_json::to_vec(map).map_err(|_| storage("Could not save the secrets."))?;
        std::fs::write(&tmp, bytes).map_err(|_| storage("Could not save the secrets."))?;
        std::fs::rename(&tmp, &self.path).map_err(|_| storage("Could not save the secrets."))
    }
}

impl<S: Sealer> SecretStore for SealedFileStore<S> {
    fn get(&self, key: &str) -> Result<Option<String>, Failure> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let Some(text) = self.read_all()?.remove(key) else {
            return Ok(None);
        };
        let sealed = STANDARD
            .decode(text)
            .map_err(|_| storage("A saved secret is damaged."))?;
        let plain = self.sealer.open(&sealed)?;
        String::from_utf8(plain)
            .map(Some)
            .map_err(|_| storage("A saved secret is damaged."))
    }

    fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut map = self.read_all()?;
        map.insert(
            key.to_owned(),
            STANDARD.encode(self.sealer.seal(value.as_bytes())?),
        );
        self.write_all(&map)
    }

    fn remove(&self, key: &str) -> Result<(), Failure> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut map = self.read_all()?;
        if map.remove(key).is_some() {
            self.write_all(&map)?;
        }
        Ok(())
    }
}

/// Windows DPAPI, current user, no extra entropy.
#[cfg(windows)]
pub struct Dpapi;

#[cfg(windows)]
impl Sealer for Dpapi {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure> {
        use windows::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptProtectData};
        let input = CRYPT_INTEGER_BLOB {
            cbData: plain.len() as u32,
            pbData: plain.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        // SAFETY: `input` points at `plain` for the call; `output` is freed in `take_blob`.
        unsafe {
            CryptProtectData(&input, None, None, None, None, 0, &mut output)
                .map_err(|_| storage("Could not encrypt the secret."))?;
            Ok(take_blob(output))
        }
    }

    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, Failure> {
        use windows::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptUnprotectData};
        let input = CRYPT_INTEGER_BLOB {
            cbData: sealed.len() as u32,
            pbData: sealed.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        // SAFETY: as in `seal`.
        unsafe {
            CryptUnprotectData(&input, None, None, None, None, 0, &mut output)
                .map_err(|_| storage("Could not decrypt a saved secret."))?;
            Ok(take_blob(output))
        }
    }
}

/// Copies a DPAPI output blob and frees the system's buffer.
///
/// # Safety
/// `blob` must come from a successful `CryptProtectData` / `CryptUnprotectData` call.
#[cfg(windows)]
unsafe fn take_blob(blob: windows::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB) -> Vec<u8> {
    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    // SAFETY: guaranteed by the caller.
    unsafe {
        let bytes = std::slice::from_raw_parts(blob.pbData, blob.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(blob.pbData.cast())));
        bytes
    }
}

/// macOS Keychain or Linux Secret Service. Not exercised on Windows.
#[cfg(not(windows))]
pub struct KeyringStore {
    service: String,
}

#[cfg(not(windows))]
impl KeyringStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    fn entry(&self, key: &str) -> Result<keyring::Entry, Failure> {
        keyring::Entry::new(&self.service, key)
            .map_err(|_| storage("The system keyring is not available."))
    }
}

#[cfg(not(windows))]
impl SecretStore for KeyringStore {
    fn get(&self, key: &str) -> Result<Option<String>, Failure> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(storage("Could not read from the system keyring.")),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
        self.entry(key)?
            .set_password(value)
            .map_err(|_| storage("Could not save to the system keyring."))
    }

    fn remove(&self, key: &str) -> Result<(), Failure> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(storage("Could not remove from the system keyring.")),
        }
    }
}

/// The store for this platform, under the app data folder.
pub fn device_store(app_data_dir: PathBuf) -> Box<dyn SecretStore> {
    #[cfg(windows)]
    {
        Box::new(SealedFileStore::new(
            app_data_dir.join("secrets.json"),
            Dpapi,
        ))
    }
    #[cfg(not(windows))]
    {
        let _ = app_data_dir;
        Box::new(KeyringStore::new("io.github.ahmedshehata98.api-caffeine"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Not secure: lets the file logic be tested on every OS.
    struct Reverse;
    impl Sealer for Reverse {
        fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure> {
            Ok(plain.iter().rev().copied().collect())
        }
        fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, Failure> {
            self.seal(sealed)
        }
    }

    fn store(dir: &tempfile::TempDir) -> SealedFileStore<Reverse> {
        SealedFileStore::new(dir.path().join("secrets.json"), Reverse)
    }

    #[test]
    fn round_trips_and_removes() {
        let dir = tempfile::tempdir().unwrap();
        let s = store(&dir);
        assert_eq!(s.get("a").unwrap(), None);
        s.set("a", "one").unwrap();
        s.set("b", "two").unwrap();
        assert_eq!(s.get("a").unwrap().as_deref(), Some("one"));
        s.remove("a").unwrap();
        assert_eq!(s.get("a").unwrap(), None);
        assert_eq!(s.get("b").unwrap().as_deref(), Some("two"));
        s.remove("missing").unwrap();
    }

    #[test]
    fn survives_a_new_instance() {
        let dir = tempfile::tempdir().unwrap();
        store(&dir).set("k", "v").unwrap();
        assert_eq!(store(&dir).get("k").unwrap().as_deref(), Some("v"));
    }

    #[test]
    fn values_are_not_stored_in_plain_text() {
        let dir = tempfile::tempdir().unwrap();
        store(&dir).set("k", "top-secret-value").unwrap();
        let text = std::fs::read_to_string(dir.path().join("secrets.json")).unwrap();
        assert!(!text.contains("top-secret-value"));
    }

    #[test]
    fn damaged_file_is_a_failure_not_a_panic() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("secrets.json"), b"{not json").unwrap();
        assert!(matches!(store(&dir).get("k"), Err(Failure::Storage(_))));
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trip_with_a_large_value() {
        let dir = tempfile::tempdir().unwrap();
        let s = SealedFileStore::new(dir.path().join("secrets.json"), Dpapi);
        let big = "x".repeat(8000); // bigger than a Credential Manager entry
        s.set("session", &big).unwrap();
        assert_eq!(s.get("session").unwrap().as_deref(), Some(big.as_str()));
        let text = std::fs::read_to_string(dir.path().join("secrets.json")).unwrap();
        assert!(!text.contains("xxxxxxxx"));
    }
}
