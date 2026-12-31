//! Chats with models, kept in files on this device, with their images.
//!
//! `<root>/{kept|unsaved}/<user>/<project>/<connection>/<chat>/chat.json`. A chat of a
//! connection that is not saved is under `unsaved`, which does not outlive the run.
//! The files are not encrypted.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use super::llm::types::{LlmChat, LlmChatSummary, LlmImage};
use crate::environment_secrets::valid_environment_id as valid_id;
use crate::failure::Failure;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;

pub const CHAT_VERSION: u32 = 1;
/// 3.75 MB, which is 5 MB as Base64.
pub const MAX_IMAGE_BYTES: usize = 3_932_160;
pub const MAX_IMAGES: usize = 10;
const MAX_CHAT_BYTES: usize = 16 * 1024 * 1024;
const KEPT: &str = "kept";
const UNSAVED: &str = "unsaved";

/// Whose chats: one connection of one project.
pub struct ChatPlace {
    pub user_id: String,
    pub project_id: String,
    pub connection_id: String,
}

pub struct ChatStore {
    root: PathBuf,
    writing: Mutex<()>,
}

fn storage() -> Failure {
    Failure::Storage("Could not keep the chat on this device.".to_owned())
}

fn unknown() -> Failure {
    Failure::Validation("Unknown chat.".to_owned())
}

fn checked(id: &str) -> Result<&str, Failure> {
    if valid_id(id) { Ok(id) } else { Err(unknown()) }
}

/// An image as the webview passes it.
pub fn decode_image(data: &str) -> Result<Vec<u8>, Failure> {
    // Four characters for every three bytes.
    if data.len() > MAX_IMAGE_BYTES.div_ceil(3) * 4 {
        return Err(too_large());
    }
    STANDARD
        .decode(data)
        .map_err(|_| Failure::Validation("The image could not be read.".to_owned()))
}

fn too_large() -> Failure {
    Failure::ResourceLimit("The image is larger than 3.75 MB.".to_owned())
}

/// The type and file extension of an image, by its first bytes.
fn kind_of(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("image/png", "png"))
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("image/jpeg", "jpg"))
    } else if bytes.len() > 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        Some(("image/webp", "webp"))
    } else {
        None
    }
}

fn extension(media_type: &str) -> Option<&'static str> {
    match media_type {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

fn removed(result: io::Result<()>) -> Result<(), Failure> {
    match result {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(storage()),
        _ => Ok(()),
    }
}

fn folders(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect()
}

fn read_file(dir: &Path) -> Option<LlmChat> {
    let text = fs::read_to_string(dir.join("chat.json")).ok()?;
    let chat: LlmChat = serde_json::from_str(&text).ok()?;
    (chat.v <= CHAT_VERSION).then_some(chat)
}

fn images(chat: &LlmChat) -> impl Iterator<Item = &LlmImage> {
    chat.messages.iter().flat_map(|message| &message.images)
}

impl ChatStore {
    /// Drops what the last run left unsaved, and images that no chat ever used.
    pub fn new(root: impl Into<PathBuf>) -> ChatStore {
        let store = ChatStore {
            root: root.into(),
            writing: Mutex::default(),
        };
        store.clear_unsaved();
        for user in folders(&store.root.join(KEPT)) {
            for project in folders(&user) {
                for connection in folders(&project) {
                    for chat in folders(&connection) {
                        if !chat.join("chat.json").exists() {
                            let _ = fs::remove_dir_all(chat);
                        }
                    }
                }
            }
        }
        store
    }

    fn lock(&self) -> MutexGuard<'_, ()> {
        self.writing.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn clear_unsaved(&self) {
        // Nothing to do about a file another program holds; the next run tries again.
        let _ = fs::remove_dir_all(self.root.join(UNSAVED));
    }

    fn connection(&self, tree: &str, place: &ChatPlace) -> Result<PathBuf, Failure> {
        Ok(self
            .root
            .join(tree)
            .join(checked(&place.user_id)?)
            .join(checked(&place.project_id)?)
            .join(checked(&place.connection_id)?))
    }

    /// Where the chat is, or where a new one goes.
    fn chat(&self, place: &ChatPlace, id: &str, saved: bool) -> Result<PathBuf, Failure> {
        let tree = if saved { KEPT } else { UNSAVED };
        Ok(self.connection(tree, place)?.join(checked(id)?))
    }

    fn found(&self, place: &ChatPlace, id: &str) -> Result<PathBuf, Failure> {
        let kept = self.chat(place, id, true)?;
        if kept.is_dir() {
            Ok(kept)
        } else {
            self.chat(place, id, false)
        }
    }

    /// Newest first. A damaged file, or one of a newer version, is left out.
    pub fn list(&self, place: &ChatPlace) -> Result<Vec<LlmChatSummary>, Failure> {
        let mut chats: Vec<LlmChatSummary> = Vec::new();
        for tree in [KEPT, UNSAVED] {
            for dir in folders(&self.connection(tree, place)?) {
                if let Some(chat) = read_file(&dir) {
                    chats.push(LlmChatSummary {
                        id: chat.id,
                        title: chat.title,
                        created_at: chat.created_at,
                        updated_at: chat.updated_at,
                    });
                }
            }
        }
        chats.sort_by(|a, b| b.updated_at.total_cmp(&a.updated_at));
        Ok(chats)
    }

    pub fn read(&self, place: &ChatPlace, id: &str) -> Result<LlmChat, Failure> {
        read_file(&self.found(place, id)?)
            .ok_or_else(|| Failure::Storage("This chat cannot be read.".to_owned()))
    }

    /// Writes the chat and removes the images it used before and no longer does.
    pub fn save(&self, place: &ChatPlace, saved: bool, chat: &LlmChat) -> Result<(), Failure> {
        if chat.messages.iter().any(|m| m.images.len() > MAX_IMAGES) {
            return Err(Failure::Validation(format!(
                "A message can have {MAX_IMAGES} images."
            )));
        }
        for image in images(chat) {
            checked(&image.id)?;
        }
        let text = serde_json::to_string(chat).map_err(|_| storage())?;
        if text.len() > MAX_CHAT_BYTES {
            return Err(Failure::ResourceLimit(
                "This chat is too long to keep. Start a new one.".to_owned(),
            ));
        }
        let dir = self.chat(place, &chat.id, saved)?;
        let _writing = self.lock();
        let before = read_file(&dir);
        fs::create_dir_all(&dir).map_err(|_| storage())?;
        let tmp = dir.join("chat.json.tmp");
        fs::write(&tmp, text).map_err(|_| storage())?;
        fs::rename(&tmp, dir.join("chat.json")).map_err(|_| storage())?;
        let used: HashSet<&str> = images(chat).map(|i| i.id.as_str()).collect();
        for old in before.iter().flat_map(images) {
            if !used.contains(old.id.as_str())
                && valid_id(&old.id)
                && let Some(extension) = extension(&old.media_type)
            {
                removed(fs::remove_file(dir.join(format!("{}.{extension}", old.id))))?;
            }
        }
        Ok(())
    }

    pub fn delete(&self, place: &ChatPlace, id: &str) -> Result<(), Failure> {
        let dirs = [self.chat(place, id, true)?, self.chat(place, id, false)?];
        let _writing = self.lock();
        dirs.into_iter()
            .try_for_each(|dir| removed(fs::remove_dir_all(dir)))
    }

    pub fn add_image(
        &self,
        place: &ChatPlace,
        saved: bool,
        chat_id: &str,
        name: &str,
        bytes: &[u8],
        resized: bool,
    ) -> Result<LlmImage, Failure> {
        let Some((media_type, extension)) = kind_of(bytes) else {
            return Err(Failure::Validation(
                "Only PNG, JPEG and WebP images can be attached.".to_owned(),
            ));
        };
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(too_large());
        }
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).map_err(|_| storage())?;
        let id: String = random.iter().map(|b| format!("{b:02x}")).collect();
        let dir = self.chat(place, chat_id, saved)?;
        let _writing = self.lock();
        fs::create_dir_all(&dir).map_err(|_| storage())?;
        fs::write(dir.join(format!("{id}.{extension}")), bytes).map_err(|_| storage())?;
        Ok(LlmImage {
            id,
            name: name.chars().take(120).collect(),
            media_type: media_type.to_owned(),
            size: u32::try_from(bytes.len()).unwrap_or(u32::MAX),
            resized,
        })
    }

    pub fn image(
        &self,
        place: &ChatPlace,
        chat_id: &str,
        image: &LlmImage,
    ) -> Result<Vec<u8>, Failure> {
        let gone = || Failure::Storage("An image of this chat is missing.".to_owned());
        let extension = extension(&image.media_type).ok_or_else(gone)?;
        let dir = self.found(place, chat_id)?;
        fs::read(dir.join(format!("{}.{extension}", checked(&image.id)?))).map_err(|_| gone())
    }

    /// The connection was saved: its chats now outlive the run.
    pub fn keep(&self, place: &ChatPlace) -> Result<(), Failure> {
        let from = self.connection(UNSAVED, place)?;
        let to = self.connection(KEPT, place)?;
        let _writing = self.lock();
        for chat in folders(&from) {
            let Some(name) = chat.file_name() else {
                continue;
            };
            fs::create_dir_all(&to).map_err(|_| storage())?;
            fs::rename(&chat, to.join(name)).map_err(|_| storage())?;
        }
        removed(fs::remove_dir_all(from))
    }

    /// Every chat of one connection.
    pub fn delete_connection(&self, place: &ChatPlace) -> Result<(), Failure> {
        let dirs = [
            self.connection(KEPT, place)?,
            self.connection(UNSAVED, place)?,
        ];
        let _writing = self.lock();
        dirs.into_iter()
            .try_for_each(|dir| removed(fs::remove_dir_all(dir)))
    }

    /// Every chat of one account.
    pub fn clear(&self, user_id: &str) -> Result<(), Failure> {
        let user = checked(user_id)?;
        let _writing = self.lock();
        [KEPT, UNSAVED]
            .into_iter()
            .try_for_each(|tree| removed(fs::remove_dir_all(self.root.join(tree).join(user))))
    }
}

#[cfg(test)]
mod tests {
    use super::super::llm::types::{LlmMessage, LlmRole};
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn place(user: &str) -> ChatPlace {
        ChatPlace {
            user_id: user.to_owned(),
            project_id: "p1".to_owned(),
            connection_id: "c1".to_owned(),
        }
    }

    fn chat(id: &str, at: f64, images: Vec<LlmImage>) -> LlmChat {
        LlmChat {
            v: CHAT_VERSION,
            id: id.to_owned(),
            title: id.to_owned(),
            created_at: at,
            updated_at: at,
            messages: vec![LlmMessage {
                id: "m1".to_owned(),
                role: LlmRole::User,
                text: "Hello {{x}}".to_owned(),
                images,
                answer: None,
            }],
        }
    }

    fn ids(store: &ChatStore, place: &ChatPlace) -> Vec<String> {
        store
            .list(place)
            .unwrap()
            .into_iter()
            .map(|c| c.id)
            .collect()
    }

    #[test]
    fn saved_chats_outlive_the_run_and_unsaved_ones_do_not() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        let me = place("u1");
        store.save(&me, true, &chat("a", 1.0, vec![])).unwrap();
        store.save(&me, false, &chat("b", 2.0, vec![])).unwrap();
        assert_eq!(ids(&store, &me), ["b", "a"]);
        let again = ChatStore::new(dir.path());
        assert_eq!(ids(&again, &me), ["a"]);
        assert_eq!(
            again.read(&me, "a").unwrap().messages[0].text,
            "Hello {{x}}"
        );
    }

    #[test]
    fn saving_the_connection_moves_its_chats() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        let me = place("u1");
        store.save(&me, false, &chat("a", 1.0, vec![])).unwrap();
        store.keep(&me).unwrap();
        store.clear_unsaved();
        assert_eq!(ids(&store, &me), ["a"]);
    }

    #[test]
    fn one_account_cannot_reach_anothers_chats() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        store
            .save(&place("u1"), true, &chat("a", 1.0, vec![]))
            .unwrap();
        assert!(ids(&store, &place("u2")).is_empty());
        assert!(store.read(&place("u2"), "a").is_err());
        store.clear("u2").unwrap();
        assert_eq!(ids(&store, &place("u1")), ["a"]);
        store.clear("u1").unwrap();
        assert!(ids(&store, &place("u1")).is_empty());
    }

    #[test]
    fn ids_cannot_name_other_files() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        for bad in ["..", "a/b", "a\\b", "", "c:"] {
            assert!(store.read(&place("u1"), bad).is_err(), "{bad}");
            assert!(store.clear(bad).is_err(), "{bad}");
            assert!(store.delete(&place(bad), "a").is_err(), "{bad}");
        }
    }

    #[test]
    fn a_damaged_or_newer_file_is_left_out() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        let me = place("u1");
        store.save(&me, true, &chat("a", 1.0, vec![])).unwrap();
        let mut newer = chat("b", 2.0, vec![]);
        newer.v = CHAT_VERSION + 1;
        store.save(&me, true, &newer).unwrap();
        assert_eq!(ids(&store, &me), ["a"]);
        fs::write(dir.path().join("kept/u1/p1/c1/a/chat.json"), "not json").unwrap();
        assert!(ids(&store, &me).is_empty());
        assert!(store.read(&me, "a").is_err());
    }

    #[test]
    fn images_are_checked_and_unused_ones_removed() {
        let dir = tempfile::tempdir().unwrap();
        let store = ChatStore::new(dir.path());
        let me = place("u1");
        let add = |bytes: &[u8]| store.add_image(&me, true, "a", "shot.png", bytes, false);
        assert!(add(b"GIF89a").is_err());
        let mut large = PNG.to_vec();
        large.resize(MAX_IMAGE_BYTES + 1, 0);
        assert!(matches!(add(&large), Err(Failure::ResourceLimit(_))));
        let first = add(PNG).unwrap();
        store
            .save(&me, true, &chat("a", 1.0, vec![first.clone()]))
            .unwrap();
        // Attached to the next question, which is not sent yet.
        let waiting = add(PNG).unwrap();
        assert_eq!(store.image(&me, "a", &first).unwrap(), PNG);
        store.save(&me, true, &chat("a", 2.0, vec![])).unwrap();
        assert!(store.image(&me, "a", &first).is_err());
        assert_eq!(store.image(&me, "a", &waiting).unwrap(), PNG);
    }
}
