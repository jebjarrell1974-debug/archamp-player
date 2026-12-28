//! Winamp Skin Museum (skins.webamp.org) browsing and downloading.
use serde::Serialize;
use std::path::{Path, PathBuf};

const API: &str = "https://api.webamp.org/graphql";
const FIELDS: &str = "md5 filename download_url screenshot_url nsfw";

#[derive(Serialize, Clone, Debug)]
pub struct MuseumSkin {
    pub md5: String,
    pub filename: String,
    pub download_url: String,
    pub screenshot_url: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct MuseumPage {
    pub total: Option<u64>,
    pub skins: Vec<MuseumSkin>,
}

fn parse_nodes(nodes: &serde_json::Value) -> Vec<MuseumSkin> {
    nodes
        .as_array()
        .map(|a| {
            a.iter()
                .filter(|n| !n["nsfw"].as_bool().unwrap_or(false))
                .filter_map(|n| {
                    Some(MuseumSkin {
                        md5: n["md5"].as_str()?.to_string(),
                        filename: n["filename"].as_str().unwrap_or("skin.wsz").to_string(),
                        download_url: n["download_url"].as_str()?.to_string(),
                        screenshot_url: n["screenshot_url"].as_str().map(String::from),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

pub async fn browse(http: &reqwest::Client, query: &str, offset: u32, limit: u32) -> anyhow::Result<MuseumPage> {
    let q = query.trim();
    let body = if q.is_empty() {
        serde_json::json!({
            "query": format!("query($first:Int!,$offset:Int!){{skins(first:$first,offset:$offset,sort:MUSEUM){{count nodes{{{FIELDS}}}}}}}"),
            "variables": {"first": limit, "offset": offset}
        })
    } else {
        serde_json::json!({
            "query": format!("query($q:String!,$first:Int!,$offset:Int!){{search_skins(query:$q,first:$first,offset:$offset){{{FIELDS}}}}}"),
            "variables": {"q": q, "first": limit, "offset": offset}
        })
    };
    let v: serde_json::Value = http.post(API).json(&body).send().await?.error_for_status()?.json().await?;
    if let Some(err) = v["errors"].get(0) {
        anyhow::bail!("Skin Museum error: {}", err["message"]);
    }
    let data = &v["data"];
    Ok(if q.is_empty() {
        MuseumPage { total: data["skins"]["count"].as_u64(), skins: parse_nodes(&data["skins"]["nodes"]) }
    } else {
        MuseumPage { total: None, skins: parse_nodes(&data["search_skins"]) }
    })
}

/// Make a safe file name like `Skin_Name-1a2b3c4d.wsz`.
pub fn safe_name(filename: &str, md5: &str) -> String {
    let stem = Path::new(filename).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let clean: String = stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' })
        .collect::<String>()
        .trim()
        .chars()
        .take(60)
        .collect();
    let tag: String = md5.chars().filter(|c| c.is_ascii_hexdigit()).take(8).collect();
    format!("{}-{}.wsz", if clean.is_empty() { "skin" } else { &clean }, tag)
}

pub async fn download(http: &reqwest::Client, skins_dir: &Path, md5: &str, filename: &str, url: &str) -> anyhow::Result<PathBuf> {
    if !url.starts_with("https://") {
        anyhow::bail!("refusing non-https skin URL");
    }
    std::fs::create_dir_all(skins_dir)?;
    let dest = skins_dir.join(safe_name(filename, md5));
    if dest.exists() {
        return Ok(dest);
    }
    let bytes = http.get(url).send().await?.error_for_status()?.bytes().await?;
    if bytes.len() > 20 * 1024 * 1024 || !bytes.starts_with(b"PK") {
        anyhow::bail!("download is not a Winamp skin archive");
    }
    let tmp = dest.with_extension("part");
    std::fs::write(&tmp, &bytes)?;
    std::fs::rename(&tmp, &dest)?;
    Ok(dest)
}

#[derive(Serialize, Clone, Debug)]
pub struct InstalledSkin {
    pub name: String,
    pub file: String,
    pub path: String,
}

pub fn installed(skins_dir: &Path) -> Vec<InstalledSkin> {
    let mut out: Vec<InstalledSkin> = std::fs::read_dir(skins_dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let ext = p.extension()?.to_str()?.to_ascii_lowercase();
            if ext != "wsz" && ext != "zip" {
                return None;
            }
            let file = p.file_name()?.to_string_lossy().into_owned();
            let stem = p.file_stem()?.to_string_lossy().into_owned();
            // Strip our "-md5prefix" tag for display.
            let name = match stem.rsplit_once('-') {
                Some((n, tag)) if tag.len() == 8 && tag.chars().all(|c| c.is_ascii_hexdigit()) => n.to_string(),
                _ => stem,
            }
            .replace('_', " ");
            Some(InstalledSkin { name, file, path: p.to_string_lossy().into_owned() })
        })
        .collect();
    out.sort_by_key(|s| s.name.to_lowercase());
    out
}

pub fn import(skins_dir: &Path, src: &Path) -> anyhow::Result<PathBuf> {
    let head = std::fs::read(src)?;
    if !head.starts_with(b"PK") {
        anyhow::bail!("{} is not a .wsz/.zip skin", src.display());
    }
    std::fs::create_dir_all(skins_dir)?;
    let name = src.file_name().ok_or_else(|| anyhow::anyhow!("bad file name"))?;
    let dest = skins_dir.join(name).with_extension("wsz");
    std::fs::write(&dest, head)?;
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names() {
        assert_eq!(safe_name("../../etc/Bad Name!.wsz", "abcdef0123"), "Bad Name_-abcdef01.wsz");
        assert_eq!(safe_name("", "x"), "skin-.wsz");
    }

    #[test]
    fn lists_installed_with_clean_names() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("Cool_Skin-abcdef01.wsz"), b"PK").unwrap();
        std::fs::write(d.path().join("readme.txt"), b"x").unwrap();
        let s = installed(d.path());
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].name, "Cool Skin");
    }

    #[test]
    fn parses_graphql_nodes_and_hides_nsfw() {
        let v = serde_json::json!([
            {"md5":"a","filename":"A.wsz","download_url":"https://x/a.wsz","screenshot_url":"https://x/a.png","nsfw":false},
            {"md5":"b","filename":"B.wsz","download_url":"https://x/b.wsz","nsfw":true}
        ]);
        let s = parse_nodes(&v);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].md5, "a");
    }
}
