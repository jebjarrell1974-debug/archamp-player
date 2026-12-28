// The ArchAmp hub: the panel beside the Winamp windows with your library,
// radio, friends' stations and skins.
import { open } from "@tauri-apps/plugin-dialog";
import { api, fileUrl, type MediaItem, type MuseumSkin, type Station } from "./api";
import { fill as setKids, h, toast } from "./dom";
import { SOURCES } from "./sources";
import type { App } from "./main";
import { ORIGINAL_SKINS } from "./skins";

export type HubTab = "library" | "radio" | "friends" | "skins" | "more";
type Tab = HubTab;
const TABS: [Tab, string][] = [
  ["library", "Library"],
  ["radio", "Radio"],
  ["friends", "Friends"],
  ["skins", "Skins"],
  ["more", "Sources"],
];
const MAX_ROWS = 400;

export function renderHub(root: HTMLElement, app: App): (t: HubTab) => void {
  let tab: Tab = "library";
  let library: MediaItem[] | null = null;
  let libFilter = "";
  let libKind: "all" | "audio" | "video" = "all";

  const body = h("div.hub-body");
  const tabs = h("nav.tabs");
  const now = h("div.nowplaying", {}, "Nothing playing");
  root.replaceChildren(
    h("div.hub-head", {},
      h("div.brand-row", {}, h("div.brand", {}, "ARCH", h("span", {}, "AMP")),
        h("button.x.hub-close", { title: "Hide the hub (just the player)", onclick: () => app.hideHub() }, "×")),
      now),
    tabs, body);

  app.onChange.push(() => {
    now.textContent = app.nowPlayingText || "Nothing playing";
    if (tab === "skins") draw();
  });

  function drawTabs() {
    tabs.replaceChildren(
      ...TABS.map(([id, label]) =>
        h("button" as const, { className: id === tab ? "active" : "", onclick: () => { tab = id; draw(); } }, label),
      ),
    );
  }

  function draw() {
    drawTabs();
    body.replaceChildren(
      tab === "library" ? libraryView() :
      tab === "radio" ? stationsView("radio") :
      tab === "friends" ? stationsView("friends") :
      tab === "skins" ? skinsView() : sourcesView(),
    );
  }

  // ---------- Library ----------
  async function rescan() {
    library = null;
    draw();
    library = await api.scanLibrary(app.cfg.library_dirs);
    draw();
  }

  function libraryView() {
    const wrap = h("section");
    const dirs = h("div.chips", {},
      ...app.cfg.library_dirs.map((d) =>
        h("span.chip", {}, d, h("button.x", { title: "Remove folder", onclick: async () => {
          app.cfg.library_dirs = app.cfg.library_dirs.filter((x) => x !== d);
          await app.save();
          rescan();
        } }, "×")),
      ),
      h("button.small", { onclick: async () => {
        const dir = await open({ directory: true, multiple: false, title: "Add a music or video folder" });
        if (typeof dir === "string" && !app.cfg.library_dirs.includes(dir)) {
          app.cfg.library_dirs.push(dir);
          await app.save();
          rescan();
        }
      } }, "+ Add folder"),
      h("button.small.ghost", { onclick: rescan }, "Rescan"),
    );
    wrap.append(dirs);
    if (!library) {
      wrap.append(h("p.dim", {}, "Scanning your folders…"));
      return wrap;
    }
    const search = h("input.search", { placeholder: `Search ${library.length.toLocaleString()} files…`, value: libFilter });
    const kindSel = h("select", {}, ...(["all", "audio", "video"] as const).map((k) => h("option", { value: k, selected: k === libKind }, k === "all" ? "Everything" : k === "audio" ? "Music" : "Video")));
    const list = h("div.list");
    const playAll = h("button.small", {}, "▶ Play these");
    const enqueue = h("button.small.ghost", {}, "+ Queue");
    const fill = () => {
      const q = libFilter.toLowerCase();
      const items = library!.filter((i) => (libKind === "all" || i.kind === libKind) && (!q || i.path.toLowerCase().includes(q)));
      const audio = items.filter((i) => i.kind === "audio");
      playAll.onclick = () => audio.length ? app.playFiles(audio) : toast("No music in this view");
      enqueue.onclick = () => {
        app.webamp.appendTracks(audio.slice(0, 2000).map((i) => ({ url: fileUrl(i.path), defaultName: i.name })));
        toast(`Queued ${Math.min(audio.length, 2000)} tracks`);
      };
      setKids(list,
        ...items.slice(0, MAX_ROWS).map((i) =>
          h("div.row", {
            title: i.path,
            ondblclick: () => playItem(i, audio),
          },
          h("span.icon", {}, i.kind === "video" ? "🎬" : "♪"),
          h("span.name", {}, i.name),
          h("span.meta", {}, i.folder),
          h("button.play", { title: "Play", onclick: () => playItem(i, audio) }, "▶")),
        ),
        items.length > MAX_ROWS ? h("p.dim", {}, `Showing ${MAX_ROWS} of ${items.length.toLocaleString()}. Search to narrow down.`) : null,
        items.length === 0 ? h("p.dim", {}, library!.length ? "Nothing matches." : "No music or video found. Add a folder above.") : null,
      );
    };
    search.oninput = () => { libFilter = search.value; fill(); };
    kindSel.onchange = () => { libKind = kindSel.value as typeof libKind; fill(); };
    fill();
    wrap.append(h("div.toolbar", {}, search, kindSel, playAll, enqueue), list);
    return wrap;
  }

  function playItem(item: MediaItem, audioContext: MediaItem[]) {
    if (item.kind === "video") {
      app.webamp.pause();
      api.playVideo(item.path, item.name).catch((e) => toast(String(e), "error"));
      app.nowPlayingText = `🎬 ${item.name}`;
      app.onChange.forEach((f) => f());
      return;
    }
    const start = audioContext.indexOf(item);
    app.playFiles(start >= 0 ? audioContext.slice(start, start + 2000) : [item]);
  }

  // ---------- Radio & Friends ----------
  function stationsView(kind: "radio" | "friends") {
    const list = kind === "radio" ? app.cfg.radio : app.cfg.friends;
    const wrap = h("section");
    if (kind === "friends") {
      wrap.append(h("p.dim", {}, "Add the stream links your friends host (Icecast, Shoutcast, AzuraCast, or any MP3/AAC/Ogg stream URL). Share your list with them using the buttons below."));
    }
    const rows = h("div.list");
    const redraw = () => setKids(rows,
      ...list.map((st, idx) =>
        h("div.row", { ondblclick: () => app.playStation(st) },
          h("span.icon", {}, kind === "friends" ? "☺" : "📻"),
          h("span.name", {}, st.name),
          h("span.meta", {}, [st.owner, st.genre].filter(Boolean).join(" · ")),
          h("button.play", { title: "Play", onclick: () => app.playStation(st) }, "▶"),
          h("button.x", { title: "Remove", onclick: async () => { list.splice(idx, 1); await app.save(); redraw(); } }, "×"),
        ),
      ),
      list.length ? null : h("p.dim", {}, kind === "friends" ? "No friends' stations yet." : "No stations yet. Search below."),
    );
    redraw();

    const name = h("input", { placeholder: kind === "friends" ? "Station name (e.g. Dave's Basement FM)" : "Station name" });
    const owner = h("input", { placeholder: "Friend's name" });
    const url = h("input", { placeholder: "Stream URL, e.g. http://dave.example.com:8000/live" });
    const add = h("button.small", { onclick: async () => {
      const u = url.value.trim();
      if (!/^https?:\/\//.test(u)) return toast("The stream URL must start with http:// or https://", "error");
      const st: Station = { name: name.value.trim() || u, url: u, genre: "", owner: kind === "friends" ? owner.value.trim() : "" };
      list.push(st);
      await app.save();
      name.value = url.value = owner.value = "";
      redraw();
      app.playStation(st);
    } }, "Add and play");
    wrap.append(rows, h("h3", {}, kind === "friends" ? "Add a friend's station" : "Add a stream by URL"),
      h("div.form", {}, name, kind === "friends" ? owner : null, url, add));

    if (kind === "friends") {
      wrap.append(h("div.toolbar", {},
        h("button.small.ghost", { onclick: async () => {
          await navigator.clipboard.writeText(JSON.stringify({ archamp_friends: list }));
          toast("Your friends list is copied. Paste it to a friend.");
        } }, "Copy share code"),
        h("button.small.ghost", { onclick: async () => {
          try {
            const data = JSON.parse(await navigator.clipboard.readText());
            const incoming: Station[] = (data.archamp_friends ?? []).filter((s: Station) => /^https?:\/\//.test(s?.url ?? ""));
            let added = 0;
            for (const s of incoming) if (!list.some((x) => x.url === s.url)) { list.push({ name: String(s.name), url: s.url, genre: String(s.genre ?? ""), owner: String(s.owner ?? "") }); added++; }
            await app.save();
            redraw();
            toast(`Added ${added} station${added === 1 ? "" : "s"}`);
          } catch {
            toast("The clipboard doesn't hold an ArchAmp share code", "error");
          }
        } }, "Paste share code"),
      ));
    } else {
      const q = h("input.search", { placeholder: "Search 50,000+ stations: jazz, BBC, lofi, KEXP…" });
      const results = h("div.list");
      const go = async () => {
        results.replaceChildren(h("p.dim", {}, "Searching…"));
        try {
          const found = await api.radioSearch(q.value);
          setKids(results, ...found.map((f) =>
            h("div.row", { ondblclick: () => app.playStation({ name: f.name, url: f.url, genre: f.genre, owner: "" }) },
              h("span.icon", {}, "📡"),
              h("span.name", {}, f.name),
              h("span.meta", {}, [f.country, f.codec, f.bitrate ? `${f.bitrate}k` : "", f.genre].filter(Boolean).join(" · ")),
              h("button.play", { title: "Listen", onclick: () => app.playStation({ name: f.name, url: f.url, genre: f.genre, owner: "" }) }, "▶"),
              h("button.small.ghost", { onclick: async () => {
                if (!list.some((s) => s.url === f.url)) list.push({ name: f.name, url: f.url, genre: f.genre, owner: "" });
                await app.save();
                redraw();
                toast(`Saved ${f.name}`);
              } }, "Save"),
            )),
            found.length ? null : h("p.dim", {}, "No stations found."),
          );
        } catch (e) {
          results.replaceChildren(h("p.error", {}, `Station search failed: ${e}`));
        }
      };
      q.onkeydown = (e) => { if (e.key === "Enter") go(); };
      wrap.append(h("h3", {}, "Find stations"), h("div.toolbar", {}, q, h("button.small", { onclick: go }, "Search")), results);
    }
    return wrap;
  }

  // ---------- Skins ----------
  let museumQuery = "";
  let museumSkins: MuseumSkin[] = [];
  let museumTotal: number | null = null;
  let museumLoading = false;

  async function loadMuseum(reset: boolean) {
    if (museumLoading) return;
    museumLoading = true;
    if (reset) museumSkins = [];
    try {
      const page = await api.museumBrowse(museumQuery, museumSkins.length);
      museumSkins = museumSkins.concat(page.skins);
      museumTotal = page.total ?? museumTotal;
    } catch (e) {
      toast(`Skin Museum unreachable: ${e}`, "error");
    }
    museumLoading = false;
    if (tab === "skins") draw();
  }

  function skinCard(label: string, id: string, sub: string, extra?: HTMLElement) {
    return h(app.cfg.skin === id ? "div.skin-card.active" : "div.skin-card", { onclick: () => app.applySkin(id).then(draw) },
      h("div.skin-name", {}, label), h("div.dim", {}, sub), extra ?? null);
  }

  function skinsView() {
    const wrap = h("section");
    const t = app.theme;
    const swatches = t ? h("div.swatches", {}, ...["background", "foreground", "accent", "red", "yellow", "green", "blue", "magenta"]
      .filter((k) => t.colors[k]).map((k) => h("span", { title: k, style: `background:${t.colors[k]}` }))) : undefined;
    wrap.append(
      h("h3", {}, "Built in"),
      h("div.skin-grid.builtin", {},
        skinCard("Omarchy Match", "omarchy", t ? `Follows your theme: ${t.name}` : "Omarchy not detected, using classic colours", swatches),
        ...ORIGINAL_SKINS.map((s) => skinCard(s.name, s.id, s.note)),
        skinCard("Classic Winamp", "base", "The original base skin, v2.91"),
      ),
    );
    const installedGrid = h("div.skin-grid");
    api.installedSkins().then((list) => {
      setKids(installedGrid, ...list.map((s) =>
        skinCard(s.name, s.file, "Installed", h("button.x", { title: "Delete skin", onclick: async (e: Event) => {
          e.stopPropagation();
          await api.deleteSkin(s.file);
          if (app.cfg.skin === s.file) await app.applySkin("omarchy");
          draw();
        } }, "×"))),
        list.length ? null : h("p.dim", {}, "None yet. Pick some from the Skin Museum below."));
    });
    wrap.append(h("h3", {}, "Your skins"), installedGrid,
      h("button.small.ghost", { onclick: async () => {
        const f = await open({ multiple: false, filters: [{ name: "Winamp skin", extensions: ["wsz", "zip"] }] });
        if (typeof f === "string") {
          try {
            const p = await api.importSkin(f);
            await app.applySkin(p.split("/").pop()!);
            draw();
          } catch (e) { toast(String(e), "error"); }
        }
      } }, "Import a .wsz file…"));

    const q = h("input.search", { placeholder: "Search the Winamp Skin Museum (100,000+ skins)…", value: museumQuery });
    q.onkeydown = (e) => { if (e.key === "Enter") { museumQuery = q.value; loadMuseum(true); } };
    const grid = h("div.museum");
    for (const s of museumSkins) {
      grid.append(h("button.museum-item", {
        title: s.filename,
        onclick: async (e: Event) => {
          const el = e.currentTarget as HTMLElement;
          el.classList.add("busy");
          try {
            const path = await api.museumDownload(s);
            await app.applySkin(path.split("/").pop()!);
            toast(`Installed ${s.filename}`);
            draw();
          } catch (err) {
            toast(`Download failed: ${err}`, "error");
            el.classList.remove("busy");
          }
        },
      }, s.screenshot_url ? h("img", { src: s.screenshot_url, loading: "lazy", alt: s.filename }) : null, h("span", {}, s.filename.replace(/\.wsz$/i, ""))));
    }
    wrap.append(
      h("h3", {}, "Winamp Skin Museum", museumTotal ? h("span.dim", {}, ` · ${museumTotal.toLocaleString()} skins`) : null),
      h("div.toolbar", {}, q, h("button.small", { onclick: () => { museumQuery = q.value; loadMuseum(true); } }, "Search")),
      grid,
      museumLoading ? h("p.dim", {}, "Loading skins…") :
        h("button.small.ghost.wide", { onclick: () => loadMuseum(false) }, museumSkins.length ? "Load more" : "Browse the museum"),
    );
    return wrap;
  }

  // ---------- Sources ----------
  function sourcesView() {
    return h("section", {},
      h("p.dim", {}, "ArchAmp is built so each music service plugs in as a source."),
      ...SOURCES.map((s) => h(s.ready ? "div.source.ready" : "div.source", {},
        h("div.skin-name", {}, s.name, h("span.badge", {}, s.ready ? "Ready" : "Coming")),
        h("div.dim", {}, s.note))),
    );
  }

  draw();
  rescan();
  return (t: HubTab) => { tab = t; draw(); };
}

