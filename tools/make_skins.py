#!/usr/bin/env python3
"""Build ArchAmp's original skins (Kyber Cypher Omarchy, PANDA DJs) from the
classic base-2.91 skin: recolour every bitmap to the brand palette, then paint
custom title bars, main window, logo and visualiser colours.

usage: python3 tools/make_skins.py [outdir]   (default: public/skins)
"""
import io, math, os, sys, zipfile
from PIL import Image, ImageDraw, ImageFile

sys.path.insert(0, os.path.dirname(__file__))
from pixfont import F3, F5, draw_text, text_width
from skin_art import kyber_hero, panda_hero

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "public", "skins", "base-2.91.wsz")

def hexc(h):
    h = h.lstrip("#"); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def mix(a, b, t):
    t = max(0.0, min(1.0, t)); return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))

def ramp(stops, t):
    t = max(0.0, min(1.0, t)); n = len(stops) - 1
    i = min(int(t * n), n - 1); return mix(stops[i], stops[i + 1], t * n - i)

# ---------------------------------------------------------------- themes
KYBER = dict(
    id="kyber-cypher-omarchy-v1", name="Kyber Cypher Omarchy v1",
    title="KYBER CYPHER", short="KYBER", eq="OMARCHY EQ", pl="KC PLAYLIST",
    tag="OMARCHY", ver="V1",
    neutral=[hexc("050309"), hexc("120c20"), hexc("2a1d47"), hexc("6b4fa0"), hexc("e9e3f5")],
    accent=[hexc("0b0614"), hexc("7a35d6"), hexc("b77ef0"), hexc("f3eaff")],
    lcd=[hexc("03060a"), hexc("1f8f55"), hexc("4fe08a"), hexc("d8ffe8")],
    void=hexc("0b0814"), panel=hexc("05040a"), edge=hexc("5b2d94"), hi=hexc("a24bf0"),
    txt=hexc("ece6ff"), txtdim=hexc("6f5f92"), shadow=hexc("3a1670"), glow=hexc("a24bf0"),
    green=hexc("4fe08a"), pink=hexc("e03fd0"),
    vis=[hexc("4fe08a"), hexc("3ccfe6"), hexc("a24bf0"), hexc("e03fd0")],
    pledit=dict(Normal="#4FE08A", Current="#F3EAFF", NormalBG="#05040A", SelectedBG="#3A1670", Font="JetBrains Mono"),
)
PANDA = dict(
    id="panda-djs-v1", name="PANDA DJs v1",
    title="PANDA DJs", short="PANDA", eq="PANDA EQ", pl="PANDA PLAYLIST",
    tag="PANDA DJS", ver="V1",
    neutral=[hexc("030303"), hexc("101012"), hexc("2a2a30"), hexc("8a8a94"), hexc("ffffff")],
    accent=[hexc("12030a"), hexc("d4106e"), hexc("ff3d9e"), hexc("ffe0f0")],
    lcd=[hexc("0a0206"), hexc("b0105c"), hexc("ff3d9e"), hexc("ffe6f3")],
    void=hexc("09090b"), panel=hexc("020203"), edge=hexc("8a1050"), hi=hexc("ff3d9e"),
    txt=hexc("ffffff"), txtdim=hexc("77707a"), shadow=hexc("a0105a"), glow=hexc("ff3d9e"),
    green=hexc("29e6ff"), pink=hexc("ff3d9e"),
    vis=[hexc("ffffff"), hexc("ff8cc6"), hexc("ff3d9e"), hexc("8a1fff")],
    pledit=dict(Normal="#FF3D9E", Current="#FFFFFF", NormalBG="#020203", SelectedBG="#5A0F38", Font="Arial"),
)

# ---------------------------------------------------------------- recolour
def recolor(img, th):
    img = img.convert("RGB"); px = img.load(); W, H = img.size
    cache = {}
    for y in range(H):
        for x in range(W):
            c = px[x, y]
            if c in cache: px[x, y] = cache[c]; continue
            r, g, b = c
            if (r, g, b) == (0, 198, 255):  # unused filler in some sprites
                cache[c] = c; continue
            mx, mn = max(c), min(c)
            L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            s = 0 if mx == 0 else (mx - mn) / mx
            out = ramp(th["neutral"], L)
            if s > 0.25 and mx > 40:
                stops = th["lcd"] if (g > r * 1.2 and g > b * 1.2) else th["accent"]
                lv = max(L, mx / 255 * 0.85)
                out = mix(out, ramp(stops, lv), min(1, (s - 0.25) / 0.35))
            cache[c] = out; px[x, y] = out
    return img

# ---------------------------------------------------------------- painters
def fill(img, box, col):
    ImageDraw.Draw(img).rectangle(box, fill=col)

def inset_box(img, box, th):
    d = ImageDraw.Draw(img); x0, y0, x1, y1 = box
    d.rectangle(box, fill=th["panel"])
    d.rectangle(box, outline=mix(th["edge"], th["void"], 0.25))
    d.line([(x0, y1), (x1, y1)], fill=mix(th["hi"], th["void"], 0.45))
    d.line([(x1, y0), (x1, y1)], fill=mix(th["hi"], th["void"], 0.45))

def glow_layer(size, pts):
    """pts: (x, y, radius, colour, strength) radial glows; drawn at quarter size."""
    W, H = size; w, h = max(1, W // 4), max(1, H // 4)
    lay = Image.new("RGB", (w, h)); px = lay.load()
    for y in range(h):
        for x in range(w):
            acc = [0, 0, 0]
            for gx, gy, rad, col, k in pts:
                d = math.hypot(x * 4 - gx, y * 4 - gy) / rad
                a = max(0, 1 - d) ** 2 * k
                for i in range(3): acc[i] += col[i] * a
            px[x, y] = tuple(min(255, int(v)) for v in acc)
    return lay.resize(size, Image.BILINEAR)

def add(img, lay):
    from PIL import ImageChops
    return ImageChops.add(img, lay)

def paint_main(th, base_main):
    W, H = 275, 116
    img = Image.new("RGB", (W, H), th["void"]); px = img.load()
    kyber = th is KYBER
    for y in range(H):
        row = mix(th["void"], mix(th["void"], th["edge"], 0.35), y / H)
        for x in range(W):
            c = row
            if kyber and (x % 6 == 0 or y % 6 == 0):
                c = mix(c, th["edge"], 0.22)
            if not kyber and (x + y) % 4 == 0 and (x // 2 + y // 2) % 3 == 0:
                c = mix(c, (255, 255, 255), 0.06)  # sequin speckle
            px[x, y] = c
    if kyber:
        img = add(img, glow_layer((W, H), [(250, 110, 120, th["glow"], 0.35), (10, 20, 90, th["green"], 0.10)]))
    else:
        img = add(img, glow_layer((W, H), [(0, 116, 140, th["pink"], 0.40), (275, 10, 110, th["green"], 0.18)]))
    d = ImageDraw.Draw(img)
    # frame
    d.rectangle((0, 0, W - 1, H - 1), outline=mix(th["edge"], th["void"], 0.3))
    d.rectangle((2, 15, W - 3, H - 3), outline=mix(th["hi"], th["void"], 0.55))
    d.line([(3, H - 3), (W - 4, H - 3)], fill=th["hi"])  # neon floor line
    # functional boxes
    inset_box(img, (10, 21, 104, 65), th)
    for y in range(23, 64, 2):
        for x in range(12, 103, 2):
            px = img.load(); px[x, y] = mix(th["panel"], th["edge"], 0.28)
    inset_box(img, (107, 22, 267, 37), th)
    inset_box(img, (107, 40, 129, 52), th)
    inset_box(img, (152, 40, 168, 52), th)
    draw_text(img, 132, 44, "KBPS", th["txt"], F3)
    draw_text(img, 171, 44, "KHZ", th["txt"], F3)
    inset_box(img, (15, 71, 265, 82), th)
    # corner ticks
    for (x, y) in ((10, 21), (104, 21), (10, 65), (104, 65)):
        d.point((x, y), fill=th["green"])
    # brand corner: the hero graphic in the free space right of repeat
    img = img.convert("RGBA"); img.alpha_composite(badge(th), (239, 81) if kyber else (238, 81)); img = img.convert("RGB")
    return img

def badge(th, w=34, h=32):
    """The hero artwork, drawn big and scaled into the bottom-right corner."""
    if th is KYBER:
        art = kyber_hero(100, 116, th, cx=50, top=8, rimw=3).crop((6, 2, 94, 85))
    else:
        art = panda_hero(100, 116, th, cx=50, cy=58).crop((0, 6, 100, 100))
    return art.resize((w, h), Image.LANCZOS)

def kc_logo(img, ox, oy, th):
    """18x18 hex badge with KC."""
    d = ImageDraw.Draw(img)
    pts = [(ox + 9 + 8.5 * math.cos(math.radians(a)), oy + 9 + 8.5 * math.sin(math.radians(a))) for a in range(-90, 270, 60)]
    d.polygon(pts, fill=th["panel"], outline=th["hi"])
    draw_text(img, ox + 3, oy + 7, "K", th["green"], F3)
    draw_text(img, ox + 9, oy + 7, "C", th["txt"], F3)
    d.point((ox + 9, oy + 1), fill=th["green"])

PANDA_ART = [
    "..##..........##..",
    ".####........####.",
    ".####.WWWWWW.####.",
    "..##WWWWWWWWWW##..",
    "...WWWWWWWWWWWW...",
    "..WWWWWWWWWWWWWW..",
    "..WW###WWWW###WW..",
    ".WW####WWWW####WW.",
    ".WW#P##WWWW#P##WW.",
    ".WW###WWWWWW###WW.",
    ".WWWWWWW##WWWWWWW.",
    ".WWWWWWW##WWWWWWW.",
    "..WWWWWWWWWWWWWW..",
    "..WWWWW#WW#WWWWW..",
    "...WWWWW##WWWWW...",
    "....WWWWWWWWWW....",
    ".....PPPPPPPP.....",
    "....PP......PP....",
]

def panda_logo(img, ox, oy, th):
    px = img.load()
    for y, row in enumerate(PANDA_ART):
        for x, v in enumerate(row):
            c = {"#": (8, 8, 10), "W": (250, 250, 252), "P": th["pink"]}.get(v)
            if c: px[ox + x, oy + y] = c

def title_bar(th, w, text, active, h=14, flank=True):
    img = Image.new("RGB", (w, h), th["void"]); d = ImageDraw.Draw(img)
    kyber = th is KYBER
    for y in range(h):
        d.line([(0, y), (w, y)], fill=mix(mix(th["void"], th["edge"], 0.45), th["void"], y / h))
    d.line([(0, 0), (w, 0)], fill=th["hi"] if active else mix(th["edge"], th["void"], 0.3))
    d.line([(0, h - 1), (w, h - 1)], fill=mix(th["void"], (0, 0, 0), 0.5))
    tw = text_width(text, F5, bold=True)
    tx = (w - tw) // 2; ty = 3
    if flank:
        L0, L1 = 22, tx - 6; R0, R1 = tx + tw + 6, w - 36
        if kyber:
            a = th["hi"] if active else th["txtdim"]; b = th["green"] if active else mix(th["txtdim"], th["void"], 0.4)
            for x0, x1 in ((L0, L1), (R0, R1)):
                d.line([(x0, 5), (x1, 5)], fill=a); d.line([(x0, 8), (x1, 8)], fill=a)
                for x in range(x0, x1, 4): d.point((x, 6), fill=b) if (x // 4) % 3 else None
        else:
            heights = [2, 4, 6, 3, 7, 5, 8, 4, 6, 2, 5, 7, 3, 6, 4, 8, 5, 3, 7, 4, 6, 2, 5, 3]
            for x0, x1, rev in ((L0, L1, False), (R0, R1, True)):
                i = 0
                for x in range(x0, x1 - 1, 3):
                    hh = heights[i % len(heights)]; i += 1
                    col = th["pink"] if active else th["txtdim"]
                    top = mix(col, (255, 255, 255), 0.6) if active else col
                    d.line([(x, 11 - hh), (x, 10)], fill=col); d.line([(x + 1, 11 - hh), (x + 1, 10)], fill=col)
                    d.point((x, 11 - hh), fill=top); d.point((x + 1, 11 - hh), fill=top)
    draw_text(img, tx, ty, text, th["txt"] if active else th["txtdim"], F5, bold=True,
              shadow=th["shadow"] if active else None)
    return img

def clear_and_write(img, box, sample_x, text, col, shadow=None, font=F5, bold=True):
    """Replace a strip's text by repainting each row with the colour at sample_x."""
    px = img.load(); x0, y0, x1, y1 = box
    for y in range(y0, y1 + 1):
        c = px[sample_x, y]
        for x in range(x0, x1 + 1): px[x, y] = c
    tw = text_width(text, font, bold=bold); fh = len(next(iter(font.values())))
    draw_text(img, (x0 + x1 - tw) // 2, (y0 + y1 - fh) // 2 + 1, text, col, font, bold=bold, shadow=shadow)

def viscolor(th):
    lines = ["%d,%d,%d, // background" % th["panel"], "%d,%d,%d, // dots" % mix(th["panel"], th["edge"], 0.5)]
    for i in range(16):  # 2 = top of spectrum ... 17 = bottom
        lines.append("%d,%d,%d," % ramp(list(reversed(th["vis"])), 1 - i / 15))
    for i in range(5):
        lines.append("%d,%d,%d, // osc" % mix(th["vis"][0], th["vis"][2], i / 4))
    lines.append("%d,%d,%d, // peaks" % th["txt"])
    return "\r\n".join(lines) + "\r\n"

def pledit_txt(th):
    p = th["pledit"]
    return "[Text]\r\n" + "".join("%s=%s\r\n" % (k, v) for k, v in p.items())

def magick_decode(data):
    """Lenient RLE8 BMP decoder (Winamp skins often ship slightly short RLE data)."""
    import struct
    off = struct.unpack("<I", data[10:14])[0]; hs = struct.unpack("<I", data[14:18])[0]
    w, h, _, bpp, comp = struct.unpack("<iiHHI", data[18:34])
    pal = [(data[i + 2], data[i + 1], data[i]) for i in range(14 + hs, off, 4)]
    if bpp != 8 or comp != 1:
        raise ValueError("unsupported bmp")
    img = Image.new("RGB", (w, abs(h)), pal[0]); px = img.load()
    x = y = 0; i = off; n = len(data)
    def put(v):
        if x < w and y < abs(h) and v < len(pal):
            px[x, abs(h) - 1 - y if h > 0 else y] = pal[v]
    while i + 1 < n:
        cnt, val = data[i], data[i + 1]; i += 2
        if cnt:
            for _ in range(cnt): put(val); x += 1
        elif val == 0: x = 0; y += 1
        elif val == 1: break
        elif val == 2: x += data[i]; y += data[i + 1]; i += 2
        else:
            for k in range(val):
                if i + k < n: put(data[i + k])
                x += 1
            i += val + (val & 1)
    return img

def bmp_bytes(img):
    b = io.BytesIO(); img.convert("RGB").save(b, "BMP"); return b.getvalue()

def build(th, outdir):
    zin = zipfile.ZipFile(BASE)
    files = {}
    for n in zin.namelist():
        data = zin.read(n); key = os.path.basename(n).upper()
        if not key: continue
        if key.endswith(".BMP"):
            try:
                files[key] = recolor(Image.open(io.BytesIO(data)), th)
            except (ValueError, OSError):  # RLE8 bitmaps Pillow can't read: decode with ImageMagick
                files[key] = recolor(magick_decode(data), th)
        else:
            files[key] = data
    # main window
    files["MAIN.BMP"] = paint_main(th, files["MAIN.BMP"])
    # main title bars (active y0, inactive y15) live at x27 in TITLEBAR.BMP
    # Webamp draws the title bar buttons' normal state from the bar itself, so the
    # recoloured classic buttons are copied back onto the new bars.
    tb = files["TITLEBAR.BMP"]
    for y0, active in ((0, True), (15, False)):
        bar = title_bar(th, 275, th["title"], active)
        for bx in (6, 244, 254, 264):
            bar.paste(tb.crop((27 + bx, y0 + 3, 27 + bx + 9, y0 + 12)), (bx, 3))
        tb.paste(bar, (27, y0))
    for y0, active in ((29, True), (42, False)):  # shade-mode bars: swap the WINAMP word
        clear_and_write(tb, (27 + 17, y0 + 2, 27 + 62, y0 + 11), 27 + 16, th["short"],
                        th["txt"] if active else th["txtdim"], font=F3, bold=False)
    # equaliser title bars
    eq = files["EQMAIN.BMP"]
    for y0, active in ((134, True), (149, False)):
        bar = title_bar(th, 275, th["eq"], active)
        for bx in (254, 264):
            bar.paste(eq.crop((bx, y0 + 3, bx + 9, y0 + 12)), (bx, 3))
        eq.paste(bar, (0, y0))
    # playlist title piece (26,0,100,20) and (26,21,100,20)
    pl = files["PLEDIT.BMP"]
    for y0, active in ((0, True), (21, False)):
        bold = text_width(th["pl"], F5, True) <= 90
        clear_and_write(pl, (30, y0 + 2, 122, y0 + 12), 31, th["pl"],
                        th["txt"] if active else th["txtdim"], shadow=th["shadow"] if active else None, bold=bold)
    files["VISCOLOR.TXT"] = viscolor(th).encode()
    files["PLEDIT.TXT"] = pledit_txt(th).encode()
    files["README.TXT"] = ("%s\r\nAn original ArchAmp skin. Made for Jeb, 2026.\r\n"
                           "Built from the Winamp base 2.91 layout by tools/make_skins.py.\r\n" % th["name"]).encode()
    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, th["id"] + ".wsz")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items():
            z.writestr(k, bmp_bytes(v) if isinstance(v, Image.Image) else v)
    return out, files

if __name__ == "__main__":
    outdir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "public", "skins")
    for th in (KYBER, PANDA):
        out, files = build(th, outdir)
        if os.environ.get("PREVIEW"):
            pv = os.environ["PREVIEW"]; os.makedirs(pv, exist_ok=True)
            for k in ("MAIN.BMP", "TITLEBAR.BMP", "EQMAIN.BMP", "PLEDIT.BMP", "CBUTTONS.BMP", "TEXT.BMP"):
                im = files[k]; im.resize((im.width * 3, im.height * 3), Image.NEAREST).save(os.path.join(pv, th["id"] + "-" + k[:-4] + ".png"))
        print(out)
