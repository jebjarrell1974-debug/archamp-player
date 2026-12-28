import { describe, expect, it } from "vitest";
import { buildPalette, encodeBmp, luminance, pledit, recolorPixel, viscolor, hexToRgb, type OmarchyTheme } from "./palette";

const tokyo: OmarchyTheme = {
  name: "tokyo-night",
  mode: "dark",
  colors: {
    accent: "#7aa2f7", background: "#1a1b26", darker_background: "#0e0e14", lighter_background: "#24283b",
    foreground: "#a9b1d6", bright_foreground: "#c0caf5", muted: "#414868", selection: "#292e42",
    red: "#f7768e", yellow: "#e0af68", green: "#9ece6a",
  },
};
const white: OmarchyTheme = { name: "white", mode: "light", colors: { accent: "#6e6e6e", background: "#ffffff", foreground: "#000000" } };

describe("palette", () => {
  it("maps greys onto the theme ramp, keeping dark darker than light", () => {
    const p = buildPalette(tokyo);
    const dark = recolorPixel([20, 20, 20], p), light = recolorPixel([220, 220, 220], p);
    expect(luminance(dark)).toBeLessThan(luminance(light));
    expect(luminance(recolorPixel([0, 0, 0], p))).toBeCloseTo(luminance(hexToRgb("#0e0e14")), 2);
  });

  it("turns the classic green LCD into the accent colour", () => {
    const out = recolorPixel([0, 255, 0], buildPalette(tokyo));
    // blue-dominant like #7aa2f7, not green
    expect(out[2]).toBeGreaterThan(out[1]);
  });

  it("keeps skins light on light themes", () => {
    const out = recolorPixel([40, 40, 40], buildPalette(white));
    expect(luminance(out)).toBeGreaterThan(0.4);
  });

  it("writes a 24-line viscolor and a pledit file", () => {
    expect(viscolor(tokyo).trim().split("\r\n")).toHaveLength(24);
    expect(pledit(tokyo)).toContain("Current=#7AA2F7");
  });

  it("encodes a valid BMP header with padded rows", () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]); // 3x1
    const bmp = encodeBmp(3, 1, px);
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe("BM");
    expect(bmp.length).toBe(54 + 12); // 9 bytes padded to 12
    expect([bmp[54], bmp[55], bmp[56]]).toEqual([0, 0, 255]); // BGR of red
  });
});
