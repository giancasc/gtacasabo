"""
High-resolution (2048x1024) procedural police livery texture generator for the
Citroen C-Elysee Uruguay National Police (URPM Z11) patrol sedan.

Pure NumPy + stdlib zlib/struct PNG writer — zero external dependencies.
Runs directly inside Blender 5.3 Python.

UV Layout (2048 x 1024):
  - Top strip    (v in [0.52, 0.98]): RIGHT side perimeter (x <= 0), rear->front left-to-right
  - Middle strip (v in [0.48, 0.52]): Pure body white (#F2F4F7) for hood, roof, trunk, pillars, mirrors
  - Bottom strip (v in [0.02, 0.48]): LEFT side perimeter  (x >= 0), front->rear left-to-right

Both sides have properly oriented (non-mirrored) "POLICIA", "URPM Z11", and Uruguayan Police crest,
plus seamlessly wrapped front & rear bumper diagonal navy/amber warning stripes.
"""

import math
import os
import struct
import zlib
import numpy as np


# Exact body white used both in texture and pure-white materials
WHITE_RGB = np.array([0.945, 0.955, 0.968], dtype=np.float32)   # #F1F4F7
NAVY_RGB  = np.array([0.082, 0.145, 0.340], dtype=np.float32)   # #152557 Police Navy
NAVY_DK   = np.array([0.048, 0.088, 0.220], dtype=np.float32)   # #0C1638 Deep Navy outline
GOLD_RGB  = np.array([0.910, 0.640, 0.095], dtype=np.float32)   # #E8A318 Reflective Amber/Yellow
SILVER_LG = np.array([0.840, 0.875, 0.915], dtype=np.float32)   # Crest silver
SKY_BLUE  = np.array([0.280, 0.520, 0.820], dtype=np.float32)   # Uruguayan crest light blue
SEAM_RGB  = np.array([0.660, 0.690, 0.725], dtype=np.float32)   # Subtle panel shutline

S_MAX = 3.05
Z_MIN = 0.12
Z_MAX = 1.04
Z_SPAN = Z_MAX - Z_MIN


def save_png_rgb(path, arr_float):
    """Save HxWx3 float32 [0..1] array as 8-bit sRGB PNG."""
    arr = np.clip(arr_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    h, w, c = arr.shape
    assert c == 3
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def world_to_uv(x, y, z, side_sign=None):
    """
    Map world point (x, y, z) on the lower body shell to UV (u, v) in [0, 1].
    side_sign: -1 for RIGHT side (x <= 0), +1 for LEFT side (x >= 0).
    """
    if side_sign is None:
        side_sign = -1 if x <= 0.0 else 1

    ax = abs(x)
    y_cf = -1.78
    y_cr = 1.82
    if y < y_cf:
        t_f = min(1.0, max(0.0, (y_cf - y) / 0.24))
        s_raw = y - t_f * (0.855 - min(ax, 0.855)) * 0.92
    elif y > y_cr:
        t_r = min(1.0, max(0.0, (y - y_cr) / 0.24))
        s_raw = y + t_r * (0.855 - min(ax, 0.855)) * 0.92
    else:
        s_raw = y

    s_clamped = max(-S_MAX, min(S_MAX, s_raw))
    tz = max(0.0, min(1.0, (z - Z_MIN) / Z_SPAN))

    if side_sign < 0:
        # RIGHT side: top strip, rear (+S_MAX) on left -> front (-S_MAX) on right
        u = 0.02 + 0.96 * (S_MAX - s_clamped) / (2.0 * S_MAX)
        v = 0.52 + 0.46 * tz
    else:
        # LEFT side: bottom strip, front (-S_MAX) on left -> rear (+S_MAX) on right
        u = 0.02 + 0.96 * (s_clamped + S_MAX) / (2.0 * S_MAX)
        v = 0.02 + 0.46 * tz

    return (u, v)


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-12), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def sdf_segment(px, py, ax, ay, bx, by):
    """Unsigned distance from 2D grid (px, py) to line segment (a, b)."""
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = bax * bax + bay * bay + 1e-12
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


def sdf_box(px, py, cx, cy, hx, hy):
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out_d = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    in_d = np.minimum(np.maximum(dx, dy), 0.0)
    return out_d + in_d


def blend_layer(img, mask, color):
    m = np.clip(mask, 0.0, 1.0)[..., None]
    img[:] = img * (1.0 - m) + color[None, None, :] * m


# =============================================================================
# VECTOR GLYPH RASTERIZER (CRISP BOLD SANS-SERIF + ITALIC SHEAR)
# =============================================================================
# Each glyph defined in normalized box x in [0, 1], y in [0, 1] as list of segments & arcs.
def glyph_sdf(ch, gx, gy, stroke=0.135):
    """Return signed distance (negative inside) for a crisp bold geometric uppercase letter/digit."""
    d = np.full_like(gx, 1e3, dtype=np.float32)

    def add_seg(x0, y0, x1, y1, r=stroke):
        nonlocal d
        d = np.minimum(d, sdf_segment(gx, gy, x0, y0, x1, y1) - r)

    def add_arc(cx, cy, rx, ry, a0_deg, a1_deg, steps=18, r=stroke):
        nonlocal d
        ang = np.linspace(math.radians(a0_deg), math.radians(a1_deg), steps + 1)
        xs = cx + rx * np.cos(ang)
        ys = cy + ry * np.sin(ang)
        for i in range(steps):
            d = np.minimum(d, sdf_segment(gx, gy, float(xs[i]), float(ys[i]), float(xs[i + 1]), float(ys[i + 1])) - r)

    if ch == "P":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.62, 0.92)
        add_seg(0.18, 0.48, 0.62, 0.48)
        add_arc(0.62, 0.70, 0.24, 0.22, -90, 90, steps=14)
    elif ch == "O":
        add_arc(0.50, 0.50, 0.34, 0.42, 0, 360, steps=28)
    elif ch == "L":
        add_seg(0.20, 0.92, 0.20, 0.08)
        add_seg(0.20, 0.08, 0.84, 0.08)
    elif ch == "I":
        add_seg(0.50, 0.08, 0.50, 0.92)
    elif ch == "C":
        add_arc(0.54, 0.50, 0.35, 0.42, 36, 324, steps=24)
    elif ch == "A":
        add_seg(0.12, 0.08, 0.48, 0.92)
        add_seg(0.52, 0.92, 0.88, 0.08)
        add_seg(0.26, 0.34, 0.74, 0.34)
    elif ch == "U":
        add_seg(0.18, 0.92, 0.18, 0.36)
        add_seg(0.82, 0.92, 0.82, 0.36)
        add_arc(0.50, 0.36, 0.32, 0.28, 180, 360, steps=16)
    elif ch == "R":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.60, 0.92)
        add_seg(0.18, 0.50, 0.60, 0.50)
        add_arc(0.60, 0.71, 0.23, 0.21, -90, 90, steps=14)
        add_seg(0.54, 0.48, 0.84, 0.08)
    elif ch == "M":
        add_seg(0.12, 0.08, 0.12, 0.92)
        add_seg(0.88, 0.08, 0.88, 0.92)
        add_seg(0.12, 0.92, 0.50, 0.28)
        add_seg(0.88, 0.92, 0.50, 0.28)
    elif ch == "Z":
        add_seg(0.16, 0.92, 0.84, 0.92)
        add_seg(0.84, 0.92, 0.16, 0.08)
        add_seg(0.16, 0.08, 0.84, 0.08)
    elif ch == "1":
        add_seg(0.52, 0.08, 0.52, 0.92)
        add_seg(0.28, 0.72, 0.52, 0.92)
        add_seg(0.28, 0.08, 0.78, 0.08)
    return d


def render_text_mask(px, py, text, x0, y0, char_w, char_h, spacing=1.08, italic_shear=0.22, stroke=0.135, aa=0.004):
    """Render crisp anti-aliased text in world (reading-left-to-right x, z) coordinates."""
    # Custom advance widths so 'I' is narrower and 'M' wider
    widths = {"I": 0.46, "1": 0.68, " ": 0.52, "M": 1.15, "L": 0.88}
    mask = np.zeros_like(px, dtype=np.float32)
    cursor = x0
    for ch in text:
        adv = widths.get(ch, 1.0) * char_w
        if ch != " ":
            # Local glyph coords with italic slant
            ly = (py - y0) / char_h
            lx = (px - cursor - italic_shear * (py - y0)) / adv
            # Only evaluate bounding box for speed
            sub = (lx > -0.35) & (lx < 1.35) & (ly > -0.25) & (ly < 1.25)
            if np.any(sub):
                # Remap narrow 'I' to centered [0..1]
                gx = lx[sub]
                if ch == "I":
                    gx = (gx - 0.5) * 0.46 + 0.5
                sd = glyph_sdf(ch, gx, ly[sub], stroke=stroke)
                m_sub = 1.0 - smoothstep(-aa / char_h, aa / char_h, sd)
                mask[sub] = np.maximum(mask[sub], m_sub)
        cursor += adv * spacing
    return mask


# =============================================================================
# URUGUAYAN POLICE COAT OF ARMS (ESCUDO) VECTOR RENDERER
# =============================================================================
def draw_police_crest(img, rx, rz, cx, cz, scale=0.215):
    """
    Draw a detailed, crisp Uruguayan National Police heraldic crest centered at (cx, cz)
    in reading-left-to-right coordinates (rx, rz) on the car side.
    """
    # Normalize local coordinates around crest center: lx in [-1, 1], ly in [-1, 1]
    lx = (rx - cx) / scale
    ly = (rz - cz) / scale
    sub = (np.abs(lx) < 1.25) & (np.abs(ly) < 1.35)
    if not np.any(sub):
        return

    x = lx[sub]
    y = ly[sub]
    ax = np.abs(x)

    # Outer ornate heraldic shield contour (baroque scrolled sides + pointed bottom + crest top)
    # Approximate width profile w(y) for y in [-0.95, 0.92]
    w_base = np.where(
        y >= 0.0,
        0.64 + 0.08 * np.sin(y * math.pi * 1.4) - 0.16 * np.maximum(0.0, y - 0.55) ** 1.3 * 3.0,
        0.64 * np.power(np.clip(1.0 + y / 0.98, 0.0, 1.0), 0.58),
    )
    # Subtle side notch indentations like the baroque shield in reference
    notch = 0.06 * np.exp(-((y - 0.18) / 0.14) ** 2) + 0.05 * np.exp(-((y + 0.36) / 0.14) ** 2)
    w_shield = np.maximum(0.02, w_base - notch)

    # Shield SDF approximation
    d_side = ax - w_shield
    d_top = y - 0.86
    d_bot = -0.96 - y
    d_shield = np.maximum(d_side, np.maximum(d_top, d_bot))

    # Top crown / scroll cap smoothly integrated into upper shield border
    d_crown = np.sqrt((x / 0.38) ** 2 + ((y - 0.84) / 0.19) ** 2) - 1.0
    d_outer = np.minimum(d_shield, d_crown * 0.24)

    # Crisp white outer border around the entire crest (stands out cleanly over navy stripe!)
    white_border = 1.0 - smoothstep(-0.015, 0.020, d_outer - 0.085)
    navy_body    = 1.0 - smoothstep(-0.015, 0.015, d_outer)
    silver_rim   = (1.0 - smoothstep(-0.012, 0.012, np.abs(d_outer + 0.055) - 0.022)) * navy_body

    # Inner central oval coat of arms (Uruguay quartered oval)
    oval_r = np.sqrt((x / 0.30) ** 2 + ((y + 0.08) / 0.36) ** 2)
    in_oval = 1.0 - smoothstep(0.96, 1.04, oval_r)
    oval_rim = (1.0 - smoothstep(0.0, 0.055, np.abs(oval_r - 1.02))) * navy_body

    # Quartered coat of arms inside oval (top-left blue, top-right white, bot-left white, bot-right blue)
    q_blue = (((x < 0) & (y > -0.08)) | ((x >= 0) & (y <= -0.08))).astype(np.float32)
    cross_h = 1.0 - smoothstep(0.018, 0.036, np.abs(y + 0.08))
    cross_v = 1.0 - smoothstep(0.018, 0.036, np.abs(x))
    q_cross = np.maximum(cross_h, cross_v) * in_oval

    # Small golden sun / emblem dots in the 4 quarters + sun at top of oval
    d_sun = np.sqrt((x / 0.14) ** 2 + ((y - 0.34) / 0.10) ** 2)
    sun_mask = 1.0 - smoothstep(0.82, 1.05, d_sun)
    d_q1 = np.sqrt((x + 0.13) ** 2 + (y - 0.06) ** 2)
    d_q2 = np.sqrt((x - 0.13) ** 2 + (y - 0.06) ** 2)
    d_q3 = np.sqrt((x + 0.13) ** 2 + (y + 0.22) ** 2)
    d_q4 = np.sqrt((x - 0.13) ** 2 + (y + 0.22) ** 2)
    emblems = (1.0 - smoothstep(0.055, 0.080, np.minimum(np.minimum(d_q1, d_q2), np.minimum(d_q3, d_q4)))) * in_oval

    # Laurel wreath curving around the oval (silver/white branches with leaf pairs)
    wr_r = np.sqrt((x / 0.47) ** 2 + ((y + 0.10) / 0.50) ** 2)
    wr_ang = np.arctan2(y + 0.10, x)
    wr_band = (1.0 - smoothstep(0.05, 0.12, np.abs(wr_r - 1.0))) * (y < 0.28).astype(np.float32) * (y > -0.62).astype(np.float32)
    leaves = (0.55 + 0.45 * np.sin(wr_ang * 18.0)) * wr_band * navy_body

    # Upper arched ribbon/text band inside crest ("POLICIA NACIONAL" visual texture)
    arc_r = np.sqrt((x / 0.52) ** 2 + ((y - 0.16) / 0.54) ** 2)
    arc_band = (1.0 - smoothstep(0.03, 0.075, np.abs(arc_r - 1.0))) * (y > 0.46).astype(np.float32) * (ax < 0.46).astype(np.float32)
    arc_dots = (0.45 + 0.55 * (np.cos(x * 38.0) > 0.0).astype(np.float32)) * arc_band * navy_body

    # Bottom ribbon scroll inside shield
    bot_rib = (1.0 - smoothstep(0.03, 0.06, np.abs(y + 0.70 - 0.08 * np.cos(x * 4.0)))) * (ax < 0.34).astype(np.float32) * navy_body

    # Composite into slice
    patch = img[sub].copy()

    def comp(mask, col):
        m = np.clip(mask, 0.0, 1.0)[:, None]
        patch[:] = patch * (1.0 - m) + col[None, :] * m

    comp(white_border, WHITE_RGB)
    comp(navy_body, NAVY_RGB)
    comp(silver_rim, SILVER_LG)
    comp(leaves, SILVER_LG)
    comp(arc_dots, WHITE_RGB)
    comp(bot_rib, SILVER_LG)
    comp(sun_mask, GOLD_RGB)
    comp(in_oval, WHITE_RGB)
    comp(in_oval * q_blue, SKY_BLUE)
    comp(q_cross, NAVY_DK)
    comp(emblems * (1.0 - q_blue), NAVY_DK)
    comp(emblems * q_blue, GOLD_RGB)
    comp(oval_rim, WHITE_RGB)

    img[sub] = patch


# =============================================================================
# SIDE STRIP PAINTER
# =============================================================================
def paint_side_strip(img, H, W, side_sign):
    """
    Paint one full side strip (top half for RIGHT side_sign=-1, bottom half for LEFT side_sign=+1).
    We work in exact physical coordinates (s_raw, z) AND reading-left-to-right (rx, rz)!
    """
    if side_sign < 0:
        v0, v1 = 0.52, 0.98
        # numpy row 0 is v=1.0, row H-1 is v=0.0
        r_top = int(round((1.0 - v1) * H)) - 4
        r_bot = int(round((1.0 - v0) * H)) + 4
    else:
        v0, v1 = 0.02, 0.48
        r_top = int(round((1.0 - v1) * H)) - 4
        r_bot = int(round((1.0 - v0) * H)) + 4

    r_top = max(0, r_top)
    r_bot = min(H, r_bot)
    sub_img = img[r_top:r_bot, :, :]
    sh, sw, _ = sub_img.shape

    yy, xx = np.mgrid[r_top:r_bot, 0:W].astype(np.float32)
    u = (xx + 0.5) / float(W)
    v = 1.0 - (yy + 0.5) / float(H)

    tz = (v - v0) / (v1 - v0)
    z = Z_MIN + tz * Z_SPAN

    if side_sign < 0:
        # RIGHT side: u increases from rear (+S_MAX) to front (-S_MAX)
        s_raw = S_MAX - ((u - 0.02) / 0.96) * (2.0 * S_MAX)
        # Reading left-to-right coordinate rx: increases left-to-right in meters (0 at car center)
        rx = -s_raw
    else:
        # LEFT side: u increases from front (-S_MAX) to rear (+S_MAX)
        s_raw = -S_MAX + ((u - 0.02) / 0.96) * (2.0 * S_MAX)
        rx = s_raw

    # Helper: y-along-car (front = -2.2, rear = +2.2)
    y_car = s_raw

    # -------------------------------------------------------------------------
    # 1. MAIN NAVY BLUE SIDE BAND (runs smoothly from front fender to rear quarter)
    # -------------------------------------------------------------------------
    # Beltline rises gently from front fender (above front arch) to rear taillight
    t_len = np.clip((y_car + 1.98) / 3.96, 0.0, 1.0)
    band_top = 0.710 + 0.100 * t_len
    band_bot = 0.495 + 0.080 * t_len

    left_cut = smoothstep(-2.06, -2.01, y_car)
    right_cut = 1.0 - smoothstep(1.94, 2.00, y_car)
    rear_lift = np.maximum(0.0, y_car - 1.50) * 0.09
    in_v_band = smoothstep(band_bot + rear_lift - 0.004, band_bot + rear_lift + 0.004, z) * (
        1.0 - smoothstep(band_top - 0.004, band_top + 0.004, z)
    )
    navy_band_mask = left_cut * right_cut * in_v_band
    blend_layer(sub_img, navy_band_mask, NAVY_RGB)

    # -------------------------------------------------------------------------
    # 2. SIDE GOLDEN-YELLOW DIAGONAL CHEVRON BARS (3 over front fender, 3 on rear quarter)
    # -------------------------------------------------------------------------
    slant_coord = y_car + 0.62 * (z - 0.64)

    # 3 front fender bars clearly visible above front wheel arch (y_car around -1.68 .. -1.16)
    gold_side = np.zeros_like(y_car, dtype=np.float32)
    for c_val in (-1.62, -1.44, -1.26):
        bar = 1.0 - smoothstep(0.044, 0.050, np.abs(slant_coord - c_val))
        gold_side = np.maximum(gold_side, bar)

    # 3 rear quarter bars behind rear wheel arch (y_car around +1.28 .. +1.78)
    for c_val in (1.36, 1.54, 1.72):
        bar = 1.0 - smoothstep(0.044, 0.050, np.abs(slant_coord - c_val))
        gold_side = np.maximum(gold_side, bar)

    blend_layer(sub_img, gold_side * navy_band_mask, GOLD_RGB)

    # -------------------------------------------------------------------------
    # 3. FRONT BUMPER CHEEK DIAGONAL NAVY + YELLOW STRIPES (front view cheeks!)
    # -------------------------------------------------------------------------
    # On front bumper cheeks: s_raw in [-2.60, -2.14], z in [0.355, 0.475]
    # Look at front view: stripes slant inward-downward (outer-top to inner-bottom)
    # Outer cheek is s_raw = -2.14, inner edge (toward center nose) is s_raw = -2.60.
    # So outer-top to inner-bottom means as z increases, s_raw increases (moves outward toward -2.14):
    # i.e. s_raw - 0.52 * (z - 0.415) = const!
    fb_x = smoothstep(-2.61, -2.59, s_raw) * (1.0 - smoothstep(-2.16, -2.14, s_raw))
    # Slight upward curve on outer cheek edge
    fb_z_shift = np.clip((s_raw + 2.60) / 0.45, 0.0, 1.0) * 0.035
    fb_z = smoothstep(0.355 + fb_z_shift, 0.360 + fb_z_shift, z) * (
        1.0 - smoothstep(0.455 + fb_z_shift, 0.460 + fb_z_shift, z)
    )
    fb_mask = fb_x * fb_z
    blend_layer(sub_img, fb_mask, NAVY_RGB)

    fb_phase = (s_raw - 0.55 * (z - 0.41)) / 0.115
    fb_frac = fb_phase - np.floor(fb_phase)
    fb_gold = smoothstep(0.03, 0.08, fb_frac) * (1.0 - smoothstep(0.46, 0.51, fb_frac))
    blend_layer(sub_img, fb_mask * fb_gold, GOLD_RGB)

    # -------------------------------------------------------------------------
    # 4. REAR BUMPER DIAGONAL NAVY + YELLOW STRIPES (rear view lower bumper!)
    # -------------------------------------------------------------------------
    # On rear bumper: s_raw in [+2.15, +2.74], z in [0.365, 0.475]
    # Outer corner is s_raw = +2.15, inner (beside license plate) is s_raw = +2.74.
    # Look at rear view: bars slant inward-upward (outer-bottom to inner-top, symmetric /\ chevron!)
    # As z increases, s_raw increases (moves inward toward +2.74): s_raw - 0.55 * (z - 0.42) = const.
    rb_x = smoothstep(2.14, 2.16, s_raw) * (1.0 - smoothstep(2.72, 2.74, s_raw))
    rb_z = smoothstep(0.370, 0.375, z) * (1.0 - smoothstep(0.475, 0.480, z))
    rb_mask = rb_x * rb_z
    blend_layer(sub_img, rb_mask, NAVY_RGB)

    rb_phase = (s_raw - 0.55 * (z - 0.42)) / 0.115
    rb_frac = rb_phase - np.floor(rb_phase)
    rb_gold = smoothstep(0.03, 0.08, rb_frac) * (1.0 - smoothstep(0.46, 0.51, rb_frac))
    blend_layer(sub_img, rb_mask * rb_gold, GOLD_RGB)

    # -------------------------------------------------------------------------
    # 5. LOWER ROCKER NAVY BAR + "URPM Z11" TEXT
    # -------------------------------------------------------------------------
    # Reference side view: located under rear/center door (y_car in [-0.10, +0.86], z in [0.22, 0.34])
    rk_x = smoothstep(-0.14, -0.12, y_car) * (1.0 - smoothstep(0.84, 0.87, y_car))
    rk_z = smoothstep(0.225, 0.230, z) * (1.0 - smoothstep(0.345, 0.350, z))
    rk_mask = rk_x * rk_z
    blend_layer(sub_img, rk_mask, NAVY_RGB)

    # Place "URPM Z11" centered cleanly inside the rocker bar in reading-left-to-right rx coordinates!
    # Total advance width for "URPM Z11" at char_w=0.072, spacing=1.08:
    # (1.0 + 1.0 + 1.0 + 1.15 + 0.52 + 1.0 + 0.68 + 0.68) * 0.072 * 1.08 = 0.546 m
    rk_cx = -0.36 if side_sign < 0 else 0.36
    urpm_mask = render_text_mask(
        rx, z, "URPM Z11",
        x0=rk_cx - 0.273, y0=0.250,
        char_w=0.072, char_h=0.074,
        spacing=1.08, italic_shear=0.04, stroke=0.125, aa=0.0025
    )
    blend_layer(sub_img, urpm_mask * rk_mask, WHITE_RGB)

    # -------------------------------------------------------------------------
    # 6. LARGE BOLD ITALIC "POLICIA" LETTERING ACROSS THE DOORS
    # -------------------------------------------------------------------------
    # Reference: spans cleanly across front+rear doors between rear bars and front crest!
    # Total advance width for "POLICIA" at char_w=0.205, spacing=1.06:
    # (1.0 + 1.0 + 0.88 + 0.46 + 1.0 + 0.46 + 1.0) * 0.205 * 1.06 = 1.260 m
    pol_cx = -0.22 if side_sign < 0 else 0.22
    # Slight upward slope following the beltline along the doors (gentle visual polish)
    z_pol = z - (y_car - 0.20) * 0.028
    pol_mask = render_text_mask(
        rx, z_pol, "POLICIA",
        x0=pol_cx - 0.65, y0=0.550,
        char_w=0.205, char_h=0.162,
        spacing=1.06, italic_shear=0.26, stroke=0.158, aa=0.0035
    )
    blend_layer(sub_img, pol_mask * navy_band_mask, WHITE_RGB)

    # -------------------------------------------------------------------------
    # 7. URUGUAYAN POLICE COAT OF ARMS (ESCUDO) ON FRONT DOOR
    # -------------------------------------------------------------------------
    # Reference: right behind front wheel arch at y_car ≈ -0.78, z ≈ 0.60
    crest_rx = 0.77 if side_sign < 0 else -0.77
    draw_police_crest(sub_img, rx, z, cx=crest_rx, cz=0.595, scale=0.220)

    # -------------------------------------------------------------------------
    # 8. SUBTLE AUTOMOTIVE DOOR & PANEL SHUTLINES
    # -------------------------------------------------------------------------
    seams = np.zeros_like(y_car, dtype=np.float32)
    # Front fender / front door seam (y = -0.93)
    s_fdoor = (1.0 - smoothstep(0.003, 0.007, np.abs(y_car + 0.93))) * smoothstep(0.20, 0.23, z) * (1.0 - smoothstep(0.86, 0.89, z))
    # B-pillar front/rear door seam (y = +0.02)
    s_mid   = (1.0 - smoothstep(0.003, 0.007, np.abs(y_car - 0.02))) * smoothstep(0.20, 0.23, z) * (1.0 - smoothstep(0.91, 0.94, z))
    # Rear door trailing seam curving around rear wheel arch (y = +0.92 at top, curving to +0.86 at mid)
    y_rseam = 0.92 - 0.10 * np.maximum(0.0, 0.65 - z) * 2.0
    s_rdoor = (1.0 - smoothstep(0.003, 0.007, np.abs(y_car - y_rseam))) * smoothstep(0.42, 0.45, z) * (1.0 - smoothstep(0.94, 0.97, z))
    # Horizontal sill line
    s_sill = (1.0 - smoothstep(0.003, 0.007, np.abs(z - 0.215))) * smoothstep(-0.92, -0.88, y_car) * (1.0 - smoothstep(0.82, 0.86, y_car))

    seams = np.maximum(np.maximum(s_fdoor, s_mid), np.maximum(s_rdoor, s_sill))
    # Keep shutlines subtle (35% dark blend) so they enhance realism without overpowering livery
    blend_layer(sub_img, seams * 0.32, SEAM_RGB)


def generate_livery_texture(out_path, width=2048, height=1024):
    """Generate the full 2048x1024 police car livery PNG."""
    img = np.empty((height, width, 3), dtype=np.float32)
    img[:] = WHITE_RGB[None, None, :]

    paint_side_strip(img, height, width, side_sign=-1)  # RIGHT side (top half)
    paint_side_strip(img, height, width, side_sign=+1)  # LEFT side  (bottom half)

    save_png_rgb(out_path, img)
    return out_path


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    tex_path = os.path.join(script_dir, "textures", "citroen_policia_livery.png")
    generate_livery_texture(tex_path)
    print(f"Generated livery texture: {tex_path}")
