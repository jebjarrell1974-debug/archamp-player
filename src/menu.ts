// ArchAmp's right-click menu: one modern place for every feature,
// including a searchable list of every skin.
import { open } from "@tauri-apps/plugin-dialog";
import { api, type MuseumSkin } from "./api";
import { h, toast } from "./dom";
import type { App } from "./main";
import { ORIGINAL_SKINS } from "./skins";

const AUDIO = ["mp3", "flac", "ogg", "oga", "opus", "m4a", "aac", "wav", "aiff", "aif", "wma", "mka"];
const VIDEO = ["mp4", "mkv", "webm", "avi", "mov", "m4v", "wmv", "flv", "ts", "mpg", "mpeg", "ogv"];
const MENU_W = 250, SKINS_W = 300, MENU_H = 470;

let museumCache: MuseumSkin[] | null = null;

export function skinOrder(app: App): string[] {
  return ["omarchy", ...ORIGINAL_SKINS.map((s) => s.id), "base", ...app.installed.map((s) => s.file)];
}

export async function nextSkin(app: App, dir = 1) {
  const order = skinOrder(app);
  const i = order.indexOf(app.cfg.skin);
  const next = order[(i + dir + order.length) % order.length];
  await app.applySkin(next);
  toast(`Skin: ${skinLabel(app, next)}`);
}

function skinLabel(app: App, id: string) {
  if (id === "omarchy") return "Omarchy Match";
  if (id === "base") return "Classic Winamp";
  const original = ORIGINAL_SKINS.find((s) => s.id === id);
  if (original) return original.name;
  return app.installed.find((s) => s.file === id)?.name ?? id;
}

export function closeMenu(app: App) {
  document.getElementById("menu-layer")!.replaceChildren();
  document.body.classList.remove("menu-open");
  app.menuSize = null;
  app.relayout();
}

export function openMenu(app: App, x: number, y: number) {
  const layer = document.getElementById("menu-layer")!;
  document.body.classList.add("menu-open");
  // The window is only as big as the player; grow it (invisibly, it's transparent) so the menu fits.
  app.menuSize = { w: x + MENU_W + SKINS_W + 8, h: Math.max(y + MENU_H, MENU_H) };
  app.relayout();

  const done = () => closeMenu(app);
  const item = (label: string, action: () => void, opts: { check?: boolean; hint?: string; sub?: boolean } = {}) =>
    h("button.mi", {
      onclick: (e: Event) => { e.stopPropagation(); action(); },
      onmouseenter: () => { if (!opts.sub) skinsPanel.classList.remove("show"); },
    },
    h("span.check", {}, opts.check === undefined ? "" : opts.check ? "✓" : ""),
    h("span.label", {}, label),
    h("span.hint", {}, opts.hint ?? (opts.sub ? "›" : "")));
  const sep = () => h("div.sep");

  const skinsPanel = h("div.menu.skins");
  const menu = h("div.menu", {},
    h("div.menu-title", {}, "ARCH", h("b", {}, "AMP")),
    item("Play file…", async () => {
      done();
      const files = await open({ multiple: true, filters: [{ name: "Music & video", extensions: [...AUDIO, ...VIDEO] }] });
      const list = (Array.isArray(files) ? files : files ? [files] : []) as string[];
      const vids = list.filter((f) => VIDEO.includes(f.split(".").pop()!.toLowerCase()));
      const auds = list.filter((f) => !vids.includes(f));
      if (auds.length) app.playFiles(auds.map((p) => ({ path: p, name: p.split("/").pop()!.replace(/\.[^.]+$/, "") })));
      else if (vids.length) api.playVideo(vids[0], vids[0].split("/").pop()!).catch((e) => toast(String(e), "error"));
    }, { hint: "" }),
    item("Library", () => { done(); app.showHub("library"); }),
    item("Internet radio", () => { done(); app.showHub("radio"); }),
    item("Friends' stations", () => { done(); app.showHub("friends"); }),
    sep(),
    item("Skins", () => skinsPanel.classList.toggle("show"), { sub: true }),
    item("Next skin", () => nextSkin(app, 1), { hint: "Ctrl+]" }),
    item("Previous skin", () => nextSkin(app, -1), { hint: "Ctrl+[" }),
    sep(),
    item("Visualizer (Milkdrop)", () => { app.toggleWindow("milkdrop"); done(); }, { check: app.isWindowOpen("milkdrop"), hint: "" }),
    item("Equalizer", () => { app.toggleWindow("equalizer"); done(); }, { check: app.isWindowOpen("equalizer"), hint: "Alt+G" }),
    item("Playlist", () => { app.toggleWindow("playlist"); done(); }, { check: app.isWindowOpen("playlist"), hint: "Alt+E" }),
    item("Double size", () => {
      app.webamp.store.dispatch({ type: "TOGGLE_DOUBLESIZE_MODE" } as any);
      app.cfg.double_size = !app.cfg.double_size;
      app.save();
      done();
    }, { check: app.cfg.double_size, hint: "Ctrl+D" }),
    sep(),
    app.hyprland
      ? item("Show on every workspace", async () => {
          try { app.pinned = await api.togglePin(); toast(app.pinned ? "ArchAmp now follows you to every workspace" : "ArchAmp stays on this workspace"); }
          catch (e) { toast(String(e), "error"); }
          done();
        }, { check: app.pinned })
      : null,
    item(app.hubOpen() ? "Hide hub panel" : "Show hub panel", () => { done(); app.hubOpen() ? app.hideHub() : app.showHub(); }),
    sep(),
    item("Quit ArchAmp", () => api.quit()),
  );
  menu.querySelectorAll("button.mi").forEach((b) => {
    if (b.textContent?.includes("Skins")) b.addEventListener("mouseenter", () => { skinsPanel.classList.add("show"); fillSkins(); });
  });

  // ----- Skins panel -----
  const search = h("input.menu-search", { placeholder: "Search skins… (Enter searches the Museum)" });
  const list = h("div.skin-list");
  let filled = false;
  const row = (label: string, id: string, sub = "", thumb?: string | null) =>
    h(app.cfg.skin === id ? "button.skin-row.active" : "button.skin-row", {
      title: label,
      onclick: async (e: Event) => { e.stopPropagation(); await app.applySkin(id); renderList(); },
    },
    thumb ? h("img", { src: thumb, loading: "lazy" }) : h("span.swatch"),
    h("span.label", {}, label), sub ? h("span.hint", {}, sub) : null);
  const museumRow = (s: MuseumSkin) =>
    h("button.skin-row", {
      title: s.filename,
      onclick: async (e: Event) => {
        e.stopPropagation();
        const el = e.currentTarget as HTMLElement;
        el.classList.add("busy");
        try {
          const path = await api.museumDownload(s);
          await app.applySkin(path.split("/").pop()!);
          renderList();
        } catch (err) {
          toast(`Download failed: ${err}`, "error");
          el.classList.remove("busy");
        }
      },
    },
    s.screenshot_url ? h("img", { src: s.screenshot_url, loading: "lazy" }) : h("span.swatch"),
    h("span.label", {}, s.filename.replace(/\.(wsz|zip)$/i, "").replace(/_/g, " ")),
    h("span.hint", {}, "⤓"));

  const renderList = () => {
    const q = search.value.trim().toLowerCase();
    const match = (s: string) => !q || s.toLowerCase().includes(q);
    const kids: (Node | null)[] = [
      h("div.group", {}, "Built in"),
      match("Omarchy Match") ? row("Omarchy Match", "omarchy", app.theme?.name ?? "") : null,
      ...ORIGINAL_SKINS.filter((s) => match(s.name)).map((s) => row(s.name, s.id, "original")),
      match("Classic Winamp") ? row("Classic Winamp", "base", "2.91") : null,
      h("div.group", {}, `Your skins (${app.installed.length})`),
      ...app.installed.filter((s) => match(s.name)).map((s) => row(s.name, s.file)),
      h("div.group", {}, "Winamp Skin Museum"),
      ...(museumCache ?? []).filter((s) => !app.installed.some((i) => i.file.includes(s.md5.slice(0, 8)))).map(museumRow),
      museumCache === null ? h("div.dim", {}, "Loading the Museum…") : null,
      h("button.skin-row.more", { onclick: (e: Event) => { e.stopPropagation(); done(); app.showHub("skins"); } }, "Browse all 100,000+ skins…"),
    ];
    list.replaceChildren(...(kids.filter(Boolean) as Node[]));
  };
  search.oninput = renderList;
  search.onkeydown = async (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && search.value.trim()) {
      museumCache = null;
      renderList();
      try { museumCache = (await api.museumBrowse(search.value, 0)).skins; } catch { museumCache = []; }
      search.value = "";
      renderList();
    }
  };
  const fillSkins = async () => {
    if (filled) return;
    filled = true;
    renderList();
    search.focus();
    if (museumCache === null) {
      try { museumCache = (await api.museumBrowse("", 0)).skins; } catch { museumCache = []; }
      renderList();
    }
  };
  skinsPanel.append(search, list);

  const wrap = h("div.menu-wrap", { style: `left:${x}px;top:${y}px` }, menu, skinsPanel);
  layer.replaceChildren(h("div.menu-backdrop", { onmousedown: done, oncontextmenu: (e: Event) => { e.preventDefault(); done(); } }), wrap);
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { done(); document.removeEventListener("keydown", esc); }
  });
}

/** Global skin hotkeys: Ctrl+] next, Ctrl+[ previous. */
export function installSkinHotkeys(app: App) {
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || (e.target as HTMLElement).closest("input")) return;
    if (e.key === "]") { e.preventDefault(); nextSkin(app, 1); }
    if (e.key === "[") { e.preventDefault(); nextSkin(app, -1); }
  });
}
