//! Local media library scanning.
use serde::Serialize;
use std::path::Path;
use walkdir::WalkDir;

pub const AUDIO_EXT: &[&str] = &["mp3", "flac", "ogg", "oga", "opus", "m4a", "aac", "wav", "aiff", "aif", "wma", "mka"];
pub const VIDEO_EXT: &[&str] = &["mp4", "mkv", "webm", "avi", "mov", "m4v", "wmv", "flv", "ts", "mpg", "mpeg", "ogv", "3gp"];
const MAX_ITEMS: usize = 100_000;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct MediaItem {
    pub path: String,
    pub name: String,
    /// Folder the file sits in, relative to the library root.
    pub folder: String,
    pub kind: &'static str,
}

pub fn kind_of(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if AUDIO_EXT.contains(&ext.as_str()) {
        Some("audio")
    } else if VIDEO_EXT.contains(&ext.as_str()) {
        Some("video")
    } else {
        None
    }
}

pub fn scan(roots: &[std::path::PathBuf]) -> Vec<MediaItem> {
    let mut out = Vec::new();
    for root in roots {
        let walker = WalkDir::new(root).follow_links(true).into_iter().filter_entry(|e| {
            // Skip hidden folders like .cache, .git (but never the root itself).
            e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
        });
        for entry in walker.flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let Some(kind) = kind_of(path) else { continue };
            let folder = path
                .parent()
                .and_then(|p| p.strip_prefix(root).ok())
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
            out.push(MediaItem {
                path: path.to_string_lossy().into_owned(),
                name: path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
                folder,
                kind,
            });
            if out.len() >= MAX_ITEMS {
                return out;
            }
        }
    }
    out.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    out.dedup_by(|a, b| a.path == b.path);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_audio_and_video_skipping_hidden() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("Album A")).unwrap();
        std::fs::create_dir_all(root.join(".hidden")).unwrap();
        std::fs::write(root.join("Album A/01 Song.FLAC"), b"x").unwrap();
        std::fs::write(root.join("clip.mkv"), b"x").unwrap();
        std::fs::write(root.join("notes.txt"), b"x").unwrap();
        std::fs::write(root.join(".hidden/secret.mp3"), b"x").unwrap();
        let items = scan(&[root.to_path_buf()]);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].name, "01 Song");
        assert_eq!(items[0].kind, "audio");
        assert_eq!(items[0].folder, "Album A");
        assert_eq!(items[1].kind, "video");
    }
}
