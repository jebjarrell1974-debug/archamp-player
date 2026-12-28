"""Hero artwork for the original skins, drawn 4x oversized and scaled down so the
edges come out smooth. Each function returns an RGBA layer the size of the window."""
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 4  # supersampling factor

def _canvas(w, h):
    return Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))

def _sc(pts):
    return [(x * S, y * S) for x, y in pts]

def _box(b):
    return tuple(v * S for v in b)

def _glow(layer, radius, strength=1.0):
    g = layer.filter(ImageFilter.GaussianBlur(radius * S))
    if strength != 1.0:
        a = g.getchannel("A").point(lambda v: min(255, int(v * strength)))
        g.putalpha(a)
    return g

def _down(img, w, h):
    return img.resize((w, h), Image.LANCZOS)

def kyber_hero(w, h, th, cx=228, top=16, rimw=1):
    """Faceless hooded figure: violet rim light, void face, two terminal-green eyes."""
    void, violet, green = th["void"], th["hi"], th["green"]
    body = _canvas(w, h); d = ImageDraw.Draw(body)
    hood_dark = (40, 20, 72, 255)
    # shoulders / cloak
    d.polygon(_sc([(cx - 46, h), (cx - 30, top + 60), (cx + 30, top + 60), (cx + 46, h)]), fill=hood_dark)
    # hood: rounded top with a slight peak
    d.ellipse(_box((cx - 29, top + 4, cx + 29, top + 74)), fill=hood_dark)
    d.polygon(_sc([(cx - 14, top + 10), (cx, top - 2), (cx + 14, top + 10)]), fill=hood_dark)
    # rim light (outline only), then glow it
    rim = _canvas(w, h); r = ImageDraw.Draw(rim)
    col = violet + (255,)
    r.arc(_box((cx - 29, top + 4, cx + 29, top + 74)), 180, 360, fill=col, width=S * rimw)
    r.line(_sc([(cx - 14, top + 10), (cx, top - 2), (cx + 14, top + 10)]), fill=col, width=S * rimw)
    r.line(_sc([(cx - 30, top + 60), (cx - 46, h)]), fill=col, width=S * rimw)
    r.line(_sc([(cx + 30, top + 60), (cx + 46, h)]), fill=col, width=S * rimw)
    # inner hood fold lines
    f = violet + (110,)
    r.arc(_box((cx - 22, top + 14, cx + 22, top + 78)), 200, 340, fill=f, width=S)
    # face opening: pure void
    d.ellipse(_box((cx - 16, top + 24, cx + 16, top + 70)), fill=(2, 1, 6, 255))
    # eyes
    eyes = _canvas(w, h); e = ImageDraw.Draw(eyes)
    ey = top + 46
    for ex in (cx - 9, cx + 3):
        e.polygon(_sc([(ex, ey - rimw / 2), (ex + 6, ey - 1 - rimw / 2), (ex + 6, ey + 1.5 + rimw / 2), (ex, ey + 1.5 + rimw / 2)]), fill=green + (255,))
    # chest sigil: KC hex
    import math
    hx, hy, hr = cx, top + 88, 7
    pts = [(hx + hr * math.cos(math.radians(a)), hy + hr * math.sin(math.radians(a))) for a in range(-90, 270, 60)]
    r.polygon(_sc(pts), outline=green + (200,), width=S * rimw)
    out = _canvas(w, h)
    out = Image.alpha_composite(out, _glow(rim, 3, 1.6))
    out = Image.alpha_composite(out, body)
    out = Image.alpha_composite(out, rim)
    out = Image.alpha_composite(out, _glow(eyes, 2.5, 2.5))
    out = Image.alpha_composite(out, eyes)
    return _down(out, w, h)

def panda_hero(w, h, th, cx=228, cy=60):
    """Panda DJ: panda head wearing big neon headphones."""
    pink = th["pink"]; white = (248, 248, 250, 255); black = (10, 10, 12, 255)
    img = _canvas(w, h); d = ImageDraw.Draw(img)
    # ears
    for ex in (cx - 26, cx + 26):
        d.ellipse(_box((ex - 12, cy - 43, ex + 12, cy - 19)), fill=(70, 70, 78, 255))
        d.ellipse(_box((ex - 11, cy - 42, ex + 11, cy - 20)), fill=black)
    # head
    d.ellipse(_box((cx - 36, cy - 34, cx + 36, cy + 30)), fill=white)
    # eye patches (tilted teardrops)
    for sgn in (-1, 1):
        patch = Image.new("RGBA", (26 * S, 18 * S), (0, 0, 0, 0))
        ImageDraw.Draw(patch).ellipse((0, 0, 26 * S - 1, 18 * S - 1), fill=black)
        patch = patch.rotate(-28 * sgn, expand=True, resample=Image.BICUBIC)
        px = cx + sgn * 15 - patch.width // (2 * S)
        img.alpha_composite(patch, (px * S, (cy - 13) * S - patch.height // 2 + 9 * S // 2))
        # eye shine
        d.ellipse(_box((cx + sgn * 14 - 3, cy - 9, cx + sgn * 14 + 3, cy - 3)), fill=white)
        d.ellipse(_box((cx + sgn * 14 - 1, cy - 8, cx + sgn * 14 + 1.5, cy - 5.5)), fill=pink + (255,))
    # nose + mouth
    d.ellipse(_box((cx - 6, cy + 4, cx + 6, cy + 11)), fill=black)
    d.arc(_box((cx - 8, cy + 6, cx, cy + 18)), 20, 160, fill=black, width=S * 2)
    d.arc(_box((cx, cy + 6, cx + 8, cy + 18)), 20, 160, fill=black, width=S * 2)
    # headphones
    hp = _canvas(w, h); p = ImageDraw.Draw(hp)
    p.arc(_box((cx - 42, cy - 50, cx + 42, cy + 30)), 190, 350, fill=pink + (255,), width=S * 5)
    for sgn in (-1, 1):
        x0 = cx + sgn * 40
        p.rounded_rectangle(_box((x0 - 8, cy - 14, x0 + 8, cy + 16)), radius=5 * S, fill=pink + (255,))
        p.rounded_rectangle(_box((x0 - 4, cy - 9, x0 + 4, cy + 11)), radius=3 * S, fill=black)
    out = _canvas(w, h)
    out = Image.alpha_composite(out, _glow(hp, 4, 1.4))
    out = Image.alpha_composite(out, _glow(img, 3, 0.5))
    out = Image.alpha_composite(out, img)
    out = Image.alpha_composite(out, hp)
    return _down(out, w, h)
