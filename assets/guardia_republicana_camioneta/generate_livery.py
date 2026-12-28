"""
High-resolution (2048x2048) procedural livery texture generator + tileable RGBA
diamond wire-mesh grate texture generator for the Guardia Republicana
Nissan Frontier (NP300 Navara D23) Patrol Pickup Truck for GTA Casabo.

Pure NumPy + stdlib zlib/struct PNG writer — zero external dependencies.
Runs directly inside Blender 5.3 Python.

UV Layout of guardia_republicana_livery.png (2048 x 2048, origin bottom-left in Blender UV):
  - Left side strip   (u in [0.02, 0.98], v in [0.02, 0.34]): LEFT side (+X), front(-Y)->rear(+Y)
  - Right side strip  (u in [0.02, 0.98], v in [0.38, 0.70]): RIGHT side (-X), rear(+Y)->front(-Y)
  - Hood top patch    (u in [0.02, 0.46], v in [0.74, 0.96]): Top-down hood ("GUARDIA / REPUBLICANA")
  - Rear tailgate     (u in [0.54, 0.98], v in [0.74, 0.96]): Rear tailgate band, text & crest
  - Pure white swatch (u = 0.50, v = 0.72): Pure body white (#F3F5F8) for roof, pillars, etc.
"""

import math
import os
import struct
import zlib
import numpy as np


# Exact colors matched to the Guardia Republicana reference sheet
WHITE_RGB = np.array([0.955, 0.960, 0.970], dtype=np.float32)   # #F4F5F7 Gloss Pure White
BLACK_RGB = np.array([0.026, 0.028, 0.032], dtype=np.float32)   # #070708 Deep Rich Satin Black
CHARC_RGB = np.array([0.065, 0.068, 0.075], dtype=np.float32)   # #111113 Crisp Logo Charcoal
SEAM_RGB  = np.array([0.640, 0.660, 0.685], dtype=np.float32)   # Subtle panel shutline

# Side UV world bounds (meters)
Y_SIDE_MIN = -2.64
Y_SIDE_MAX =  2.60
Z_SIDE_MIN =  0.22
Z_SIDE_MAX =  1.28

# Hood UV world bounds (meters)
X_HOOD_MAX = 0.88
Y_HOOD_MIN = -2.56
Y_HOOD_MAX = -1.04

# Tailgate UV world bounds (meters)
X_TAIL_MAX = 0.86
Z_TAIL_MIN = 0.56
Z_TAIL_MAX = 1.24

WHITE_UV = (0.50, 0.72)


def save_png(path, arr_float):
    """Save HxWx3 (RGB) or HxWx4 (RGBA) float32 [0..1] array as 8-bit PNG."""
    arr = np.clip(arr_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    h, w, c = arr.shape
    assert c in (3, 4)
    color_type = 2 if c == 3 else 6
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


# =============================================================================
# UV PROJECTION FUNCTIONS (MATCHED EXACTLY TO TEXTURE ATLAS)
# =============================================================================
def side_world_to_uv(x, y, z, side_sign=None):
    """
    Map world point (x, y, z) on the side body (cab + bed + front/rear fenders) to UV (u, v).
    side_sign: +1 for LEFT (+X), -1 for RIGHT (-X).
    """
    if side_sign is None:
        side_sign = 1 if x >= 0.0 else -1

    # Gently wrap front & rear bumper corners onto the ends of the side strip
    ax = abs(x)
    y_eff = y
    if y < -2.35:
        t_f = min(1.0, max(0.0, (-2.35 - y) / 0.25))
        y_eff = y - t_f * (0.90 - min(ax, 0.90)) * 0.35
    elif y > 2.38:
        t_r = min(1.0, max(0.0, (y - 2.38) / 0.22))
        y_eff = y + t_r * (0.90 - min(ax, 0.90)) * 0.30

    ty = max(0.0, min(1.0, (y_eff - Y_SIDE_MIN) / (Y_SIDE_MAX - Y_SIDE_MIN)))
    tz = max(0.0, min(1.0, (z - Z_SIDE_MIN) / (Z_SIDE_MAX - Z_SIDE_MIN)))

    if side_sign > 0:
        # LEFT side (+X): bottom strip; front (-Y) on left -> rear (+Y) on right
        u = 0.02 + 0.96 * ty
        v = 0.02 + 0.32 * tz
    else:
        # RIGHT side (-X): middle strip; rear (+Y) on left -> front (-Y) on right
        u = 0.02 + 0.96 * (1.0 - ty)
        v = 0.38 + 0.32 * tz
    return (u, v)


def hood_world_to_uv(x, y):
    """Map world (x, y) on hood top surface to top-left atlas patch."""
    tx = max(0.0, min(1.0, (x + X_HOOD_MAX) / (2.0 * X_HOOD_MAX)))
    ty = max(0.0, min(1.0, (y - Y_HOOD_MIN) / (Y_HOOD_MAX - Y_HOOD_MIN)))
    u = 0.02 + 0.44 * tx
    v = 0.74 + 0.22 * ty
    return (u, v)


def tailgate_world_to_uv(x, z):
    """Map world (x, z) on rear tailgate outer face to top-right atlas patch."""
    # From rear view, viewer's left is +X and viewer's right is -X
    tx = max(0.0, min(1.0, (-x + X_TAIL_MAX) / (2.0 * X_TAIL_MAX)))
    tz = max(0.0, min(1.0, (z - Z_TAIL_MIN) / (Z_TAIL_MAX - Z_TAIL_MIN)))
    u = 0.54 + 0.44 * tx
    v = 0.74 + 0.22 * tz
    return (u, v)


# =============================================================================
# 2D SDF PRIMITIVES & VECTOR FONT RASTERIZER
# =============================================================================
def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-12), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def sdf_segment(px, py, ax, ay, bx, by):
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = bax * bax + bay * bay + 1e-12
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


def sdf_ellipse(px, py, cx, cy, rx, ry):
    nx = (px - cx) / (rx + 1e-12)
    ny = (py - cy) / (ry + 1e-12)
    return (np.sqrt(nx * nx + ny * ny) - 1.0) * min(rx, ry)


def blend_layer(img, mask, color):
    m = np.clip(mask, 0.0, 1.0)[..., None]
    img[:] = img * (1.0 - m) + color[None, None, :] * m


def glyph_sdf(ch, gx, gy, stroke=0.128):
    """Signed distance (negative inside) for crisp bold geometric uppercase letters."""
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
            d = np.minimum(
                d,
                sdf_segment(gx, gy, float(xs[i]), float(ys[i]), float(xs[i + 1]), float(ys[i + 1])) - r,
            )

    if ch == "G":
        add_arc(0.52, 0.50, 0.36, 0.42, 34, 355, steps=26)
        add_seg(0.54, 0.48, 0.87, 0.48)
        add_seg(0.87, 0.48, 0.87, 0.14)
    elif ch == "U":
        add_seg(0.18, 0.92, 0.18, 0.36)
        add_seg(0.82, 0.92, 0.82, 0.36)
        add_arc(0.50, 0.36, 0.32, 0.28, 180, 360, steps=16)
    elif ch == "A":
        add_seg(0.12, 0.08, 0.48, 0.92)
        add_seg(0.52, 0.92, 0.88, 0.08)
        add_seg(0.26, 0.34, 0.74, 0.34)
    elif ch == "R":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.58, 0.92)
        add_seg(0.18, 0.50, 0.58, 0.50)
        add_arc(0.58, 0.71, 0.24, 0.21, -90, 90, steps=14)
        add_seg(0.52, 0.48, 0.84, 0.08)
    elif ch == "D":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.50, 0.92)
        add_seg(0.18, 0.08, 0.50, 0.08)
        add_arc(0.50, 0.50, 0.34, 0.42, -90, 90, steps=18)
    elif ch == "I":
        # Crisp rectangular vertical stroke matching exact cap height & visual stroke width of other letters
        dx_i = np.abs(gx - 0.50) - (stroke * 1.95)
        dy_i = np.abs(gy - 0.50) - 0.435
        d = np.minimum(d, np.maximum(dx_i, dy_i))
    elif ch == "E":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.84, 0.92)
        add_seg(0.18, 0.51, 0.74, 0.51)
        add_seg(0.18, 0.08, 0.84, 0.08)
    elif ch == "P":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.60, 0.92)
        add_seg(0.18, 0.48, 0.60, 0.48)
        add_arc(0.60, 0.70, 0.24, 0.22, -90, 90, steps=14)
    elif ch == "B":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.18, 0.92, 0.56, 0.92)
        add_seg(0.18, 0.52, 0.58, 0.52)
        add_seg(0.18, 0.08, 0.58, 0.08)
        add_arc(0.56, 0.72, 0.23, 0.20, -90, 90, steps=14)
        add_arc(0.58, 0.30, 0.26, 0.22, -90, 90, steps=14)
    elif ch == "L":
        add_seg(0.20, 0.92, 0.20, 0.08)
        add_seg(0.20, 0.08, 0.82, 0.08)
    elif ch == "C":
        add_arc(0.54, 0.50, 0.35, 0.42, 36, 324, steps=24)
    elif ch == "N":
        add_seg(0.18, 0.08, 0.18, 0.92)
        add_seg(0.82, 0.08, 0.82, 0.92)
        add_seg(0.20, 0.90, 0.80, 0.10)
    return d


def measure_text_width(text, char_w, spacing=1.08):
    widths = {"I": 0.44, " ": 0.58, "L": 0.86, "E": 0.92}
    total = 0.0
    for ch in text:
        total += widths.get(ch, 1.0) * char_w * spacing
    return total


def render_text_mask(
    px, py, text, x_center, y_bottom, char_w, char_h,
    spacing=1.08, italic_shear=0.14, stroke=0.128, aa=0.025, arch_drop=0.0
):
    """Render crisp anti-aliased centered uppercase text in world coordinates."""
    widths = {"I": 0.44, " ": 0.58, "L": 0.86, "E": 0.92}
    total_w = measure_text_width(text, char_w, spacing)
    cursor = x_center - total_w * 0.5
    mask = np.zeros_like(px, dtype=np.float32)

    for ch in text:
        adv = widths.get(ch, 1.0) * char_w
        if ch != " ":
            ch_mid = cursor + adv * 0.5
            # Optional gentle downward arch toward left/right edges (used for hood lettering!)
            norm_dx = (ch_mid - x_center) / (total_w * 0.5 + 1e-6)
            y_off = y_bottom - arch_drop * (norm_dx * norm_dx)

            ly = (py - y_off) / char_h
            lx = (px - cursor - italic_shear * (py - y_off)) / adv
            sub = (lx > -0.35) & (lx < 1.35) & (ly > -0.25) & (ly < 1.25)
            if np.any(sub):
                d = glyph_sdf(ch, lx[sub], ly[sub], stroke=stroke)
                m_sub = 1.0 - smoothstep(-aa, aa, d)
                mask[sub] = np.maximum(mask[sub], m_sub)
        cursor += adv * spacing
    return mask


# =============================================================================
# GUARDIA REPUBLICANA COAT OF ARMS (LAUREL WREATH + CROSSED SABERS + CAMPAIGN HAT)
# =============================================================================
def draw_guardia_crest(img, px, pz, cx, cz, radius):
    """
    Draw the iconic Guardia Republicana (Uruguay) emblem at world (cx, cz) with given radius:
      - Clean white backing halo disc (so emblem stays legible where it crosses the black band)
      - Symmetrical black laurel wreath curved around bottom & sides with paired leaves + bow
      - Crossed cavalry sabers/rifles behind the center hat
      - Classic wide-brimmed Guardia Republicana / Coraceros campaign hat silhouette
    """
    lx = (px - cx) / radius
    lz = (pz - cz) / radius
    sub = (np.abs(lx) < 1.28) & (np.abs(lz) < 1.28)
    if not np.any(sub):
        return

    sx = lx[sub]
    sz = lz[sub]
    r = np.sqrt(sx * sx + sz * sz)

    # 1. White circular backing disc + thin crisp ring where crest overlaps black band
    halo_m = 1.0 - smoothstep(0.80, 0.86, r)
    # Also widen slightly around outer laurel leaves so dark leaves have contrast over black band
    wreath_halo = 1.0 - smoothstep(0.96, 1.04, r)
    halo_comb = np.maximum(halo_m, wreath_halo * (sz > -0.95).astype(np.float32))
    blend_sub = img[sub]
    m_h = halo_comb[..., None]
    blend_sub = blend_sub * (1.0 - m_h) + WHITE_RGB[None, :] * m_h

    # 2. Black ink mask for crest details
    ink = np.zeros_like(sx, dtype=np.float32)
    aa = 0.022

    # --- Symmetrical Laurel Wreath (left & right curved stems + 9 paired leaves each side) ---
    ax = np.abs(sx)  # mirror left & right automatically!
    # Main curved stem arc centered at (0, 0.04)
    ang_s = np.arctan2(sz - 0.04, ax)
    r_stem = np.sqrt(ax * ax + (sz - 0.04) ** 2)
    in_arc = (ang_s > math.radians(-82)) & (ang_s < math.radians(66))
    d_stem = np.where(in_arc, np.abs(r_stem - 0.80) - 0.026, 10.0)
    ink = np.maximum(ink, 1.0 - smoothstep(-aa, aa, d_stem))

    # Paired laurel leaves along the arc
    leaf_angles_deg = [-74, -58, -42, -26, -10, 6, 22, 38, 54]
    for deg in leaf_angles_deg:
        a = math.radians(deg)
        # Base point on stem
        bx = 0.80 * math.cos(a)
        bz = 0.04 + 0.80 * math.sin(a)
        # Tangent pointing up along wreath
        tx = -math.sin(a)
        tz = math.cos(a)
        # Outward normal
        nx = math.cos(a)
        nz = math.sin(a)
        for side_l in (+1.0, -1.0):
            # Leaf direction tilted outward/inward from tangent
            dx_l = tx * 0.72 + nx * (0.68 * side_l)
            dz_l = tz * 0.72 + nz * (0.68 * side_l)
            l_len = 0.145
            cx_l = bx + dx_l * (l_len * 0.55)
            cz_l = bz + dz_l * (l_len * 0.55)
            # Rotate coords into leaf local frame
            px_l = (ax - cx_l) * dx_l + (sz - cz_l) * dz_l
            py_l = -(ax - cx_l) * dz_l + (sz - cz_l) * dx_l
            d_leaf = np.sqrt((px_l / 0.115) ** 2 + (py_l / 0.048) ** 2) - 1.0
            ink = np.maximum(ink, 1.0 - smoothstep(-0.18, 0.18, d_leaf))

    # Bottom crossed ribbon tie beneath laurel stems
    d_tie1 = sdf_segment(sx, sz, -0.22, -0.76, 0.22, -0.88) - 0.045
    d_tie2 = sdf_segment(sx, sz,  0.22, -0.76, -0.22, -0.88) - 0.045
    d_knot = np.sqrt(sx * sx + (sz + 0.82) ** 2) - 0.075
    ink = np.maximum(ink, 1.0 - smoothstep(-aa, aa, np.minimum(np.minimum(d_tie1, d_tie2), d_knot)))

    # --- Crossed Sabers & Rifles inside the wreath ---
    # Diagonal 1 (bottom-left to top-right): cavalry saber/rifle
    d_s1 = sdf_segment(sx, sz, -0.56, -0.44, 0.58, 0.44) - 0.036
    # Diagonal 2 (top-left to bottom-right): crossed saber/rifle
    d_s2 = sdf_segment(sx, sz, -0.58, 0.44, 0.56, -0.44) - 0.036
    # Saber crossguards / hilts at lower corners
    d_g1 = sdf_segment(sx, sz, -0.48, -0.24, -0.32, -0.46) - 0.028
    d_g2 = sdf_segment(sx, sz,  0.48, -0.24,  0.32, -0.46) - 0.028
    d_weapons = np.minimum(np.minimum(d_s1, d_s2), np.minimum(d_g1, d_g2))
    ink = np.maximum(ink, 1.0 - smoothstep(-aa, aa, d_weapons))

    # --- Classic Guardia Republicana Wide-Brimmed Folded Hat (center) ---
    # White outline separator around hat so it pops cleanly over the crossed weapons
    d_brim_w = sdf_ellipse(sx, sz, 0.0, 0.02, 0.50, 0.16)
    d_crown_w = sdf_ellipse(sx, sz, 0.0, 0.16, 0.27, 0.20)
    hat_halo = 1.0 - smoothstep(-0.02, 0.03, np.minimum(d_brim_w, d_crown_w))
    ink = ink * (1.0 - hat_halo)

    # Actual dark hat brim (slightly upturned on right side like Coraceros/Guardia Republicana!)
    brim_tilt = sz - 0.03 - 0.05 * sx + 0.08 * (sx * sx)
    d_brim = np.sqrt((sx / 0.45) ** 2 + (brim_tilt / 0.105) ** 2) - 1.0
    # Rounded hat crown
    d_crown = np.sqrt((sx / 0.23) ** 2 + ((sz - 0.15) / 0.16) ** 2) - 1.0
    hat_fill = 1.0 - smoothstep(-0.12, 0.12, np.minimum(d_brim, d_crown))
    # Crisp white hatband line across crown base
    d_band = np.abs(sz - 0.075) - 0.016
    band_cut = (1.0 - smoothstep(-0.01, 0.01, d_band)) * (np.abs(sx) < 0.22).astype(np.float32)
    hat_fill = np.clip(hat_fill - band_cut * 0.85, 0.0, 1.0)
    ink = np.maximum(ink, hat_fill)

    # Apply black ink to haloed region
    m_i = np.clip(ink, 0.0, 1.0)[..., None]
    blend_sub = blend_sub * (1.0 - m_i) + BLACK_RGB[None, :] * m_i
    img[sub] = blend_sub


# =============================================================================
# SIDE LIVERY BAND HELPER (MATCHED TO NISSAN FRONTIER BELTLINE)
# =============================================================================
def side_band_bounds(y_arr):
    """Return (z_bot, z_top) of the continuous black horizontal side band at world Y."""
    # Gentle smooth rise from front nose (-2.55) to rear bed (+2.55) matching side view!
    t = np.clip((y_arr - (-2.50)) / 5.05, 0.0, 1.0)
    z_bot = 0.805 + 0.045 * t
    z_top = 1.035 + 0.075 * t
    # Slight tapered drop right at the front fender tip behind headlight
    front_dip = np.clip((-2.05 - y_arr) / 0.45, 0.0, 1.0)
    z_bot = z_bot - 0.025 * front_dip
    z_top = z_top - 0.020 * front_dip
    return z_bot, z_top


def paint_side_strip(img, W, H, v0, v1, is_left):
    """Paint one full side (LEFT or RIGHT) into its UV band [v0, v1]."""
    y_top_px = int(round((1.0 - v1) * H))
    y_bot_px = int(round((1.0 - v0) * H))
    x_l_px = int(round(0.02 * W))
    x_r_px = int(round(0.98 * W))

    sub_h = y_bot_px - y_top_px
    sub_w = x_r_px - x_l_px

    # Build world (y, z) grid for this strip
    u_lin = np.linspace(0.0, 1.0, sub_w, dtype=np.float32)
    v_lin = np.linspace(1.0, 0.0, sub_h, dtype=np.float32)  # top row = max Z
    uu, vv = np.meshgrid(u_lin, v_lin)

    if is_left:
        # Left side (+X): u=0 is front (-Y), u=1 is rear (+Y)
        wy = Y_SIDE_MIN + uu * (Y_SIDE_MAX - Y_SIDE_MIN)
        # Reading coordinate rx increases left-to-right on the car exterior (= +wy)
        rx = wy
    else:
        # Right side (-X): u=0 is rear (+Y), u=1 is front (-Y)
        wy = Y_SIDE_MAX - uu * (Y_SIDE_MAX - Y_SIDE_MIN)
        # Reading coordinate rx increases left-to-right on the car exterior (= -wy)
        rx = -wy

    wz = Z_SIDE_MIN + vv * (Z_SIDE_MAX - Z_SIDE_MIN)
    patch = img[y_top_px:y_bot_px, x_l_px:x_r_px]
    patch[:] = WHITE_RGB

    # 1. Continuous black side livery band (from front corner y=-2.50 to rear taillight y=+2.46)
    z_bot, z_top = side_band_bounds(wy)
    aa_z = 0.004
    m_band = (
        smoothstep(z_bot - aa_z, z_bot + aa_z, wz)
        * (1.0 - smoothstep(z_top - aa_z, z_top + aa_z, wz))
        * smoothstep(-2.52, -2.49, wy)
        * (1.0 - smoothstep(2.44, 2.47, wy))
    )
    blend_layer(patch, m_band, BLACK_RGB)

    # 2. Front fender 3 slanted white diagonal stripes (above front wheel arch!)
    # Slanted backward (top edge further toward +Y rear than bottom edge!)
    z_mid_f = 0.92
    y_slanted_f = wy - 0.24 * (wz - z_mid_f)
    stripe_centers_f = [-2.12, -1.96, -1.80]
    for sc in stripe_centers_f:
        d_st = np.abs(y_slanted_f - sc) - 0.038
        m_st = (1.0 - smoothstep(-0.004, 0.004, d_st)) * m_band
        blend_layer(patch, m_st, WHITE_RGB)

    # 3. Rear bed fender 3 slanted white diagonal stripes (behind rear wheel, before taillight!)
    z_mid_r = 0.96
    y_slanted_r = wy - 0.24 * (wz - z_mid_r)
    stripe_centers_r = [1.98, 2.14, 2.30]
    for sc in stripe_centers_r:
        d_st = np.abs(y_slanted_r - sc) - 0.038
        m_st = (1.0 - smoothstep(-0.004, 0.004, d_st)) * m_band
        blend_layer(patch, m_st, WHITE_RGB)

    # 4. Lower front bumper corner black warning hash marks (visible in BOTH side & front views!)
    # 7 crisp vertical/slightly-slanted black ticks at y in [-2.56, -2.26], z in [0.355, 0.425]
    in_tick_z = smoothstep(0.352, 0.358, wz) * (1.0 - smoothstep(0.420, 0.426, wz))
    y_tick = wy + 0.12 * (wz - 0.39)
    for tc in np.linspace(-2.55, -2.27, 7):
        m_tk = (1.0 - smoothstep(-0.003, 0.003, np.abs(y_tick - tc) - 0.012)) * in_tick_z
        blend_layer(patch, m_tk, BLACK_RGB)

    # 5. Bold white "GUARDIA REPUBLICANA" text centered inside the black band!
    # Positioned so the space between GUARDIA and REPUBLICANA aligns cleanly near the cab-to-bed gap (+0.78 m)
    # and sits cleanly below the chrome rear door handle!
    if is_left:
        text_rx_center = +0.94
        crest_rx = -0.60
    else:
        text_rx_center = -0.94
        crest_rx = +0.60

    z_band_mid = 0.5 * (z_bot + z_top)
    wz_rel = wz - z_band_mid + 0.95
    m_txt = render_text_mask(
        rx, wz_rel,
        "GUARDIA REPUBLICANA",
        x_center=text_rx_center,
        y_bottom=0.878,
        char_w=0.088,
        char_h=0.118,
        spacing=1.08,
        italic_shear=0.15,
        stroke=0.128,
        aa=0.024,
    )
    blend_layer(patch, m_txt * m_band, WHITE_RGB)

    # 6. Guardia Republicana Coat of Arms on the front door (straddling bottom edge of black band!)
    draw_guardia_crest(patch, rx, wz, cx=crest_rx, cz=0.745, radius=0.235)

    # 7. Subtle automotive panel shutlines (door seams & fuel cap on left side)
    for seam_y in (-1.04, -0.10, 0.74):
        m_sm = (
            (1.0 - smoothstep(0.002, 0.006, np.abs(wy - seam_y)))
            * smoothstep(0.38, 0.41, wz)
            * (1.0 - smoothstep(1.14, 1.17, wz))
            * 0.55
        )
        blend_layer(patch, m_sm, SEAM_RGB)

    # Fuel filler flap outline on left pickup bed side (just ahead of rear wheel arch)
    if is_left:
        d_fuel_x = np.abs(wy - 1.14) - 0.075
        d_fuel_z = np.abs(wz - 0.92) - 0.068
        d_fuel = np.maximum(d_fuel_x, d_fuel_z)
        m_fuel = (1.0 - smoothstep(0.002, 0.006, np.abs(d_fuel))) * 0.45
        blend_layer(patch, m_fuel, SEAM_RGB)


def paint_hood_patch(img, W, H):
    """Paint top-down hood patch (u in [0.02, 0.46], v in [0.74, 0.96]) with GUARDIA / REPUBLICANA."""
    y_top_px = int(round((1.0 - 0.96) * H))
    y_bot_px = int(round((1.0 - 0.74) * H))
    x_l_px = int(round(0.02 * W))
    x_r_px = int(round(0.46 * W))

    sub_h = y_bot_px - y_top_px
    sub_w = x_r_px - x_l_px

    u_lin = np.linspace(0.0, 1.0, sub_w, dtype=np.float32)
    v_lin = np.linspace(1.0, 0.0, sub_h, dtype=np.float32)  # top = Y_HOOD_MAX (near windshield)
    uu, vv = np.meshgrid(u_lin, v_lin)

    wx = -X_HOOD_MAX + uu * (2.0 * X_HOOD_MAX)
    wy = Y_HOOD_MIN + vv * (Y_HOOD_MAX - Y_HOOD_MIN)

    patch = img[y_top_px:y_bot_px, x_l_px:x_r_px]
    patch[:] = WHITE_RGB

    # Front view reads increasing +wx from left to right!
    # Placed on the forward sloped portion of the hood so it reads clearly in VISTA FRONTAL & 3/4 view!
    m_line1 = render_text_mask(
        wx, wy,
        "GUARDIA",
        x_center=0.0,
        y_bottom=-1.98,
        char_w=0.088,
        char_h=0.135,
        spacing=1.10,
        italic_shear=0.0,
        stroke=0.145,
        aa=0.024,
        arch_drop=0.026,
    )
    m_line2 = render_text_mask(
        wx, wy,
        "REPUBLICANA",
        x_center=0.0,
        y_bottom=-2.20,
        char_w=0.090,
        char_h=0.145,
        spacing=1.06,
        italic_shear=0.0,
        stroke=0.145,
        aa=0.024,
        arch_drop=0.036,
    )
    blend_layer(patch, np.maximum(m_line1, m_line2), BLACK_RGB)


def paint_tailgate_patch(img, W, H):
    """Paint rear tailgate patch (u in [0.54, 0.98], v in [0.74, 0.96]) matching VISTA TRASERA."""
    y_top_px = int(round((1.0 - 0.96) * H))
    y_bot_px = int(round((1.0 - 0.74) * H))
    x_l_px = int(round(0.54 * W))
    x_r_px = int(round(0.98 * W))

    sub_h = y_bot_px - y_top_px
    sub_w = x_r_px - x_l_px

    u_lin = np.linspace(0.0, 1.0, sub_w, dtype=np.float32)
    v_lin = np.linspace(1.0, 0.0, sub_h, dtype=np.float32)  # top = Z_TAIL_MAX
    uu, vv = np.meshgrid(u_lin, v_lin)

    # tx goes from -X_TAIL_MAX (viewer left = +X) to +X_TAIL_MAX (viewer right = -X)
    tx = -X_TAIL_MAX + uu * (2.0 * X_TAIL_MAX)
    tz = Z_TAIL_MIN + vv * (Z_TAIL_MAX - Z_TAIL_MIN)

    patch = img[y_top_px:y_bot_px, x_l_px:x_r_px]
    patch[:] = WHITE_RGB

    # 1. Full-width black tailgate band (z in [0.69, 1.09])
    m_band = smoothstep(0.685, 0.692, tz) * (1.0 - smoothstep(1.085, 1.092, tz))
    blend_layer(patch, m_band, BLACK_RGB)

    # 2. Bold white "GUARDIA REPUBLICANA" across lower half of black tailgate band
    m_txt = render_text_mask(
        tx, tz,
        "GUARDIA REPUBLICANA",
        x_center=0.0,
        y_bottom=0.750,
        char_w=0.068,
        char_h=0.112,
        spacing=1.06,
        italic_shear=0.10,
        stroke=0.125,
        aa=0.025,
    )
    blend_layer(patch, m_txt * m_band, WHITE_RGB)

    # 3. Guardia Republicana crest on upper-right of tailgate (straddling top edge of black band!)
    draw_guardia_crest(patch, tx, tz, cx=+0.52, cz=1.065, radius=0.138)

    # 4. Subtle vertical tailgate shutline seams on far left & right
    for sx_seam in (-0.77, +0.77):
        m_s = (1.0 - smoothstep(0.002, 0.006, np.abs(tx - sx_seam))) * 0.50
        blend_layer(patch, m_s, SEAM_RGB)


def generate_livery_texture(out_path):
    """Generate 2048x2048 Guardia Republicana pickup livery PNG."""
    W, H = 2048, 2048
    img = np.empty((H, W, 3), dtype=np.float32)
    img[:] = WHITE_RGB

    paint_side_strip(img, W, H, v0=0.02, v1=0.34, is_left=True)
    paint_side_strip(img, W, H, v0=0.38, v1=0.70, is_left=False)
    paint_hood_patch(img, W, H)
    paint_tailgate_patch(img, W, H)

    save_png(out_path, img)
    print(f"Generated livery texture: {out_path} ({W}x{H})")


def generate_mesh_grate_texture(out_path):
    """
    Generate a crisp 512x512 tileable RGBA diamond wire-mesh grate texture
    for the riot-control window protection cages (windshield, side doors, rear cab window).
    Uses alpha=1.0 on the black steel diamond wires and alpha=0.0 in the openings.
    """
    S = 512
    u = np.linspace(0.0, 1.0, S, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, S, endpoint=False, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    # 8x8 diamond cells per tile (elongated slightly vertically for authentic expanded metal mesh!)
    nx = 8.0
    ny = 6.0
    p1 = (uu * nx + vv * ny) % 1.0
    p2 = (uu * nx - vv * ny) % 1.0

    d1 = np.minimum(p1, 1.0 - p1)
    d2 = np.minimum(p2, 1.0 - p2)
    d_wire = np.minimum(d1, d2)

    # Wire half-thickness in cell units (~13% of pitch -> crisp bold protective steel mesh!)
    wire_r = 0.135
    alpha = 1.0 - smoothstep(wire_r - 0.025, wire_r + 0.025, d_wire)

    # Metallic dark steel wire shading (slightly brighter ridge down the center of each wire)
    ridge = 1.0 - smoothstep(0.0, wire_r * 0.75, d_wire)
    c_base = np.array([0.055, 0.060, 0.068], dtype=np.float32)
    c_hi   = np.array([0.165, 0.175, 0.190], dtype=np.float32)

    rgba = np.zeros((S, S, 4), dtype=np.float32)
    rgba[..., :3] = c_base[None, None, :] + (c_hi - c_base)[None, None, :] * ridge[..., None]
    rgba[..., 3] = alpha

    save_png(out_path, rgba)
    print(f"Generated wire mesh grate texture: {out_path} ({S}x{S} RGBA)")


if __name__ == "__main__":
    base = os.path.dirname(os.path.abspath(__file__))
    tex_dir = os.path.join(base, "textures")
    generate_livery_texture(os.path.join(tex_dir, "guardia_republicana_livery.png"))
    generate_mesh_grate_texture(os.path.join(tex_dir, "window_mesh_grate.png"))
