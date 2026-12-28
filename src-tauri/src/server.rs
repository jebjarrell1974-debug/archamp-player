//! Local HTTP server (127.0.0.1 only) that feeds the web UI:
//! - `/file`   serves local media and skin files with range support
//! - `/stream` proxies internet radio (adds CORS, strips ICY metadata)
//! - `/nowplaying` returns the latest ICY title for a stream
//!
//! Every request must carry the per-launch random token, so other programs and
//! web pages on this machine cannot use it to read files.
use crate::icy::IcyStripper;
use crate::library;
use axum::{
    body::Body,
    extract::{Query, Request, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use futures_util::StreamExt;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tower::ServiceExt;
use tower_http::services::ServeFile;

#[derive(Clone)]
pub struct ServerState {
    pub token: String,
    pub titles: Arc<Mutex<HashMap<String, String>>>,
    pub http: reqwest::Client,
}

#[derive(Deserialize)]
struct FileQ {
    t: String,
    p: String,
}

#[derive(Deserialize)]
struct StreamQ {
    t: String,
    u: String,
}

const SKIN_EXT: &[&str] = &["wsz", "zip", "wal"];

pub fn random_token() -> String {
    use rand::Rng;
    let mut rng = rand::thread_rng();
    (0..32).map(|_| format!("{:x}", rng.gen::<u8>() % 16)).collect()
}

fn forbidden() -> Response {
    (StatusCode::FORBIDDEN, "forbidden").into_response()
}

fn with_cors(mut r: Response) -> Response {
    r.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    r.headers_mut().insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges"),
    );
    r
}

async fn file(State(st): State<ServerState>, Query(q): Query<FileQ>, req: Request) -> Response {
    if q.t != st.token {
        return forbidden();
    }
    let path = PathBuf::from(&q.p);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let allowed = library::kind_of(&path).is_some() || SKIN_EXT.contains(&ext.as_str());
    if !path.is_absolute() || !allowed || !path.is_file() {
        return forbidden();
    }
    match ServeFile::new(&path).oneshot(req).await {
        Ok(r) => with_cors(r.map(Body::new)),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "read error").into_response(),
    }
}

async fn stream(State(st): State<ServerState>, Query(q): Query<StreamQ>) -> Response {
    if q.t != st.token {
        return forbidden();
    }
    if !(q.u.starts_with("http://") || q.u.starts_with("https://")) {
        return (StatusCode::BAD_REQUEST, "only http(s) streams").into_response();
    }
    let upstream = match st.http.get(&q.u).header("Icy-MetaData", "1").send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => return (StatusCode::BAD_GATEWAY, format!("station answered {}", r.status())).into_response(),
        Err(e) => return (StatusCode::BAD_GATEWAY, format!("could not reach station: {e}")).into_response(),
    };
    let content_type = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mpeg")
        .to_string();
    let metaint: Option<usize> = upstream
        .headers()
        .get("icy-metaint")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse().ok())
        .filter(|n| *n > 0);
    if let Some(name) = upstream.headers().get("icy-name").and_then(|v| v.to_str().ok()) {
        st.titles.lock().unwrap().entry(q.u.clone()).or_insert_with(|| name.to_string());
    }

    let key = q.u.clone();
    let titles = st.titles.clone();
    let mut stripper = metaint.map(IcyStripper::new);
    let body = upstream.bytes_stream().map(move |chunk| {
        let chunk = chunk.map_err(std::io::Error::other)?;
        match stripper.as_mut() {
            None => Ok::<_, std::io::Error>(chunk),
            Some(s) => {
                let mut out = Vec::with_capacity(chunk.len());
                if let Some(title) = s.feed(&chunk, &mut out) {
                    titles.lock().unwrap().insert(key.clone(), title);
                }
                Ok(bytes::Bytes::from(out))
            }
        }
    });
    let mut r = Response::new(Body::from_stream(body));
    r.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_str(&content_type).unwrap_or(HeaderValue::from_static("audio/mpeg")));
    r.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    with_cors(r)
}

async fn now_playing(State(st): State<ServerState>, Query(q): Query<StreamQ>) -> Response {
    if q.t != st.token {
        return forbidden();
    }
    let title = st.titles.lock().unwrap().get(&q.u).cloned();
    with_cors(Json(serde_json::json!({ "title": title })).into_response())
}

pub fn router(state: ServerState) -> Router {
    Router::new()
        .route("/file", get(file))
        .route("/stream", get(stream))
        .route("/nowplaying", get(now_playing))
        .with_state(state)
}

pub fn new_state(token: String) -> ServerState {
    ServerState {
        token,
        titles: Default::default(),
        http: reqwest::Client::builder()
            .user_agent(concat!("ArchAmp/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(std::time::Duration::from_secs(10))
            .build()
            .expect("http client"),
    }
}

/// Bind on 127.0.0.1 with a free port. Returns the port; serving runs on the given runtime.
pub fn spawn(state: ServerState) -> anyhow::Result<u16> {
    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    std_listener.set_nonblocking(true)?;
    let port = std_listener.local_addr()?.port();
    tauri::async_runtime::spawn(async move {
        let listener = tokio::net::TcpListener::from_std(std_listener).expect("listener");
        if let Err(e) = axum::serve(listener, router(state)).await {
            eprintln!("archamp: media server stopped: {e}");
        }
    });
    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn start(state: ServerState) -> u16 {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move { axum::serve(listener, router(state)).await.unwrap() });
        port
    }

    #[tokio::test]
    async fn file_route_needs_token_and_supports_ranges() {
        let dir = tempfile::tempdir().unwrap();
        let song = dir.path().join("song.mp3");
        std::fs::write(&song, b"0123456789").unwrap();
        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, b"nope").unwrap();
        let port = start(new_state("tok".into())).await;
        let c = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{port}/file");
        let enc = |p: &std::path::Path| urlencoding::encode(&p.to_string_lossy()).into_owned();

        let r = c.get(format!("{base}?t=bad&p={}", enc(&song))).send().await.unwrap();
        assert_eq!(r.status(), 403);

        let r = c.get(format!("{base}?t=tok&p={}", enc(&secret))).send().await.unwrap();
        assert_eq!(r.status(), 403, "non-media files are refused");

        let r = c
            .get(format!("{base}?t=tok&p={}", enc(&song)))
            .header("Range", "bytes=2-4")
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 206);
        assert_eq!(r.headers()["access-control-allow-origin"], "*");
        assert_eq!(r.text().await.unwrap(), "234");
    }

    #[tokio::test]
    async fn stream_route_strips_icy_and_records_title() {
        // A fake Icecast server with metaint=4.
        let upstream = Router::new().route(
            "/live",
            get(|| async {
                let mut body = b"AAAA".to_vec();
                let meta = b"StreamTitle='Friend - Live Set';";
                body.push(2);
                let mut m = meta.to_vec();
                m.resize(32, 0);
                body.extend_from_slice(&m);
                body.extend_from_slice(b"BBBB\0");
                ([("icy-metaint", "4"), ("content-type", "audio/mpeg"), ("icy-name", "Dave FM")], body)
            }),
        );
        let ul = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let up = ul.local_addr().unwrap().port();
        tokio::spawn(async move { axum::serve(ul, upstream).await.unwrap() });

        let port = start(new_state("tok".into())).await;
        let u = format!("http://127.0.0.1:{up}/live");
        let c = reqwest::Client::new();
        let r = c
            .get(format!("http://127.0.0.1:{port}/stream?t=tok&u={}", urlencoding::encode(&u)))
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 200);
        assert_eq!(r.text().await.unwrap(), "AAAABBBB");
        let np: serde_json::Value = c
            .get(format!("http://127.0.0.1:{port}/nowplaying?t=tok&u={}", urlencoding::encode(&u)))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(np["title"], "Friend - Live Set");
    }
}
