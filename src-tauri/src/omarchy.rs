//! Reads the active Omarchy theme so ArchAmp can paint a matching skin,
//! and watches for theme changes (`omarchy-theme-set`).
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Theme {
    pub name: String,
    pub mode: String,
    pub colors: BTreeMap<String, String>,
}

/// Omarchy 4 keeps the current theme in ~/.local/state, Omarchy 3 in ~/.config.
pub fn candidate_dirs(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".local/state/omarchy/current/theme"),
        home.join(".config/omarchy/current/theme"),
    ]
}

fn is_hex(s: &str) -> bool {
    let s = s.trim_start_matches('#');
    (s.len() == 6 || s.len() == 8) && s.chars().all(|c| c.is_ascii_hexdigit())
}

fn norm_hex(s: &str) -> String {
    let s = s.trim().trim_start_matches("0x").trim_start_matches('#');
    format!("#{}", &s[..6.min(s.len())].to_ascii_lowercase())
}

/// Parse Omarchy's `colors.toml` (flat `key = "#rrggbb"` pairs).
pub fn parse_colors_toml(text: &str) -> Option<(String, BTreeMap<String, String>)> {
    let v: toml::Table = text.parse().ok()?;
    let mut colors = BTreeMap::new();
    let mut mode = "dark".to_string();
    for (k, val) in v.iter() {
        if let Some(s) = val.as_str() {
            if k == "mode" {
                mode = s.to_string();
            } else if is_hex(s) {
                colors.insert(k.clone(), norm_hex(s));
            }
        }
    }
    if colors.contains_key("background") && colors.contains_key("foreground") {
        Some((mode, colors))
    } else {
        None
    }
}

/// Older themes only ship `alacritty.toml`; map its palette onto colors.toml names.
pub fn parse_alacritty(text: &str) -> Option<BTreeMap<String, String>> {
    let v: toml::Table = text.parse().ok()?;
    let colors = v.get("colors")?.as_table()?;
    let mut out = BTreeMap::new();
    let get = |section: &str, key: &str| -> Option<String> {
        colors.get(section)?.as_table()?.get(key)?.as_str().filter(|s| is_hex(s.trim_start_matches("0x"))).map(norm_hex)
    };
    out.insert("background".into(), get("primary", "background")?);
    out.insert("foreground".into(), get("primary", "foreground")?);
    for c in ["red", "green", "yellow", "blue", "magenta", "cyan"] {
        if let Some(h) = get("normal", c) {
            out.insert(c.into(), h);
        }
        if let Some(h) = get("bright", c) {
            out.insert(format!("bright_{c}"), h);
        }
    }
    if let Some(a) = out.get("blue").cloned() {
        out.insert("accent".into(), a);
    }
    if let Some(b) = get("bright", "black") {
        out.insert("muted".into(), b);
    }
    Some(out)
}

pub fn read_theme_from(home: &Path) -> Option<Theme> {
    for dir in candidate_dirs(home) {
        if !dir.exists() {
            continue;
        }
        let name = std::fs::read_to_string(dir.with_file_name("theme.name"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| std::fs::read_link(&dir).ok().and_then(|t| t.file_name().map(|n| n.to_string_lossy().into_owned())))
            .unwrap_or_else(|| "Omarchy".into());
        if let Some((mode, colors)) = std::fs::read_to_string(dir.join("colors.toml")).ok().and_then(|t| parse_colors_toml(&t)) {
            return Some(Theme { name, mode, colors });
        }
        if let Some(colors) = std::fs::read_to_string(dir.join("alacritty.toml")).ok().and_then(|t| parse_alacritty(&t)) {
            let mode = if dir.join("light.mode").exists() { "light" } else { "dark" }.to_string();
            return Some(Theme { name, mode, colors });
        }
    }
    None
}

pub fn read_theme() -> Option<Theme> {
    read_theme_from(&dirs::home_dir()?)
}

/// Poll the theme every 1.5 s and call `on_change` when it differs.
pub fn watch(on_change: impl Fn(Theme) + Send + 'static) {
    std::thread::spawn(move || {
        let mut last = read_theme();
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            let now = read_theme();
            if now != last {
                if let Some(t) = now.clone() {
                    on_change(t);
                }
                last = now;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKYO: &str = r##"mode = "dark"
accent = "#7aa2f7"
background = "#1a1b26"
foreground = "#a9b1d6"
red = "#f7768e"
"##;

    #[test]
    fn reads_omarchy4_state_dir() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join(".local/state/omarchy/current/theme");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("colors.toml"), TOKYO).unwrap();
        std::fs::write(dir.with_file_name("theme.name"), "tokyo-night\n").unwrap();
        let t = read_theme_from(home.path()).unwrap();
        assert_eq!(t.name, "tokyo-night");
        assert_eq!(t.mode, "dark");
        assert_eq!(t.colors["accent"], "#7aa2f7");
    }

    #[test]
    fn falls_back_to_alacritty() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join(".config/omarchy/current/theme");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("alacritty.toml"),
            "[colors.primary]\nbackground = '0x282828'\nforeground = '#ebdbb2'\n[colors.normal]\nblue = '#458588'\n",
        )
        .unwrap();
        let t = read_theme_from(home.path()).unwrap();
        assert_eq!(t.colors["background"], "#282828");
        assert_eq!(t.colors["accent"], "#458588");
    }

    #[test]
    fn no_omarchy_means_none() {
        let home = tempfile::tempdir().unwrap();
        assert!(read_theme_from(home.path()).is_none());
    }
}
