// Thin typed wrappers around the Rust backend.
import { invoke } from "@tauri-apps/api/core";
import type { OmarchyTheme } from "./palette";

export interface Station { name: string; url: string; genre: string; owner: string }
export interface Config {
  library_dirs: string[];
  radio: Station[];
  friends: Station[];
  skin: string;
  double_size: boolean;
  volume: number;
  visualizer: boolean;
}
export interface MediaItem { path: string; name: string; folder: string; kind: "audio" | "video" }
export interface MuseumSkin { md5: string; filename: string; download_url: string; screenshot_url: string | null }
export interface MuseumPage { total: number | null; skins: MuseumSkin[] }
export interface InstalledSkin { name: string; file: string; path: string }
export interface FoundStation { name: string; url: string; genre: string; codec: string; bitrate: number; country: string }

let server: { port: number; token: string } | null = null;

export async function init() {
  server = await invoke("server_info");
}

const base = () => `http://127.0.0.1:${server!.port}`;
export const fileUrl = (path: string) => `${base()}/file?t=${server!.token}&p=${encodeURIComponent(path)}`;
export const streamUrl = (url: string) => `${base()}/stream?t=${server!.token}&u=${encodeURIComponent(url)}`;
export async function nowPlaying(url: string): Promise<string | null> {
  try {
    const r = await fetch(`${base()}/nowplaying?t=${server!.token}&u=${encodeURIComponent(url)}`);
    return (await r.json()).title ?? null;
  } catch {
    return null;
  }
}

export const api = {
  getConfig: () => invoke<Config>("get_config"),
  saveConfig: (cfg: Config) => invoke<void>("save_config", { cfg }),
  scanLibrary: (dirs: string[]) => invoke<MediaItem[]>("scan_library", { dirs }),
  playVideo: (target: string, title: string) => invoke<void>("play_video", { target, title }),
  stopVideo: () => invoke<void>("stop_video"),
  omarchyTheme: () => invoke<OmarchyTheme | null>("omarchy_theme"),
  museumBrowse: (query: string, offset: number) => invoke<MuseumPage>("museum_browse", { query, offset }),
  museumDownload: (s: MuseumSkin) => invoke<string>("museum_download", { md5: s.md5, filename: s.filename, url: s.download_url }),
  installedSkins: () => invoke<InstalledSkin[]>("installed_skins"),
  importSkin: (path: string) => invoke<string>("import_skin", { path }),
  deleteSkin: (file: string) => invoke<void>("delete_skin", { file }),
  radioSearch: (query: string) => invoke<FoundStation[]>("radio_search", { query }),
  fitWindow: (w: number, h: number) => invoke<void>("fit_window", { w: Math.ceil(w), h: Math.ceil(h) }),
  wmInfo: () => invoke<{ hyprland: boolean; pinned: boolean }>("wm_info"),
  togglePin: () => invoke<boolean>("toggle_pin"),
  log: (msg: string) => invoke<void>("log", { msg }),
  quit: () => invoke<void>("quit"),
};
