//! ArchAmp backend: config, library scan, local media server, skins, radio, Omarchy theme.
pub mod config;
pub mod hyprland;
pub mod icy;
pub mod library;
pub mod museum;
pub mod omarchy;
pub mod radio;
pub mod server;
pub mod video;

use serde::Serialize;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

pub struct AppState {
    port: u16,
    token: String,
    http: reqwest::Client,
    cfg: Mutex<config::Config>,
}

#[derive(Serialize)]
struct ServerInfo {
    port: u16,
    token: String,
}

type CmdResult<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
fn server_info(st: State<AppState>) -> ServerInfo {
    ServerInfo { port: st.port, token: st.token.clone() }
}

#[tauri::command]
fn get_config(st: State<AppState>) -> config::Config {
    st.cfg.lock().unwrap().clone()
}

#[tauri::command]
fn save_config(st: State<AppState>, cfg: config::Config) -> CmdResult<()> {
    config::save_to(&config::config_path(), &cfg).map_err(err)?;
    *st.cfg.lock().unwrap() = cfg;
    Ok(())
}

#[tauri::command]
async fn scan_library(dirs: Vec<String>) -> Vec<library::MediaItem> {
    let roots: Vec<_> = dirs.iter().map(|d| config::expand_home(d)).collect();
    tauri::async_runtime::spawn_blocking(move || library::scan(&roots)).await.unwrap_or_default()
}

#[tauri::command]
fn play_video(target: String, title: String) -> CmdResult<()> {
    video::play(&target, &title)
}

#[tauri::command]
fn stop_video() {
    video::stop()
}

#[tauri::command]
fn omarchy_theme() -> Option<omarchy::Theme> {
    omarchy::read_theme()
}

#[tauri::command]
async fn museum_browse(st: State<'_, AppState>, query: String, offset: u32) -> CmdResult<museum::MuseumPage> {
    museum::browse(&st.http, &query, offset, 48).await.map_err(err)
}

#[tauri::command]
async fn museum_download(st: State<'_, AppState>, md5: String, filename: String, url: String) -> CmdResult<String> {
    museum::download(&st.http, &config::skins_dir(), &md5, &filename, &url)
        .await
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(err)
}

#[tauri::command]
fn installed_skins() -> Vec<museum::InstalledSkin> {
    museum::installed(&config::skins_dir())
}

#[tauri::command]
fn import_skin(path: String) -> CmdResult<String> {
    museum::import(&config::skins_dir(), std::path::Path::new(&path))
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(err)
}

#[tauri::command]
fn delete_skin(file: String) -> CmdResult<()> {
    // Only plain file names inside our skins folder.
    if file.contains('/') || file.contains("..") {
        return Err("bad skin name".into());
    }
    std::fs::remove_file(config::skins_dir().join(file)).map_err(err)
}

#[tauri::command]
async fn radio_search(st: State<'_, AppState>, query: String) -> CmdResult<Vec<radio::FoundStation>> {
    radio::search(&st.http, &query).await.map_err(err)
}

/// Size the window to fit the player (and hub, when open).
#[tauri::command]
fn fit_window(window: tauri::WebviewWindow, w: u32, h: u32) -> CmdResult<()> {
    if std::env::var_os("ARCHAMP_DEBUG").is_some() {
        eprintln!("archamp: fit {w}x{h}");
    }
    let _ = window.set_size(tauri::LogicalSize::new(w, h));
    if hyprland::active() {
        hyprland::resize(w, h)?;
    }
    Ok(())
}

#[derive(Serialize)]
struct WmInfo {
    hyprland: bool,
    pinned: bool,
}

#[tauri::command]
fn wm_info() -> WmInfo {
    let hyprland = hyprland::active();
    WmInfo { hyprland, pinned: hyprland && hyprland::is_pinned() }
}

#[tauri::command]
fn toggle_pin() -> CmdResult<bool> {
    if !hyprland::active() {
        return Err("Showing on every workspace needs Hyprland".into());
    }
    hyprland::toggle_pin()
}

#[tauri::command]
fn log(msg: String) {
    if std::env::var_os("ARCHAMP_DEBUG").is_some() {
        eprintln!("archamp(js): {msg}");
    }
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    video::stop();
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let token = server::random_token();
            let srv = server::new_state(token.clone());
            let http = srv.http.clone();
            let port = server::spawn(srv)?;
            app.manage(AppState { port, token, http, cfg: Mutex::new(config::load_from(&config::config_path())) });
            let handle = app.handle().clone();
            omarchy::watch(move |theme| {
                let _ = handle.emit("omarchy-theme-changed", theme);
            });
            Ok(())
        })
        .on_window_event(|_w, e| {
            if let tauri::WindowEvent::Destroyed = e {
                video::stop();
            }
        })
        .invoke_handler(tauri::generate_handler![
            server_info,
            get_config,
            save_config,
            scan_library,
            play_video,
            stop_video,
            omarchy_theme,
            museum_browse,
            museum_download,
            installed_skins,
            import_skin,
            delete_skin,
            radio_search,
            fit_window,
            wm_info,
            toggle_pin,
            log,
            quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running ArchAmp");
}
