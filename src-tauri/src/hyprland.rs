//! Hyprland integration: float the ArchAmp window, size it to the player,
//! and pin it so it follows you across workspaces.
use std::process::Command;

pub fn active() -> bool {
    std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some()
}

fn selector() -> String {
    format!("pid:{}", std::process::id())
}

fn dispatch(args: &str) -> Result<(), String> {
    let out = Command::new("hyprctl")
        .args(["dispatch"])
        .args(args.split_once(' ').map(|(a, b)| vec![a, b]).unwrap_or_else(|| vec![args]))
        .output()
        .map_err(|e| format!("hyprctl: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout);
    if !out.status.success() || text.trim().starts_with("err") || text.contains("Invalid") {
        return Err(format!("hyprctl dispatch {args}: {}", text.trim()));
    }
    Ok(())
}

/// Info about our own window from `hyprctl clients -j`.
fn our_client() -> Option<serde_json::Value> {
    let out = Command::new("hyprctl").args(["clients", "-j"]).output().ok()?;
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    let pid = std::process::id() as u64;
    v.as_array()?.iter().find(|c| c["pid"].as_u64() == Some(pid)).cloned()
}

/// Make sure the window floats (so it can be any size and sit over other windows).
pub fn ensure_floating() {
    if let Some(c) = our_client() {
        if c["floating"].as_bool() == Some(false) {
            let _ = dispatch(&format!("setfloating {}", selector()));
        }
    }
}

pub fn resize(w: u32, h: u32) -> Result<(), String> {
    ensure_floating();
    dispatch(&format!("resizewindowpixel exact {w} {h},{}", selector()))
}

pub fn is_pinned() -> bool {
    our_client().and_then(|c| c["pinned"].as_bool()).unwrap_or(false)
}

/// Toggle "show on every workspace". Returns the new state.
pub fn toggle_pin() -> Result<bool, String> {
    ensure_floating();
    dispatch(&format!("pin {}", selector()))?;
    std::thread::sleep(std::time::Duration::from_millis(80));
    Ok(is_pinned())
}
