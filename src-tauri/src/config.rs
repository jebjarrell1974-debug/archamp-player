//! User configuration: library folders, radio stations, friends' stations, skin choice.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Station {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub genre: String,
    /// For friends' stations: who runs it.
    #[serde(default)]
    pub owner: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Config {
    #[serde(default = "default_library_dirs")]
    pub library_dirs: Vec<String>,
    #[serde(default = "default_radio")]
    pub radio: Vec<Station>,
    #[serde(default)]
    pub friends: Vec<Station>,
    /// "omarchy", "base", or the file name of an installed skin.
    #[serde(default = "default_skin")]
    pub skin: String,
    #[serde(default)]
    pub double_size: bool,
    #[serde(default = "default_volume")]
    pub volume: u8,
    /// Milkdrop visualizer window open.
    #[serde(default)]
    pub visualizer: bool,
}

fn default_skin() -> String {
    "omarchy".into()
}
fn default_volume() -> u8 {
    75
}

fn default_library_dirs() -> Vec<String> {
    vec!["~/Music".into(), "~/Videos".into()]
}

fn st(name: &str, url: &str, genre: &str) -> Station {
    Station { name: name.into(), url: url.into(), genre: genre.into(), owner: String::new() }
}

fn default_radio() -> Vec<Station> {
    vec![
        st("SomaFM Groove Salad", "https://ice1.somafm.com/groovesalad-128-mp3", "Ambient / Downtempo"),
        st("SomaFM Drone Zone", "https://ice1.somafm.com/dronezone-128-mp3", "Ambient"),
        st("SomaFM DEF CON Radio", "https://ice1.somafm.com/defcon-128-mp3", "Electronic"),
        st("SomaFM Secret Agent", "https://ice1.somafm.com/secretagent-128-mp3", "Lounge"),
        st("SomaFM Indie Pop Rocks!", "https://ice1.somafm.com/indiepop-128-mp3", "Indie"),
        st("Radio Paradise Main Mix", "https://stream.radioparadise.com/mp3-192", "Eclectic"),
    ]
}

impl Default for Config {
    fn default() -> Self {
        Config {
            library_dirs: default_library_dirs(),
            radio: default_radio(),
            friends: vec![],
            skin: default_skin(),
            double_size: false,
            volume: default_volume(),
            visualizer: false,
        }
    }
}

pub fn config_dir() -> PathBuf {
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("archamp")
}

pub fn data_dir() -> PathBuf {
    dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join("archamp")
}

pub fn skins_dir() -> PathBuf {
    data_dir().join("skins")
}

pub fn config_path() -> PathBuf {
    config_dir().join("config.json")
}

pub fn load_from(path: &Path) -> Config {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|e| {
            eprintln!("archamp: config at {} is invalid ({e}); using defaults", path.display());
            Config::default()
        }),
        Err(_) => Config::default(),
    }
}

pub fn save_to(path: &Path, cfg: &Config) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(cfg)?)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

/// Expand a leading `~` to the home directory.
pub fn expand_home(p: &str) -> PathBuf {
    if p == "~" {
        return dirs::home_dir().unwrap_or_default();
    }
    if let Some(rest) = p.strip_prefix("~/") {
        return dirs::home_dir().unwrap_or_default().join(rest);
    }
    PathBuf::from(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub/config.json");
        assert_eq!(load_from(&path), Config::default());
        let mut cfg = Config::default();
        cfg.friends.push(Station {
            name: "Dave's Basement FM".into(),
            url: "http://dave.example:8000/live".into(),
            genre: "Rock".into(),
            owner: "Dave".into(),
        });
        save_to(&path, &cfg).unwrap();
        assert_eq!(load_from(&path), cfg);
    }

    #[test]
    fn partial_config_fills_defaults() {
        let cfg: Config = serde_json::from_str(r#"{"friends":[{"name":"A","url":"http://a"}]}"#).unwrap();
        assert_eq!(cfg.friends.len(), 1);
        assert!(!cfg.radio.is_empty());
        assert_eq!(cfg.skin, "omarchy");
    }
}
