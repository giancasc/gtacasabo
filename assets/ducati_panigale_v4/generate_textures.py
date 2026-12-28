"""
Procedural Texture Generator for 2025/2026 Ducati Panigale V4 S (7th Gen)
Uses pure NumPy + Blender's bpy.data.images (zero external dependencies).
"""
import os
import math
import numpy as np
import bpy


# Crisp 5x7 pixel bitmap font for clean side-fairing & dashboard graphics
FONT_5X7 = {
    'A': ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    'C': ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    'D': ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    'E': ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    'G': ["01111", "10000", "10000", "10111", "10001", "10001", "01111"],
    'I': ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    'K': ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    'L': ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    'M': ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
    'N': ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    'O': ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    'P': ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    'R': ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    'S': ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    'T': ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    'U': ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    'V': ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    ' ': ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    '0': ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    '1': ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    '2': ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    '3': ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    '4': ["10010", "10010", "10010", "11111", "00010", "00010", "00010"],
    '5': ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    '6': ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    '7': ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    '8': ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    '9': ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
}


def save_rgba_png(arr_uint8, filepath):
    """Save HxWx4 uint8 RGBA array (row 0 = top) to PNG via Blender image API."""
    h, w, _ = arr_uint8.shape
    # Blender images store pixels bottom-up as float32 RGBA
    flipped = np.flipud(arr_uint8).astype(np.float32) / 255.0
    name = "__tmp_gen_" + os.path.basename(filepath)
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(flipped.ravel())
    img.filepath_raw = filepath
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def draw_text(img, text, x0, y0, scale_x, scale_y, color, italic_skew=0.18, mirror_x=False):
    """Draw anti-aliased crisp slanted motorsport typography onto HxWx4 uint8 array."""
    h, w, _ = img.shape
    col = np.array(color, dtype=np.uint8)
    char_advance = int(round(6.2 * scale_x))
    total_w = len(text) * char_advance

    for ci, ch in enumerate(text):
        glyph = FONT_5X7.get(ch.upper())
        if not glyph:
            continue
        gx_base = ci * char_advance
        for row_i, row_str in enumerate(glyph):
            for col_i, bit in enumerate(row_str):
                if bit != '1':
                    continue
                # Skew right at top (row_i = 0) for motorsport italic speed feel
                skew_px = int(round((6 - row_i) * scale_y * italic_skew))
                px_start = gx_base + int(round(col_i * scale_x)) + skew_px
                px_end = px_start + max(1, int(round(scale_x * 1.05)))
                py_start = y0 + int(round(row_i * scale_y))
                py_end = py_start + max(1, int(round(scale_y * 1.05)))

                if mirror_x:
                    rx0 = x0 + (total_w - px_end)
                    rx1 = x0 + (total_w - px_start)
                else:
                    rx0 = x0 + px_start
                    rx1 = x0 + px_end

                rx0 = max(0, min(w, rx0))
                rx1 = max(0, min(w, rx1))
                py0 = max(0, min(h, py_start))
                py1 = max(0, min(h, py_end))
                if rx1 > rx0 and py1 > py0:
                    img[py0:py1, rx0:rx1] = col


def generate_carbon_textures(tex_dir):
    """2x2 twill carbon fiber weave albedo + bump."""
    sz = 512
    yy, xx = np.mgrid[0:sz, 0:sz]
    cell = 8
    cx = (xx // cell) % 4
    cy = (yy // cell) % 4
    fx = (xx % cell) / float(cell)
    fy = (yy % cell) / float(cell)

    # 2x2 twill pattern: warp over 2, weft over 2, shifted by 1 each row
    warp = ((cx + cy) % 4) < 2
    profile_x = np.sin(fx * math.pi)
    profile_y = np.sin(fy * math.pi)

    shade = np.where(warp, 0.42 + 0.58 * profile_x, 0.25 + 0.45 * profile_y)
    # Subtle micro-fiber lines
    micro = np.where(warp, 0.05 * np.sin(fy * math.pi * 6.0), 0.05 * np.sin(fx * math.pi * 6.0))
    val = np.clip(shade + micro, 0.0, 1.0)

    albedo = np.zeros((sz, sz, 4), dtype=np.uint8)
    base_c = (18 + val * 44).astype(np.uint8)
    albedo[:, :, 0] = base_c
    albedo[:, :, 1] = np.clip(base_c.astype(np.int32) + 1, 0, 255).astype(np.uint8)
    albedo[:, :, 2] = np.clip(base_c.astype(np.int32) + 3, 0, 255).astype(np.uint8)
    albedo[:, :, 3] = 255

    bump = np.zeros((sz, sz, 4), dtype=np.uint8)
    bval = (val * 255).astype(np.uint8)
    bump[:, :, 0] = bval
    bump[:, :, 1] = bval
    bump[:, :, 2] = bval
    bump[:, :, 3] = 255

    save_rgba_png(albedo, os.path.join(tex_dir, "ducati_carbon_albedo.png"))
    save_rgba_png(bump, os.path.join(tex_dir, "ducati_carbon_bump.png"))


def generate_seat_bump(tex_dir):
    """Perforated Alcantara race-grip seat bump map."""
    sz = 512
    yy, xx = np.mgrid[0:sz, 0:sz]
    # Hexagonal micro-perforations + subtle grain
    rng = np.random.default_rng(42)
    grain = rng.normal(0.72, 0.06, (sz, sz))
    step = 10
    row_shift = ((yy // step) % 2) * (step // 2)
    dx = ((xx + row_shift) % step) - step * 0.5
    dy = (yy % step) - step * 0.5
    dist = np.sqrt(dx * dx + dy * dy)
    dimple = np.clip((dist - 1.6) / 1.4, 0.0, 1.0)
    val = np.clip(grain * (0.42 + 0.58 * dimple), 0.0, 1.0)

    bump = np.zeros((sz, sz, 4), dtype=np.uint8)
    bv = (val * 255).astype(np.uint8)
    bump[:, :, 0] = bv
    bump[:, :, 1] = bv
    bump[:, :, 2] = bv
    bump[:, :, 3] = 255
    save_rgba_png(bump, os.path.join(tex_dir, "ducati_seat_bump.png"))


def generate_tire_bump(tex_dir):
    """Pirelli Diablo Supercorsa SP lightning-bolt tread bump map."""
    w, h = 512, 512
    u = np.linspace(0.0, 1.0, w)[None, :]   # across tire width
    v = np.linspace(0.0, 1.0, h)[:, None]   # around circumference

    val = np.full((h, w), 0.85, dtype=np.float32)
    # 12 lightning-bolt grooves around circumference, alternating left/right shoulders
    for k in range(12):
        vc = (k + 0.5) / 12.0
        for side in (-1, 1):
            # Diagonal flash groove on shoulder (u in 0.18..0.44 or 0.56..0.82)
            u_center = 0.5 + side * (0.14 + 0.22 * np.clip((v - vc + 0.035) / 0.065, 0.0, 1.0))
            in_v = np.abs(v - vc) < 0.030
            dist_u = np.abs(u - u_center)
            groove = in_v & (dist_u < 0.014)
            val[groove] = 0.18
            # Secondary short outer flash
            vc2 = (vc + 0.042) % 1.0
            u_center2 = 0.5 + side * (0.28 + 0.14 * np.clip((v - vc2 + 0.020) / 0.040, 0.0, 1.0))
            in_v2 = np.abs(v - vc2) < 0.018
            groove2 = in_v2 & (np.abs(u - u_center2) < 0.011)
            val[groove2] = 0.22

    # Smooth rubber micro-roughness
    rng = np.random.default_rng(7)
    val = np.clip(val + rng.normal(0.0, 0.025, (h, w)), 0.0, 1.0)
    bump = np.zeros((h, w, 4), dtype=np.uint8)
    bv = (val * 255).astype(np.uint8)
    bump[:, :, 0] = bv
    bump[:, :, 1] = bv
    bump[:, :, 2] = bv
    bump[:, :, 3] = 255
    save_rgba_png(bump, os.path.join(tex_dir, "ducati_tire_bump.png"))


def generate_livery_textures(tex_dir):
    """
    2025/2026 Ducati Panigale V4 S side-projected livery map.
    UV bounds match build_part1_chassis.py:
      U = (Y - (-0.95)) / (1.05 - (-0.95))  => U=0 front nose, U=1 rear tail
      V = (Z - 0.10) / (1.10 - 0.10)        => V=0 bottom belly, V=1 top windscreen
    Note: image row 0 is V=1 (top), row H-1 is V=0 (bottom).
    """
    w, h = 2048, 1024
    # Base: Ducati Rosso Corsa (#C60B16)
    img = np.zeros((h, w, 4), dtype=np.uint8)
    img[:, :, 0] = 200
    img[:, :, 1] = 12
    img[:, :, 2] = 20
    img[:, :, 3] = 255

    # Roughness map (glossy clearcoat red vs satin black lower chin/accents)
    rough = np.full((h, w, 4), 48, dtype=np.uint8)
    rough[:, :, 3] = 255

    uu = np.linspace(0.0, 1.0, w)[None, :]
    vv = np.linspace(1.0, 0.0, h)[:, None]  # top row is V=1.0

    # 1) Satin-Black Sculpted Lower Belly Pan / Chin Scoop (sweeps cleanly up at rear!)
    # Y in [-0.55 .. +0.35] => U in [0.20 .. 0.65], Z below ~0.275 rising gently forward/aft
    belly_line = 0.175 + 0.035 * np.sin(np.clip((uu - 0.18) / 0.48, 0.0, 1.0) * math.pi)
    # Slight upward sweep near front wheel arch
    belly_line = belly_line + 0.035 * np.exp(-(((uu - 0.24) / 0.08) ** 2))
    is_belly = (vv < belly_line) & (uu > 0.14) & (uu < 0.72)
    img[is_belly] = [24, 25, 28, 255]
    rough[is_belly, :3] = 125

    # 2) Subtle Satin-Silver / White Accent Pinstripe along the red/black belly separation
    is_stripe = (np.abs(vv - belly_line) < 0.0045) & (uu > 0.20) & (uu < 0.64)
    img[is_stripe] = [232, 234, 238, 255]
    rough[is_stripe, :3] = 65

    # 3) Sleek Italian Tricolore micro-ribbon accent on upper fairing cheek (subtle factory touch)
    tr_mask = (uu > 0.28) & (uu < 0.38)
    tr_slope = 0.565 + (uu - 0.28) * 0.22
    g_band = tr_mask & (vv > tr_slope + 0.005) & (vv <= tr_slope + 0.011)
    w_band = tr_mask & (vv > tr_slope - 0.001) & (vv <= tr_slope + 0.005)
    r_band = tr_mask & (vv > tr_slope - 0.007) & (vv <= tr_slope - 0.001)
    img[g_band] = [18, 138, 56, 255]
    img[w_band] = [245, 246, 248, 255]
    img[r_band] = [215, 16, 26, 255]

    # 4) Crisp White "DUCATI" wordmark on upper-mid fairing (Y around -0.45..-0.18 => U=0.25..0.385, Z around 0.63 => V=0.53)
    # Row y_px = int((1.0 - V) * h)
    draw_text(img, "DUCATI", x0=490, y0=468, scale_x=6.8, scale_y=6.2, color=(244, 246, 248, 255), italic_skew=0.22)
    # "PANIGALE V4 S" crisp smaller line directly below on mid-fairing
    draw_text(img, "PANIGALE V4 S", x0=496, y0=524, scale_x=2.7, scale_y=2.6, color=(236, 238, 242, 255), italic_skew=0.20)

    # 5) Subtle white "DUCATI" crest on lower black belly pan
    draw_text(img, "DUCATI", x0=680, y0=866, scale_x=5.0, scale_y=4.4, color=(225, 228, 232, 255), italic_skew=0.20)

    # 6) Subtle "V4 S" badge on upper tail cowl (Y around +0.55..+0.70 => U=0.75..0.82, Z around 0.90 => V=0.80)
    draw_text(img, "V4 S", x0=1510, y0=195, scale_x=4.2, scale_y=3.8, color=(244, 246, 248, 255), italic_skew=0.22)

    save_rgba_png(img, os.path.join(tex_dir, "ducati_livery_albedo.png"))
    save_rgba_png(rough, os.path.join(tex_dir, "ducati_livery_roughness.png"))


def generate_tft_dash(tex_dir):
    """6.9-inch 2025/2026 Ducati Panigale V4 MotoGP-style widescreen TFT dashboard texture."""
    w, h = 512, 224
    img = np.zeros((h, w, 4), dtype=np.uint8)
    img[:, :, 0] = 10
    img[:, :, 1] = 12
    img[:, :, 2] = 18
    img[:, :, 3] = 255

    # Subtle outer bezel border
    img[:6, :] = [35, 38, 46, 255]
    img[-6:, :] = [35, 38, 46, 255]
    img[:, :6] = [35, 38, 46, 255]
    img[:, -6:] = [35, 38, 46, 255]

    # Top sweeping MotoGP RPM bar (green -> amber -> Ducati racing red!)
    for i in range(36):
        x0 = 26 + i * 13
        x1 = x0 + 9
        y0 = 20 + max(0, int((10 - i) * 1.4))
        y1 = y0 + 22
        if i < 20:
            col = [40, 220, 120, 255]
        elif i < 28:
            col = [255, 185, 25, 255]
        else:
            col = [255, 28, 35, 255]
        img[y0:y1, x0:x1] = col

    # Center large gear indicator "4" inside red accent frame
    img[76:172, 206:292] = [26, 28, 36, 255]
    img[76:80, 206:292] = [235, 25, 35, 255]
    img[168:172, 206:292] = [235, 25, 35, 255]
    draw_text(img, "4", x0=224, y0=92, scale_x=10.0, scale_y=9.5, color=(255, 255, 255, 255), italic_skew=0.12)

    # Speed readout "299" on left
    draw_text(img, "299", x0=36, y0=98, scale_x=6.5, scale_y=6.5, color=(245, 248, 255, 255), italic_skew=0.14)
    draw_text(img, "KMH", x0=44, y0=152, scale_x=2.4, scale_y=2.2, color=(140, 150, 170, 255), italic_skew=0.10)

    # Right telemetry stack: "RACE A", "DTC 2", "DWC 1"
    draw_text(img, "RACE A", x0=322, y0=84, scale_x=3.4, scale_y=3.2, color=(255, 45, 45, 255), italic_skew=0.12)
    draw_text(img, "DTC 2", x0=322, y0=122, scale_x=2.8, scale_y=2.6, color=(80, 210, 255, 255), italic_skew=0.08)
    draw_text(img, "DWC 1", x0=322, y0=152, scale_x=2.8, scale_y=2.6, color=(255, 200, 60, 255), italic_skew=0.08)

    # Bottom Ducati status strip
    draw_text(img, "DUCATI PANIGALE V4 S", x0=116, y0=188, scale_x=2.2, scale_y=2.0, color=(190, 195, 210, 255), italic_skew=0.15)

    save_rgba_png(img, os.path.join(tex_dir, "ducati_tft_dash.png"))


def generate_all(tex_dir):
    os.makedirs(tex_dir, exist_ok=True)
    generate_carbon_textures(tex_dir)
    generate_seat_bump(tex_dir)
    generate_tire_bump(tex_dir)
    generate_livery_textures(tex_dir)
    generate_tft_dash(tex_dir)
    print(f"Generated all Ducati Panigale V4 S textures in: {tex_dir}")
