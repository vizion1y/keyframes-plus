# Installer art for the Keyframes panel: icon (.ico), wizard side image, small header image. Drawn at 8x, downsampled.
import sys, os, math
from PIL import Image, ImageDraw
out = sys.argv[1]
BG, BG2, ROW, LINE = (28, 28, 30), (36, 36, 39), (33, 33, 36), (70, 70, 74)
KEY, KEYDIM, PLAY = (214, 214, 214), (120, 120, 124), (229, 72, 59)
S = 8

def diamond(d, cx, cy, r, fill, outline=None, w=0):
    pts = [(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)]
    d.polygon(pts, fill=fill, outline=outline, width=w)

EDGE=(64,64,68); KEY_=KEY
def tile(big):
    im=Image.new("RGBA",(big,big),(0,0,0,0)); d=ImageDraw.Draw(im); pad=big*0.04
    d.rounded_rectangle([pad,pad,big-pad,big-pad],radius=big*0.2,fill=BG2+(255,),outline=EDGE+(255,),width=max(S,int(big*0.025)))
    return im,d
def dia(d,cx,cy,r,fill,ol=None,w=0): d.polygon([(cx,cy-r),(cx+r,cy),(cx,cy+r),(cx-r,cy)],fill=fill,outline=ol,width=w)

# icon B (Joshua's pick 2026-12-20): a keyframe with a plus
def icon(size):   # B: key + plus
    big=size*S; im,d=tile(big); c=big/2
    dia(d,big*0.45,big*0.55,big*(0.27 if size>=32 else 0.31),KEY+(255,))
    px,py,a,t=big*0.72,big*0.28,big*(0.13 if size>=32 else 0.16),big*(0.05 if size>=32 else 0.07)
    d.rectangle([px-a,py-t/2,px+a,py+t/2],fill=PLAY+(255,)); d.rectangle([px-t/2,py-a,px+t/2,py+a],fill=PLAY+(255,))
    return im.resize((size,size),Image.LANCZOS)

def icon_old(size):
    big = size * S
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pad = big * 0.04
    d.rounded_rectangle([pad, pad, big - pad, big - pad], radius=big * 0.2, fill=BG2 + (255,), outline=(64, 64, 68, 255), width=max(S, int(big * 0.025)))
    c = big / 2
    if size >= 32:   # track line and two neighbour keys only where they can be seen
        d.line([(big * 0.14, c), (big * 0.86, c)], fill=LINE + (255,), width=int(big * 0.035))
        for x in (0.24, 0.76):
            diamond(d, big * x, c, big * 0.075, KEYDIM + (255,))
    diamond(d, c, c, big * (0.2 if size >= 32 else 0.33), KEY + (255,), outline=BG2 + (255,), w=int(big * 0.03))
    return im.resize((size, size), Image.LANCZOS)

def side(w, h):
    W, H = w * S, h * S
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    rows = 11
    rh = H / (rows + 3)
    top = rh * 1.5
    # rows of a key track, alternating shading (as in the panel's track)
    keys = [(0.18, 0.55, 0.82), (0.30, 0.64), (0.12, 0.42, 0.70, 0.90), (0.55,), (0.22, 0.36, 0.78),
            (0.48, 0.86), (0.16, 0.58, 0.72), (0.30, 0.94), (0.40, 0.62, 0.80), (0.20, 0.52), (0.34, 0.68, 0.88)]
    for i in range(rows):
        y0 = top + i * rh
        if i % 2: d.rectangle([0, y0, W, y0 + rh], fill=ROW)
        cy = y0 + rh / 2
        for k in keys[i]:
            hot = (i, k) in ((4, 0.36), (6, 0.58), (8, 0.62))
            diamond(d, W * k, cy, rh * 0.26, KEY if hot else KEYDIM)
    # playhead
    px = W * 0.6
    d.line([(px, top - rh * 0.6), (px, top + rows * rh)], fill=PLAY, width=int(S * 1.2))
    d.polygon([(px - rh * 0.3, top - rh * 0.95), (px + rh * 0.3, top - rh * 0.95), (px, top - rh * 0.55)], fill=PLAY)
    # soft fade to the page edge at the bottom
    im = im.resize((w, h), Image.LANCZOS)
    fade = Image.new("RGB", (w, h), BG)
    mask = Image.linear_gradient("L").resize((w, h)).point(lambda v: max(0, (v - 150) * 2))
    return Image.composite(fade, im, mask)

os.makedirs(out, exist_ok=True)
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
icons = [icon(s) for s in sizes]
icons[-1].save(os.path.join(out, "keyframes.ico"), sizes=[(s, s) for s in sizes], append_images=icons[:-1])
icon(256).save(os.path.join(out, "icon-256.png"))
for pct in (100, 125, 150, 175, 200, 250):
    f = pct / 100
    side(round(164 * f), round(314 * f)).save(os.path.join(out, f"wizard-{pct}.png"))
    sm = icon(round(55 * f))
    bgim = Image.new("RGBA", sm.size, (0, 0, 0, 0)); bgim.alpha_composite(sm)
    bgim.save(os.path.join(out, f"small-{pct}.png"))
