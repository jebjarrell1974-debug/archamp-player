// Builds a Winamp skin (.wsz) on the fly by recolouring the classic base skin
// with the active Omarchy theme.
import JSZip from "jszip";
import { buildPalette, encodeBmp, pledit, recolorPixels, viscolor, type OmarchyTheme } from "./palette";

const BASE_SKIN = "/skins/base-2.91.wsz";
let baseZip: Promise<ArrayBuffer> | null = null;
let lastUrl: string | null = null;

async function decodeBmp(bytes: Uint8Array): Promise<ImageData> {
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/bmp" }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** Returns a blob: URL for a freshly generated skin matching `theme`. */
export async function buildOmarchySkin(theme: OmarchyTheme): Promise<string> {
  baseZip ??= fetch(BASE_SKIN).then((r) => r.arrayBuffer());
  const zip = await JSZip.loadAsync(await baseZip);
  const out = new JSZip();
  const palette = buildPalette(theme);
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const name = entry.name.split("/").pop()!;
    const upper = name.toUpperCase();
    if (upper === "VISCOLOR.TXT") {
      out.file(name, viscolor(theme));
    } else if (upper === "PLEDIT.TXT") {
      out.file(name, pledit(theme));
    } else if (upper.endsWith(".BMP")) {
      const img = await decodeBmp(await entry.async("uint8array"));
      recolorPixels(img.data, palette);
      out.file(name, encodeBmp(img.width, img.height, img.data));
    } else {
      out.file(name, await entry.async("uint8array"));
    }
  }
  const blob = await out.generateAsync({ type: "blob", compression: "STORE" });
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(blob);
  return lastUrl;
}
