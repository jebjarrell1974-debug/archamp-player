//! Internet radio directory search via the free, open radio-browser.info API.
use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct FoundStation {
    pub name: String,
    pub url: String,
    pub genre: String,
    pub codec: String,
    pub bitrate: u64,
    pub country: String,
}

pub async fn search(http: &reqwest::Client, query: &str) -> anyhow::Result<Vec<FoundStation>> {
    let url = format!(
        "https://all.api.radio-browser.info/json/stations/search?name={}&limit=50&hidebroken=true&order=clickcount&reverse=true",
        urlencoding::encode(query.trim())
    );
    let v: Vec<serde_json::Value> = http.get(url).send().await?.error_for_status()?.json().await?;
    Ok(v.iter()
        .filter_map(|s| {
            let url = s["url_resolved"].as_str().filter(|u| !u.is_empty()).or_else(|| s["url"].as_str())?;
            Some(FoundStation {
                name: s["name"].as_str()?.trim().to_string(),
                url: url.to_string(),
                genre: s["tags"].as_str().unwrap_or("").split(',').take(3).collect::<Vec<_>>().join(", "),
                codec: s["codec"].as_str().unwrap_or("").to_string(),
                bitrate: s["bitrate"].as_u64().unwrap_or(0),
                country: s["countrycode"].as_str().unwrap_or("").to_string(),
            })
        })
        .collect())
}
