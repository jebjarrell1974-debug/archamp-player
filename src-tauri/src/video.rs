//! Video playback through mpv in its own window (Hyprland tiles or floats it).
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

static CURRENT: Mutex<Option<Child>> = Mutex::new(None);

pub fn play(target: &str, title: &str) -> Result<(), String> {
    let is_url = target.starts_with("http://") || target.starts_with("https://");
    if !is_url && !std::path::Path::new(target).is_file() {
        return Err(format!("file not found: {target}"));
    }
    stop();
    let sock = std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/tmp".into()) + "/archamp-mpv.sock";
    let child = Command::new("mpv")
        .arg("--force-window=yes")
        .arg("--keep-open=no")
        .arg(format!("--title=ArchAmp · {title}"))
        .arg("--wayland-app-id=archamp-video")
        .arg(format!("--input-ipc-server={sock}"))
        .arg("--")
        .arg(target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "mpv is not installed. Run: sudo pacman -S mpv".to_string()
            } else {
                format!("could not start mpv: {e}")
            }
        })?;
    *CURRENT.lock().unwrap() = Some(child);
    Ok(())
}

pub fn stop() {
    if let Some(mut c) = CURRENT.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}
