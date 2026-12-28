"""
Procedural 3D Character Builder: Personaje Anuel (Unique NPC)
Built 100% from scratch in Blender 5.3 with exact 17-bone game rig & PBR textures.

Outputs:
  - assets/personaje_anuel/personaje_anuel.blend
  - assets/models/personaje_anuel.glb
  - Optional turnaround + close-up + pose verification renders via --render-dir <path>
"""

import os
import sys
import math
import zlib
import struct
import argparse
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

# ---------------------------------------------------------------------------
# PATHS & EXACT 17-BONE SPECIFICATION (MATCHES src/humanoid.js BONE_DEFS)
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
BLEND_PATH = os.path.join(SCRIPT_DIR, "personaje_anuel.blend")
GLB_PATH = os.path.join(REPO_ROOT, "assets", "models", "personaje_anuel.glb")

# (name, parent, head_xyz, tail_xyz, use_connect)
# Character faces -Y in Blender (+Z in Three.js via export_yup=True).
# Note game convention: L = -X (viewer's left in front view), R = +X (viewer's right).
BONE_SPEC = [
    ("hips",      None,        ( 0.00,  0.00, 0.88), ( 0.00,  0.00, 1.10), False),
    ("spine",     "hips",      ( 0.00,  0.00, 1.10), ( 0.00,  0.00, 1.38), True),
    ("chest",     "spine",     ( 0.00,  0.00, 1.38), ( 0.00,  0.00, 1.58), True),
    ("neck",      "chest",     ( 0.00,  0.00, 1.58), ( 0.00,  0.00, 1.72), True),
    ("head",      "neck",      ( 0.00,  0.00, 1.72), ( 0.00,  0.00, 1.92), True),
    ("upperArmL", "chest",     (-0.31,  0.00, 1.50), (-0.31,  0.00, 1.20), False),
    ("lowerArmL", "upperArmL", (-0.31,  0.00, 1.20), (-0.31,  0.00, 0.93), True),
    ("handL",     "lowerArmL", (-0.31,  0.00, 0.93), (-0.31,  0.00, 0.79), True),
    ("upperArmR", "chest",     ( 0.31,  0.00, 1.50), ( 0.31,  0.00, 1.20), False),
    ("lowerArmR", "upperArmR", ( 0.31,  0.00, 1.20), ( 0.31,  0.00, 0.93), True),
    ("handR",     "lowerArmR", ( 0.31,  0.00, 0.93), ( 0.31,  0.00, 0.79), True),
    ("thighL",    "hips",      (-0.14,  0.00, 0.84), (-0.14,  0.00, 0.44), False),
    ("shinL",     "thighL",    (-0.14,  0.00, 0.44), (-0.14,  0.00, 0.06), True),
    ("footL",     "shinL",     (-0.14,  0.00, 0.06), (-0.14, -0.16, 0.02), True),
    ("thighR",    "hips",      ( 0.14,  0.00, 0.84), ( 0.14,  0.00, 0.44), False),
    ("shinR",     "thighR",    ( 0.14,  0.00, 0.44), ( 0.14,  0.00, 0.06), True),
    ("footR",     "shinR",     ( 0.14,  0.00, 0.06), ( 0.14, -0.16, 0.02), True),
]


# ---------------------------------------------------------------------------
# MATH & PNG / NOISE UTILITIES
# ---------------------------------------------------------------------------
def smoothstep(edge0, edge1, x):
    if abs(edge1 - edge0) <= 1e-9:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def np_smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def save_png(filepath, arr_uint8):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    arr = np.ascontiguousarray(arr_uint8, dtype=np.uint8)
    h, w, c = arr.shape
    color_type = 6 if c == 4 else 2
    raw_rows = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw_rows, level=6))
        + chunk(b"IEND", b"")
    )
    with open(filepath, "wb") as f:
        f.write(png)


def tileable_fbm(h, w, seed=0, octaves=(4, 8, 16, 32), weights=(0.40, 0.30, 0.20, 0.10)):
    """Smooth tileable 2D value-noise FBM in [0, 1]."""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), dtype=np.float32)
    ys = np.linspace(0.0, 1.0, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0.0, 1.0, w, endpoint=False, dtype=np.float32)
    for freq, amp in zip(octaves, weights):
        grid = rng.random((freq, freq), dtype=np.float32)
        gy, gx = ys * freq, xs * freq
        y0 = np.floor(gy).astype(np.int32) % freq
        x0 = np.floor(gx).astype(np.int32) % freq
        y1 = (y0 + 1) % freq
        x1 = (x0 + 1) % freq
        fy = (gy - np.floor(gy))[:, None]
        fx = (gx - np.floor(gx))[None, :]
        fy = fy * fy * (3.0 - 2.0 * fy)
        fx = fx * fx * (3.0 - 2.0 * fx)
        c00 = grid[y0[:, None], x0[None, :]]
        c10 = grid[y0[:, None], x1[None, :]]
        c01 = grid[y1[:, None], x0[None, :]]
        c11 = grid[y1[:, None], x1[None, :]]
        out += ((c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy) * amp
    out -= out.min()
    if out.max() > 1e-6:
        out /= out.max()
    return out


def height_to_normal_map(hmap, strength=2.5):
    """Convert [0..1] float heightmap (H, W) into tangent-space RGB uint8 normal map."""
    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(hmap)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len
    rgb = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def sd_segment(px, py, ax, ay, bx, by):
    """Vectorized 2D signed/unsigned distance from grid (px, py) to segment (a, b)."""
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = bax * bax + bay * bay + 1e-12
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


def draw_polyline_dist(px, py, pts):
    """Minimum distance from grid (px, py) to a polyline of (x, y) tuples."""
    d = np.full_like(px, 1e9, dtype=np.float32)
    for i in range(len(pts) - 1):
        d = np.minimum(d, sd_segment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]))
    return d


# ---------------------------------------------------------------------------
# PROCEDURAL PBR TEXTURE GENERATION (CRISP, <= 1024x1024)
# ---------------------------------------------------------------------------
def generate_textures():
    os.makedirs(TEX_DIR, exist_ok=True)
    paths = {}
    rng = np.random.default_rng(2026)

    # =====================================================================
    # 1. ANUEL SKIN + FADE + FULL BEARD BASE + NECK & HAND TATTOOS (1024x1024)
    # UV layout:
    #   V in [0.22, 1.00]: Head & Neck (Z in [1.545, 1.915], U=0.5 front, 0.25 -X, 0.75 +X, 0/1 back)
    #   V in [0.00, 0.22]: Hands!
    #      U in [0.05..0.48]: Dorsal (back of hand + fingers) -> DARK INK HAND TATTOOS!
    #      U in [0.52..0.95]: Palmar (palm & inside of fingers) -> clean warm tan skin!
    # =====================================================================
    N = 1024
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    u = xx / float(N)
    v = 1.0 - (yy / float(N))
    fbm_s = tileable_fbm(N, N, seed=11, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))

    z_uv = 1.545 + (v - 0.22) / 0.78 * (1.915 - 1.545)
    head_zone = (v >= 0.22).astype(np.float32)
    hand_zone = (v < 0.22).astype(np.float32)

    # Warm tan/olive Latino skin tone matching reference (#C79272 -> sRGB 199, 146, 114)
    skin = np.zeros((N, N, 3), dtype=np.float32)
    skin[:, :, 0] = 200.0
    skin[:, :, 1] = 148.0
    skin[:, :, 2] = 115.0

    mottle = (fbm_s - 0.5) * 8.0 + rng.normal(0.0, 1.1, (N, N)).astype(np.float32)
    skin[:, :, 0] += mottle * 0.90
    skin[:, :, 1] += mottle * 0.75
    skin[:, :, 2] += mottle * 0.65

    du = u - 0.5
    abs_du = np.abs(du)

    # Healthy cheek & nose warmth
    cheek = (
        np.exp(-(((du + 0.085) / 0.052) ** 2 + ((z_uv - 1.740) / 0.024) ** 2))
        + np.exp(-(((du - 0.085) / 0.052) ** 2 + ((z_uv - 1.740) / 0.024) ** 2))
        + 0.60 * np.exp(-((du / 0.028) ** 2 + ((z_uv - 1.736) / 0.018) ** 2))
    ) * head_zone
    skin[:, :, 0] += cheek * 9.0
    skin[:, :, 1] -= cheek * 3.5
    skin[:, :, 2] -= cheek * 5.0

    # Under-jaw shadow on upper neck
    neck_sh = np.clip((1.662 - z_uv) / 0.055, 0.0, 1.0) * head_zone
    skin *= (1.0 - 0.14 * neck_sh)[:, :, None]

    # Thick dark eyebrows (slightly peeking at top of white cat-eye frames)
    brow = (
        np.exp(-(((du + 0.064) / 0.036) ** 2 + ((z_uv - 1.790) / 0.0065) ** 2))
        + np.exp(-(((du - 0.064) / 0.036) ** 2 + ((z_uv - 1.790) / 0.0065) ** 2))
    ) * head_zone
    brow_col = np.array([26.0, 22.0, 20.0], dtype=np.float32)
    skin = skin * (1.0 - 0.85 * brow[:, :, None]) + brow_col[None, None, :] * (0.85 * brow[:, :, None])

    # Sculpted mouth & natural warm lips (Z = 1.694..1.710)
    lip_u = np.exp(-((du / 0.043) ** 2 + ((z_uv - 1.706) / 0.0046) ** 2))
    lip_l = np.exp(-((du / 0.039) ** 2 + ((z_uv - 1.695) / 0.0054) ** 2))
    lip_m = np.clip(lip_u + lip_l, 0.0, 1.0) * head_zone
    lip_col = np.array([154.0, 96.0, 84.0], dtype=np.float32)
    skin = skin * (1.0 - 0.72 * lip_m[:, :, None]) + lip_col[None, None, :] * (0.72 * lip_m[:, :, None])
    mouth_crease = np.exp(-((du / 0.042) ** 2 + ((z_uv - 1.701) / 0.0020) ** 2)) * head_zone
    skin *= (1.0 - 0.45 * mouth_crease)[:, :, None]

    # Full crisp trimmed dark black beard & mustache base on skin (paired with 3D beard shell!)
    # Clean sharp curved cheek line + full sideburns connecting to hair + crisp neck trim
    cheek_top = 1.698 + 0.068 * np.clip((abs_du - 0.055) / 0.165, 0.0, 1.0) ** 1.05
    jaw_bot = 1.635 + 0.040 * np.clip((abs_du - 0.050) / 0.175, 0.0, 1.0) ** 1.15
    horiz_env = np.clip((0.235 - abs_du) / 0.022, 0.0, 1.0)
    upper_env = np.clip((cheek_top - z_uv) / 0.010, 0.0, 1.0)
    lower_env = np.clip((z_uv - jaw_bot) / 0.010, 0.0, 1.0)
    beard_base = horiz_env * upper_env * lower_env

    # Full mustache connecting neatly around lips
    stache = (
        np.exp(-((du / 0.064) ** 2))
        * np.clip((1.725 - z_uv) / 0.005, 0.0, 1.0)
        * np.clip((z_uv - 1.708) / 0.004, 0.0, 1.0)
    )
    chin_full = np.exp(-((du / 0.088) ** 2 + ((z_uv - 1.668) / 0.028) ** 2))
    soul_patch = np.exp(-((du / 0.022) ** 2 + ((z_uv - 1.688) / 0.009) ** 2))
    mouth_cut = np.exp(-((du / 0.046) ** 2 + ((z_uv - 1.701) / 0.0095) ** 2))

    beard_mask = np.clip(
        np.maximum(beard_base, np.maximum(stache, np.maximum(chin_full * 0.96, soul_patch * 0.90)))
        * (1.0 - 0.96 * mouth_cut),
        0.0, 1.0
    ) * head_zone

    # Tapered hair fade above ears (sides U ~ 0.18..0.32 & 0.68..0.82) & back nape (U < 0.18 or U > 0.82)
    is_back_or_side = np_smoothstep(0.15, 0.22, abs_du)
    nape_line = 1.698 + 0.032 * np.exp(-(((abs_du - 0.25) / 0.065) ** 2))  # arcs neatly over ears, lower at back nape!
    fade_mask = (
        np_smoothstep(nape_line - 0.012, nape_line + 0.048, z_uv)
        * is_back_or_side
        * head_zone
    )
    # Sideburn fade connecting temples down into beard
    sideburn = (
        np.exp(-(((abs_du - 0.212) / 0.022) ** 2))
        * np_smoothstep(1.705, 1.730, z_uv)
        * np_smoothstep(1.820, 1.785, z_uv)
        * head_zone
    )
    hair_skin_mask = np.clip(np.maximum(beard_mask * 0.94, np.maximum(fade_mask * 0.90, sideburn * 0.86)), 0.0, 1.0)
    stip = 0.80 + 0.20 * (rng.random((N, N)).astype(np.float32))
    dark_hair = np.array([20.0, 19.0, 19.0], dtype=np.float32)
    skin = skin * (1.0 - hair_skin_mask[:, :, None] * stip[:, :, None]) + dark_hair[None, None, :] * (hair_skin_mask[:, :, None] * stip[:, :, None])

    # NECK TATTOOS (organic shaded black-grey ink script/rose below ears — NO grid pattern!)
    # Sides of neck are around abs_du ~ 0.21..0.32, Z ~ 1.640..1.718
    neck_tat_env = (
        np.exp(-(((abs_du - 0.262) / 0.056) ** 2))
        * np_smoothstep(1.628, 1.648, z_uv)
        * np_smoothstep(1.724, 1.700, z_uv)
        * (1.0 - beard_mask)
        * head_zone
    )
    fbm_tat = tileable_fbm(N, N, seed=79, octaves=(12, 24, 48, 96), weights=(0.35, 0.30, 0.20, 0.15))
    # Organic curved script/wing ink bands using domain-warped FBM
    warp_a = (abs_du - 0.262) * 32.0 + (fbm_tat - 0.5) * 4.5
    warp_z = (z_uv - 1.675) * 58.0 + (fbm_s - 0.5) * 3.8
    swirl = np.exp(-((np.sin(warp_a + warp_z * 0.55) * 0.85) ** 2) * 5.5) * (0.45 + 0.55 * fbm_tat)
    shade_cloud = np_smoothstep(0.42, 0.72, fbm_tat) * 0.42
    neck_ink = np.clip(swirl * 0.65 + shade_cloud, 0.0, 0.78) * neck_tat_env
    # Crisp small ink detail right behind/below earlobe (matches side view!)
    ear_motif = (
        np.exp(-(((abs_du - 0.244) / 0.014) ** 2 + ((z_uv - 1.705) / 0.010) ** 2))
        * np_smoothstep(0.35, 0.65, fbm_tat)
        * head_zone
    )
    neck_ink = np.clip(neck_ink + ear_motif * 0.65, 0.0, 0.72)
    ink_col = np.array([38.0, 42.0, 46.0], dtype=np.float32)
    skin = skin * (1.0 - neck_ink[:, :, None]) + ink_col[None, None, :] * neck_ink[:, :, None]

    # HAND TATTOOS (dorsal backs of hands & fingers in U in [0.05..0.48], V in [0.02..0.20])
    # V ~ 0.12..0.19 = back of palm/hand; V ~ 0.03..0.12 = upper fingers/knuckles
    dorsal_u = np_smoothstep(0.06, 0.11, u) * np_smoothstep(0.47, 0.42, u)
    hand_back_v = np_smoothstep(0.085, 0.115, v) * np_smoothstep(0.205, 0.180, v)
    finger_tat_v = np_smoothstep(0.035, 0.055, v) * np_smoothstep(0.110, 0.088, v)

    # Bold rose/ornamental dark-grey ink covering back of hand
    cu, cv = (u - 0.265) / 0.14, (v - 0.148) / 0.042
    rad_t = np.sqrt(cu * cu + cv * cv)
    ang_t = np.arctan2(cv, cu)
    rose_petals = 0.5 + 0.5 * np.sin(rad_t * 22.0 - np.sin(ang_t * 5.0) * 1.4 + fbm_s * 3.5)
    scroll_lines = 0.5 + 0.5 * np.cos(u * 95.0 + np.sin(v * 130.0) * 1.8)
    hand_tat = (
        np.clip(0.35 + 0.65 * (rose_petals * 0.65 + scroll_lines * 0.45), 0.0, 1.0)
        * np.exp(-(rad_t ** 2) * 0.85)
        * dorsal_u * hand_back_v * hand_zone
    )
    # Finger knuckle ink symbols (small dark gothic motifs on fingers!)
    finger_glyphs = (
        (0.5 + 0.5 * np.sin(u * 140.0) * np.cos(v * 180.0))
        * dorsal_u * finger_tat_v * hand_zone * 0.72
    )
    total_hand_ink = np.clip(hand_tat * 0.84 + finger_glyphs * 0.68, 0.0, 0.82)
    skin = skin * (1.0 - total_hand_ink[:, :, None]) + ink_col[None, None, :] * total_hand_ink[:, :, None]

    # Subtle knuckle warmth on palms
    palmar_u = np_smoothstep(0.52, 0.56, u)
    palm_warm = np.exp(-(((v - 0.11) / 0.04) ** 2)) * palmar_u * hand_zone
    skin[:, :, 0] += palm_warm * 7.0
    skin[:, :, 1] -= palm_warm * 3.0

    paths["skin_albedo"] = os.path.join(TEX_DIR, "anuel_skin_albedo.png")
    save_png(paths["skin_albedo"], np.clip(skin, 0, 255).astype(np.uint8))

    skin_rough = np.clip(0.54 + hair_skin_mask[::2, ::2] * 0.24 - lip_m[::2, ::2] * 0.14, 0.38, 0.82)
    paths["skin_roughness"] = os.path.join(TEX_DIR, "anuel_skin_roughness.png")
    save_png(paths["skin_roughness"], np.repeat((skin_rough * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # =====================================================================
    # 2. CREAM LEATHER VARSITY BOMBER JACKET (1024x1024 albedo, 512x512 rough + normal)
    # V in [0.00, 0.14]: Vertical knit ribbing (collar, cuffs, waist hem)
    # V in [0.14, 1.00]: Supple cream/ivory lambskin leather with subtle seams
    # =====================================================================
    fbm_j = tileable_fbm(N, N, seed=22, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))
    pebble = tileable_fbm(N, N, seed=23, octaves=(64, 128), weights=(0.60, 0.40))
    rib_mask = np.clip((0.14 - v) / 0.012, 0.0, 1.0)
    rib_wave = np.sin(u * 2.0 * math.pi * 110.0)

    # Warm cream / ivory leather (#ECE8DC -> sRGB 236, 232, 220)
    leather_base = np.array([236.0, 232.0, 220.0], dtype=np.float32)
    rib_base = np.array([224.0, 219.0, 206.0], dtype=np.float32)

    tone_leather = 1.0 + (fbm_j - 0.5) * 0.045 + (pebble - 0.5) * 0.018
    # Subtle back center seam (u ~ 0.0 / 1.0) and side seams (u ~ 0.25, 0.75)
    seam_c = np.exp(-((np.minimum(u, 1.0 - u)) / 0.0035) ** 2) * (1.0 - rib_mask)
    seam_s = (np.exp(-((u - 0.25) / 0.0035) ** 2) + np.exp(-((u - 0.75) / 0.0035) ** 2)) * (1.0 - rib_mask)
    seam_rib = np.exp(-((v - 0.142) / 0.0035) ** 2)
    tone_leather -= (seam_c * 0.045 + seam_s * 0.032 + seam_rib * 0.055)

    tone_rib = 0.96 + 0.055 * (0.5 + 0.5 * rib_wave) + (fbm_j - 0.5) * 0.025
    j_col = (
        leather_base[None, None, :] * tone_leather[:, :, None] * (1.0 - rib_mask[:, :, None])
        + rib_base[None, None, :] * tone_rib[:, :, None] * rib_mask[:, :, None]
    )
    paths["jacket_albedo"] = os.path.join(TEX_DIR, "anuel_jacket_albedo.png")
    save_png(paths["jacket_albedo"], np.clip(j_col, 0, 255).astype(np.uint8))

    M = 512
    j_rough = (
        (0.50 + (fbm_j[::2, ::2] - 0.5) * 0.08 + (pebble[::2, ::2] - 0.5) * 0.05) * (1.0 - rib_mask[::2, ::2])
        + (0.86 + 0.04 * (0.5 - 0.5 * rib_wave[::2, ::2])) * rib_mask[::2, ::2]
    )
    paths["jacket_roughness"] = os.path.join(TEX_DIR, "anuel_jacket_roughness.png")
    save_png(paths["jacket_roughness"], np.repeat((np.clip(j_rough, 0.35, 0.94) * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # Leather + rib height -> normal map
    j_height = (
        (0.50 + (pebble[::2, ::2] - 0.5) * 0.16 - seam_c[::2, ::2] * 0.25 - seam_s[::2, ::2] * 0.18 - seam_rib[::2, ::2] * 0.30)
        * (1.0 - rib_mask[::2, ::2])
        + (0.50 + 0.32 * rib_wave[::2, ::2]) * rib_mask[::2, ::2]
    )
    paths["jacket_normal"] = os.path.join(TEX_DIR, "anuel_jacket_normal.png")
    save_png(paths["jacket_normal"], height_to_normal_map(j_height, strength=1.8))

    # =====================================================================
    # 3. TONAL EMBOSSED/EMBROIDERED VARSITY PATCH ATLAS (1024x1024 + NORMAL)
    # 2x2 Quadrant Atlas (in UV space, u in [0..1], v in [0..1]):
    #   Q1 (u: 0.0..0.5, v: 0.5..1.0): Bold Varsity "23" (right chest & right sleeve)
    #   Q2 (u: 0.5..1.0, v: 0.5..1.0): Cursive "GF" Monogram (left chest)
    #   Q3 (u: 0.0..0.5, v: 0.0..0.5): Varsity Forearm Crest / "C" Patch (right sleeve)
    #   Q4 (u: 0.5..1.0, v: 0.0..0.5): Varsity Left Sleeve Emblem Patch (left sleeve)
    # =====================================================================
    P = 1024
    py_i, px_i = np.mgrid[0:P, 0:P].astype(np.float32)
    pu = px_i / float(P)
    pv = 1.0 - (py_i / float(P))
    chenille = tileable_fbm(P, P, seed=33, octaves=(32, 64, 128), weights=(0.35, 0.35, 0.30))

    # Start with matching cream leather background
    p_height = np.zeros((P, P), dtype=np.float32)
    p_inner = np.zeros((P, P), dtype=np.float32)
    p_border = np.zeros((P, P), dtype=np.float32)
    p_shadow = np.zeros((P, P), dtype=np.float32)

    def paint_sdf_patch(dist_field, stroke_w, border_w, mask_quad):
        # Inner chenille fill + raised satin stitch border + crisp drop shadow on cream leather
        inner = np_smoothstep(stroke_w + 0.006, stroke_w - 0.008, dist_field) * mask_quad
        outer = np_smoothstep(stroke_w + border_w + 0.007, stroke_w + border_w - 0.007, dist_field) * mask_quad
        border = np.clip(outer - inner * 0.85, 0.0, 1.0)
        shadow = np_smoothstep(stroke_w + border_w + 0.032, stroke_w + border_w + 0.002, dist_field) * (1.0 - outer) * mask_quad
        return inner, border, shadow

    # --- Quadrant 1: Bold Collegiate "23" (u in [0..0.5], v in [0.5..1.0]) ---
    q1_m = ((pu < 0.5) & (pv >= 0.5)).astype(np.float32)
    qx1 = pu * 2.0        # 0..1
    qy1 = (pv - 0.5) * 2.0  # 0..1

    # Varsity Block "2" (left half: x in 0.14..0.46, y in 0.22..0.78)
    d_two = draw_polyline_dist(qx1, qy1, [
        (0.15, 0.67), (0.21, 0.77), (0.39, 0.77), (0.45, 0.69),
        (0.45, 0.57), (0.38, 0.49), (0.19, 0.36), (0.15, 0.24),
        (0.46, 0.24),
    ])
    # Varsity Block "3" (right half: x in 0.55..0.85, y in 0.22..0.78)
    d_three_top = draw_polyline_dist(qx1, qy1, [
        (0.56, 0.70), (0.62, 0.77), (0.79, 0.77), (0.85, 0.69),
        (0.85, 0.59), (0.78, 0.52), (0.65, 0.52),
    ])
    d_three_bot = draw_polyline_dist(qx1, qy1, [
        (0.65, 0.52), (0.79, 0.52), (0.86, 0.44), (0.86, 0.31),
        (0.79, 0.24), (0.61, 0.24), (0.55, 0.31),
    ])
    d_23 = np.minimum(d_two, np.minimum(d_three_top, d_three_bot))
    in1, bd1, sh1 = paint_sdf_patch(d_23, stroke_w=0.042, border_w=0.022, mask_quad=q1_m)

    # --- Quadrant 2: Cursive Stylized "GF" Monogram (u in [0.5..1.0], v in [0.5..1.0]) ---
    q2_m = ((pu >= 0.5) & (pv >= 0.5)).astype(np.float32)
    qx2 = (pu - 0.5) * 2.0
    qy2 = (pv - 0.5) * 2.0

    # Flowing script "G" (upper-left/center sweeping curve)
    d_G = draw_polyline_dist(qx2, qy2, [
        (0.54, 0.80), (0.43, 0.86), (0.28, 0.82), (0.20, 0.70),
        (0.22, 0.55), (0.33, 0.47), (0.47, 0.49), (0.52, 0.58),
        (0.41, 0.59),
    ])
    d_G_flourish = draw_polyline_dist(qx2, qy2, [
        (0.52, 0.58), (0.48, 0.42), (0.36, 0.36), (0.25, 0.40),
    ])
    # Flowing script "F" interlocking slightly lower-right
    d_F_stem = draw_polyline_dist(qx2, qy2, [
        (0.77, 0.72), (0.66, 0.74), (0.58, 0.66), (0.52, 0.46),
        (0.46, 0.24), (0.38, 0.16), (0.30, 0.20),
    ])
    d_F_top = draw_polyline_dist(qx2, qy2, [
        (0.49, 0.69), (0.64, 0.74), (0.80, 0.71), (0.84, 0.64),
    ])
    d_F_bar = draw_polyline_dist(qx2, qy2, [
        (0.44, 0.45), (0.62, 0.48), (0.72, 0.45),
    ])
    d_GF = np.minimum(np.minimum(d_G, d_G_flourish), np.minimum(d_F_stem, np.minimum(d_F_top, d_F_bar)))
    in2, bd2, sh2 = paint_sdf_patch(d_GF, stroke_w=0.032, border_w=0.018, mask_quad=q2_m)

    # --- Quadrant 3: Right Forearm Varsity Cursive Emblem / "C" Crest (u in [0..0.5], v in [0..0.5]) ---
    q3_m = ((pu < 0.5) & (pv < 0.5)).astype(np.float32)
    qx3 = pu * 2.0
    qy3 = pv * 2.0
    d_C = draw_polyline_dist(qx3, qy3, [
        (0.70, 0.74), (0.56, 0.80), (0.38, 0.74), (0.28, 0.58),
        (0.28, 0.38), (0.40, 0.22), (0.60, 0.20), (0.74, 0.30),
    ])
    d_C_in = draw_polyline_dist(qx3, qy3, [
        (0.62, 0.56), (0.48, 0.52), (0.52, 0.38),
    ])
    d_Q3 = np.minimum(d_C, d_C_in)
    in3, bd3, sh3 = paint_sdf_patch(d_Q3, stroke_w=0.044, border_w=0.022, mask_quad=q3_m)

    # --- Quadrant 4: Left Sleeve Varsity Emblem Patch (u in [0.5..1.0], v in [0..0.5]) ---
    q4_m = ((pu >= 0.5) & (pv < 0.5)).astype(np.float32)
    qx4 = (pu - 0.5) * 2.0
    qy4 = pv * 2.0
    d_S = draw_polyline_dist(qx4, qy4, [
        (0.72, 0.76), (0.52, 0.80), (0.34, 0.70), (0.36, 0.54),
        (0.64, 0.44), (0.68, 0.28), (0.50, 0.20), (0.30, 0.26),
    ])
    in4, bd4, sh4 = paint_sdf_patch(d_S, stroke_w=0.042, border_w=0.022, mask_quad=q4_m)

    p_inner = np.clip(in1 + in2 + in3 + in4, 0.0, 1.0)
    p_border = np.clip(bd1 + bd2 + bd3 + bd4, 0.0, 1.0)
    p_shadow = np.clip(sh1 + sh2 + sh3 + sh4, 0.0, 1.0)

    # Tonal cream-on-cream look matching reference:
    #   Base cream leather: (236, 232, 220)
    #   Drop shadow outline: subtle warm taupe-cream (196, 190, 176) so letters pop cleanly!
    #   Raised border stitch: crisp brighter ivory (245, 242, 234)
    #   Chenille inner fill: warm textured cream (230, 225, 212) with bouclé grain
    base_c = np.array([236.0, 232.0, 220.0], dtype=np.float32)
    shad_c = np.array([186.0, 180.0, 166.0], dtype=np.float32)
    bord_c = np.array([247.0, 244.0, 236.0], dtype=np.float32)
    chen_c = np.array([228.0, 223.0, 209.0], dtype=np.float32)

    p_rgb = np.broadcast_to(base_c, (P, P, 3)).copy()
    p_rgb = p_rgb * (1.0 - p_shadow[:, :, None] * 0.82) + shad_c[None, None, :] * (p_shadow[:, :, None] * 0.82)
    p_rgb = p_rgb * (1.0 - p_border[:, :, None]) + bord_c[None, None, :] * p_border[:, :, None]
    chen_grain = (0.94 + 0.12 * chenille)[:, :, None]
    p_rgb = p_rgb * (1.0 - p_inner[:, :, None]) + (chen_c[None, None, :] * chen_grain) * p_inner[:, :, None]

    paths["patches_albedo"] = os.path.join(TEX_DIR, "anuel_patches_albedo.png")
    save_png(paths["patches_albedo"], np.clip(p_rgb, 0, 255).astype(np.uint8))

    # Embossed heightmap for normal map (border raised + chenille bumpy fill!)
    p_h = 0.20 + p_border * 0.55 + p_inner * (0.42 + 0.25 * chenille) - p_shadow * 0.14
    paths["patches_normal"] = os.path.join(TEX_DIR, "anuel_patches_normal.png")
    save_png(paths["patches_normal"], height_to_normal_map(p_h[::2, ::2], strength=3.4))

    # =====================================================================
    # 4. WHITE TURTLENECK / MOCK-NECK TEE (512x512)
    # =====================================================================
    fbm_t = tileable_fbm(M, M, seed=44, octaves=(4, 16, 48), weights=(0.40, 0.35, 0.25))
    yy_m, xx_m = np.mgrid[0:M, 0:M].astype(np.float32)
    um = xx_m / float(M)
    vm = 1.0 - (yy_m / float(M))
    neck_rib_m = np_smoothstep(0.76, 0.80, vm)
    t_rib = np.sin(um * 2.0 * math.pi * 88.0)
    t_tone = 0.99 + (fbm_t - 0.5) * 0.025 - neck_rib_m * (0.02 + 0.025 * (0.5 - 0.5 * t_rib))
    tee_rgb = np.array([247.0, 248.0, 250.0], dtype=np.float32)
    paths["turtleneck_albedo"] = os.path.join(TEX_DIR, "anuel_turtleneck_albedo.png")
    save_png(paths["turtleneck_albedo"], np.clip(tee_rgb[None, None, :] * t_tone[:, :, None], 0, 255).astype(np.uint8))

    # =====================================================================
    # 5. CREAM / OFF-WHITE STRAIGHT-FIT DENIM JEANS (1024x1024 + 512x512 rough)
    # =====================================================================
    fbm_d = tileable_fbm(N, N, seed=55, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))
    twill = 0.5 + 0.5 * np.sin((u * 220.0 + v * 220.0) * 2.0 * math.pi)
    d_base = np.array([234.0, 230.0, 219.0], dtype=np.float32)
    d_tone = 1.0 + (fbm_d - 0.5) * 0.050 + (twill - 0.5) * 0.016

    # Denim outer/inner seams (u=0.25, u=0.75) + bottom hem stitch (v=0.025) + subtle fly/waist seams
    d_seam = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    seam_tr = np.exp(-(d_seam / 0.0038) ** 2)
    hem_tr = np.exp(-((v - 0.026) / 0.0032) ** 2)
    waist_tr = np.exp(-((v - 0.955) / 0.0035) ** 2)
    fly_tr = np.exp(-((u - 0.50) / 0.0035) ** 2) * np_smoothstep(0.78, 0.82, v) * np_smoothstep(0.96, 0.94, v)
    d_tone -= (seam_tr * 0.055 + hem_tr * 0.045 + waist_tr * 0.050 + fly_tr * 0.065)

    paths["jeans_albedo"] = os.path.join(TEX_DIR, "anuel_jeans_albedo.png")
    save_png(paths["jeans_albedo"], np.clip(d_base[None, None, :] * d_tone[:, :, None], 0, 255).astype(np.uint8))

    d_rough = np.clip(0.84 + (fbm_d[::2, ::2] - 0.5) * 0.07 + (twill[::2, ::2] - 0.5) * 0.04, 0.74, 0.94)
    paths["jeans_roughness"] = os.path.join(TEX_DIR, "anuel_jeans_roughness.png")
    save_png(paths["jeans_roughness"], np.repeat((d_rough * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # =====================================================================
    # 6. WHITE CHUNKY LUXURY SNEAKERS (512x512)
    # =====================================================================
    fbm_sn = tileable_fbm(M, M, seed=66, octaves=(4, 16, 48), weights=(0.40, 0.35, 0.25))
    sn_rgb = np.array([242.0, 241.0, 237.0], dtype=np.float32)
    sn_tone = 1.0 + (fbm_sn - 0.5) * 0.032
    # Subtle stitched mudguard & quarter panel lines
    panel_l = np.exp(-((vm - 0.32) / 0.008) ** 2) + np.exp(-((vm - 0.62) / 0.008) ** 2)
    sn_tone -= panel_l * 0.055
    paths["sneaker_albedo"] = os.path.join(TEX_DIR, "anuel_sneaker_albedo.png")
    save_png(paths["sneaker_albedo"], np.clip(sn_rgb[None, None, :] * sn_tone[:, :, None], 0, 255).astype(np.uint8))

    # =====================================================================
    # 7. ICED DIAMOND PAVÉ TEXTURE (512x512) FOR CUBAN CHAIN, WATCHES & RINGS
    # =====================================================================
    # Fine regular diamond pavé grid with bright sparkling micro-facets
    gx = np.sin(um * 2.0 * math.pi * 42.0)
    gy = np.sin(vm * 2.0 * math.pi * 42.0)
    facets = np.clip(np.abs(gx * gy) ** 0.45, 0.0, 1.0)
    sparkle = (rng.random((M, M)).astype(np.float32) > 0.88).astype(np.float32) * 0.25
    iced_v = np.clip(0.68 + 0.26 * facets + sparkle, 0.55, 1.0)
    # Warm white-gold / diamond pavé silver tint
    iced = np.stack([iced_v * 246.0, iced_v * 240.0, iced_v * 232.0], axis=-1)
    paths["iced_albedo"] = os.path.join(TEX_DIR, "anuel_iced_albedo.png")
    save_png(paths["iced_albedo"], np.clip(iced, 0, 255).astype(np.uint8))
    paths["iced_normal"] = os.path.join(TEX_DIR, "anuel_iced_normal.png")
    save_png(paths["iced_normal"], height_to_normal_map(facets, strength=2.6))

    return paths


# ---------------------------------------------------------------------------
# PBR MATERIALS (NAMED CLEANLY FOR BOTH CYCLES & THREE.JS MeshPhongMaterial!)
# ---------------------------------------------------------------------------
def load_packed_image(filepath, colorspace="sRGB"):
    img = bpy.data.images.load(filepath, check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_material(name, base_color=None, albedo_path=None, rough_path=None, normal_path=None,
                      roughness=0.80, metallic=0.0, coat=0.0, spec_ior=0.38,
                      normal_strength=0.6, uv_scale=(1.0, 1.0)):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (200, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec_ior
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06

    mapping = None
    if albedo_path or rough_path or normal_path:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        tc.location = (-680, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-480, 0)
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    if albedo_path:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-220, 220)
        tex.image = load_packed_image(albedo_path, "sRGB")
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        if base_color is not None:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.location = (0, 220)
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (base_color[0], base_color[1], base_color[2], 1.0)
            nt.links.new(tex.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    elif base_color is not None:
        bsdf.inputs["Base Color"].default_value = (base_color[0], base_color[1], base_color[2], 1.0)

    if rough_path:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.location = (-220, -40)
        tex_r.image = load_packed_image(rough_path, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_path:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.location = (-260, -300)
        tex_n.image = load_packed_image(normal_path, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nrm = nt.nodes.new("ShaderNodeNormalMap")
        nrm.location = (0, -280)
        nrm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nrm.inputs["Color"])
        nt.links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def build_materials(tex_paths):
    return {
        "skin": make_pbr_material(
            "Mat_Anuel_Skin",
            albedo_path=tex_paths["skin_albedo"],
            rough_path=tex_paths["skin_roughness"],
            spec_ior=0.38,
        ),
        "hair": make_pbr_material(
            "Mat_Anuel_Hair",
            base_color=(0.012, 0.012, 0.014),
            roughness=0.72,
            spec_ior=0.28,
        ),
        "beard": make_pbr_material(
            "Mat_Anuel_Beard",
            base_color=(0.013, 0.013, 0.014),
            roughness=0.78,
            spec_ior=0.24,
        ),
        "glass_frame": make_pbr_material(
            "Mat_Anuel_GlassFrame",
            base_color=(0.94, 0.94, 0.93),
            roughness=0.14,
            coat=0.45,
            spec_ior=0.55,
        ),
        "glass_lens": make_pbr_material(
            "Mat_Anuel_GlassLens",
            base_color=(0.006, 0.007, 0.009),
            roughness=0.05,
            coat=0.55,
            spec_ior=0.60,
        ),
        "glass_emblem": make_pbr_material(
            "Mat_Anuel_GlassEmblem",
            base_color=(0.14, 0.14, 0.16),
            roughness=0.25,
            metallic=0.75,
        ),
        "iced_silver": make_pbr_material(
            "Mat_Anuel_IcedSilver",
            albedo_path=tex_paths["iced_albedo"],
            normal_path=tex_paths["iced_normal"],
            roughness=0.18,
            metallic=0.88,
            coat=0.35,
            normal_strength=0.65,
            uv_scale=(2.0, 2.0),
        ),
        "rose_gold": make_pbr_material(
            "Mat_Anuel_RoseGold",
            base_color=(0.86, 0.66, 0.56),
            roughness=0.20,
            metallic=0.92,
            coat=0.25,
        ),
        "pendant_heart": make_pbr_material(
            "Mat_Anuel_PendantHeart",
            base_color=(0.76, 0.14, 0.07),
            roughness=0.16,
            metallic=0.18,
            coat=0.65,
            spec_ior=0.60,
        ),
        "jacket": make_pbr_material(
            "Mat_Anuel_Jacket",
            albedo_path=tex_paths["jacket_albedo"],
            rough_path=tex_paths["jacket_roughness"],
            normal_path=tex_paths["jacket_normal"],
            normal_strength=0.45,
            spec_ior=0.38,
        ),
        "jacket_patch": make_pbr_material(
            "Mat_Anuel_JacketPatch",
            albedo_path=tex_paths["patches_albedo"],
            normal_path=tex_paths["patches_normal"],
            roughness=0.58,
            normal_strength=0.95,
            spec_ior=0.36,
        ),
        "jacket_snap": make_pbr_material(
            "Mat_Anuel_JacketSnap",
            base_color=(0.82, 0.83, 0.85),
            roughness=0.18,
            metallic=0.92,
        ),
        "turtleneck": make_pbr_material(
            "Mat_Anuel_Turtleneck",
            albedo_path=tex_paths["turtleneck_albedo"],
            roughness=0.88,
            spec_ior=0.22,
        ),
        "jeans": make_pbr_material(
            "Mat_Anuel_Jeans",
            albedo_path=tex_paths["jeans_albedo"],
            rough_path=tex_paths["jeans_roughness"],
            spec_ior=0.24,
            uv_scale=(1.2, 1.2),
        ),
        "sneaker_upper": make_pbr_material(
            "Mat_Anuel_SneakerUpper",
            albedo_path=tex_paths["sneaker_albedo"],
            roughness=0.58,
            spec_ior=0.38,
        ),
        "sneaker_panel": make_pbr_material(
            "Mat_Anuel_SneakerPanel",
            base_color=(0.91, 0.90, 0.88),
            albedo_path=tex_paths["sneaker_albedo"],
            roughness=0.62,
            spec_ior=0.35,
        ),
        "sneaker_sole": make_pbr_material(
            "Mat_Anuel_SneakerSole",
            base_color=(0.86, 0.84, 0.79),
            roughness=0.68,
            spec_ior=0.34,
        ),
        "sneaker_laces": make_pbr_material(
            "Mat_Anuel_SneakerLaces",
            base_color=(0.96, 0.96, 0.95),
            roughness=0.82,
            spec_ior=0.26,
        ),
        "watch_dial": make_pbr_material(
            "Mat_Anuel_WatchDial",
            base_color=(0.12, 0.14, 0.18),
            roughness=0.12,
            metallic=0.45,
            coat=0.50,
        ),
    }


# ---------------------------------------------------------------------------
# GEOMETRY & OUTWARD-NORMAL VERIFIED MESH HELPERS
# ---------------------------------------------------------------------------
def ensure_outward_normals(bm, center_hint=None):
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if center_hint is not None and len(bm.faces) > 0:
        dots = sum(f.normal.dot(f.calc_center_median() - center_hint) for f in bm.faces)
        if dots < 0.0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.normal_update()


def create_mesh_object(name, bm, material, part_tag, center_hint=None):
    ensure_outward_normals(bm, center_hint=center_hint)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(material)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj["part_tag"] = part_tag
    return obj


def add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=False, cap_top=False,
                    u_range=(0.0, 1.0), v_range=(0.0, 1.0), v_values=None):
    n_rings = len(rings)
    n_seg = len(rings[0])
    v_rings = [[bm.verts.new(pt) for pt in ring] for ring in rings]

    for r in range(n_rings - 1):
        v0 = v_values[r] if v_values is not None else lerp(v_range[0], v_range[1], r / float(n_rings - 1))
        v1 = v_values[r + 1] if v_values is not None else lerp(v_range[0], v_range[1], (r + 1) / float(n_rings - 1))
        seg_count = n_seg if closed_u else (n_seg - 1)
        for s in range(seg_count):
            sn = (s + 1) % n_seg
            u0 = lerp(u_range[0], u_range[1], s / float(seg_count))
            u1 = lerp(u_range[0], u_range[1], (s + 1) / float(seg_count))
            try:
                f = bm.faces.new((v_rings[r][s], v_rings[r][sn], v_rings[r + 1][sn], v_rings[r + 1][s]))
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[uv_layer].uv = uv
            except ValueError:
                pass

    if cap_bottom:
        cb = sum(rings[0], Vector()) / float(n_seg)
        vc = bm.verts.new(cb)
        vb = v_values[0] if v_values is not None else v_range[0]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                f = bm.faces.new((vc, v_rings[0][sn], v_rings[0][s]))
                for lp in f.loops:
                    lp[uv_layer].uv = (0.5, vb)
            except ValueError:
                pass

    if cap_top:
        ct = sum(rings[-1], Vector()) / float(n_seg)
        vc = bm.verts.new(ct)
        vt = v_values[-1] if v_values is not None else v_range[1]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                f = bm.faces.new((vc, v_rings[-1][s], v_rings[-1][sn]))
                for lp in f.loops:
                    lp[uv_layer].uv = (0.5, vt)
            except ValueError:
                pass

    return v_rings


def add_uv_box(bm, uv_layer, center, half_size, rot_euler=(0.0, 0.0, 0.0)):
    """Add a cleanly UV-mapped small 3D box (for jewelry details, crosses, watch dials)."""
    hx, hy, hz = half_size
    rot = Euler(rot_euler, "XYZ").to_matrix()
    corners = [
        center + rot @ Vector((-hx, -hy, -hz)),
        center + rot @ Vector(( hx, -hy, -hz)),
        center + rot @ Vector(( hx,  hy, -hz)),
        center + rot @ Vector((-hx,  hy, -hz)),
        center + rot @ Vector((-hx, -hy,  hz)),
        center + rot @ Vector(( hx, -hy,  hz)),
        center + rot @ Vector(( hx,  hy,  hz)),
        center + rot @ Vector((-hx,  hy,  hz)),
    ]
    vs = [bm.verts.new(p) for p in corners]
    quads = [
        (0, 3, 2, 1), (4, 5, 6, 7),
        (0, 1, 5, 4), (2, 3, 7, 6),
        (1, 2, 6, 5), (3, 0, 4, 7),
    ]
    for q in quads:
        f = bm.faces.new((vs[q[0]], vs[q[1]], vs[q[2]], vs[q[3]]))
        for lp, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            lp[uv_layer].uv = uv


def add_torus_link(bm, uv_layer, center, radius_x, radius_y, tube_r, rot_mat, seg_u=14, seg_v=8, flatten=0.72):
    """Add a beveled Miami Cuban link (flattened interlocking oval torus)."""
    rings = []
    for iu in range(seg_u):
        a = (iu / float(seg_u)) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        p_c = Vector((radius_x * ca, radius_y * sa, 0.0))
        tang = Vector((-radius_x * sa, radius_y * ca, 0.0)).normalized()
        n_rad = Vector((tang.y, -tang.x, 0.0)).normalized()
        n_z = Vector((0.0, 0.0, 1.0))
        ring = []
        for iv in range(seg_v):
            b = (iv / float(seg_v)) * 2.0 * math.pi
            cb, sb = math.cos(b), math.sin(b)
            # Squared-off Cuban bevel profile
            sb_sq = math.copysign(abs(sb) ** 0.78, sb)
            cb_sq = math.copysign(abs(cb) ** 0.78, cb)
            local_pt = p_c + n_rad * (tube_r * cb_sq) + n_z * (tube_r * flatten * sb_sq)
            ring.append(center + rot_mat @ local_pt)
        rings.append(ring)

    v_rings = [[bm.verts.new(pt) for pt in ring] for ring in rings]
    for iu in range(seg_u):
        iun = (iu + 1) % seg_u
        u0, u1 = iu / float(seg_u), (iu + 1) / float(seg_u)
        for iv in range(seg_v):
            ivn = (iv + 1) % seg_v
            v0, v1 = iv / float(seg_v), (iv + 1) / float(seg_v)
            f = bm.faces.new((v_rings[iu][iv], v_rings[iun][iv], v_rings[iun][ivn], v_rings[iu][ivn]))
            for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                lp[uv_layer].uv = uv


# ---------------------------------------------------------------------------
# 1. SCULPTED ANUEL HEAD, FACE, EARS & NECK
# ---------------------------------------------------------------------------
def head_surface_point(z, theta):
    """Parametric sculpted head & neck point (exact match for hair/beard shells!)."""
    sin_t, cos_t = math.sin(theta), math.cos(theta)  # cos_t=+1 front (-Y), -1 back (+Y)

    if z < 1.648:
        t = (z - 1.545) / (1.648 - 1.545)
        rx = lerp(0.064, 0.056, t)
        ry_f = lerp(0.060, 0.057, t)
        ry_b = lerp(0.060, 0.055, t)
        yc = lerp(0.006, 0.000, t)
    else:
        h = (z - 1.648) / (1.908 - 1.648)
        if h < 0.34:
            uh = h / 0.34
            rx = lerp(0.048, 0.080, uh ** 0.68)
        elif h < 0.72:
            uh = (h - 0.34) / 0.38
            rx = lerp(0.080, 0.079, math.sin(uh * math.pi * 0.5))
        else:
            uh = (h - 0.72) / 0.28
            rx = 0.078 * math.sqrt(max(0.025, 1.0 - uh * uh))

        if h < 0.26:
            uh = h / 0.26
            ry_f = lerp(0.077, 0.104, uh ** 0.56)
            ry_b = lerp(0.055, 0.087, uh ** 0.74)
        elif h < 0.68:
            uh = (h - 0.26) / 0.42
            ry_f = lerp(0.104, 0.095, uh)
            ry_b = lerp(0.087, 0.096, math.sin(uh * math.pi * 0.65))
        else:
            uh = (h - 0.68) / 0.32
            c = math.sqrt(max(0.025, 1.0 - uh * uh))
            ry_f = 0.091 * c
            ry_b = 0.094 * c
        yc = 0.002

    ry = ry_f if cos_t >= 0.0 else ry_b
    x = rx * sin_t
    y = yc - ry * cos_t

    if cos_t > 0.0 and z >= 1.648:
        # Masculine defined chin & jawline
        chin = math.exp(-((theta / 0.45) ** 2) - (((z - 1.666) / 0.021) ** 2))
        y -= 0.013 * chin
        jaw = math.exp(-(((abs(theta) - 0.98) / 0.35) ** 2) - (((z - 1.696) / 0.026) ** 2))
        x += math.copysign(0.0058 * jaw, sin_t)

        # Sculpted lips
        if abs(theta) < 0.60:
            ulip = math.exp(-((theta / 0.27) ** 2) - (((z - 1.706) / 0.0055) ** 2))
            llip = math.exp(-((theta / 0.25) ** 2) - (((z - 1.695) / 0.0058) ** 2))
            crease = math.exp(-((theta / 0.25) ** 2) - (((z - 1.701) / 0.0024) ** 2))
            mento = math.exp(-((theta / 0.28) ** 2) - (((z - 1.683) / 0.0065) ** 2))
            y -= 0.0075 * ulip + 0.0070 * llip - 0.0040 * crease - 0.0038 * mento

        # Sculpted masculine nose
        if abs(theta) < 0.40 and 1.724 <= z <= 1.784:
            nz = (1.782 - z) / (1.782 - 1.734)
            if 0.0 <= nz <= 1.16:
                prof = math.sin(min(1.0, nz) * math.pi * 0.5) ** 1.15
                if nz > 1.0:
                    prof *= max(0.0, 1.0 - (nz - 1.0) / 0.16)
                nw = math.exp(-((theta / 0.145) ** 2))
                y -= 0.025 * prof * nw
            wing = math.exp(-(((abs(theta) - 0.145) / 0.08) ** 2) - (((z - 1.734) / 0.0065) ** 2))
            y -= 0.007 * wing
            x += math.copysign(0.0038 * wing, sin_t)

        # Eye sockets & cheekbones
        eye_sock = math.exp(-(((abs(theta) - 0.35) / 0.17) ** 2) - (((z - 1.770) / 0.014) ** 2))
        y += 0.007 * eye_sock
        cheek = math.exp(-(((abs(theta) - 0.60) / 0.24) ** 2) - (((z - 1.744) / 0.020) ** 2))
        x += math.copysign(0.0045 * cheek, sin_t)
        y -= 0.004 * cheek

    return Vector((x, y, z))


def build_head_and_neck(mat_skin):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    z_levels = [
        1.545, 1.575, 1.605, 1.630, 1.648,
        1.658, 1.672, 1.686, 1.695, 1.703,
        1.710, 1.720, 1.734, 1.748, 1.762,
        1.775, 1.788, 1.802, 1.820, 1.842,
        1.866, 1.888, 1.904,
    ]
    n_seg = 40
    rings = []
    v_vals = []

    for z in z_levels:
        v_vals.append(0.22 + 0.78 * (z - 1.545) / (1.915 - 1.545))
        rings.append([head_surface_point(z, (s / float(n_seg)) * 2.0 * math.pi - math.pi) for s in range(n_seg)])

    add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_values=v_vals)

    # Detailed anatomical ears (visible in Front, Side, Back views with cross earrings below!)
    for side in (-1.0, 1.0):
        e_rings = []
        for i in range(7):
            t = i / 6.0
            ze = lerp(1.724, 1.788, t)
            s_env = math.sin(max(0.12, t * math.pi))
            lobe_bulge = 1.0 + 0.25 * math.exp(-((t - 0.14) / 0.14) ** 2)
            e_rings.append([
                Vector((
                    side * (0.077 + 0.0135 * s_env * lobe_bulge * (0.48 + 0.52 * math.cos(a))),
                    0.008 + 0.0165 * s_env * math.sin(a) + 0.004 * t,
                    ze,
                ))
                for a in [k * 2.0 * math.pi / 10.0 for k in range(10)]
            ])
        add_lofted_tube(bm, uv_layer, e_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.56, 0.62), v_range=(0.06, 0.14))

    return create_mesh_object("HeadNeck", bm, mat_skin, "head", center_hint=Vector((0.0, 0.0, 1.73)))


# ---------------------------------------------------------------------------
# 2. ICONIC ANUEL HAIR (SHORT BLACK BOWL BANGS + TAPERED SIDES/BACK) & FULL TRIMMED BEARD
# ---------------------------------------------------------------------------
def build_hair_and_beard(mat_hair, mat_beard):
    objs = []

    # --- A. SCULPTED BLACK HAIR CAP WITH STRAIGHT/SLIGHTLY ROUNDED BOWL BANGS ---
    bm_h = bmesh.new()
    uv_h = bm_h.loops.layers.uv.new("UVMap")

    # Built strictly OUTSIDE head_surface_point(z, theta) at every single vertex (ZERO skin poke-through!)
    # Smooth ellipsoidal dome up to rounded crown apex (Z = 1.912) matching Anuel's iconic short black bowl cut!
    n_seg = 48
    n_v = 16
    h_rings = []
    hc_ref = Vector((0.0, 0.002, 1.795))

    for iv in range(n_v):
        fv = iv / float(n_v - 1)  # 0 = hairline rim -> 1 = smooth crown apex
        phi = fv * math.pi * 0.492
        sin_p = math.sin(phi)
        cos_p = math.cos(phi)
        ring = []
        for s in range(n_seg):
            theta = (s / float(n_seg)) * 2.0 * math.pi - math.pi  # 0 = dead front (-Y)
            sin_t, cos_t = math.sin(theta), math.cos(theta)
            abs_th = abs(theta)

            # Iconic Anuel hairline Z0(theta):
            # - Front straight/slightly rounded bowl bangs right above sunglasses brow (Z ~ 1.797..1.801)
            # - Sides cleanly arched above ears (Z ~ 1.786..1.796)
            # - Back nape sweeps down cleanly to Z ~ 1.725 blending into tapered fade!
            if abs_th < 0.92:
                t_b = abs_th / 0.92
                z_edge = lerp(1.799, 1.794, t_b * t_b)
            elif abs_th < 1.78:
                t_b = (abs_th - 0.92) / 0.86
                z_edge = lerp(1.794, 1.755, smoothstep(0.0, 1.0, t_b))
            else:
                t_b = (abs_th - 1.78) / (math.pi - 1.78)
                z_edge = lerp(1.755, 1.724, smoothstep(0.0, 1.0, t_b))

            z_top = 1.913
            z = lerp(z_edge, z_top, sin_p ** 0.90)

            # Evaluate actual underlying skull surface at this (z, theta) so hair NEVER clips inside head!
            skull_z = min(1.9035, max(1.718, z))
            hp = head_surface_point(skull_z, theta)
            out_dir = hp - hc_ref
            if out_dir.length > 1e-5:
                out_dir.normalize()
            else:
                out_dir = Vector((0.0, 0.0, 1.0))

            # Hair thickness: fuller lush bowl bangs in front (11mm), cleanly tapered sides (5.5mm) & back (6.5mm)
            front_bowl = smoothstep(1.35, 0.55, abs_th)
            side_taper = 1.0 - 0.35 * math.exp(-(((abs_th - 1.55) / 0.50) ** 2))
            back_taper = 1.0 - 0.22 * smoothstep(1.80, 2.80, abs_th)
            target_thick = (0.0075 + 0.0045 * front_bowl) * side_taper * back_taper
            # Clean rounded edge thickness at hairline rim fv=0 -> full thickness by fv=0.14
            thick = lerp(0.0038, target_thick, smoothstep(0.0, 0.14, fv))
            strand = 0.0010 * math.sin(theta * 28.0 + fv * 2.5) * (1.0 - fv) * smoothstep(0.0, 0.14, fv)

            pt = hp + out_dir * (thick + strand)
            pt.z = z

            # Smoothly converge upper dome (fv > 0.62) onto a pure C-infinity rounded ellipsoid (ZERO crown nub!)
            if fv > 0.62:
                u_c = smoothstep(0.62, 1.0, fv)
                dome_phi = lerp(0.55, math.pi * 0.492, (fv - 0.62) / 0.38)
                dp_c = math.cos(dome_phi)
                dp_s = math.sin(dome_phi)
                dome_pt = Vector((
                    0.089 * dp_c * sin_t,
                    0.002 - 0.104 * dp_c * cos_t,
                    1.815 + 0.098 * dp_s,
                ))
                pt = pt.lerp(dome_pt, u_c)

            ring.append(pt)
        h_rings.append(ring)

    # Inner tuck ring at hairline so bottom edge of bangs is solid and grounded on forehead
    tuck_ring = []
    for s in range(n_seg):
        p0 = h_rings[0][s]
        tuck_ring.append(Vector((p0.x * 0.90, lerp(p0.y, 0.002, 0.12), p0.z + 0.003)))
    h_rings.insert(0, tuck_ring)

    add_lofted_tube(bm_h, uv_h, h_rings, closed_u=True, cap_bottom=False, cap_top=True,
                    u_range=(0.0, 1.0), v_range=(0.0, 1.0))
    objs.append(create_mesh_object("AnuelHair", bm_h, mat_hair, "hair", center_hint=Vector((0.0, 0.002, 1.83))))

    # --- B. SCULPTED 3D FULL TRIMMED DARK BLACK BEARD & MUSTACHE ---
    # Wraps cleanly over lower jaw, chin, and upper lip so Anuel's signature full beard
    # has unmistakable 3D volume in Front AND Side profiles!
    bm_b = bmesh.new()
    uv_b = bm_b.loops.layers.uv.new("UVMap")

    # Lower jaw & chin beard patch (parametric grid over theta in [-1.42..+1.42], v in [0..1])
    nb_u, nb_v = 26, 9
    b_out, b_in = [], []
    for iv in range(nb_v):
        fv = iv / float(nb_v - 1)  # 0 = lower chin/neck trim -> 1 = upper cheek/mouth edge
        row_o, row_i = [], []
        for iu in range(nb_u):
            fu = (iu / float(nb_u - 1)) * 2.0 - 1.0  # -1..+1
            theta = fu * 1.40
            abs_u = abs(fu)

            # Bottom beard silhouette (full chin beard tapering cleanly along jaw!)
            z_bot = lerp(1.638, 1.688, abs_u ** 1.35)
            # Top beard line: dips neatly below lower lip at center, rises along cheeks to sideburns!
            if abs_u < 0.30:
                z_top = lerp(1.688, 1.694, abs_u / 0.30)
            else:
                z_top = lerp(1.694, 1.746, ((abs_u - 0.30) / 0.70) ** 1.15)

            z = lerp(z_bot, z_top, fv)
            base_p = head_surface_point(max(1.648, z), theta)
            if z < 1.648:
                # Beard fullness extending gently beneath chin
                base_p.z = z
                base_p.y += (1.648 - z) * 0.42
                base_p.x *= (1.0 - (1.648 - z) * 3.5)

            # Thickness: fullest on chin & lower jaw (~8mm), tapers smoothly to 1.5mm at cheek/neck borders
            edge_env = math.sin(fv * math.pi) ** 0.55 * (1.0 - abs_u ** 4)
            chin_full = 1.0 + 0.55 * math.exp(-((fu / 0.42) ** 2)) * (1.0 - fv * 0.6)
            thick = 0.0018 + 0.0058 * edge_env * chin_full

            nrm = Vector((base_p.x, base_p.y - 0.002, (z - 1.71) * 0.35)).normalized()
            row_o.append(bm_b.verts.new(base_p + nrm * thick))
            row_i.append(bm_b.verts.new(base_p - nrm * 0.0015))
        b_out.append(row_o)
        b_in.append(row_i)

    for iv in range(nb_v - 1):
        for iu in range(nb_u - 1):
            f = bm_b.faces.new((b_out[iv][iu], b_out[iv][iu + 1], b_out[iv + 1][iu + 1], b_out[iv + 1][iu]))
            for lp in f.loops:
                lp[uv_b].uv = (iu / float(nb_u), iv / float(nb_v))
    # Close perimeter edges cleanly into face skin
    for iu in range(nb_u - 1):
        bm_b.faces.new((b_out[-1][iu], b_out[-1][iu + 1], b_in[-1][iu + 1], b_in[-1][iu]))
        bm_b.faces.new((b_in[0][iu], b_in[0][iu + 1], b_out[0][iu + 1], b_out[0][iu]))
    for iv in range(nb_v - 1):
        bm_b.faces.new((b_in[iv][0], b_out[iv][0], b_out[iv + 1][0], b_in[iv + 1][0]))
        bm_b.faces.new((b_out[iv][-1], b_in[iv][-1], b_in[iv + 1][-1], b_out[iv + 1][-1]))

    # Sculpted 3D Mustache arching neatly over upper lip and connecting into chin beard
    ms_rings = []
    for k in range(13):
        fk = (k / 12.0) * 2.0 - 1.0  # -1..+1
        th = fk * 0.42
        # Arches smoothly down at mouth corners to join beard!
        zm = 1.716 - 0.015 * (fk * fk)
        bp = head_surface_point(zm, th)
        rad = 0.0052 * (1.0 - 0.35 * (fk * fk))
        n_out = Vector((bp.x, bp.y, 0.0)).normalized()
        c_pt = bp + n_out * 0.0030
        ms_rings.append([
            c_pt + n_out * (rad * math.cos(a)) + Vector((0.0, 0.0, rad * 0.85 * math.sin(a)))
            for a in [s * 2.0 * math.pi / 8.0 for s in range(8)]
        ])
    add_lofted_tube(bm_b, uv_b, ms_rings, closed_u=True, cap_bottom=True, cap_top=True)

    objs.append(create_mesh_object("AnuelBeard", bm_b, mat_beard, "beard", center_hint=Vector((0.0, -0.02, 1.69))))
    return objs


# ---------------------------------------------------------------------------
# 3. WHITE RETRO CAT-EYE / OVAL-RECTANGULAR SUNGLASSES (SIGNATURE ACCESSORY!)
# ---------------------------------------------------------------------------
def build_sunglasses(mat_frame, mat_lens, mat_emblem):
    bm_f = bmesh.new()
    uv_f = bm_f.loops.layers.uv.new("UVMap")
    bm_l = bmesh.new()
    uv_l = bm_l.loops.layers.uv.new("UVMap")
    bm_e = bmesh.new()
    uv_e = bm_e.loops.layers.uv.new("UVMap")

    n_rim = 28
    for side in (-1.0, 1.0):
        cx = side * 0.0365
        cz = 1.766

        def cateye_pt(ang, scale=1.0):
            # Sleek narrow retro oval-cat-eye shape matching Anuel's white sunglasses!
            ca, sa = math.cos(ang), math.sin(ang)
            sx = math.copysign(abs(ca) ** 0.72, ca)
            sz = math.copysign(abs(sa) ** 0.78, sa)
            # Upswept outer top corner (cat-eye lift when sx*side > 0 and sz > 0)
            outer_u = max(0.0, sx * side)
            cat_lift = 0.0055 * (outer_u ** 1.3) * (0.4 + 0.6 * max(0.0, sz))
            cat_flare = 1.0 + 0.14 * outer_u * max(0.0, sz)
            px = cx + 0.0285 * scale * sx * cat_flare
            pz = cz + 0.0145 * scale * sz + cat_lift * scale
            # Wrap smoothly around brow curve
            py = -0.119 + 0.017 * ((abs(px) / 0.078) ** 1.9) - 0.0018 * sz
            return Vector((px, py, pz))

        out_f, out_b, in_f, in_b = [], [], [], []
        for s in range(n_rim):
            ang = (s / float(n_rim)) * 2.0 * math.pi
            po = cateye_pt(ang, 1.24)   # sleek luxury white cat-eye acetate rim!
            pi = cateye_pt(ang, 0.93)
            out_f.append(bm_f.verts.new(po + Vector((0, -0.0038, 0))))
            out_b.append(bm_f.verts.new(po + Vector((0,  0.0038, 0))))
            in_f.append(bm_f.verts.new(pi  + Vector((0, -0.0030, 0))))
            in_b.append(bm_f.verts.new(pi  + Vector((0,  0.0030, 0))))

        for s in range(n_rim):
            sn = (s + 1) % n_rim
            for q in [
                (out_f[s], out_f[sn], in_f[sn], in_f[s]),
                (in_b[s], in_b[sn], out_b[sn], out_b[s]),
                (out_b[s], out_b[sn], out_f[sn], out_f[s]),
                (in_f[s], in_f[sn], in_b[sn], in_b[s]),
            ]:
                f = bm_f.faces.new(q)
                for lp in f.loops:
                    lp[uv_f].uv = (0.5, 0.5)

        # Dark glossy recessed lens
        l_front = [bm_l.verts.new(cateye_pt(s * 2 * math.pi / n_rim, 0.96) + Vector((0, -0.0014, 0))) for s in range(n_rim)]
        l_back = [bm_l.verts.new(cateye_pt(s * 2 * math.pi / n_rim, 0.96) + Vector((0,  0.0014, 0))) for s in range(n_rim)]
        c_front = bm_l.verts.new(Vector((cx, -0.121 + 0.017 * ((abs(cx) / 0.078) ** 1.9), cz + 0.001)))
        c_back = bm_l.verts.new(Vector((cx, -0.118 + 0.017 * ((abs(cx) / 0.078) ** 1.9), cz + 0.001)))
        for s in range(n_rim):
            sn = (s + 1) % n_rim
            bm_l.faces.new((l_front[s], l_front[sn], c_front))
            bm_l.faces.new((l_back[sn], l_back[s], c_back))
            bm_l.faces.new((l_front[s], l_back[s], l_back[sn], l_front[sn]))

        # Chunky luxury white temples tapering back cleanly over ears
        arm_pts = [
            (side * 0.074, -0.102, 1.777, 0.0034, 0.0072),
            (side * 0.080, -0.074, 1.778, 0.0028, 0.0068),
            (side * 0.082, -0.036, 1.778, 0.0023, 0.0056),
            (side * 0.082,  0.004, 1.777, 0.0020, 0.0044),
            (side * 0.080,  0.028, 1.766, 0.0018, 0.0034),
        ]
        arm_rings = [
            [Vector((ax - wx, ay, az - wz)), Vector((ax + wx, ay, az - wz)),
             Vector((ax + wx, ay, az + wz)), Vector((ax - wx, ay, az + wz))]
            for ax, ay, az, wx, wz in arm_pts
        ]
        add_lofted_tube(bm_f, uv_f, arm_rings, closed_u=True, cap_bottom=True, cap_top=True)

        # Small luxury dark-metallic temple emblem plaque (seen clearly in Side view!)
        add_uv_box(bm_e, uv_e, Vector((side * 0.0835, -0.068, 1.778)), (0.0014, 0.0075, 0.0036))

    # Thick sculpted white bridge connecting left & right rims
    br_pts = [
        (-0.015, -0.118, 1.774, 0.0036, 0.0048),
        ( 0.000, -0.121, 1.776, 0.0036, 0.0046),
        ( 0.015, -0.118, 1.774, 0.0036, 0.0048),
    ]
    br_rings = [
        [Vector((bx, by - wy, bz - wz)), Vector((bx, by + wy, bz - wz)),
         Vector((bx, by + wy, bz + wz)), Vector((bx, by - wy, bz + wz))]
        for bx, by, bz, wy, wz in br_pts
    ]
    add_lofted_tube(bm_f, uv_f, br_rings, closed_u=True, cap_bottom=True, cap_top=True)

    return [
        create_mesh_object("SunglassesFrame", bm_f, mat_frame, "sunglasses"),
        create_mesh_object("SunglassesLens", bm_l, mat_lens, "sunglasses"),
        create_mesh_object("SunglassesEmblem", bm_e, mat_emblem, "sunglasses"),
    ]


# ---------------------------------------------------------------------------
# 4. SILVER / WHITE-GOLD CROSS DROP EARRINGS (BOTH EARS!)
# ---------------------------------------------------------------------------
def build_earrings(mat_silver):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    for side in (-1.0, 1.0):
        ex = side * 0.085
        ey = 0.005
        ez = 1.724

        # Small hoop ring hugging earlobe
        rot_h = Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix()
        add_torus_link(bm, uv, Vector((ex, ey, ez)), 0.0052, 0.0052, 0.0014, rot_h, seg_u=10, seg_v=6, flatten=1.0)

        # Dangling Latin cross below hoop (Z = 1.698..1.718, clearly visible in Front/Side/Back!)
        add_uv_box(bm, uv, Vector((ex, ey, ez - 0.016)), (0.0018, 0.0018, 0.0105))  # vertical bar
        add_uv_box(bm, uv, Vector((ex, ey, ez - 0.012)), (0.0018, 0.0064, 0.0019))  # horizontal bar (side view)
        add_uv_box(bm, uv, Vector((ex, ey, ez - 0.012)), (0.0064, 0.0018, 0.0019))  # horizontal bar (front/back)

    return [create_mesh_object("CrossEarrings", bm, mat_silver, "earrings")]


# ---------------------------------------------------------------------------
# 5. WHITE TURTLENECK / MOCK-NECK TEE UNDERNEATH
# ---------------------------------------------------------------------------
def build_turtleneck(mat_turtleneck):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Full white tee from peeking bottom hem (Z=0.916, ~3cm cleanly visible below bomber hem all around!)
    # up through chest (visible in open front) and up into snug mock-neck collar (Z=1.638!)
    z_levels = [
        (0.916, 0.214, 0.136, 0.134),  # bottom tee hem peeking cleanly below bomber!
        (0.950, 0.208, 0.132, 0.130),
        (1.010, 0.204, 0.130, 0.126),
        (1.090, 0.208, 0.134, 0.128),
        (1.180, 0.214, 0.138, 0.130),
        (1.280, 0.220, 0.140, 0.128),
        (1.380, 0.222, 0.138, 0.124),
        (1.460, 0.205, 0.126, 0.118),
        (1.525, 0.138, 0.100, 0.100),  # collarbone transition
        (1.565, 0.074, 0.072, 0.070),  # base of mock-neck collar
        (1.595, 0.066, 0.066, 0.064),  # mid turtleneck (ribbed!)
        (1.622, 0.065, 0.066, 0.064),  # upper turtleneck fold
        (1.638, 0.060, 0.061, 0.059),  # snug top rim hugging neck
    ]
    n_seg = 34
    rings = []
    v_vals = []
    for z, rx, ry_f, ry_b in z_levels:
        ring = []
        for s in range(n_seg):
            th = (s / float(n_seg)) * 2.0 * math.pi - math.pi
            st, ct = math.sin(th), math.cos(th)
            ry = ry_f if ct >= 0.0 else ry_b
            sq_x = math.copysign(abs(st) ** 0.88, st)
            sq_y = math.copysign(abs(ct) ** 0.88, ct)
            # Subtle soft vertical drape fold on exposed white front tee
            drape = 0.0028 * math.sin(th * 6.0 + z * 10.0) * max(0.0, ct) * smoothstep(0.95, 1.05, z) * smoothstep(1.52, 1.44, z)
            ring.append(Vector((rx * sq_x, 0.003 - (ry + drape) * sq_y, z)))
        rings.append(ring)
        v_vals.append(0.82 + 0.16 * (z - 1.565) / (1.638 - 1.565) if z >= 1.565 else (z - 0.922) / (1.565 - 0.922) * 0.74)

    add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_values=v_vals)
    return [create_mesh_object("WhiteTurtleneck", bm, mat_turtleneck, "turtleneck", center_hint=Vector((0, 0, 1.28)))]


# ---------------------------------------------------------------------------
# 6. ICED-OUT CUBAN LINK CHAIN + WINGED SACRED HEART PENDANT
# ---------------------------------------------------------------------------
def build_cuban_chain_and_pendant(mat_iced, mat_rose, mat_heart):
    objs = []

    # --- A. THICK INTERLOCKING MIAMI CUBAN LINK CHAIN ---
    bm_ch = bmesh.new()
    uv_ch = bm_ch.loops.layers.uv.new("UVMap")

    # Exact turtleneck front/side contour lookup so chain ALWAYS sits cleanly OUTSIDE turtleneck
    # while staying tucked cleanly INSIDE the ribbed bomber collar (ZERO clipping in Front/Side/Back!)
    tneck_prof = [
        (1.420, 0.214, 0.132, 0.121),
        (1.460, 0.205, 0.126, 0.118),
        (1.525, 0.138, 0.100, 0.100),
        (1.565, 0.074, 0.072, 0.070),
        (1.595, 0.066, 0.066, 0.064),
        (1.622, 0.065, 0.066, 0.064),
    ]

    def sample_tneck_r(zq):
        for idx in range(len(tneck_prof) - 1):
            z0, rx0, ryf0, ryb0 = tneck_prof[idx]
            z1, rx1, ryf1, ryb1 = tneck_prof[idx + 1]
            if z0 <= zq <= z1:
                u = (zq - z0) / (z1 - z0)
                return lerp(rx0, rx1, u), lerp(ryf0, ryf1, u), lerp(ryb0, ryb1, u)
        return 0.066, 0.066, 0.064

    # Front U/V drape hugging exact turtleneck superellipse surface (+11mm outward -> 100% continuous visibility!)
    n_links = 40
    curve_pts = []
    for i in range(n_links):
        t = (i / float(n_links)) * 2.0 * math.pi - math.pi  # 0 = front chest lowest point, +-pi = back neck
        ct = math.cos(t)
        st = math.sin(t)
        front_f = max(0.0, ct)
        z = lerp(1.596, 1.452, front_f ** 1.25)
        rx_t, ryf_t, ryb_t = sample_tneck_r(z)

        # Evaluate exact turtleneck surface at angle t_narrow (pulled slightly toward chest center in front)
        th_c = t * lerp(1.0, 0.36, front_f ** 1.8)
        st_c, ct_c = math.sin(th_c), math.cos(th_c)
        sq_x = math.copysign(abs(st_c) ** 0.88, st_c)
        sq_y = math.copysign(abs(ct_c) ** 0.88, ct_c)
        ry_surf = ryf_t if ct_c >= 0.0 else ryb_t
        tx = rx_t * sq_x
        ty = 0.003 - ry_surf * sq_y

        # Offset radially outward from turtleneck surface (+11.5mm in front, +5.5mm at back inside collar)
        rad_v = Vector((tx, ty - 0.003, 0.0))
        if rad_v.length > 1e-5:
            rad_v.normalize()
        off_r = lerp(0.0055, 0.0120, smoothstep(-0.1, 0.35, ct))
        x = tx + rad_v.x * off_r
        y = ty + rad_v.y * off_r
        curve_pts.append(Vector((x, y, z)))

    # Ensure bail sits cleanly at lowest front link
    p_bot = min(curve_pts, key=lambda p: p.z)

    for i in range(n_links):
        p_prev = curve_pts[(i - 1) % n_links]
        p_curr = curve_pts[i]
        p_next = curve_pts[(i + 1) % n_links]
        tang = (p_next - p_prev).normalized()
        out = Vector((p_curr.x, p_curr.y - 0.005, 0.0)).normalized()
        if out.length < 1e-4:
            out = Vector((0.0, -1.0, 0.0))
        side_v = tang.cross(out).normalized()
        out = side_v.cross(tang).normalized()

        twist = math.radians(24.0 if (i % 2 == 0) else -24.0)
        ct_w, st_w = math.cos(twist), math.sin(twist)
        n_a = side_v * ct_w + out * st_w
        n_b = -side_v * st_w + out * ct_w

        rot_mat = Matrix((
            (tang.x, n_a.x, n_b.x),
            (tang.y, n_a.y, n_b.y),
            (tang.z, n_a.z, n_b.z),
        ))
        add_torus_link(bm_ch, uv_ch, p_curr, radius_x=0.0128, radius_y=0.0102, tube_r=0.0048,
                       rot_mat=rot_mat, seg_u=12, seg_v=7, flatten=0.66)

    # Iced Pendant Bail connecting chain bottom (p_bot) to Sacred Heart crown
    bail_rot = Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix()
    add_torus_link(bm_ch, uv_ch, Vector((0.0, p_bot.y - 0.003, p_bot.z - 0.014)), 0.012, 0.008, 0.0038, bail_rot, seg_u=10, seg_v=6)

    # --- B. WINGED SACRED HEART PENDANT (CENTER CHEST Z = 1.325..1.428) ---
    bm_ht = bmesh.new()
    uv_ht = bm_ht.loops.layers.uv.new("UVMap")

    hc = Vector((0.0, p_bot.y - 0.004, p_bot.z - 0.076))
    n_hu, n_hv = 28, 7
    h_front, h_back = [], []
    for iv in range(n_hv):
        fv = iv / float(n_hv - 1)  # 0 = rim -> 1 = puffed center
        sc = lerp(1.0, 0.06, fv ** 0.85)
        bulge = 0.0135 * math.sin(fv * math.pi * 0.5)
        rf, rb = [], []
        for iu in range(n_hu):
            a = (iu / float(n_hu)) * 2.0 * math.pi
            # Classic parametric heart curve
            hx = 16.0 * (math.sin(a) ** 3) / 16.0
            hz = (13.0 * math.cos(a) - 5.0 * math.cos(2 * a) - 2.0 * math.cos(3 * a) - math.cos(4 * a)) / 16.0
            px = hc.x + hx * 0.025 * sc
            pz = hc.z + hz * 0.026 * sc
            rf.append(bm_ht.verts.new(Vector((px, hc.y - bulge, pz))))
            rb.append(bm_ht.verts.new(Vector((px, hc.y + bulge * 0.65, pz))))
        h_front.append(rf)
        h_back.append(rb)

    for iv in range(n_hv - 1):
        for iu in range(n_hu):
            iun = (iu + 1) % n_hu
            bm_ht.faces.new((h_front[iv][iu], h_front[iv][iun], h_front[iv + 1][iun], h_front[iv + 1][iu]))
            bm_ht.faces.new((h_back[iv][iun], h_back[iv][iu], h_back[iv + 1][iu], h_back[iv + 1][iun]))
    # Cap centers
    cf = bm_ht.verts.new(Vector((hc.x, hc.y - 0.014, hc.z)))
    cb = bm_ht.verts.new(Vector((hc.x, hc.y + 0.009, hc.z)))
    for iu in range(n_hu):
        iun = (iu + 1) % n_hu
        bm_ht.faces.new((h_front[-1][iu], h_front[-1][iun], cf))
        bm_ht.faces.new((h_back[-1][iun], h_back[-1][iu], cb))

    # 2) Metallic Rose-Gold / Iced Feathered Wings, Halo Frame & Flame Crown around Heart!
    bm_wg = bmesh.new()
    uv_wg = bm_wg.loops.layers.uv.new("UVMap")

    # Small iced crown/flame crest atop heart (Z = 1.392..1.422)
    flame_blades = [(-0.010, 0.018, 0.18), (0.0, 0.024, 0.0), (0.010, 0.018, -0.18)]
    for fx, fh, tilt in flame_blades:
        f_rings = []
        for k in range(5):
            tk = k / 4.0
            rx = lerp(0.0045, 0.0010, tk)
            ry = lerp(0.0038, 0.0010, tk)
            px = fx + math.sin(tilt) * fh * tk
            pz = 1.392 + fh * tk
            f_rings.append([
                Vector((px + rx * math.cos(a), hc.y - 0.002 + ry * math.sin(a), pz))
                for a in [s * 2.0 * math.pi / 6.0 for s in range(6)]
            ])
        add_lofted_tube(bm_wg, uv_wg, f_rings, closed_u=True, cap_bottom=True, cap_top=True)

    # Ornate metallic rim/cross accents right across the heart
    add_uv_box(bm_ch, uv_ch, Vector((0.0, hc.y - 0.0135, hc.z + 0.002)), (0.0024, 0.0020, 0.012))
    add_uv_box(bm_ch, uv_ch, Vector((0.0, hc.y - 0.0135, hc.z + 0.005)), (0.0085, 0.0020, 0.0024))

    # Symmetrical Lush Overlapping Feathered Angel Wings cradling the Sacred Heart (NOT spiky needles!)
    for side in (-1.0, 1.0):
        feathers = [
            (1.388, 0.044,  0.020, 0.0078),  # broad top outer wingtip sweeping upward!
            (1.379, 0.047,  0.011, 0.0076),
            (1.370, 0.045,  0.002, 0.0074),
            (1.361, 0.041, -0.007, 0.0070),
            (1.353, 0.035, -0.014, 0.0064),
            (1.345, 0.028, -0.019, 0.0058),
            (1.339, 0.020, -0.022, 0.0050),  # lower inner feather hugging heart bottom!
        ]
        for z0, span, dz_tip, r_base in feathers:
            w_rings = []
            for k in range(6):
                tk = k / 5.0
                px = side * (0.015 + span * tk)
                pz = z0 + dz_tip * (tk ** 1.15) + 0.005 * math.sin(tk * math.pi)
                py = hc.y + 0.004 + 0.007 * (tk ** 1.2)
                # Full overlapping flat feather blade tapering neatly at rounded tip
                rz = r_base * lerp(1.0, 0.42, tk ** 1.5)
                ry = r_base * 0.42 * lerp(1.0, 0.45, tk ** 1.4)
                w_rings.append([
                    Vector((px, py + ry * math.cos(a), pz + rz * math.sin(a)))
                    for a in [s * 2.0 * math.pi / 6.0 for s in range(6)]
                ])
            add_lofted_tube(bm_wg, uv_wg, w_rings, closed_u=True, cap_bottom=True, cap_top=True)

    objs.append(create_mesh_object("CubanChain", bm_ch, mat_iced, "chain"))
    objs.append(create_mesh_object("SacredHeartCenter", bm_ht, mat_heart, "pendant", center_hint=hc))
    objs.append(create_mesh_object("SacredHeartWings", bm_wg, mat_rose, "pendant", center_hint=hc))
    return objs


# ---------------------------------------------------------------------------
# 7. CREAM LEATHER VARSITY BOMBER JACKET (OPEN FRONT + PATCHES + SNAPS!)
# ---------------------------------------------------------------------------
def bomber_torso_point(z, theta):
    """
    Smooth athletic cream varsity bomber silhouette.
    theta = 0 is dead center front (-Y), +-pi is dead center back (+Y).
    """
    sin_t, cos_t = math.sin(theta), math.cos(theta)

    if z < 1.015:
        # Snug ribbed bomber waist hem (Z = 0.945..1.015)
        t = (z - 0.945) / (1.015 - 0.945)
        rx = lerp(0.208, 0.222, t)
        ry_f = lerp(0.136, 0.148, t)
        ry_b = lerp(0.132, 0.142, t)
    elif z < 1.18:
        # Subtle tailored bomber blouson drape above ribbed hem
        t = (z - 1.015) / (1.18 - 1.015)
        rx = lerp(0.222, 0.236, t) + 0.008 * math.sin(t * math.pi)
        ry_f = lerp(0.148, 0.152, t) + 0.007 * math.sin(t * math.pi)
        ry_b = lerp(0.142, 0.146, t) + 0.006 * math.sin(t * math.pi)
    elif z < 1.46:
        t = (z - 1.18) / (1.46 - 1.18)
        rx = lerp(0.236, 0.282, smoothstep(0.0, 1.0, t))
        ry_f = lerp(0.152, 0.146, t * 0.45)
        ry_b = lerp(0.146, 0.142, t * 0.45)
    else:
        # Realistic broad convex varsity bomber shoulder arch (NO cone/pyramid neck!)
        # Stays broad up to Z~1.525, then curves smoothly & cleanly into ribbed collar at Z=1.576!
        t = (z - 1.46) / (1.578 - 1.46)
        arch = math.sqrt(max(0.0, 1.0 - (t ** 2.15)))
        rx = lerp(0.098, 0.282, arch)
        ry_f = lerp(0.094, 0.146, arch ** 0.72)
        ry_b = lerp(0.098, 0.142, arch ** 0.72)

    sq_x = math.copysign(abs(sin_t) ** 0.86, sin_t)
    sq_y = math.copysign(abs(cos_t) ** 0.86, cos_t)
    ry = ry_f if cos_t >= 0.0 else ry_b

    x = rx * sq_x
    y = -ry * sq_y + 0.004

    # Soft realistic lambskin leather drape creases (never harsh or bumpy!)
    if 1.015 <= z <= 1.50:
        env = smoothstep(1.015, 1.06, z) * smoothstep(1.50, 1.44, z)
        fold_side = 0.0032 * math.sin(z * 24.0 - abs(sin_t) * 3.5) * (abs(sin_t) ** 1.2)
        back_pool = 0.0045 * math.sin((z - 1.015) * 32.0) * max(0.0, -cos_t) * smoothstep(1.22, 1.03, z)
        rad = math.hypot(x, y) + 1e-6
        disp = (fold_side + back_pool) * env
        x += (x / rad) * disp
        y += (y / rad) * disp

    return Vector((x, y, z))


def build_bomber_jacket(mat_jacket, mat_patch, mat_snap):
    objs = []

    # --- A. OPEN-FRONT CREAM LEATHER BOMBER TORSO (THICK SOLID SHELL WITH PLACKET EDGES!) ---
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    z_list = [
        0.945, 0.968, 0.992, 1.014,  # ribbed bottom waist hem (UV V in [0.00..0.13])
        1.035, 1.072, 1.115, 1.160, 1.205, 1.250, 1.295, 1.340,
        1.385, 1.425, 1.460, 1.495, 1.525, 1.552, 1.576,
    ]
    # Open front gap: theta spans from +open_th (viewer's right edge) around the back (+pi / -pi) to -open_th (viewer's left edge)!
    n_u = 38
    outer_g, inner_g = [], []
    v_vals = [
        (z - 0.945) / 0.069 * 0.13 if z <= 1.014 else 0.18 + (z - 1.014) / (1.576 - 1.014) * 0.80
        for z in z_list
    ]

    for iz, z in enumerate(z_list):
        # Clean ~10-12cm vertical front opening revealing white turtleneck & Sacred Heart pendant!
        open_th = lerp(0.27, 0.34, smoothstep(1.38, 1.57, z))
        # Wrap theta from +open_th -> +pi -> (2*pi - open_th) so back is continuous with zero seam!
        row_o, row_i = [], []
        for iu in range(n_u):
            fu = iu / float(n_u - 1)
            th_wrap = lerp(open_th, 2.0 * math.pi - open_th, fu)
            th = th_wrap if th_wrap <= math.pi else (th_wrap - 2.0 * math.pi)
            po = bomber_torso_point(z, th)
            # Inner lining inset 1.0cm inside leather shell for crisp solid jacket thickness!
            nrm = Vector((po.x, po.y - 0.004, 0.0)).normalized()
            pi = po - nrm * 0.011
            row_o.append(bm.verts.new(po))
            row_i.append(bm.verts.new(pi))
        outer_g.append(row_o)
        inner_g.append(row_i)

    # Outer leather surface + Inner lining surface
    for iz in range(len(z_list) - 1):
        v0, v1 = v_vals[iz], v_vals[iz + 1]
        for iu in range(n_u - 1):
            # Map u so center back (fu=0.5) is u=0.0/1.0, sides are 0.25/0.75
            u0 = (iu / float(n_u - 1) + 0.5) % 1.0
            u1 = ((iu + 1) / float(n_u - 1) + 0.5) % 1.0
            if abs(u1 - u0) > 0.5:
                u1 = u0 + 1.0 / float(n_u - 1)
            fo = bm.faces.new((outer_g[iz][iu], outer_g[iz][iu + 1], outer_g[iz + 1][iu + 1], outer_g[iz + 1][iu]))
            for lp, uv in zip(fo.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                lp[uv_layer].uv = uv
            fi = bm.faces.new((inner_g[iz][iu + 1], inner_g[iz][iu], inner_g[iz + 1][iu], inner_g[iz + 1][iu + 1]))
            for lp, uv in zip(fi.loops, [(u1, v0), (u0, v0), (u0, v1), (u1, v1)]):
                lp[uv_layer].uv = uv

    # Close front placket edges (iu=0 and iu=-1), bottom hem (iz=0), and top collar seam (iz=-1)
    for iz in range(len(z_list) - 1):
        v0, v1 = v_vals[iz], v_vals[iz + 1]
        fL = bm.faces.new((inner_g[iz][0], outer_g[iz][0], outer_g[iz + 1][0], inner_g[iz + 1][0]))
        fR = bm.faces.new((outer_g[iz][-1], inner_g[iz][-1], inner_g[iz + 1][-1], outer_g[iz + 1][-1]))
        for f in (fL, fR):
            for lp, uv in zip(f.loops, [(0.48, v0), (0.50, v0), (0.50, v1), (0.48, v1)]):
                lp[uv_layer].uv = uv
    for iu in range(n_u - 1):
        fb = bm.faces.new((outer_g[0][iu + 1], outer_g[0][iu], inner_g[0][iu], inner_g[0][iu + 1]))
        ft = bm.faces.new((outer_g[-1][iu], outer_g[-1][iu + 1], inner_g[-1][iu + 1], inner_g[-1][iu]))
        for lp in fb.loops:
            lp[uv_layer].uv = (0.5, 0.05)
        for lp in ft.loops:
            lp[uv_layer].uv = (0.5, 0.08)

    # Ribbed Stand Varsity Bomber Collar (Z = 1.568..1.610, wrapping around back & sides, open at front!)
    col_z = [1.566, 1.582, 1.598, 1.610]
    c_out, c_in = [], []
    for iz, cz in enumerate(col_z):
        t = iz / 3.0
        open_c = lerp(0.36, 0.56, t)
        rx_c = lerp(0.104, 0.084, t)
        ry_fc = lerp(0.096, 0.082, t)
        ry_bc = lerp(0.098, 0.085, t)
        ro, ri = [], []
        for iu in range(26):
            fu = iu / 25.0
            tw = lerp(open_c, 2.0 * math.pi - open_c, fu)
            th = tw if tw <= math.pi else (tw - 2.0 * math.pi)
            st, ct = math.sin(th), math.cos(th)
            ry = ry_fc if ct >= 0.0 else ry_bc
            po = Vector((rx_c * st, 0.004 - ry * ct, cz))
            nrm = Vector((po.x, po.y - 0.004, 0.0)).normalized()
            ro.append(bm.verts.new(po))
            ri.append(bm.verts.new(po - nrm * 0.011))
        c_out.append(ro)
        c_in.append(ri)

    for iz in range(len(col_z) - 1):
        v0, v1 = lerp(0.02, 0.12, iz / 3.0), lerp(0.02, 0.12, (iz + 1) / 3.0)
        for iu in range(25):
            u0, u1 = iu / 25.0, (iu + 1) / 25.0
            for f in (
                bm.faces.new((c_out[iz][iu], c_out[iz][iu + 1], c_out[iz + 1][iu + 1], c_out[iz + 1][iu])),
                bm.faces.new((c_in[iz][iu + 1], c_in[iz][iu], c_in[iz + 1][iu], c_in[iz + 1][iu + 1])),
            ):
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[uv_layer].uv = uv
    for iu in range(25):
        f = bm.faces.new((c_out[-1][iu], c_out[-1][iu + 1], c_in[-1][iu + 1], c_in[-1][iu]))
        for lp in f.loops:
            lp[uv_layer].uv = (iu / 25.0, 0.08)
    for iz in range(len(col_z) - 1):
        bm.faces.new((c_in[iz][0], c_out[iz][0], c_out[iz + 1][0], c_in[iz + 1][0]))
        bm.faces.new((c_out[iz][-1], c_in[iz][-1], c_in[iz + 1][-1], c_out[iz + 1][-1]))

    # Slanted Front Welt Pockets on lower left & right jacket panels (Z = 1.055..1.185)
    for side in (-1.0, 1.0):
        w_rings = []
        for k in range(6):
            tk = k / 5.0
            pz = lerp(1.060, 1.180, tk)
            th = side * lerp(0.68, 0.50, tk)
            bp = bomber_torso_point(pz, th)
            nrm = Vector((bp.x, bp.y, 0.0)).normalized()
            c = bp + nrm * 0.0045
            tang_h = Vector((-nrm.y, nrm.x, 0.0))
            w_rings.append([
                c - tang_h * 0.008 - nrm * 0.004,
                c + tang_h * 0.008 - nrm * 0.004,
                c + tang_h * 0.008 + nrm * 0.005,
                c - tang_h * 0.008 + nrm * 0.005,
            ])
        add_lofted_tube(bm, uv_layer, w_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.2, 0.4), v_range=(0.3, 0.5))

    objs.append(create_mesh_object("BomberTorso", bm, mat_jacket, "torso", center_hint=Vector((0, 0, 1.26))))

    # --- B. METALLIC SILVER SNAP BUTTONS ALONG OPEN PLACKET & RIBBED HEM ---
    bm_sn = bmesh.new()
    uv_sn = bm_sn.loops.layers.uv.new("UVMap")
    snap_zs = [0.964, 0.994, 1.078, 1.172, 1.266, 1.360, 1.454, 1.535]
    for side in (-1.0, 1.0):
        for sz in snap_zs:
            open_th = lerp(0.27, 0.34, smoothstep(1.38, 1.57, sz))
            th = side * (open_th + 0.075)
            bp = bomber_torso_point(sz, th)
            nrm = Vector((bp.x, bp.y, 0.0)).normalized()
            tang = Vector((-nrm.y, nrm.x, 0.0))
            r_btn = 0.0068 if sz > 1.01 else 0.0060
            s_rings = []
            for d_i, (off, sc) in enumerate([(0.000, 1.0), (0.0032, 1.0), (0.0046, 0.72)]):
                c = bp + nrm * off
                s_rings.append([
                    c + tang * (r_btn * sc * math.cos(a)) + Vector((0.0, 0.0, r_btn * sc * math.sin(a)))
                    for a in [k * 2.0 * math.pi / 10.0 for k in range(10)]
                ])
            add_lofted_tube(bm_sn, uv_sn, s_rings, closed_u=True, cap_bottom=False, cap_top=True)
    objs.append(create_mesh_object("BomberSnaps", bm_sn, mat_snap, "torso"))

    # --- C. FLUSH TONAL CHEST PATCHES ("23" ON -X RIGHT CHEST, "GF" ON +X LEFT CHEST) ---
    def build_chest_patch(name, th_min, th_max, z_min, z_max, u0, u1, v0, v1):
        bm_p = bmesh.new()
        uv_p = bm_p.loops.layers.uv.new("UVMap")
        nu, nv = 12, 12
        pf = []
        for iv in range(nv):
            fv = iv / float(nv - 1)
            pz = lerp(z_min, z_max, fv)
            rf = []
            for iu in range(nu):
                fu = iu / float(nu - 1)
                th = lerp(th_min, th_max, fu)
                bp = bomber_torso_point(pz, th)
                nrm = Vector((bp.x, bp.y, 0.0)).normalized()
                # Seamless feathered 0.4mm-to-1.1mm decal skin so ZERO square bounding box edge shows!
                edge_f = smoothstep(0.0, 0.14, fu) * smoothstep(1.0, 0.86, fu) * smoothstep(0.0, 0.14, fv) * smoothstep(1.0, 0.86, fv)
                rf.append(bm_p.verts.new(bp + nrm * (0.0004 + 0.0007 * edge_f)))
            pf.append(rf)
        for iv in range(nv - 1):
            pv0, pv1 = lerp(v0, v1, iv / float(nv - 1)), lerp(v0, v1, (iv + 1) / float(nv - 1))
            for iu in range(nu - 1):
                pu0, pu1 = lerp(u0, u1, iu / float(nu - 1)), lerp(u0, u1, (iu + 1) / float(nu - 1))
                f = bm_p.faces.new((pf[iv][iu], pf[iv][iu + 1], pf[iv + 1][iu + 1], pf[iv + 1][iu]))
                for lp, uv in zip(f.loops, [(pu0, pv0), (pu1, pv0), (pu1, pv1), (pu0, pv1)]):
                    lp[uv_p].uv = uv
        return create_mesh_object(name, bm_p, mat_patch, "torso", center_hint=Vector((0, 0, 1.35)))

    # Viewer's Left (-X) Chest: Bold Varsity "23" (Quadrant 1: u 0..0.5, v 0.5..1.0)
    objs.append(build_chest_patch("ChestPatch_23", -0.96, -0.34, 1.285, 1.430, 0.02, 0.48, 0.52, 0.98))
    # Viewer's Right (+X) Chest: Cursive "GF" Monogram (Quadrant 2: u 0.5..1.0, v 0.5..1.0)
    objs.append(build_chest_patch("ChestPatch_GF",  0.34,  0.96, 1.245, 1.445, 0.52, 0.98, 0.52, 0.98))

    # --- D. CREAM LEATHER BOMBER SLEEVES + RIBBED CUFFS + FLUSH TONAL SLEEVE PATCHES ---
    for side, tag in ((-1.0, "sleeveL"), (1.0, "sleeveR")):
        bm_sl = bmesh.new()
        uv_sl = bm_sl.loops.layers.uv.new("UVMap")

        # Athletic varsity bomber sleeves flowing seamlessly out of convex bomber shoulder arch!
        spine_pts = [
            (Vector((side * 0.310, -0.002, 0.942)), 0.046, 0.048, True),   # ribbed cuff edge
            (Vector((side * 0.310, -0.002, 0.968)), 0.049, 0.052, True),   # ribbed cuff mid
            (Vector((side * 0.310, -0.003, 0.996)), 0.055, 0.058, True),   # cuff-to-leather seam
            (Vector((side * 0.310, -0.004, 1.022)), 0.066, 0.071, False),  # gentle bomber sleeve stack
            (Vector((side * 0.310, -0.003, 1.075)), 0.065, 0.071, False),  # forearm
            (Vector((side * 0.310, -0.001, 1.135)), 0.064, 0.070, False),
            (Vector((side * 0.310,  0.002, 1.198)), 0.066, 0.072, False),  # elbow
            (Vector((side * 0.308,  0.002, 1.262)), 0.066, 0.073, False),  # lower bicep
            (Vector((side * 0.304,  0.002, 1.326)), 0.068, 0.076, False),  # mid bicep
            (Vector((side * 0.296,  0.002, 1.388)), 0.069, 0.079, False),  # upper bicep
            (Vector((side * 0.278,  0.002, 1.442)), 0.067, 0.082, False),  # smooth rounded deltoid!
            (Vector((side * 0.242,  0.002, 1.478)), 0.062, 0.083, False),  # seamlessly meets convex torso shoulder!
            (Vector((side * 0.195,  0.002, 1.490)), 0.055, 0.078, False),
            (Vector((side * 0.150,  0.002, 1.482)), 0.048, 0.072, False),
        ]

        n_seg = 26
        rings = []
        v_vals_s = []
        for idx, (pt, rx, ry, is_rib) in enumerate(spine_pts):
            if idx == 0:
                tang = (spine_pts[1][0] - pt).normalized()
            elif idx == len(spine_pts) - 1:
                tang = (pt - spine_pts[idx - 1][0]).normalized()
            else:
                tang = (spine_pts[idx + 1][0] - spine_pts[idx - 1][0]).normalized()

            n_fb = Vector((0.0, 1.0, 0.0))
            n_lat = n_fb.cross(tang).normalized()
            ring = []
            for s in range(n_seg):
                ang = (s / float(n_seg)) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)
                fold = 0.0
                if 3 <= idx <= 9:
                    fold = 0.0028 * math.sin(idx * 2.1 + ang * 2.0 * side) + 0.0015 * math.cos(idx * 2.7 - ang * 3.0)
                wp = pt + n_lat * ((rx + fold) * ca) + n_fb * ((ry + fold) * sa)
                if idx <= 9 and side * wp.x < 0.244:
                    wp.x = side * max(0.244, abs(wp.x))
                ring.append(wp)
            rings.append(ring)
            v_vals_s.append(lerp(0.01, 0.13, idx / 2.0) if is_rib else lerp(0.18, 0.96, (idx - 3) / float(len(spine_pts) - 4)))

        v_rings = add_lofted_tube(bm_sl, uv_sl, rings, closed_u=True, cap_bottom=False, cap_top=True,
                                  u_range=(0.0, 1.0), v_values=v_vals_s)

        # Inner cuff return lip
        cuff_in = [bm_sl.verts.new(Vector((side * 0.310 + 0.032 * math.cos(s * 2 * math.pi / n_seg),
                                           -0.002 + 0.034 * math.sin(s * 2 * math.pi / n_seg),
                                           0.958))) for s in range(n_seg)]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            f = bm_sl.faces.new((v_rings[0][sn], v_rings[0][s], cuff_in[s], cuff_in[sn]))
            for lp in f.loops:
                lp[uv_sl].uv = (0.5, 0.05)

        objs.append(create_mesh_object(f"Bomber_{tag}", bm_sl, mat_jacket, tag, center_hint=Vector((side * 0.31, 0.0, 1.25))))

        # Exact-Surface Feathered Sleeve Patches (sampled directly from actual sleeve stations -> ZERO step or dark edge!)
        def sample_sleeve_station(zq):
            for k in range(len(spine_pts) - 1):
                p0, rx0, ry0, _ = spine_pts[k]
                p1, rx1, ry1, _ = spine_pts[k + 1]
                if p0.z <= zq <= p1.z:
                    u = (zq - p0.z) / max(1e-6, p1.z - p0.z)
                    return p0.lerp(p1, u), lerp(rx0, rx1, u), lerp(ry0, ry1, u)
            p, rx, ry, _ = spine_pts[8]
            return p, rx, ry

        def build_sleeve_patch(pname, z_min, z_max, u0, u1, v0, v1):
            bm_sp = bmesh.new()
            uv_sp = bm_sp.loops.layers.uv.new("UVMap")
            nu, nv = 12, 12
            grid = []
            for iv in range(nv):
                fv = iv / float(nv - 1)
                pz = lerp(z_min, z_max, fv)
                c_pt, rx_s, ry_s = sample_sleeve_station(pz)
                row = []
                for iu in range(nu):
                    fu = iu / float(nu - 1)
                    ang_loc = lerp(0.84, -0.84, fu)
                    edge_f = smoothstep(0.0, 0.14, fu) * smoothstep(1.0, 0.86, fu) * smoothstep(0.0, 0.14, fv) * smoothstep(1.0, 0.86, fv)
                    # Feathered 0.7mm -> 1.4mm above exact sleeve surface (never clips into sleeve, never juts out!)
                    lift = 0.0024 + 0.0008 * edge_f
                    px = c_pt.x + side * (rx_s + lift) * math.cos(ang_loc)
                    py = c_pt.y + (ry_s + lift) * math.sin(ang_loc) * (-side)
                    row.append(bm_sp.verts.new(Vector((px, py, pz))))
                grid.append(row)
            for iv in range(nv - 1):
                pv0, pv1 = lerp(v0, v1, iv / float(nv - 1)), lerp(v0, v1, (iv + 1) / float(nv - 1))
                for iu in range(nu - 1):
                    pu0, pu1 = lerp(u0, u1, iu / float(nu - 1)), lerp(u0, u1, (iu + 1) / float(nu - 1))
                    if side < 0:
                        f = bm_sp.faces.new((grid[iv][iu + 1], grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][iu + 1]))
                        uvs = [(pu1, pv0), (pu0, pv0), (pu0, pv1), (pu1, pv1)]
                    else:
                        f = bm_sp.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
                        uvs = [(pu0, pv0), (pu1, pv0), (pu1, pv1), (pu0, pv1)]
                    for lp, uv in zip(f.loops, uvs):
                        lp[uv_sp].uv = uv
            return create_mesh_object(pname, bm_sp, mat_patch, tag, center_hint=Vector((side * 0.31, 0.0, 0.5 * (z_min + z_max))))

        if side < 0:
            # Right arm (-X, featured in Side view!): Upper "23" (reads left-to-right!) + Lower varsity "C" crest!
            objs.append(build_sleeve_patch("SleevePatch_R_23",    1.260, 1.388, 0.02, 0.48, 0.52, 0.98))
            objs.append(build_sleeve_patch("SleevePatch_R_Crest", 1.055, 1.182, 0.02, 0.48, 0.02, 0.48))
        else:
            # Left arm (+X): Matching tonal varsity patches on upper & lower sleeve
            objs.append(build_sleeve_patch("SleevePatch_L_Upper", 1.260, 1.388, 0.52, 0.98, 0.02, 0.48))
            objs.append(build_sleeve_patch("SleevePatch_L_Lower", 1.055, 1.182, 0.02, 0.48, 0.02, 0.48))

    return objs


# ---------------------------------------------------------------------------
# 8. SCULPTED TATTOOED HANDS + ICED WATCHES + CHUNKY ICED RINGS
# ---------------------------------------------------------------------------
def build_hands_and_jewelry(mat_skin, mat_iced, mat_dial):
    objs = []

    for side, tag in ((-1.0, "handL"), (1.0, "handR")):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        cx = side * 0.310

        # Wrist & Palm (built bottom-to-top, UV mapped so outer dorsal side -> u in [0.08..0.46] TATTOO ZONE,
        # inner palmar side -> u in [0.54..0.92] CLEAN SKIN ZONE!)
        palm_stations = [
            (0.850, 0.019, 0.043, -0.003, 0.005, 0.11),
            (0.874, 0.022, 0.045, -0.004, 0.004, 0.14),
            (0.902, 0.023, 0.041, -0.004, 0.002, 0.17),
            (0.928, 0.024, 0.032, -0.002, 0.000, 0.19),
            (0.958, 0.026, 0.030, -0.002, 0.000, 0.21),
        ]
        n_p = 16
        p_rings = []
        v_p = []
        for pz, rx, ry, cy, x_off, pv in palm_stations:
            ring = []
            for s in range(n_p):
                ang = (s / float(n_p)) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)
                sq_x = math.copysign(abs(ca) ** 0.78, ca)
                sq_y = math.copysign(abs(sa) ** 0.80, sa)
                # Offset angle so outer lateral face (dorsal back of hand!) sits at u ~ 0.26
                ring.append(Vector((cx + side * x_off + side * rx * sq_x, cy + ry * sq_y, pz)))
            p_rings.append(ring)
            v_p.append(pv)

        # Build faces with explicit UV where dorsal outer side (cos > 0 -> side*x > cx) maps to u ~ 0.26 (tattooed!)
        v_verts = [[bm.verts.new(pt) for pt in r] for r in p_rings]
        for r in range(len(p_rings) - 1):
            for s in range(n_p):
                sn = (s + 1) % n_p
                a0 = (s / float(n_p)) * 2.0 * math.pi
                a1 = ((s + 1) / float(n_p)) * 2.0 * math.pi
                # Map dorsal (a near 0 or 2pi) -> u ~ 0.26, palmar (a near pi) -> u ~ 0.74
                u0 = 0.26 + 0.48 * (0.5 - 0.5 * math.cos(a0))
                u1 = 0.26 + 0.48 * (0.5 - 0.5 * math.cos(a1))
                # Preserve outward winding regardless of side sign
                q = (v_verts[r][s], v_verts[r][sn], v_verts[r + 1][sn], v_verts[r + 1][s]) if side > 0 else (v_verts[r][sn], v_verts[r][s], v_verts[r + 1][s], v_verts[r + 1][sn])
                uvs = [(u0, v_p[r]), (u1, v_p[r]), (u1, v_p[r + 1]), (u0, v_p[r + 1])] if side > 0 else [(u1, v_p[r]), (u0, v_p[r]), (u0, v_p[r + 1]), (u1, v_p[r + 1])]
                f = bm.faces.new(q)
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = uv
        # Cap bottom & top of palm
        cb = bm.verts.new(sum(p_rings[0], Vector()) / float(n_p))
        ct = bm.verts.new(sum(p_rings[-1], Vector()) / float(n_p))
        for s in range(n_p):
            sn = (s + 1) % n_p
            fb = bm.faces.new((cb, v_verts[0][sn], v_verts[0][s]) if side > 0 else (cb, v_verts[0][s], v_verts[0][sn]))
            ft = bm.faces.new((ct, v_verts[-1][s], v_verts[-1][sn]) if side > 0 else (ct, v_verts[-1][sn], v_verts[-1][s]))
            for lp in fb.loops: lp[uv_layer].uv = (0.70, 0.10)
            for lp in ft.loops: lp[uv_layer].uv = (0.70, 0.20)

        # 4 Sculpted Fingers (dorsal upper knuckles mapped into finger-tattoo zone v=0.04..0.10!)
        fingers = [
            (-0.032, 0.072, 0.0102),  # Index
            (-0.010, 0.080, 0.0106),  # Middle
            ( 0.011, 0.074, 0.0100),  # Ring
            ( 0.031, 0.060, 0.0088),  # Pinky
        ]
        finger_ring_anchors = []
        for fi, (fy, flen, frad) in enumerate(fingers):
            f_rings = []
            for k in range(5, -1, -1):
                t = k / 5.0
                zf = 0.856 - flen * t
                xf = cx + side * (0.005 - 0.012 * (t ** 1.6))
                yf = fy - 0.003 * (1.0 - t)
                r = frad * lerp(1.0, 0.72, t ** 1.15)
                if k == 2:
                    finger_ring_anchors.append((fi, Vector((xf, yf, zf)), r))
                f_rings.append([
                    Vector((xf + r * 0.95 * math.cos(a), yf + r * math.sin(a), zf))
                    for a in [s * 2.0 * math.pi / 10.0 for s in range(10)]
                ])
            add_lofted_tube(bm, uv_layer, f_rings, closed_u=True, cap_bottom=True, cap_top=True,
                            u_range=(0.14, 0.40), v_range=(0.035, 0.105))

        # Sculpted Thumb
        th_pts = [
            (cx - side * 0.018, -0.056, 0.822, 0.0078),
            (cx - side * 0.019, -0.058, 0.836, 0.0100),
            (cx - side * 0.017, -0.054, 0.856, 0.0114),
            (cx - side * 0.011, -0.044, 0.878, 0.0128),
            (cx - side * 0.002, -0.026, 0.898, 0.0155),
        ]
        th_rings = [
            [Vector((tx + tr * math.cos(a), ty + tr * math.sin(a), tz))
             for a in [s * 2.0 * math.pi / 10.0 for s in range(10)]]
            for tx, ty, tz, tr in th_pts
        ]
        add_lofted_tube(bm, uv_layer, th_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.56, 0.86), v_range=(0.04, 0.14))

        objs.append(create_mesh_object(f"Hand_{tag}", bm, mat_skin, tag, center_hint=Vector((cx, -0.01, 0.87))))

        # --- ICED LUXURY WATCH ON WRIST (Z = 0.922..0.946, PEEKING UNDER BOMBER CUFF!) ---
        bm_w = bmesh.new()
        uv_w = bm_w.loops.layers.uv.new("UVMap")
        bm_wd = bmesh.new()
        uv_wd = bm_wd.loops.layers.uv.new("UVMap")

        # Chunky iced link watch bracelet around wrist
        w_rings = []
        for wz, sc in [(0.922, 0.98), (0.927, 1.04), (0.938, 1.04), (0.943, 0.98)]:
            w_rings.append([
                Vector((cx + 0.0315 * sc * math.cos(a), -0.002 + 0.0365 * sc * math.sin(a), wz))
                for a in [s * 2.0 * math.pi / 18.0 for s in range(18)]
            ])
        add_lofted_tube(bm_w, uv_w, w_rings, closed_u=True, cap_bottom=True, cap_top=True)

        # Prominent diamond-encrusted watch case & bezel on outer side of wrist!
        case_c = Vector((cx + side * 0.033, -0.004, 0.9325))
        b_rings = []
        for ox, rad in [(0.000, 0.0195), (0.004, 0.0205), (0.009, 0.0190), (0.011, 0.0165)]:
            b_rings.append([
                case_c + Vector((side * ox, rad * math.cos(a), rad * math.sin(a)))
                for a in [s * 2.0 * math.pi / 14.0 for s in range(14)]
            ])
        if side < 0:
            b_rings.reverse()
        add_lofted_tube(bm_w, uv_w, b_rings, closed_u=True, cap_bottom=True, cap_top=True)

        # Watch dial glass face inset slightly inside bezel
        d_rings = [
            [case_c + Vector((side * 0.0102, 0.0138 * math.cos(a), 0.0138 * math.sin(a))) for a in [s * 2.0 * math.pi / 12.0 for s in range(12)]],
            [case_c + Vector((side * 0.0114, 0.0130 * math.cos(a), 0.0130 * math.sin(a))) for a in [s * 2.0 * math.pi / 12.0 for s in range(12)]],
        ]
        if side < 0:
            d_rings.reverse()
        add_lofted_tube(bm_wd, uv_wd, d_rings, closed_u=True, cap_bottom=True, cap_top=True)

        objs.append(create_mesh_object(f"IcedWatch_{tag}", bm_w, mat_iced, f"watch_{tag}", center_hint=Vector((cx, 0, 0.933))))
        objs.append(create_mesh_object(f"WatchDial_{tag}", bm_wd, mat_dial, f"watch_{tag}", center_hint=case_c))

        # --- CHUNKY ICED RINGS ON FINGERS (3 RINGS PER HAND!) ---
        bm_rg = bmesh.new()
        uv_rg = bm_rg.loops.layers.uv.new("UVMap")
        ring_fingers = (0, 2, 3) if side < 0 else (0, 1, 2)  # matching reference asymmetrical bling!
        for fi, fpos, frad in finger_ring_anchors:
            if fi not in ring_fingers:
                continue
            r_rings = []
            for dz, sc in [(-0.0055, 0.96), (-0.0030, 1.05), (0.0030, 1.05), (0.0055, 0.96)]:
                r_rings.append([
                    fpos + Vector(((frad + 0.0032) * sc * math.cos(a), (frad + 0.0032) * sc * math.sin(a), dz))
                    for a in [s * 2.0 * math.pi / 12.0 for s in range(12)]
                ])
            add_lofted_tube(bm_rg, uv_rg, r_rings, closed_u=True, cap_bottom=True, cap_top=True)
            # Chunky iced diamond face on dorsal side of ring
            add_uv_box(bm_rg, uv_rg, fpos + Vector((side * (frad + 0.0048), 0.0, 0.0)), (0.0032, 0.0068, 0.0062))

        objs.append(create_mesh_object(f"IcedRings_{tag}", bm_rg, mat_iced, tag))

    return objs


# ---------------------------------------------------------------------------
# 9. CREAM / OFF-WHITE RELAXED STRAIGHT-FIT JEANS (SEAMS & BACK POCKETS!)
# ---------------------------------------------------------------------------
def build_cream_jeans(mat_jeans):
    objs = []

    # --- A. SMOOTH DENIM PELVIS / HIPS (Z = 0.728..0.968) ---
    bm_pel = bmesh.new()
    uv_pel = bm_pel.loops.layers.uv.new("UVMap")

    pel_z = [0.728, 0.760, 0.798, 0.838, 0.878, 0.916, 0.946, 0.968]
    n_p = 36
    pel_rings = []
    for z in pel_z:
        t = (z - 0.728) / (0.968 - 0.728)
        rx = lerp(0.215, 0.194, t ** 1.35) + 0.009 * math.sin(t * math.pi)
        ry_f = lerp(0.118, 0.116, t) + 0.007 * math.sin(t * math.pi)
        ry_b = lerp(0.128, 0.116, t) + 0.011 * math.sin(t * math.pi)
        ring = []
        for s in range(n_p):
            th = (s / float(n_p)) * 2.0 * math.pi - math.pi
            st, ct = math.sin(th), math.cos(th)
            sq_x = math.copysign(abs(st) ** 0.86, st)
            sq_y = math.copysign(abs(ct) ** 0.86, ct)
            ry = ry_f if ct >= 0.0 else ry_b
            x = rx * sq_x
            y = -ry * sq_y + 0.005
            crotch = smoothstep(0.80, 0.728, z) * math.exp(-((st / 0.32) ** 2))
            y *= (1.0 - 0.30 * crotch)
            z_eff = z + 0.032 * smoothstep(0.79, 0.728, z) * math.exp(-((st / 0.34) ** 2))
            if ct < -0.1:
                glute = math.exp(-(((abs(st) - 0.52) / 0.34) ** 2)) * math.sin(t * math.pi)
                y += 0.009 * glute * (-ct)
            ring.append(Vector((x, y, z_eff)))
        pel_rings.append(ring)

    add_lofted_tube(bm_pel, uv_pel, pel_rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_range=(0.74, 1.00))

    # TWO Classic Pentagonal Denim Back Patch Pockets (matching Back view!)
    for side in (-1.0, 1.0):
        pk_u, pk_v = 7, 7
        pk_f, pk_b = [], []
        for iv in range(pk_v):
            fv = iv / float(pk_v - 1)
            rf, rb = [], []
            for iu in range(pk_u):
                fu = iu / float(pk_u - 1)
                ux = fu * 2.0 - 1.0
                z_bot = 0.768 + 0.020 * abs(ux)  # pentagonal V bottom point!
                pz = lerp(z_bot, 0.892, fv)
                tz = (pz - 0.728) / (0.968 - 0.728)
                rx_p = lerp(0.215, 0.194, tz ** 1.35) + 0.009 * math.sin(tz * math.pi)
                ry_bp = lerp(0.128, 0.116, tz) + 0.011 * math.sin(tz * math.pi)
                th = side * lerp(2.08, 2.86, fu if side > 0 else (1.0 - fu))
                st, ct = math.sin(th), math.cos(th)
                sq_x = math.copysign(abs(st) ** 0.86, st)
                sq_y = math.copysign(abs(ct) ** 0.86, ct)
                glute = math.exp(-(((abs(st) - 0.52) / 0.34) ** 2)) * math.sin(tz * math.pi)
                bx = rx_p * sq_x
                by = -ry_bp * sq_y + 0.005 + 0.009 * glute * (-ct)
                nrm = Vector((bx, by, 0.0)).normalized()
                rf.append(bm_pel.verts.new(Vector((bx, by, pz)) + nrm * (0.0038 + 0.0012 * math.sin(fu * math.pi))))
                rb.append(bm_pel.verts.new(Vector((bx, by, pz)) + nrm * 0.0005))
            pk_f.append(rf)
            pk_b.append(rb)
        for iv in range(pk_v - 1):
            for iu in range(pk_u - 1):
                q = (pk_f[iv][iu], pk_f[iv][iu + 1], pk_f[iv + 1][iu + 1], pk_f[iv + 1][iu]) if side < 0 else (pk_f[iv][iu + 1], pk_f[iv][iu], pk_f[iv + 1][iu], pk_f[iv + 1][iu + 1])
                f = bm_pel.faces.new(q)
                for lp in f.loops:
                    lp[uv_pel].uv = (0.32 + 0.12 * iu / pk_u, 0.78 + 0.12 * iv / pk_v)
        for iu in range(pk_u - 1):
            bm_pel.faces.new((pk_f[-1][iu], pk_f[-1][iu + 1], pk_b[-1][iu + 1], pk_b[-1][iu]) if side < 0 else (pk_f[-1][iu + 1], pk_f[-1][iu], pk_b[-1][iu], pk_b[-1][iu + 1]))
            bm_pel.faces.new((pk_b[0][iu], pk_b[0][iu + 1], pk_f[0][iu + 1], pk_f[0][iu]) if side < 0 else (pk_b[0][iu + 1], pk_b[0][iu], pk_f[0][iu], pk_f[0][iu + 1]))
        for iv in range(pk_v - 1):
            bm_pel.faces.new((pk_b[iv][0], pk_f[iv][0], pk_f[iv + 1][0], pk_b[iv + 1][0]) if side < 0 else (pk_f[iv][0], pk_b[iv][0], pk_b[iv + 1][0], pk_f[iv + 1][0]))
            bm_pel.faces.new((pk_f[iv][-1], pk_b[iv][-1], pk_b[iv + 1][-1], pk_f[iv + 1][-1]) if side < 0 else (pk_b[iv][-1], pk_f[iv][-1], pk_f[iv + 1][-1], pk_b[iv + 1][-1]))

    objs.append(create_mesh_object("JeansPelvis", bm_pel, mat_jeans, "pants_pelvis", center_hint=Vector((0, 0, 0.85))))

    # --- B. RELAXED STRAIGHT-FIT CREAM DENIM LEGS (NATURAL STRAIGHT DRAPE + SUBTLE ANKLE STACK!) ---
    for side, tag in ((-1.0, "legL"), (1.0, "legR")):
        bm_l = bmesh.new()
        uv_l = bm_l.loops.layers.uv.new("UVMap")

        # Clean straight-fit denim proportions matching reference (tapered clean hem resting over chunky sneaker!)
        leg_stations = [
            (0.062, side * 0.140, -0.012, 0.068, 0.078, 0.003),  # clean straight hem over sneaker collar
            (0.092, side * 0.140, -0.010, 0.076, 0.087, 0.006),  # natural ankle break fold
            (0.130, side * 0.140, -0.007, 0.080, 0.090, 0.007),  # subtle stack fold
            (0.175, side * 0.140, -0.004, 0.077, 0.086, 0.005),
            (0.230, side * 0.140, -0.002, 0.080, 0.089, 0.005),  # lower calf
            (0.305, side * 0.140,  0.000, 0.082, 0.091, 0.005),  # mid calf
            (0.380, side * 0.140, -0.002, 0.084, 0.093, 0.006),  # upper calf
            (0.450, side * 0.140, -0.005, 0.083, 0.091, 0.007),  # knee crease
            (0.525, side * 0.140, -0.001, 0.089, 0.097, 0.005),  # lower thigh
            (0.600, side * 0.138,  0.001, 0.095, 0.103, 0.004),  # mid thigh
            (0.675, side * 0.132,  0.003, 0.099, 0.108, 0.003),  # upper thigh
            (0.745, side * 0.118,  0.004, 0.098, 0.110, 0.002),
            (0.810, side * 0.100,  0.005, 0.090, 0.106, 0.000),  # cleanly tucked inside pelvis
        ]

        n_seg = 24
        l_rings = []
        for idx, (z, cx, cy, rx, ry, famp) in enumerate(leg_stations):
            ring = []
            for s in range(n_seg):
                ang = (s / float(n_seg)) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)
                rx_eff = rx
                if ca * side < 0.0 and z < 0.72:
                    rx_eff = min(rx, 0.094)
                wave = math.sin(idx * 1.7 + ang * 2.0 * side) * 0.55 + math.cos(idx * 2.4 - ang * 3.0) * 0.45
                px = cx + (rx_eff + famp * wave) * ca
                py = cy + (ry + famp * wave) * sa
                if z > 0.68 and abs(px) > 0.218:
                    px = math.copysign(0.218, px)
                ring.append(Vector((px, py, z)))
            l_rings.append(ring)

        v_rings = add_lofted_tube(bm_l, uv_l, l_rings, closed_u=True, cap_bottom=False, cap_top=True,
                                  u_range=(0.0, 1.0), v_range=(0.0, 0.74))

        # Inner hem lip
        cuff_in = [bm_l.verts.new(Vector((side * 0.140 + 0.056 * math.cos(s * 2 * math.pi / n_seg),
                                          -0.010 + 0.068 * math.sin(s * 2 * math.pi / n_seg),
                                          0.080))) for s in range(n_seg)]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            f = bm_l.faces.new((v_rings[0][sn], v_rings[0][s], cuff_in[s], cuff_in[sn]))
            for lp in f.loops:
                lp[uv_l].uv = (0.5, 0.02)

        objs.append(create_mesh_object(f"Jeans_{tag}", bm_l, mat_jeans, tag, center_hint=Vector((side * 0.14, 0.0, 0.45))))

    return objs


# ---------------------------------------------------------------------------
# 10. WHITE CHUNKY LUXURY LOW-TOP SNEAKERS (FLAT ON Z = 0.000)
# ---------------------------------------------------------------------------
def sneaker_outline_xy(ang, side, scale_x=1.0, scale_y=1.0):
    ca, sa = math.cos(ang), math.sin(ang)
    if ca >= 0.0:
        y_loc = -0.055 - 0.180 * (ca ** 0.86) * scale_y
        w = (0.058 * (1.0 - 0.16 * (ca ** 2.2)) + 0.004 * math.sin(ca * math.pi)) * scale_x
        asym = -side * 0.0045 * (ca ** 1.6)
    else:
        h = -ca
        y_loc = -0.055 + 0.124 * (h ** 0.90) * scale_y
        w = lerp(0.056, 0.045, h ** 1.1) * scale_x
        asym = 0.0
    x_loc = w * sa + asym
    a_sp = side * math.radians(3.5)
    cs, ss = math.cos(a_sp), math.sin(a_sp)
    return side * 0.140 + (x_loc * cs - y_loc * ss), (x_loc * ss + y_loc * cs)


def build_sneakers(mat_upper, mat_panel, mat_sole, mat_laces):
    objs = []
    n_seg = 28
    for side, tag in ((-1.0, "shoeL"), (1.0, "shoeR")):
        shoe_c = Vector((side * 0.14, -0.08, 0.045))

        # Chunky sculpted luxury cupsole (Z = 0.000..0.032)
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.new("UVMap")
        s_rings = []
        for sz, sx, sy in [(0.000, 0.98, 0.985), (0.006, 1.01, 1.005), (0.011, 0.99, 0.995),
                           (0.017, 1.02, 1.010), (0.028, 1.01, 1.005), (0.032, 0.96, 0.980)]:
            s_rings.append([Vector((*sneaker_outline_xy((s / float(n_seg)) * 2 * math.pi - math.pi, side, sx, sy), sz))
                            for s in range(n_seg)])
        add_lofted_tube(bm_s, uv_s, s_rings, closed_u=True, cap_bottom=True, cap_top=True)
        objs.append(create_mesh_object(f"SneakerSole_{tag}", bm_s, mat_sole, tag, center_hint=shoe_c))

        # Sculpted leather upper body (Z = 0.028..0.108)
        bm_u = bmesh.new()
        uv_u = bm_u.loops.layers.uv.new("UVMap")
        u_rings = []
        for iv in range(10):
            fv = iv / 9.0
            ring = []
            for s in range(n_seg):
                ang = (s / float(n_seg)) * 2.0 * math.pi - math.pi
                ca = math.cos(ang)
                if ca > 0.25:
                    z_top = lerp(0.092, 0.060, ((ca - 0.25) / 0.75) ** 0.78)
                elif ca > -0.35:
                    z_top = lerp(0.106, 0.092, (ca + 0.35) / 0.60)
                else:
                    z_top = 0.108
                sc_x = lerp(0.985, 0.30, (fv ** 1.35) * ((ca - 0.15) / 0.85) ** 0.65) if ca > 0.15 else lerp(0.985, 0.76, fv ** 1.2)
                px, py = sneaker_outline_xy(ang, side, sc_x, lerp(0.985, 0.78 if ca > 0 else 0.90, fv ** 1.25))
                if ca > 0.0:
                    py = lerp(py, -0.058, (fv ** 1.8) * (ca ** 0.8) * 0.72)
                ring.append(Vector((px, py, lerp(0.028, z_top, fv ** 0.86))))
            u_rings.append(ring)
        add_lofted_tube(bm_u, uv_u, u_rings, closed_u=True, cap_bottom=False, cap_top=True)
        objs.append(create_mesh_object(f"SneakerUpper_{tag}", bm_u, mat_upper, tag, center_hint=shoe_c))

        # Layered luxury sneaker panels (toe mudguard, quarter side strap, heel counter)
        bm_ov = bmesh.new()
        uv_ov = bm_ov.loops.layers.uv.new("UVMap")
        toe_r = []
        for iv in range(4):
            fv = iv / 3.0
            toe_r.append([Vector((*sneaker_outline_xy(lerp(-1.18, 1.18, k / 12.0), side, lerp(1.018, 0.94, fv), lerp(1.018, 0.96, fv)), lerp(0.029, 0.049, fv))) for k in range(13)])
        add_lofted_tube(bm_ov, uv_ov, toe_r, closed_u=False, u_range=(0, 1), v_range=(0, 0.4))
        heel_r = []
        for iv in range(4):
            fv = iv / 3.0
            heel_r.append([Vector((*sneaker_outline_xy(lerp(math.pi - 1.10, math.pi + 1.10, k / 10.0), side, lerp(1.018, 0.91, fv), lerp(1.018, 0.96, fv)), lerp(0.030, 0.078, fv))) for k in range(11)])
        add_lofted_tube(bm_ov, uv_ov, heel_r, closed_u=False, u_range=(0, 1), v_range=(0.5, 0.9))
        objs.append(create_mesh_object(f"SneakerPanels_{tag}", bm_ov, mat_panel, tag, center_hint=shoe_c))

        # Crisp White Criss-Cross Shoelaces
        bm_lc = bmesh.new()
        uv_lc = bm_lc.loops.layers.uv.new("UVMap")
        a_sp = side * math.radians(3.5)
        cs, ss = math.cos(a_sp), math.sin(a_sp)

        def loc2w(lx, ly, lz):
            return Vector((side * 0.140 + (lx * cs - ly * ss), (lx * ss + ly * cs), lz))

        for i in range(5):
            t0, t1 = i / 4.5, min(1.0, (i + 0.65) / 4.5)
            y0, y1 = lerp(-0.152, -0.072, t0), lerp(-0.152, -0.072, t1)
            z0, z1 = lerp(0.067, 0.098, t0), lerp(0.067, 0.098, t1)
            w0 = lerp(0.028, 0.031, t0)
            for cross in (-1.0, 1.0):
                p0 = loc2w(-cross * w0, y0, z0 - 0.002)
                pm = loc2w(0.0, (y0 + y1) * 0.5, (z0 + z1) * 0.5 + (0.0045 if cross > 0 else 0.002))
                p1 = loc2w(cross * w0, y1, z1 - 0.002)
                l_rings = []
                for sk in range(5):
                    u = sk / 4.0
                    pt = ((1 - u) ** 2) * p0 + 2 * (1 - u) * u * pm + (u ** 2) * p1
                    l_rings.append([
                        pt + Vector((0, -0.0034, -0.0018)), pt + Vector((0,  0.0034, -0.0018)),
                        pt + Vector((0,  0.0034,  0.0018)), pt + Vector((0, -0.0034,  0.0018)),
                    ])
                add_lofted_tube(bm_lc, uv_lc, l_rings, closed_u=True, cap_bottom=True, cap_top=True)
        objs.append(create_mesh_object(f"SneakerLaces_{tag}", bm_lc, mat_laces, tag))

    return objs


# ---------------------------------------------------------------------------
# EXACT 17-BONE ARMATURE + DETERMINISTIC ANALYTICAL SKINNING
# ---------------------------------------------------------------------------
def build_armature():
    arm_data = bpy.data.armatures.new("Armature")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    arm_obj.location = (0.0, 0.0, 0.0)
    arm_obj.rotation_mode = "XYZ"
    arm_obj.rotation_euler = (0.0, 0.0, 0.0)
    arm_obj.scale = (1.0, 1.0, 1.0)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = arm_data.edit_bones
    created = {}
    for name, parent_name, head, tail, use_connect in BONE_SPEC:
        eb = ebones.new(name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.roll = 0.0
        eb.use_deform = True
        if parent_name is not None:
            eb.parent = created[parent_name]
            eb.use_connect = use_connect
        created[name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def compute_vertex_weights(part_tag, co):
    x, y, z = co.x, co.y, co.z
    w = {}

    if part_tag in ("hair", "beard", "sunglasses", "earrings"):
        w["head"] = 1.0
    elif part_tag == "head":
        if z >= 1.700:
            w["head"] = 1.0
        elif z >= 1.640:
            t = smoothstep(1.640, 1.700, z)
            w["head"], w["neck"] = t, 1.0 - t
        elif z >= 1.565:
            t = smoothstep(1.565, 1.640, z)
            w["neck"], w["chest"] = t, 1.0 - t
        else:
            w["chest"] = 1.0
    elif part_tag == "pendant":
        # Rigidly follows chest so Sacred Heart never distorts!
        w["chest"] = 1.0
    elif part_tag == "chain":
        if z <= 1.535:
            w["chest"] = 1.0
        else:
            t = smoothstep(1.535, 1.595, z) * 0.55
            w["neck"], w["chest"] = t, 1.0 - t
    elif part_tag == "turtleneck":
        if z >= 1.565:
            t = smoothstep(1.565, 1.630, z)
            w["neck"], w["chest"] = 0.80 * t, 1.0 - 0.80 * t
        elif z >= 1.440:
            w["chest"] = 1.0
        elif z >= 1.320:
            t = smoothstep(1.320, 1.440, z)
            w["chest"], w["spine"] = t, 1.0 - t
        elif z >= 1.060:
            w["spine"] = 1.0
        else:
            t = smoothstep(0.940, 1.060, z)
            w["spine"], w["hips"] = t, 1.0 - t
    elif part_tag == "torso":
        if z < 1.060:
            t = smoothstep(0.950, 1.060, z)
            wh, ws, wc = 1.0 - t, t, 0.0
        elif z < 1.320:
            wh, ws, wc = 0.0, 1.0, 0.0
        elif z < 1.440:
            t = smoothstep(1.320, 1.440, z)
            wh, ws, wc = 0.0, 1.0 - t, t
        else:
            wh, ws, wc = 0.0, 0.0, 1.0
        arm_w = 0.0
        if abs(x) > 0.195 and z > 1.380:
            arm_w = 0.42 * smoothstep(0.195, 0.278, abs(x)) * smoothstep(1.380, 1.485, z)
        neck_w = 0.0
        if z > 1.565:
            neck_w = 0.35 * smoothstep(1.565, 1.610, z)
        sc = max(0.0, 1.0 - arm_w - neck_w)
        if wh > 0: w["hips"] = wh * sc
        if ws > 0: w["spine"] = ws * sc
        if wc > 0: w["chest"] = wc * sc
        if arm_w > 0: w["upperArmL" if x < 0 else "upperArmR"] = arm_w
        if neck_w > 0: w["neck"] = neck_w
    elif part_tag in ("sleeveL", "sleeveR"):
        is_l = (part_tag == "sleeveL")
        u_arm = "upperArmL" if is_l else "upperArmR"
        l_arm = "lowerArmL" if is_l else "lowerArmR"
        hand = "handL" if is_l else "handR"
        ax = abs(x)
        chest_w = 0.0
        if z > 1.385 and ax < 0.295:
            chest_w = (1.0 - smoothstep(0.185, 0.295, ax)) * smoothstep(1.385, 1.470, z)
        if z >= 1.265:
            wu, wl, wh = 1.0, 0.0, 0.0
        elif z >= 1.135:
            t = smoothstep(1.135, 1.265, z)
            wu, wl, wh = t, 1.0 - t, 0.0
        elif z >= 0.968:
            wu, wl, wh = 0.0, 1.0, 0.0
        else:
            t = smoothstep(0.925, 0.968, z)
            wu, wl, wh = 0.0, t, 1.0 - t
        sc = 1.0 - chest_w
        if chest_w > 0: w["chest"] = chest_w
        if wu > 0: w[u_arm] = wu * sc
        if wl > 0: w[l_arm] = wl * sc
        if wh > 0: w[hand] = wh * sc
    elif part_tag in ("watch_handL", "watch_handR"):
        is_l = (part_tag == "watch_handL")
        l_arm, hand = ("lowerArmL", "handL") if is_l else ("lowerArmR", "handR")
        # Rigid watch sits firmly on distal wrist (follows lowerArm cleanly with slight hand follow)
        w[l_arm] = 0.78
        w[hand] = 0.22
    elif part_tag in ("handL", "handR"):
        is_l = (part_tag == "handL")
        l_arm, hand = ("lowerArmL", "handL") if is_l else ("lowerArmR", "handR")
        if z > 0.922:
            t = smoothstep(0.922, 0.958, z)
            w[l_arm], w[hand] = 0.65 * t, 1.0 - 0.65 * t
        else:
            w[hand] = 1.0
    elif part_tag == "pants_pelvis":
        if z >= 0.920:
            t = smoothstep(0.920, 0.970, z)
            w["spine"], w["hips"] = 0.25 * t, 1.0 - 0.25 * t
        elif z >= 0.865:
            w["hips"] = 1.0
        else:
            t_leg = smoothstep(0.865, 0.740, z) * 0.72
            rf = smoothstep(-0.045, 0.045, x)
            lf = 1.0 - rf
            w["hips"] = 1.0 - t_leg
            if t_leg * lf > 1e-4: w["thighL"] = t_leg * lf
            if t_leg * rf > 1e-4: w["thighR"] = t_leg * rf
    elif part_tag in ("legL", "legR"):
        is_l = (part_tag == "legL")
        thigh, shin, foot = ("thighL", "shinL", "footL") if is_l else ("thighR", "shinR", "footR")
        if z >= 0.735:
            t = smoothstep(0.735, 0.815, z)
            w["hips"], w[thigh] = 0.68 * t, 1.0 - 0.68 * t
        elif z >= 0.505:
            w[thigh] = 1.0
        elif z >= 0.375:
            t = smoothstep(0.375, 0.505, z)
            w[thigh], w[shin] = t, 1.0 - t
        elif z >= 0.120:
            w[shin] = 1.0
        else:
            t = smoothstep(0.068, 0.120, z)
            w[shin], w[foot] = 0.55 + 0.45 * t, 0.45 * (1.0 - t)
    elif part_tag in ("shoeL", "shoeR"):
        is_l = (part_tag == "shoeL")
        shin, foot = ("shinL", "footL") if is_l else ("shinR", "footR")
        if z <= 0.080:
            w[foot] = 1.0
        else:
            t = smoothstep(0.080, 0.110, z)
            w[shin], w[foot] = 0.42 * t, 1.0 - 0.42 * t
    else:
        w["hips"] = 1.0

    items = sorted([(k, v) for k, v in w.items() if v > 1e-4], key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(v for _, v in items)
    return [(k, v / total) for k, v in items] if total > 1e-8 else [("hips", 1.0)]


def join_and_skin_character(part_objs, arm_obj):
    bone_names = [b[0] for b in BONE_SPEC]

    z_min = min(min((obj.matrix_world @ v.co).z for v in obj.data.vertices) for obj in part_objs)
    if abs(z_min) > 1e-6:
        for obj in part_objs:
            for v in obj.data.vertices:
                v.co.z -= z_min
            obj.data.update()

    for obj in part_objs:
        tag = obj["part_tag"]
        vgroups = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}
        for v in obj.data.vertices:
            for bn, val in compute_vertex_weights(tag, v.co):
                vgroups[bn].add([v.index], val, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in part_objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = part_objs[0]
    bpy.ops.object.join()

    char_obj = bpy.context.view_layer.objects.active
    char_obj.name = "PersonajeAnuel"
    char_obj.data.name = "PersonajeAnuelMesh"
    char_obj.location = (0.0, 0.0, 0.0)
    char_obj.rotation_mode = "XYZ"
    char_obj.rotation_euler = (0.0, 0.0, 0.0)
    char_obj.scale = (1.0, 1.0, 1.0)
    char_obj.parent = arm_obj
    char_obj.matrix_parent_inverse = Matrix.Identity(4)

    mod = char_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True
    return char_obj


# ---------------------------------------------------------------------------
# SAVE .BLEND, EXPORT .GLB & VERIFY RE-IMPORTED GLB
# ---------------------------------------------------------------------------
def export_and_save(char_obj, arm_obj):
    os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)

    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"[SAVED] {BLEND_PATH}")

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    char_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_skins=True,
        export_all_influences=False,
        export_animations=False,
    )
    print(f"[EXPORTED] {GLB_PATH} ({os.path.getsize(GLB_PATH) / 1024.0:.1f} KB)")


def verify_reimported_glb():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)

    arm = None
    meshes = []
    for o in bpy.context.scene.objects:
        if o.type == "ARMATURE":
            arm = o
        elif o.type == "MESH" and (any(m.type == "ARMATURE" for m in o.modifiers) or "icosphere" not in o.name.lower()):
            meshes.append(o)

    assert arm is not None, "FAIL: No Armature in GLB!"
    assert len(meshes) >= 1, "FAIL: No Mesh in GLB!"
    bones = arm.data.bones
    assert len(bones) == 17, f"FAIL: Expected 17 bones, got {len(bones)}"

    max_err = 0.0
    for name, parent_name, head, tail, _ in BONE_SPEC:
        assert name in bones, f"FAIL: Missing bone '{name}'"
        b = bones[name]
        assert (b.parent.name if b.parent else None) == parent_name, f"FAIL: Parent mismatch on '{name}'"
        err = ((arm.matrix_world @ b.head_local) - Vector(head)).length
        max_err = max(max_err, err)
        assert err < 0.002, f"FAIL: Bone '{name}' head error {err:.5f}m"

    total_tris = total_verts = unweighted = over_4 = 0
    x_min = y_min = z_min = 1e9
    x_max = y_max = z_max = -1e9
    for mobj in meshes:
        me = mobj.data
        me.calc_loop_triangles()
        total_tris += len(me.loop_triangles)
        total_verts += len(me.vertices)
        for v in me.vertices:
            wco = mobj.matrix_world @ v.co
            x_min, x_max = min(x_min, wco.x), max(x_max, wco.x)
            y_min, y_max = min(y_min, wco.y), max(y_max, wco.y)
            z_min, z_max = min(z_min, wco.z), max(z_max, wco.z)
            ng = sum(1 for g in v.groups if g.weight > 1e-4)
            if ng == 0: unweighted += 1
            if ng > 4: over_4 += 1

    facing_ok = abs(y_min) > abs(y_max)
    print(
        f"[VERIFY] PASS!\n"
        f"  Bones: 17/17 exact hierarchy, max head error = {max_err:.6f}m\n"
        f"  Triangles: {total_tris}, Vertices: {total_verts}\n"
        f"  Unweighted verts: {unweighted}, >4 bone influences: {over_4}\n"
        f"  Bounds X: [{x_min:.3f}, {x_max:.3f}], Y: [{y_min:.3f}, {y_max:.3f}], Z: [{z_min:.4f}, {z_max:.3f}]\n"
        f"  Facing -Y check: {facing_ok}\n"
        f"  Materials ({len(bpy.data.materials)}): {[m.name for m in bpy.data.materials]}\n"
        f"  Embedded Images: {len(bpy.data.images)}"
    )
    assert unweighted == 0 and over_4 == 0
    assert abs(z_min) < 0.005 and 1.90 <= z_max <= 2.00
    return arm, meshes


# ---------------------------------------------------------------------------
# FAST STUDIO RENDERING: 4-VIEW TURNAROUND + FACE/CHAIN CLOSE-UP + POSE TESTS
# ---------------------------------------------------------------------------
def setup_fast_studio_scene(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 6
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 1
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.volume_bounces = 0
    scene.cycles.transparent_max_bounces = 1
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Neutral soft grey studio backdrop so CREAM/WHITE outfit pops crisply!
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.34, 0.36, 0.40, 1.0)
        bg.inputs["Strength"].default_value = 0.80

    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.05

    bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0, 0, -0.001))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("FloorMat")
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.36, 0.38, 0.42, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    floor.data.materials.append(fmat)

    def add_sun(name, rot_deg, energy, angle_deg, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type="SUN")
        ldata.energy = energy
        ldata.angle = math.radians(angle_deg)
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.rotation_mode = "XYZ"
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        return lobj

    add_sun("KeySun",  (48, 0, -34), 2.5, 14.0, (1.0, 0.98, 0.95))
    add_sun("FillSun", (56, 0,  46), 1.1, 24.0, (0.92, 0.96, 1.0))
    add_sun("RimSun",  (42, 0, 175), 1.4, 16.0, (1.0, 1.0, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj


def duplicate_character(arm, meshes, loc_x, rot_z_deg):
    new_arm = arm.copy()
    new_arm.data = arm.data
    new_arm.rotation_mode = "XYZ"
    new_arm.location = (loc_x, 0.0, 0.0)
    new_arm.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    bpy.context.collection.objects.link(new_arm)
    new_meshes = []
    for m in meshes:
        nm = m.copy()
        nm.data = m.data
        nm.parent = new_arm
        nm.rotation_mode = "XYZ"
        nm.location = (0.0, 0.0, 0.0)
        nm.rotation_euler = (0.0, 0.0, 0.0)
        nm.scale = (1.0, 1.0, 1.0)
        for mod in nm.modifiers:
            if mod.type == "ARMATURE":
                mod.object = new_arm
        bpy.context.collection.objects.link(nm)
        new_meshes.append(nm)
    return new_arm, new_meshes


def render_inspection_sheets(render_dir):
    os.makedirs(render_dir, exist_ok=True)
    arm, meshes = verify_reimported_glb()
    scene = bpy.context.scene
    cam_obj = setup_fast_studio_scene(scene)

    arm.rotation_mode = "XYZ"
    arm.location = (-1.65, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, 0.0)  # Front (-Y facing camera)

    # SHEET 1: 4-VIEW TURNAROUND (Front, Right Side facing right like ref, Back, Front 3/4)
    dup_side_a, dup_side_m = duplicate_character(arm, meshes, -0.55,  90.0)
    dup_back_a, dup_back_m = duplicate_character(arm, meshes,  0.55, 180.0)
    dup_34_a,   dup_34_m   = duplicate_character(arm, meshes,  1.65,  32.0)

    cam_obj.data.type = "ORTHO"
    cam_obj.data.ortho_scale = 4.65
    cam_obj.location = Vector((0.0, -5.0, 0.98))
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 0.98)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()

    scene.render.resolution_x = 1024
    scene.render.resolution_y = 512
    turnaround_path = os.path.join(render_dir, "anuel_turnaround.png")
    scene.render.filepath = turnaround_path
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {turnaround_path}")

    for obj in [dup_side_a, dup_back_a, dup_34_a] + dup_side_m + dup_back_m + dup_34_m:
        bpy.data.objects.remove(obj, do_unlink=True)

    # SHEET 2: FACE, CHAIN, PATCHES & SIDE PROFILE CLOSE-UP
    arm.location = (-0.52, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, math.radians(6.0))
    c_side_a, c_side_m = duplicate_character(arm, meshes, 0.52, 78.0)

    cam_obj.data.ortho_scale = 1.65
    cam_obj.location = Vector((0.0, -4.0, 1.56))
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 1.56)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    closeup_path = os.path.join(render_dir, "anuel_closeup.png")
    scene.render.filepath = closeup_path
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {closeup_path}")

    for obj in [c_side_a] + c_side_m:
        bpy.data.objects.remove(obj, do_unlink=True)

    # SHEET 3: GAMEPLAY POSE DEFORMATION TESTS (Walk Stride + Hold Bag/Pay Gesture + Toss Bag Arm Raise)
    def apply_pose(target_arm, pose_dict):
        bpy.context.view_layer.objects.active = target_arm
        bpy.ops.object.mode_set(mode="POSE")
        pb = target_arm.pose.bones
        for b in pb:
            b.rotation_mode = "XYZ"
            b.rotation_euler = (0.0, 0.0, 0.0)
        for bname, (rx, ry, rz) in pose_dict.items():
            pb[bname].rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
        bpy.ops.object.mode_set(mode="OBJECT")

    # Pose 1: Walking stride
    arm.location = (-1.22, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, math.radians(28.0))
    apply_pose(arm, {
        "hips": (3, 0, -6), "spine": (4, 0, 5), "chest": (3, 0, 8),
        "neck": (0, 0, -10), "head": (-3, 0, -14),
        "upperArmL": (26, 0, 10), "lowerArmL": (-34, 0, 0),
        "upperArmR": (-26, 0, -10), "lowerArmR": (-22, 0, 0),
        "thighL": (-26, 0, 0), "shinL": (22, 0, 0), "footL": (8, 0, 0),
        "thighR": (24, 0, 0), "shinR": (32, 0, 0), "footR": (-12, 0, 0),
    })

    # Pose 2: Holding bag in one hand + gesturing payment with OTHER free hand
    p2_a, p2_m = duplicate_character(arm, meshes, 0.00, -20.0)
    apply_pose(p2_a, {
        "spine": (-2, 0, -5), "chest": (-2, 0, -6),
        "neck": (2, 0, 10), "head": (2, 0, 12),
        "upperArmL": (-58, 0, 18), "lowerArmL": (-32, 0, -10), "handL": (10, 0, 0),   # gesturing payment!
        "upperArmR": (-18, 0, -14), "lowerArmR": (-56, 0, 0), "handR": (-10, 0, 0),   # holding bag handle!
        "thighL": (-8, 0, 4), "shinL": (12, 0, 0),
        "thighR": (6, 0, -4), "shinR": (8, 0, 0),
    })

    # Pose 3: High arm raise to toss bag inside Casa de Anuel
    p3_a, p3_m = duplicate_character(arm, meshes, 1.22, 24.0)
    apply_pose(p3_a, {
        "spine": (-5, 0, 8), "chest": (-4, 0, 12),
        "neck": (4, 0, -8), "head": (-8, 0, -10),
        "upperArmL": (14, 0, 14), "lowerArmL": (-24, 0, 0),
        "upperArmR": (-128, 0, -24), "lowerArmR": (-28, 0, 0), "handR": (-18, 0, 0),  # tossing bag!
        "thighL": (-14, 0, 4), "shinL": (18, 0, 0),
        "thighR": (12, 0, -4), "shinR": (16, 0, 0),
    })

    cam_obj.data.ortho_scale = 4.25
    cam_obj.location = Vector((0.0, -5.0, 1.02))
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 1.02)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 512
    pose_path = os.path.join(render_dir, "anuel_pose_tests.png")
    scene.render.filepath = pose_path
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {pose_path}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-dir", type=str, default=None)
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    print("[1/5] Generating procedural PBR textures...")
    tex_paths = generate_textures()
    print("[2/5] Building PBR materials & packing textures...")
    mats = build_materials(tex_paths)
    print("[3/5] Modeling Anuel geometry from scratch...")
    parts = []
    parts.append(build_head_and_neck(mats["skin"]))
    parts.extend(build_hair_and_beard(mats["hair"], mats["beard"]))
    parts.extend(build_sunglasses(mats["glass_frame"], mats["glass_lens"], mats["glass_emblem"]))
    parts.extend(build_earrings(mats["iced_silver"]))
    parts.extend(build_turtleneck(mats["turtleneck"]))
    parts.extend(build_cuban_chain_and_pendant(mats["iced_silver"], mats["rose_gold"], mats["pendant_heart"]))
    parts.extend(build_bomber_jacket(mats["jacket"], mats["jacket_patch"], mats["jacket_snap"]))
    parts.extend(build_hands_and_jewelry(mats["skin"], mats["iced_silver"], mats["watch_dial"]))
    parts.extend(build_cream_jeans(mats["jeans"]))
    parts.extend(build_sneakers(mats["sneaker_upper"], mats["sneaker_panel"], mats["sneaker_sole"], mats["sneaker_laces"]))
    print("[4/5] Building exact 17-bone Armature & analytical skinning...")
    arm_obj = build_armature()
    char_obj = join_and_skin_character(parts, arm_obj)
    print("[5/5] Saving .blend and exporting .glb...")
    export_and_save(char_obj, arm_obj)

    if args.render_dir:
        print("[RENDER] Verifying re-imported GLB & rendering turnaround, close-up & pose sheets...")
        render_inspection_sheets(args.render_dir)
    else:
        verify_reimported_glb()
    print("[DONE] All build and verification steps succeeded!")


if __name__ == "__main__":
    main()
