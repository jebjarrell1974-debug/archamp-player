// Turns an Omarchy colour palette into a Winamp skin palette.
// Pure functions only, so they can be unit tested without a browser.

export type RGB = [number, number, number];
export interface OmarchyTheme {
  name: string;
  mode: string; // "dark" | "light"
  colors: Record<string, string>;
}

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "").slice(0, 6);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex([r, g, b]: RGB): string {
  return "#" + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const luminance = ([r, g, b]: RGB) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

export function saturation([r, g, b]: RGB): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/** Pick the first colour the theme defines from a list of names. */
export function pick(theme: OmarchyTheme, ...names: string[]): RGB {
  for (const n of names) if (theme.colors[n]) return hexToRgb(theme.colors[n]);
  return hexToRgb(theme.colors.foreground ?? "#cccccc");
}

export interface SkinPalette {
  stops: RGB[]; // neutral ramp, darkest to lightest
  accent: RGB;
  light: boolean;
}

export function buildPalette(theme: OmarchyTheme): SkinPalette {
  const names = [
    "darker_background", "dark_background", "background", "lighter_background", "selection",
    "muted", "dark_foreground", "foreground", "light_foreground", "bright_foreground",
  ];
  const stops = names.filter((n) => theme.colors[n]).map((n) => hexToRgb(theme.colors[n]));
  if (stops.length < 2) stops.push(hexToRgb("#000000"), hexToRgb("#ffffff"));
  stops.sort((a, b) => luminance(a) - luminance(b));
  return { stops, accent: pick(theme, "accent", "blue"), light: theme.mode === "light" };
}

/** Sample the neutral ramp at t in [0,1]. */
export function ramp(stops: RGB[], t: number): RGB {
  const x = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}

/**
 * Recolour one pixel of the classic base skin.
 * Greys follow the theme's background-to-foreground ramp (so bevels and shading survive);
 * coloured pixels (the green LCD digits, the orange/blue highlights) become the accent colour.
 */
export function recolorPixel(src: RGB, p: SkinPalette): RGB {
  let l = luminance(src);
  if (p.light) l = 0.45 + 0.55 * l; // keep the skin light on light themes
  const neutral = ramp(p.stops, l);
  const s = saturation(src);
  if (s < 0.25) return neutral;
  const accentShade = scale(p.accent, clamp(0.35 + 1.1 * Math.max(...src) / 255, 0, 1.25));
  return mix(neutral, accentShade, clamp((s - 0.25) / 0.5, 0, 1));
}

export function recolorPixels(data: Uint8ClampedArray, p: SkinPalette): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    // Pure magenta is the classic "transparent" key colour; leave it alone.
    if (r === 255 && g === 0 && b === 255) continue;
    const [nr, ng, nb] = recolorPixel([r, g, b], p);
    data[i] = clamp(Math.round(nr), 0, 255);
    data[i + 1] = clamp(Math.round(ng), 0, 255);
    data[i + 2] = clamp(Math.round(nb), 0, 255);
  }
}

/** VISCOLOR.TXT: 24 colours for the spectrum analyser and oscilloscope. */
export function viscolor(theme: OmarchyTheme): string {
  const bg = pick(theme, "darker_background", "dark_background", "background");
  const dots = pick(theme, "muted", "selection", "lighter_background");
  const top = pick(theme, "red", "bright_red");
  const mid = pick(theme, "yellow", "orange");
  const low = pick(theme, "accent", "blue");
  const lines: RGB[] = [bg, dots];
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    lines.push(t < 0.5 ? mix(top, mid, t * 2) : mix(mid, low, (t - 0.5) * 2));
  }
  const fg = pick(theme, "foreground");
  const bright = pick(theme, "bright_foreground", "foreground");
  for (let i = 0; i < 5; i++) lines.push(mix(bright, fg, i / 4));
  lines.push(bright); // peak dots
  return lines.map((c) => c.map((v) => Math.round(clamp(v, 0, 255))).join(",")).join("\r\n") + "\r\n";
}

/** PLEDIT.TXT: playlist window text colours. */
export function pledit(theme: OmarchyTheme): string {
  return [
    "[Text]",
    `Normal=${rgbToHex(pick(theme, "foreground")).toUpperCase()}`,
    `Current=${rgbToHex(pick(theme, "accent", "bright_foreground")).toUpperCase()}`,
    `NormalBG=${rgbToHex(pick(theme, "darker_background", "dark_background", "background")).toUpperCase()}`,
    `SelectedBG=${rgbToHex(pick(theme, "selection", "lighter_background", "muted")).toUpperCase()}`,
    "Font=Arial",
    "",
  ].join("\r\n");
}

/** CSS custom properties for the ArchAmp hub panel. */
export function cssVars(theme: OmarchyTheme): Record<string, string> {
  const c = (...n: string[]) => rgbToHex(pick(theme, ...n));
  return {
    "--bg": c("background"),
    "--bg-deep": c("darker_background", "dark_background", "background"),
    "--bg-raised": c("lighter_background", "selection", "background"),
    "--fg": c("foreground"),
    "--fg-dim": c("dark_foreground", "muted", "foreground"),
    "--fg-bright": c("bright_foreground", "foreground"),
    "--accent": c("accent", "blue"),
    "--danger": c("red"),
    "--ok": c("green"),
    "--sel": c("selection", "lighter_background"),
  };
}

/** Encode RGBA pixels as a 24-bit bottom-up Windows BMP (what Winamp skins use). */
export function encodeBmp(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + rowSize * height;
  const buf = new Uint8Array(size);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x42; buf[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, rowSize * height, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);
  for (let y = 0; y < height; y++) {
    const row = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4, d = row + x * 3;
      buf[d] = rgba[s + 2]; buf[d + 1] = rgba[s + 1]; buf[d + 2] = rgba[s];
    }
  }
  return buf;
}
