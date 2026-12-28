import Webamp from "webamp/butterchurn";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, fileUrl, init, nowPlaying, streamUrl, type Config, type InstalledSkin, type Station } from "./api";
import { buildOmarchySkin } from "./omarchySkin";
import { cssVars, type OmarchyTheme } from "./palette";
import { renderHub, type HubTab } from "./hub";
import { installSkinHotkeys, openMenu } from "./menu";
import { toast } from "./dom";
import "./styles.css";

export const BASE_SKIN_URL = "/skins/base-2.91.wsz";
import { ORIGINAL_SKINS, isBuiltinSkin } from "./skins";
const HUB_WIDTH = 440;
const HUB_MIN_HEIGHT = 620;

export interface App {
  cfg: Config;
  theme: OmarchyTheme | null;
  webamp: Webamp;
  installed: InstalledSkin[];
  hyprland: boolean;
  pinned: boolean;
  webgl: boolean;
  save(): Promise<void>;
  applySkin(id: string): Promise<void>;
  refreshSkins(): Promise<void>;
  playStation(st: Station): void;
  playFiles(paths: { path: string; name: string }[]): void;
  showHub(tab?: HubTab): void;
  hideHub(): void;
  hubOpen(): boolean;
  isWindowOpen(id: WindowId): boolean;
  toggleWindow(id: WindowId): void;
  relayout(): void;
  menuSize: { w: number; h: number } | null;
  nowPlayingText: string;
  onChange: (() => void)[];
}
export type WindowId = "main" | "equalizer" | "playlist" | "milkdrop";

function applyHubTheme(theme: OmarchyTheme | null) {
  const root = document.documentElement;
  if (!theme) return;
  for (const [k, v] of Object.entries(cssVars(theme))) root.style.setProperty(k, v);
  root.dataset.mode = theme.mode;
}

async function skinUrlFor(id: string, theme: OmarchyTheme | null, installed: InstalledSkin[]): Promise<string> {
  if (id === "omarchy") return theme ? buildOmarchySkin(theme) : BASE_SKIN_URL;
  if (id === "base") return BASE_SKIN_URL;
  const original = ORIGINAL_SKINS.find((s) => s.id === id);
  if (original) return original.url;
  const found = installed.find((s) => s.file === id);
  return found ? fileUrl(found.path) : BASE_SKIN_URL;
}

/** Size of the area covered by Webamp's open windows (same maths Webamp uses). */
function playerBox(state: any): { w: number; h: number } {
  const doubled = !!state.display?.doubled;
  let w = 0, h = 0;
  for (const win of Object.values(state.windows.genWindows) as any[]) {
    if (!win.open) continue;
    const k = doubled && win.canDouble ? 2 : 1;
    const ww = (275 + win.size[0] * 25) * k;
    const hh = (win.shade ? 14 : 116 + win.size[1] * 29) * k;
    w = Math.max(w, win.position.x + ww);
    h = Math.max(h, win.position.y + hh);
  }
  return { w: Math.max(w, 100), h: Math.max(h, 14) };
}

async function main() {
  await init();
  window.addEventListener("error", (e) => api.log(`error: ${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => api.log(`rejection: ${e.reason}`));
  const cfg = await api.getConfig();
  const theme = await api.omarchyTheme();
  const wm = await api.wmInfo().catch(() => ({ hyprland: false, pinned: false }));
  applyHubTheme(theme);
  let installed = await api.installedSkins();
  // Milkdrop needs WebGL 2. If the GPU/driver can't provide it, keep the visualizer off instead of crashing.
  const glOpts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false };
  const offscreenGl = (() => { try { return !!(window as any).OffscreenCanvas && !!new OffscreenCanvas(4, 4).getContext("webgl2", glOpts); } catch { return false; } })();
  const domGl = !!document.createElement("canvas").getContext("webgl2", glOpts);
  // Some WebKitGTK builds have OffscreenCanvas but no WebGL on it; make Milkdrop use a normal canvas then.
  if (!offscreenGl && domGl) (window as any).OffscreenCanvas = undefined;
  const webgl = offscreenGl || domGl;
  if (!webgl) api.log("WebGL2 unavailable: Milkdrop visualizer disabled");

  const skinMenuList = () => [
    { url: BASE_SKIN_URL, name: "Classic Winamp (base 2.91)" },
    ...ORIGINAL_SKINS.map((s) => ({ url: s.url, name: s.name })),
    ...installed.map((s) => ({ url: fileUrl(s.path), name: s.name })),
  ];

  const webamp = new Webamp({
    initialSkin: { url: await skinUrlFor(cfg.skin, theme, installed) },
    availableSkins: skinMenuList(),
    enableHotkeys: true,
    enableDoubleSizeMode: cfg.double_size,
    zIndex: 10,
    windowLayout: {
      main: { position: { left: 0, top: 0 } },
      equalizer: { position: { left: 0, top: 116 } },
      playlist: { position: { left: 0, top: 232 }, size: { extraHeight: 0, extraWidth: 0 } },
      milkdrop: { position: { left: 275, top: 0 }, size: { extraHeight: 8, extraWidth: 7 }, closed: !(cfg.visualizer && webgl) },
    },
  } as any);

  let radioTimer = 0;
  let hubTabSetter: ((t: HubTab) => void) | null = null;
  let lastFit = "";

  const app: App = {
    cfg,
    theme,
    webamp,
    installed,
    hyprland: wm.hyprland,
    webgl,
    pinned: wm.pinned,
    nowPlayingText: "",
    onChange: [],
    save: () => api.saveConfig(app.cfg),
    async refreshSkins() {
      installed = app.installed = await api.installedSkins();
      webamp.store.dispatch({ type: "SET_AVAILABLE_SKINS", skins: skinMenuList() } as any);
    },
    async applySkin(id) {
      try {
        if (!isBuiltinSkin(id) && !installed.some((s) => s.file === id)) await app.refreshSkins();
        webamp.setSkinFromUrl(await skinUrlFor(id, app.theme, installed));
        app.cfg.skin = id;
        await app.save();
        app.onChange.forEach((f) => f());
      } catch (e) {
        toast(`Could not load that skin: ${e}`, "error");
      }
    },
    playStation(st) {
      api.stopVideo();
      webamp.setTracksToPlay([
        { url: streamUrl(st.url), defaultName: st.name, metaData: { artist: st.owner || "Radio", title: st.name } },
      ]);
      clearInterval(radioTimer);
      const poll = async () => {
        const title = await nowPlaying(st.url);
        if (!title) return;
        app.nowPlayingText = `${st.name}: ${title}`;
        app.onChange.forEach((f) => f());
        const id = (webamp.store.getState() as any).playlist.currentTrack;
        if (id != null) {
          const [artist, ...rest] = title.split(" - ");
          webamp.store.dispatch({
            type: "SET_MEDIA_TAGS", id,
            artist: rest.length ? artist : st.name,
            title: rest.length ? rest.join(" - ") : title,
          } as any);
        }
      };
      setTimeout(poll, 2500);
      radioTimer = window.setInterval(poll, 8000);
      app.nowPlayingText = st.name;
      app.onChange.forEach((f) => f());
    },
    playFiles(items) {
      clearInterval(radioTimer);
      api.stopVideo();
      webamp.setTracksToPlay(items.map((i) => ({ url: fileUrl(i.path), defaultName: i.name })));
      app.nowPlayingText = items[0]?.name ?? "";
      app.onChange.forEach((f) => f());
    },
    showHub(tab) {
      document.body.classList.remove("mini");
      if (tab && hubTabSetter) hubTabSetter(tab);
      app.relayout();
    },
    hideHub() {
      document.body.classList.add("mini");
      app.relayout();
    },
    hubOpen: () => !document.body.classList.contains("mini"),
    isWindowOpen: (id) => !!(webamp.store.getState() as any).windows.genWindows[id]?.open,
    toggleWindow(id) {
      if (id === "milkdrop" && !webgl) {
        toast("The visualizer needs WebGL 2, which this graphics driver doesn't offer", "error");
        return;
      }
      webamp.store.dispatch({ type: "TOGGLE_WINDOW", windowId: id } as any);
      if (id === "milkdrop") {
        app.cfg.visualizer = app.isWindowOpen("milkdrop");
        app.save();
      }
    },
    menuSize: null,
    relayout() {
      const extra = app.menuSize;
      // Pin the player to the top-left corner of the window.
      const st = webamp.store.getState() as any;
      const open = Object.entries(st.windows.genWindows).filter(([, w]: any) => w.open) as [string, any][];
      if (open.length) {
        const minX = Math.min(...open.map(([, w]) => w.position.x));
        const minY = Math.min(...open.map(([, w]) => w.position.y));
        if (minX !== 0 || minY !== 0) {
          const positions: Record<string, { x: number; y: number }> = {};
          for (const [id, w] of Object.entries(st.windows.genWindows) as [string, any][]) {
            positions[id] = { x: w.position.x - minX, y: w.position.y - minY };
          }
          webamp.store.dispatch({ type: "UPDATE_WINDOW_POSITIONS", positions, absolute: true } as any);
          return; // the store subscription calls us again
        }
      }
      const box = playerBox(st);
      let w = box.w, h = box.h;
      const stage = document.getElementById("stage")!;
      stage.style.width = `${w}px`;
      stage.style.height = `${h}px`;
      if (app.hubOpen()) {
        w += HUB_WIDTH;
        h = Math.max(h, HUB_MIN_HEIGHT);
      }
      if (extra) {
        w = Math.max(w, extra.w);
        h = Math.max(h, extra.h);
      }
      const key = `${w}x${h}`;
      if (key === lastFit) return;
      lastFit = key;
      api.log(`fit ${key} open=${open.map(([id, w]) => `${id}@${w.position.x},${w.position.y}`).join(' ')} webgl=${webgl}`);
      api.fitWindow(w, h).catch((e) => console.warn(e));
    },
  };

  const stage = document.getElementById("stage")!;
  stage.style.width = "275px";
  stage.style.height = "348px";
  await webamp.renderInto(stage);
  webamp.setVolume(cfg.volume);
  webamp.onTrackDidChange((t) => {
    if (t && !t.url.includes("/stream?")) {
      clearInterval(radioTimer);
      app.nowPlayingText = [t.metaData.artist, t.metaData.title].filter(Boolean).join(" - ");
      app.onChange.forEach((f) => f());
    }
  });
  webamp.onClose(() => api.quit());
  webamp.onMinimize?.(() => getCurrentWindow().minimize());

  // Keep the OS window exactly as big as the player (windows opened, closed, resized, double size).
  let pending = 0;
  webamp.store.subscribe(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => app.relayout());
  });
  new ResizeObserver(() => app.relayout()).observe(stage);
  app.relayout();

  // Drag the whole ArchAmp window by any Winamp title bar, so the player moves freely over your desktop.
  document.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (!t.closest("#stage")) return;
      if (t.closest("#title-bar, .equalizer-top, .playlist-top, .title-bar, #milkdrop-window .gen-top") ||
          (t.classList.contains("draggable") && !t.closest(".playlist-middle"))) {
        if (t.closest("#option, .winamp-button, button, #minimize, #shade, #close")) return;
        e.stopPropagation();
        e.preventDefault();
        getCurrentWindow().startDragging();
      }
    },
    true,
  );

  // Our own modern right-click menu (also on the ArchAmp logo, top-left of the player).
  const showMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(app, e.clientX, e.clientY);
  };
  document.addEventListener(
    "contextmenu",
    (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("#stage") && !t.closest(".playlist-middle-center")) showMenu(e);
      else if (!t.closest("input, textarea")) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    "mousedown",
    (e) => {
      if ((e.target as HTMLElement).closest("#option")) showMenu(e);
    },
    true,
  );

  hubTabSetter = renderHub(document.getElementById("hub")!, app);
  installSkinHotkeys(app);

  // Live Omarchy theme following.
  await listen<OmarchyTheme>("omarchy-theme-changed", async (e) => {
    app.theme = e.payload;
    applyHubTheme(e.payload);
    if (app.cfg.skin === "omarchy") webamp.setSkinFromUrl(await buildOmarchySkin(e.payload));
    app.onChange.forEach((f) => f());
    toast(`Omarchy theme changed to ${e.payload.name}`);
  });
}

main().catch((e) => {
  console.error(e);
  document.body.classList.remove("mini");
  document.body.append(`ArchAmp failed to start: ${e}`);
});
