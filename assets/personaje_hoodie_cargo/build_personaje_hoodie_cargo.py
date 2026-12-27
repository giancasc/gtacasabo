"""
Procedural 3D Character Builder: Personaje Hoodie Cargo (Asset 1)
Built 100% from scratch for Blender 5.3+ following Reference Image 1.

Outputs:
- c:/Users/pc/Downloads/gtacasabo-main/assets/personaje_hoodie_cargo/personaje_hoodie_cargo.blend
- c:/Users/pc/Downloads/gtacasabo-main/assets/models/personaje_hoodie_cargo.glb
"""

import math
import os
import random
import struct
import zlib
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler
import numpy as np

# ==============================================================================
# PATHS & RIG SPECIFICATION
# ==============================================================================

WORKSPACE = r"c:\Users\pc\Downloads\gtacasabo-main"
BLEND_OUT = os.path.join(
    WORKSPACE, "assets", "personaje_hoodie_cargo", "personaje_hoodie_cargo.blend"
)
GLB_OUT = os.path.join(
    WORKSPACE, "assets", "models", "personaje_hoodie_cargo.glb"
)

# Exact 17-bone rig specification (name, parent, head, tail, use_connect)
RIG_BONES = [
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

# Material slot indices
MAT_SKIN = 0
MAT_EYE = 1
MAT_HAIR = 2
MAT_HOODIE = 3
MAT_UNDERSHIRT = 4
MAT_DENIM = 5
MAT_SNEAKERS = 6


# ==============================================================================
# UTILITY HELPERS
# ==============================================================================

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def np_smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0 + 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def make_noise_2d(h, w, scale_y, scale_x, seed=0):
    """Fast tileable value noise using numpy bilinear interpolation."""
    rng = np.random.default_rng(seed)
    gh = max(2, int(scale_y))
    gw = max(2, int(scale_x))
    grid = rng.random((gh, gw), dtype=np.float32)

    ys = np.linspace(0, gh, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, gw, w, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    yf = yf * yf * (3.0 - 2.0 * yf)
    xf = xf * xf * (3.0 - 2.0 * xf)

    yi1 = (yi + 1) % gh
    xi1 = (xi + 1) % gw

    c00 = grid[yi[:, None], xi[None, :]]
    c10 = grid[yi[:, None], xi1[None, :]]
    c01 = grid[yi1[:, None], xi[None, :]]
    c11 = grid[yi1[:, None], xi1[None, :]]

    top = c00 * (1.0 - xf[None, :]) + c10 * xf[None, :]
    bot = c01 * (1.0 - xf[None, :]) + c11 * xf[None, :]
    return top * (1.0 - yf[:, None]) + bot * yf[:, None]


def make_fbm_2d(h, w, base_scale=8, octaves=4, seed=42):
    out = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for i in range(octaves):
        sc = base_scale * (2 ** i)
        out += amp * make_noise_2d(h, w, sc, sc, seed=seed + i * 17)
        norm += amp
        amp *= 0.5
    return out / max(norm, 1e-6)


TEX_DIR = os.path.join(WORKSPACE, "assets", "personaje_hoodie_cargo", "textures")


def write_png_rgba(filepath, rgba_float):
    """Write HxWx4 float32 [0..1] array (bottom-to-top UV convention) to standard top-to-bottom PNG."""
    arr = np.clip(rgba_float, 0.0, 1.0)
    # Flip vertically because UV v=0 is bottom of image while PNG row 0 is top!
    img_u8 = (arr[::-1, :, :] * 255.0 + 0.5).astype(np.uint8)
    h, w, _ = img_u8.shape

    # Prepend filter byte 0 to each scanline
    raw = np.concatenate(
        [np.zeros((h, 1), dtype=np.uint8), img_u8.reshape(h, w * 4)],
        axis=1,
    ).tobytes()

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)  # 8-bit RGBA
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, level=6))
        + chunk(b"IEND", b"")
    )
    with open(filepath, "wb") as f:
        f.write(png)


def create_packed_image(name, rgba_array, colorspace="sRGB"):
    """Write real PNG on disk via pure Python, load cleanly into Blender, and pack it."""
    os.makedirs(TEX_DIR, exist_ok=True)
    png_path = os.path.join(TEX_DIR, f"{name}.png")
    write_png_rgba(png_path, rgba_array)
    img = bpy.data.images.load(png_path, check_existing=False)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    img.pack()
    return img


# ==============================================================================
# PROCEDURAL TEXTURE GENERATION (CRISP, GAME-READY <= 1024x1024)
# ==============================================================================

def generate_skin_textures():
    """
    Skin UV layout:
    - Head uses cylindrical UV centered at front face u=0.5 (u in [0..1], v in [0.22..0.98]):
      v = (z - 1.53) / (1.92 - 1.53) mapped into [0.24..0.96]
      angle = atan2(x, -y) -> u = 0.5 + angle / (2*pi)
    - Hands & Ears occupy lower strip v in [0.0..0.22]
    """
    H, W = 1024, 1024
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Base warm fair-tan skin tone matching Reference Image 1 (rich enough under bright studio lights)
    base = np.zeros((H, W, 4), dtype=np.float32)
    base[..., 0] = 0.82
    base[..., 1] = 0.60
    base[..., 2] = 0.46
    base[..., 3] = 1.0

    # Micro skin grain & subtle mottling
    grain = make_fbm_2d(H, W, base_scale=16, octaves=4, seed=101)
    fine = make_noise_2d(H, W, 192, 192, seed=102)
    base[..., 0] += (grain - 0.5) * 0.032 + (fine - 0.5) * 0.010
    base[..., 1] += (grain - 0.5) * 0.026 + (fine - 0.5) * 0.008
    base[..., 2] += (grain - 0.5) * 0.022 + (fine - 0.5) * 0.007

    # Helper to blend a soft Gaussian ellipse onto base
    def add_ellipse(uc, vc, ru, rv, color, alpha=1.0, power=2.0):
        du = (u - uc) / ru
        dv = (v - vc) / rv
        d = np.sqrt(du * du + dv * dv)
        mask = np.clip(1.0 - d, 0.0, 1.0) ** power * alpha
        for c in range(3):
            base[..., c] = base[..., c] * (1.0 - mask) + color[c] * mask

    # Map head Z to texture v: v_of_z(z) = 0.24 + (z - 1.53) / (1.92 - 1.53) * 0.72
    def vz(z):
        return 0.24 + (z - 1.53) / (1.92 - 1.53) * 0.72

    # Warm shadow under jawline/chin on neck (z ~ 1.56..1.65)
    neck_sh = (
        np_smoothstep(vz(1.665), vz(1.615), v)
        * np_smoothstep(vz(1.530), vz(1.575), v)
        * np.exp(-((u - 0.5) / 0.22) ** 2)
    )
    for c, mult in enumerate((0.80, 0.74, 0.70)):
        base[..., c] = base[..., c] * (1.0 - neck_sh * 0.50) + base[..., c] * mult * (neck_sh * 0.50)

    # Collarbone / neck side tendons
    add_ellipse(0.455, vz(1.595), 0.035, 0.055, (0.68, 0.46, 0.35), alpha=0.30)
    add_ellipse(0.545, vz(1.595), 0.035, 0.055, (0.68, 0.46, 0.35), alpha=0.30)

    # Warm cheeks / healthy blush & nose bridge warmth
    add_ellipse(0.422, vz(1.745), 0.058, 0.048, (0.82, 0.52, 0.41), alpha=0.32)
    add_ellipse(0.578, vz(1.745), 0.058, 0.048, (0.82, 0.52, 0.41), alpha=0.32)
    add_ellipse(0.500, vz(1.738), 0.022, 0.025, (0.84, 0.56, 0.43), alpha=0.28)
    # Subtle highlight down nose bridge & forehead
    add_ellipse(0.500, vz(1.760), 0.013, 0.042, (0.91, 0.72, 0.58), alpha=0.28)
    add_ellipse(0.500, vz(1.830), 0.080, 0.042, (0.88, 0.68, 0.54), alpha=0.16)

    # Subtle jaw/cheek contour & masculine jawline definition
    add_ellipse(0.390, vz(1.695), 0.055, 0.055, (0.68, 0.47, 0.36), alpha=0.28)
    add_ellipse(0.610, vz(1.695), 0.055, 0.055, (0.68, 0.47, 0.36), alpha=0.28)

    # Expressive eye sockets, dark upper lashes & eyelid crease (z ~ 1.778)
    for side in (-1, 1):
        eu = 0.5 + side * 0.056
        ev = vz(1.778)
        # Soft orbital shading
        add_ellipse(eu, ev + 0.007, 0.042, 0.024, (0.64, 0.44, 0.34), alpha=0.42)
        # Crisp dark upper lash line (clearly defines eyes from distance!)
        add_ellipse(eu, ev + 0.011, 0.031, 0.0080, (0.10, 0.06, 0.04), alpha=0.95, power=1.3)
        # Eyelid crease above
        add_ellipse(eu, ev + 0.023, 0.030, 0.0055, (0.50, 0.32, 0.24), alpha=0.62, power=1.4)
        # Lower lash contour
        add_ellipse(eu, ev - 0.013, 0.026, 0.0055, (0.54, 0.36, 0.27), alpha=0.55, power=1.5)

        # Strong natural dark brown eyebrows (z ~ 1.802)
        bu = 0.5 + side * 0.058
        bv = vz(1.803)
        bx = (u - bu) * side
        by = (v - bv) - 0.005 * np.sin(np.clip((bx + 0.028) / 0.060, 0.0, 1.0) * math.pi)
        brow_dist = np.sqrt((bx / 0.038) ** 2 + (by / 0.0115) ** 2)
        brow_mask = np.clip(1.0 - brow_dist, 0.0, 1.0) ** 1.2
        strokes = 0.78 + 0.22 * np.sin(u * 580.0 + v * 110.0)
        bm = np.clip(brow_mask * strokes * 0.94, 0.0, 1.0)
        for c, col in enumerate((0.15, 0.09, 0.06)):
            base[..., c] = base[..., c] * (1.0 - bm) + col * bm

    # Nose underside & crisp nostrils (z ~ 1.728)
    add_ellipse(0.500, vz(1.727), 0.026, 0.010, (0.60, 0.40, 0.30), alpha=0.52)
    add_ellipse(0.483, vz(1.728), 0.0095, 0.006, (0.34, 0.20, 0.15), alpha=0.82, power=1.4)
    add_ellipse(0.517, vz(1.728), 0.0095, 0.006, (0.34, 0.20, 0.15), alpha=0.82, power=1.4)

    # Lips: clearly readable warm natural male lips with calm friendly smile (z ~ 1.696)
    mv = vz(1.696)
    mx = (u - 0.5)
    smile_curve = mv + 0.006 * ((mx / 0.042) ** 2)
    ul_d = np.sqrt((mx / 0.042) ** 2 + ((v - (smile_curve + 0.007)) / 0.0095) ** 2)
    ul_m = np.clip(1.0 - ul_d, 0.0, 1.0) ** 1.3 * 0.72
    for c, col in enumerate((0.64, 0.38, 0.32)):
        base[..., c] = base[..., c] * (1.0 - ul_m) + col * ul_m
    ll_d = np.sqrt((mx / 0.038) ** 2 + ((v - (smile_curve - 0.008)) / 0.0105) ** 2)
    ll_m = np.clip(1.0 - ll_d, 0.0, 1.0) ** 1.3 * 0.65
    for c, col in enumerate((0.72, 0.44, 0.37)):
        base[..., c] = base[..., c] * (1.0 - ll_m) + col * ll_m
    line_d = np.sqrt((mx / 0.043) ** 2 + ((v - smile_curve) / 0.0034) ** 2)
    line_m = np.clip(1.0 - line_d, 0.0, 1.0) ** 1.2 * 0.88
    for c, col in enumerate((0.36, 0.20, 0.16)):
        base[..., c] = base[..., c] * (1.0 - line_m) + col * line_m
    # Subtle shadow under lower lip
    add_ellipse(0.500, vz(1.681), 0.028, 0.008, (0.60, 0.40, 0.30), alpha=0.48)

    # Hands & ears strip (v in [0.0..0.22]): subtle knuckle/palm warmth
    hand_zone = np_smoothstep(0.22, 0.19, v)
    knuckle = np.exp(-((v - 0.11) / 0.04) ** 2) * hand_zone
    base[..., 0] = base[..., 0] * (1.0 - knuckle * 0.12) + 0.84 * (knuckle * 0.12)
    base[..., 1] = base[..., 1] * (1.0 - knuckle * 0.12) + 0.57 * (knuckle * 0.12)
    base[..., 2] = base[..., 2] * (1.0 - knuckle * 0.12) + 0.46 * (knuckle * 0.12)

    albedo_img = create_packed_image("Tex_Skin_Albedo", base, "sRGB")

    # Roughness map (512x512): slightly lower roughness on lips/nose tip/forehead, matte elsewhere
    rH, rW = 512, 512
    rv = np.linspace(0.0, 1.0, rH, dtype=np.float32)[:, None]
    ru = np.linspace(0.0, 1.0, rW, dtype=np.float32)[None, :]
    r_noise = make_fbm_2d(rH, rW, base_scale=24, octaves=3, seed=103)
    rough = np.full((rH, rW), 0.56, dtype=np.float32) + (r_noise - 0.5) * 0.08
    # Slightly glossier lips & nose bridge
    lip_g = np.exp(-(((ru - 0.5) / 0.04) ** 2 + ((rv - vz(1.719)) / 0.015) ** 2))
    nose_g = np.exp(-(((ru - 0.5) / 0.025) ** 2 + ((rv - vz(1.760)) / 0.035) ** 2))
    rough = np.clip(rough - 0.16 * lip_g - 0.10 * nose_g, 0.28, 0.72)
    rough_rgba = np.stack([rough, rough, rough, np.ones_like(rough)], axis=-1)
    rough_img = create_packed_image("Tex_Skin_Roughness", rough_rgba, "Non-Color")

    return albedo_img, rough_img


def generate_eye_texture():
    """256x256 eyeball texture mapped polarly around front of eyeball (u, v centered at 0.5, 0.5)."""
    S = 256
    y = np.linspace(-1.0, 1.0, S, dtype=np.float32)[:, None]
    x = np.linspace(-1.0, 1.0, S, dtype=np.float32)[None, :]
    r = np.sqrt(x * x + y * y)
    ang = np.arctan2(y, x)

    # Sclera off-white with very slight warm pink rim
    img = np.zeros((S, S, 4), dtype=np.float32)
    img[..., 0] = 0.94 - 0.08 * np.clip(r, 0, 1)
    img[..., 1] = 0.92 - 0.12 * np.clip(r, 0, 1)
    img[..., 2] = 0.90 - 0.13 * np.clip(r, 0, 1)
    img[..., 3] = 1.0

    # Iris radius ~0.55, pupil radius ~0.23 (warm dark chestnut eyes matching Ref 1)
    iris_r = 0.55
    pupil_r = 0.23
    fibers = 0.5 + 0.5 * np.sin(ang * 38.0 + r * 14.0) * 0.6 + 0.4 * np.cos(ang * 23.0 - r * 9.0)

    iris_mask = np_smoothstep(iris_r + 0.03, iris_r - 0.02, r)
    limbal = np_smoothstep(iris_r - 0.10, iris_r - 0.01, r) * iris_mask
    # Rich dark warm brown iris matching reference
    ir = 0.24 + 0.14 * fibers * (1.0 - limbal * 0.7)
    ig = 0.13 + 0.08 * fibers * (1.0 - limbal * 0.7)
    ib = 0.07 + 0.04 * fibers * (1.0 - limbal * 0.7)
    # Darken outer limbal ring
    ir = ir * (1.0 - limbal * 0.55) + 0.06 * (limbal * 0.55)
    ig = ig * (1.0 - limbal * 0.55) + 0.03 * (limbal * 0.55)
    ib = ib * (1.0 - limbal * 0.55) + 0.02 * (limbal * 0.55)

    for c, val in enumerate((ir, ig, ib)):
        img[..., c] = img[..., c] * (1.0 - iris_mask) + val * iris_mask

    # Pupil
    pupil_mask = np_smoothstep(pupil_r + 0.02, pupil_r - 0.02, r)
    for c in range(3):
        img[..., c] = img[..., c] * (1.0 - pupil_mask) + 0.02 * pupil_mask

    # Subtle bright specular catchlight baked lightly so eyes always look alive
    catch1 = np.exp(-(((x + 0.13) / 0.075) ** 2 + ((y - 0.14) / 0.075) ** 2))
    catch2 = np.exp(-(((x - 0.11) / 0.04) ** 2 + ((y + 0.12) / 0.04) ** 2)) * 0.45
    catch = np.clip(catch1 + catch2, 0.0, 0.85)
    for c in range(3):
        img[..., c] = img[..., c] * (1.0 - catch) + 0.98 * catch

    return create_packed_image("Tex_Eye_Albedo", img, "sRGB")


def generate_hair_textures():
    """512x512 layered dark brown hair fiber albedo + bump (v = 0 root -> v = 1 tip)."""
    H, W = 512, 512
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Longitudinal hair strand ridges along V
    strands1 = make_noise_2d(H, W, 6, 128, seed=201)
    strands2 = make_noise_2d(H, W, 12, 256, seed=202)
    strands = 0.65 * strands1 + 0.35 * strands2

    # Root-to-tip gradient: dark espresso root, rich dark chestnut mid, warm brown sheen
    sheen = np.exp(-((v - 0.52) / 0.28) ** 2)
    root_dark = np_smoothstep(0.0, 0.25, v)
    tip_shade = 1.0 - 0.18 * np_smoothstep(0.75, 1.0, v)

    # Base dark brown matching Reference Image 1 (rich warm espresso-chestnut)
    r = (0.20 + 0.15 * strands + 0.11 * sheen) * (0.68 + 0.32 * root_dark) * tip_shade
    g = (0.125 + 0.095 * strands + 0.070 * sheen) * (0.68 + 0.32 * root_dark) * tip_shade
    b = (0.080 + 0.062 * strands + 0.042 * sheen) * (0.68 + 0.32 * root_dark) * tip_shade

    albedo = np.stack([r, g, b, np.ones_like(r)], axis=-1)
    bump_val = np.clip(0.25 + 0.75 * strands, 0.0, 1.0)
    bump = np.stack([bump_val, bump_val, bump_val, np.ones_like(bump_val)], axis=-1)

    return (
        create_packed_image("Tex_Hair_Albedo", albedo, "sRGB"),
        create_packed_image("Tex_Hair_Bump", bump, "Non-Color"),
    )


def generate_hoodie_textures():
    """
    1024x1024 washed charcoal-black cotton fleece hoodie texture.
    UV regions:
    - v in [0.16..1.0]: Main hoodie torso, sleeves, hood, kangaroo pocket (fleece fabric + seams + subtle fold wash)
    - v in [0.00..0.16]: Ribbed cuffs & waist hem (vertical ribbing bands)
    """
    H, W = 1024, 1024
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Soft smooth cotton fleece mottling + very fine subtle knit grain (NO harsh noisy speckles!)
    mottle = make_fbm_2d(H, W, base_scale=6, octaves=3, seed=301)
    knit_y = np.sin(v * 2.0 * math.pi * 180.0) * 0.5 + 0.5
    knit_x = np.sin(u * 2.0 * math.pi * 180.0) * 0.5 + 0.5
    weave = (knit_y * 0.5 + knit_x * 0.5)
    fine = make_noise_2d(H, W, 128, 128, seed=302)

    # Smooth washed charcoal-black cotton base (#36383E)
    val = 0.225 + (mottle - 0.5) * 0.036 + (weave - 0.5) * 0.008 + (fine - 0.5) * 0.008

    # Soft chest/shoulder highlight & subtle vertical drape folds
    upper_wash = np.exp(-((v - 0.72) / 0.24) ** 2) * 0.028
    drape_shade = np.sin(u * 2.0 * math.pi * 5.0 + 0.4) * 0.012 * np_smoothstep(0.18, 0.45, v)
    val = val + upper_wash + drape_shade

    # Ribbed cuffs & waist hem band (v < 0.16)
    rib_mask = np_smoothstep(0.165, 0.150, v)
    ribs = 0.5 + 0.5 * np.sin(u * 2.0 * math.pi * 92.0)
    val = val * (1.0 - rib_mask) + (0.175 + 0.036 * ribs) * rib_mask

    # Crisp stitch line separating ribbed band at v = 0.162
    seam_rib = np.exp(-((v - 0.162) / 0.003) ** 2)
    val = val - seam_rib * 0.045

    # Subtle side seams at u = 0.25 and u = 0.75 (for torso)
    side_seam = (
        np.exp(-((u - 0.25) / 0.003) ** 2) + np.exp(-((u - 0.75) / 0.003) ** 2)
    ) * (1.0 - rib_mask)
    val = val - side_seam * 0.028

    # Cool charcoal tint
    r = np.clip(val * 0.98, 0.05, 0.55)
    g = np.clip(val * 1.00, 0.05, 0.55)
    b = np.clip(val * 1.05, 0.05, 0.60)
    albedo = np.stack([r, g, b, np.ones_like(r)], axis=-1)

    # Gentle smooth bump map: soft cotton grain + vertical ribbing on cuffs/hem
    bump_v = 0.48 + (weave - 0.5) * 0.10 + (fine - 0.5) * 0.08 + (mottle - 0.5) * 0.14
    bump_v = bump_v * (1.0 - rib_mask) + (0.30 + 0.52 * ribs) * rib_mask
    bump_v = np.clip(bump_v - seam_rib * 0.25, 0.0, 1.0)
    bump = np.stack([bump_v, bump_v, bump_v, np.ones_like(bump_v)], axis=-1)

    return (
        create_packed_image("Tex_Hoodie_Albedo", albedo, "sRGB"),
        create_packed_image("Tex_Hoodie_Bump", bump, "Non-Color"),
    )


def generate_undershirt_texture():
    """256x256 soft off-white cotton crew-neck undershirt."""
    S = 256
    noise = make_fbm_2d(S, S, base_scale=12, octaves=3, seed=350)
    v = np.linspace(0.0, 1.0, S, dtype=np.float32)[:, None]
    rib = 0.5 + 0.5 * np.sin(v * 2.0 * math.pi * 48.0)
    r = 0.91 + (noise - 0.5) * 0.03 + (rib - 0.5) * 0.015
    g = 0.91 + (noise - 0.5) * 0.03 + (rib - 0.5) * 0.015
    b = 0.89 + (noise - 0.5) * 0.03 + (rib - 0.5) * 0.015
    arr = np.stack([r, g, b, np.ones_like(r)], axis=-1)
    return create_packed_image("Tex_Undershirt_Albedo", arr, "sRGB")


def generate_denim_textures():
    """
    1024x1024 faded dark blue-grey denim cargo jeans texture.
    UV mapping of jeans:
    - Legs & Pelvis: cylindrical angle around each leg (u=0.5 front, u=0.0/1.0 back,
      u=0.25/0.75 sides), v = (z - 0.04) / (1.00 - 0.04) in [0.0..1.0].
    - Cargo pockets & back pockets use dedicated high-detail patches or aligned UVs
      mapped neatly into the denim texture.
    """
    H, W = 1024, 1024
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Authentic diagonal denim twill weave
    twill = 0.5 + 0.5 * np.sin((u * 260.0 + v * 260.0) * 2.0 * math.pi)
    warp = 0.5 + 0.5 * np.sin(u * 380.0 * 2.0 * math.pi)
    weft = 0.5 + 0.5 * np.sin(v * 380.0 * 2.0 * math.pi)
    slub = make_noise_2d(H, W, 32, 256, seed=401)
    mottle = make_fbm_2d(H, W, base_scale=12, octaves=4, seed=402)

    # Dark slate-indigo denim base matching Reference Image 1
    r = np.full((H, W), 0.21, dtype=np.float32)
    g = np.full((H, W), 0.27, dtype=np.float32)
    b = np.full((H, W), 0.34, dtype=np.float32)

    # Twill & slub texture variation
    tex_var = (twill - 0.5) * 0.035 + (slub - 0.5) * 0.030 + (mottle - 0.5) * 0.050
    r += tex_var * 0.90
    g += tex_var * 0.95
    b += tex_var * 1.05

    # Signature worn faded greyish-tan-blue wash down front thighs & knees!
    # Front of leg is around u = 0.50; thigh-to-knee is v in [0.25..0.72]
    front_fade_u = np.exp(-((u - 0.50) / 0.15) ** 2)
    front_fade_v = np.exp(-((v - 0.48) / 0.25) ** 2)
    fade_mask = front_fade_u * front_fade_v * (0.80 + 0.35 * mottle)
    fade_mask = np.clip(fade_mask, 0.0, 0.88)
    # Warm greyish-beige faded denim highlight (matches the warm desaturated knee wash in Ref 1!)
    r = r * (1.0 - fade_mask) + 0.49 * fade_mask
    g = g * (1.0 - fade_mask) + 0.49 * fade_mask
    b = b * (1.0 - fade_mask) + 0.46 * fade_mask

    # Subtle back-of-seat & back-calf light wash (u near 0.0 or 1.0)
    back_u = np.exp(-(u / 0.14) ** 2) + np.exp(-((1.0 - u) / 0.14) ** 2)
    back_wash = back_u * np.exp(-((v - 0.78) / 0.14) ** 2) * 0.32
    r = r * (1.0 - back_wash) + 0.34 * back_wash
    g = g * (1.0 - back_wash) + 0.38 * back_wash
    b = b * (1.0 - back_wash) + 0.42 * back_wash

    # Horizontal upper-thigh whiskers (v in 0.78..0.90, front u around 0.5)
    whisker_zone = np.exp(-((u - 0.50) / 0.20) ** 2) * np.exp(-((v - 0.84) / 0.065) ** 2)
    whiskers = (0.5 + 0.5 * np.sin(v * 2.0 * math.pi * 42.0 + (u - 0.5) * 8.0)) ** 3
    w_m = whisker_zone * whiskers * 0.28
    r += w_m * 0.14
    g += w_m * 0.15
    b += w_m * 0.15

    # Subtle organic ankle crease wear near bottom (NO striped rings!)
    stack_zone = np_smoothstep(0.16, 0.03, v)
    stack_waves = (mottle - 0.5) * 0.8 + 0.25 * np.sin(v * 2.0 * math.pi * 10.0 + mottle * 6.0)
    r += stack_zone * stack_waves * 0.018
    g += stack_zone * stack_waves * 0.020
    b += stack_zone * stack_waves * 0.022

    # Vertical outer & inner seams (u = 0.25, u = 0.75) with darker seam trough + subtle faded edge
    seam_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    seam_dark = np.exp(-(seam_dist / 0.0035) ** 2)
    seam_edge = np.exp(-((seam_dist - 0.008) / 0.006) ** 2) * 0.25
    r = r * (1.0 - seam_dark * 0.40) + seam_edge * 0.10
    g = g * (1.0 - seam_dark * 0.40) + seam_edge * 0.11
    b = b * (1.0 - seam_dark * 0.40) + seam_edge * 0.12

    # Dashed denim topstitching along outer/inner seams & bottom hem & waistband
    dash_v = (np.sin(v * 2.0 * math.pi * 160.0) > 0.1).astype(np.float32)
    dash_u = (np.sin(u * 2.0 * math.pi * 160.0) > 0.1).astype(np.float32)
    stitch_seam = np.exp(-((seam_dist - 0.0055) / 0.0018) ** 2) * dash_v
    stitch_hem = np.exp(-((v - 0.022) / 0.0022) ** 2) * dash_u
    stitch_waist = np.exp(-((v - 0.965) / 0.0025) ** 2) * dash_u
    stitch = np.clip(stitch_seam + stitch_hem + stitch_waist, 0.0, 1.0)
    # Warm muted khaki-grey denim thread
    r = r * (1.0 - stitch * 0.7) + 0.58 * (stitch * 0.7)
    g = g * (1.0 - stitch * 0.7) + 0.52 * (stitch * 0.7)
    b = b * (1.0 - stitch * 0.7) + 0.40 * (stitch * 0.7)

    # Bottom cuff wear/fray highlight right at v ~ 0.008
    hem_wear = np.exp(-((v - 0.008) / 0.008) ** 2) * (0.6 + 0.4 * mottle)
    r += hem_wear * 0.08
    g += hem_wear * 0.08
    b += hem_wear * 0.08

    albedo = np.stack([r, g, b, np.ones_like(r)], axis=-1)

    # Denim bump: twill + warp/weft + seam grooves + stitches
    bump_v = 0.45 + (twill - 0.5) * 0.30 + (warp - 0.5) * 0.12 + (weft - 0.5) * 0.12
    bump_v = bump_v - seam_dark * 0.35 + stitch * 0.25 + stack_zone * stack_waves * 0.12
    bump_v = np.clip(bump_v, 0.0, 1.0)
    bump = np.stack([bump_v, bump_v, bump_v, np.ones_like(bump_v)], axis=-1)

    return (
        create_packed_image("Tex_Denim_Albedo", albedo, "sRGB"),
        create_packed_image("Tex_Denim_Bump", bump, "Non-Color"),
    )


def generate_sneaker_textures():
    """
    1024x1024 casual beige/off-white & grey low-top sneaker texture.
    UV mapping of sneakers:
    - u = normalized length from heel (0.0) to toe (1.0)
    - v = normalized height from bottom sole (0.0) to collar/tongue (1.0)
      (Midsole: v in [0.0..0.24], Upper: v in [0.24..0.85], Laces/tongue: v in [0.85..1.0])
    """
    H, W = 1024, 1024
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    grain = make_fbm_2d(H, W, base_scale=18, octaves=3, seed=501)
    fine = make_noise_2d(H, W, 256, 256, seed=502)

    # Base warm beige / off-white leather upper (#DDD6C8)
    r = np.full((H, W), 0.83, dtype=np.float32) + (grain - 0.5) * 0.04 + (fine - 0.5) * 0.015
    g = np.full((H, W), 0.80, dtype=np.float32) + (grain - 0.5) * 0.04 + (fine - 0.5) * 0.015
    b = np.full((H, W), 0.74, dtype=np.float32) + (grain - 0.5) * 0.04 + (fine - 0.5) * 0.015

    # Warm medium grey overlays matching Reference Image 1:
    # 1) Heel counter (u < 0.28, v in 0.24..0.72)
    heel_m = np_smoothstep(0.30, 0.27, u) * np_smoothstep(0.22, 0.25, v) * np_smoothstep(0.76, 0.70, v)
    # 2) Toe-cap mudguard overlay (u > 0.74, v in 0.24..0.52)
    toe_m = np_smoothstep(0.72, 0.75, u) * np_smoothstep(0.22, 0.25, v) * np_smoothstep(0.56, 0.48, v)
    # 3) Diagonal grey side stripe/panel (midfoot u in 0.34..0.64)
    diag = (u - 0.48) + (v - 0.46) * 0.65
    stripe_m = (
        np_smoothstep(-0.11, -0.09, diag)
        * np_smoothstep(0.11, 0.09, diag)
        * np_smoothstep(0.23, 0.26, v)
        * np_smoothstep(0.76, 0.71, v)
    )
    # 4) Eyestay strip along upper instep (u in 0.42..0.74, v in 0.65..0.84)
    eye_m = (
        np_smoothstep(0.40, 0.43, u)
        * np_smoothstep(0.76, 0.73, u)
        * np_smoothstep(0.64, 0.67, v)
        * np_smoothstep(0.86, 0.82, v)
    )

    grey_m = np.clip(heel_m + toe_m + stripe_m + eye_m, 0.0, 1.0)
    gr, gg, gb = 0.56 + (grain - 0.5) * 0.04, 0.54 + (grain - 0.5) * 0.04, 0.50 + (grain - 0.5) * 0.04
    r = r * (1.0 - grey_m) + gr * grey_m
    g = g * (1.0 - grey_m) + gg * grey_m
    b = b * (1.0 - grey_m) + gb * grey_m

    # Midsole (v in 0.06..0.24): clean off-white cream rubber with subtle horizontal foxing line
    mid_m = np_smoothstep(0.25, 0.235, v) * np_smoothstep(0.055, 0.070, v)
    mr, mg, mb = 0.87 + (fine - 0.5) * 0.02, 0.85 + (fine - 0.5) * 0.02, 0.80 + (fine - 0.5) * 0.02
    r = r * (1.0 - mid_m) + mr * mid_m
    g = g * (1.0 - mid_m) + mg * mid_m
    b = b * (1.0 - mid_m) + mb * mid_m

    # Midsole seam groove at v = 0.242 and thin stripe at v = 0.19
    groove = np.exp(-((v - 0.242) / 0.004) ** 2) * 0.55 + np.exp(-((v - 0.185) / 0.003) ** 2) * 0.20
    r *= (1.0 - groove * 0.45)
    g *= (1.0 - groove * 0.45)
    b *= (1.0 - groove * 0.45)

    # Bottom rubber outsole (v < 0.065): warm dark taupe-grey tread
    sole_m = np_smoothstep(0.070, 0.055, v)
    sr, sg, sb = 0.36 + (fine - 0.5) * 0.04, 0.34 + (fine - 0.5) * 0.04, 0.31 + (fine - 0.5) * 0.04
    r = r * (1.0 - sole_m) + sr * sole_m
    g = g * (1.0 - sole_m) + sg * sole_m
    b = b * (1.0 - sole_m) + sb * sole_m

    # Laces & tongue zone (v > 0.86): crisp off-white
    lace_m = np_smoothstep(0.85, 0.87, v)
    r = r * (1.0 - lace_m) + 0.92 * lace_m
    g = g * (1.0 - lace_m) + 0.90 * lace_m
    b = b * (1.0 - lace_m) + 0.86 * lace_m

    albedo = np.stack([r, g, b, np.ones_like(r)], axis=-1)

    # Bump (512x512)
    bH, bW = 512, 512
    bv = np.linspace(0.0, 1.0, bH, dtype=np.float32)[:, None]
    bfine = make_noise_2d(bH, bW, 192, 192, seed=503)
    b_groove = np.exp(-((bv - 0.242) / 0.005) ** 2)
    bump_val = np.clip(0.50 + (bfine - 0.5) * 0.20 - b_groove * 0.35, 0.0, 1.0)
    bump = np.stack([bump_val, bump_val, bump_val, np.ones_like(bump_val)], axis=-1)

    return (
        create_packed_image("Tex_Sneakers_Albedo", albedo, "sRGB"),
        create_packed_image("Tex_Sneakers_Bump", bump, "Non-Color"),
    )


def build_pbr_material(name, albedo_img, rough_img=None, bump_img=None,
                       roughness=0.75, specular=0.35, bump_strength=0.12,
                       bump_distance=0.004, subsurface=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (450, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (120, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Set roughness & specular safely for Blender 5.3
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    elif "Specular" in bsdf.inputs:
        bsdf.inputs["Specular"].default_value = specular
    if subsurface > 0.0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.008

    # Albedo texture
    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.location = (-320, 200)
    tex_col.image = albedo_img
    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_img is not None:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.location = (-320, -60)
        tex_r.image = rough_img
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if bump_img is not None:
        tex_b = nt.nodes.new("ShaderNodeTexImage")
        tex_b.location = (-400, -320)
        tex_b.image = bump_img
        bump = nt.nodes.new("ShaderNodeBump")
        bump.location = (-100, -300)
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = bump_distance
        nt.links.new(tex_b.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def create_materials():
    skin_alb, skin_rough = generate_skin_textures()
    eye_alb = generate_eye_texture()
    hair_alb, hair_bump = generate_hair_textures()
    hoodie_alb, hoodie_bump = generate_hoodie_textures()
    shirt_alb = generate_undershirt_texture()
    denim_alb, denim_bump = generate_denim_textures()
    sneaker_alb, sneaker_bump = generate_sneaker_textures()

    mats = [
        build_pbr_material(
            "Mat_Skin", skin_alb, rough_img=skin_rough,
            roughness=0.60, specular=0.28, subsurface=0.0
        ),
        build_pbr_material(
            "Mat_Eye", eye_alb,
            roughness=0.06, specular=0.85
        ),
        build_pbr_material(
            "Mat_Hair", hair_alb, bump_img=hair_bump,
            roughness=0.58, specular=0.32, bump_strength=0.10, bump_distance=0.003
        ),
        build_pbr_material(
            "Mat_Hoodie", hoodie_alb,
            roughness=0.88, specular=0.12
        ),
        build_pbr_material(
            "Mat_Undershirt", shirt_alb,
            roughness=0.84, specular=0.14
        ),
        build_pbr_material(
            "Mat_Denim", denim_alb, bump_img=denim_bump,
            roughness=0.82, specular=0.18, bump_strength=0.055, bump_distance=0.0025
        ),
        build_pbr_material(
            "Mat_Sneakers", sneaker_alb,
            roughness=0.66, specular=0.24
        ),
    ]
    return mats


# ==============================================================================
# BMESH GEOMETRY BUILDERS (WITH TAGS FOR CLEAN ANALYTICAL SKINNING)
# ==============================================================================

def add_loft(bm, uv_layer, rings_pts, rings_uvs, mat_idx, part_tag, tag_layer,
             closed_u=True, cap_bottom=False, cap_top=False, smooth=True, ensure_outward=True):
    """
    Create a clean quad loft from a list of rings with guaranteed outward face normals.
    rings_pts: list of rings, each ring is a list of N Vectors.
    rings_uvs: list of rings, each ring is a list of N (u, v) tuples (or N+1 if closed_u seam).
    """
    n_rings = len(rings_pts)
    n_seg = len(rings_pts[0])
    ring_centers = [sum((p for p in ring), Vector((0, 0, 0))) / n_seg for ring in rings_pts]

    v_rings = []
    for r_idx in range(n_rings):
        ring_v = []
        for s_idx in range(n_seg):
            v = bm.verts.new(rings_pts[r_idx][s_idx])
            v[tag_layer] = part_tag
            ring_v.append(v)
        v_rings.append(ring_v)

    # Determine whether default winding points outward relative to ring centers
    flip_winding = False
    if ensure_outward and closed_u and n_rings >= 2:
        dot_sum = 0.0
        for r in range(n_rings - 1):
            c_mid = 0.5 * (ring_centers[r] + ring_centers[r + 1])
            for s in range(n_seg):
                s_next = (s + 1) % n_seg
                p00 = rings_pts[r][s]
                p10 = rings_pts[r][s_next]
                p11 = rings_pts[r + 1][s_next]
                p01 = rings_pts[r + 1][s]
                nrm = (p10 - p00).cross(p01 - p00)
                fc = 0.25 * (p00 + p10 + p11 + p01)
                dot_sum += nrm.dot(fc - c_mid)
        if dot_sum < 0.0:
            flip_winding = True

    faces = []
    seg_count = n_seg if closed_u else (n_seg - 1)
    for r in range(n_rings - 1):
        for s in range(seg_count):
            s_next = (s + 1) % n_seg
            v00 = v_rings[r][s]
            v10 = v_rings[r][s_next]
            v11 = v_rings[r + 1][s_next]
            v01 = v_rings[r + 1][s]
            u_next = s + 1 if len(rings_uvs[r]) > n_seg else s_next
            if not flip_winding:
                verts_f = (v00, v10, v11, v01)
                uvs = (
                    rings_uvs[r][s],
                    rings_uvs[r][u_next],
                    rings_uvs[r + 1][u_next],
                    rings_uvs[r + 1][s],
                )
            else:
                verts_f = (v00, v01, v11, v10)
                uvs = (
                    rings_uvs[r][s],
                    rings_uvs[r + 1][s],
                    rings_uvs[r + 1][u_next],
                    rings_uvs[r][u_next],
                )
            try:
                f = bm.faces.new(verts_f)
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = smooth
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
            faces.append(f)

    if cap_bottom and closed_u:
        vc = bm.verts.new(ring_centers[0])
        vc[tag_layer] = part_tag
        c_uv = (0.5, rings_uvs[0][0][1])
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            u_next = s + 1 if len(rings_uvs[0]) > n_seg else s_next
            verts_c = (v_rings[0][s_next], v_rings[0][s], vc) if not flip_winding else (v_rings[0][s], v_rings[0][s_next], vc)
            uvs_c = (rings_uvs[0][u_next], rings_uvs[0][s], c_uv) if not flip_winding else (rings_uvs[0][s], rings_uvs[0][u_next], c_uv)
            try:
                f = bm.faces.new(verts_c)
                f.material_index = mat_idx
                f.smooth = smooth
                for loop, uv in zip(f.loops, uvs_c):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    if cap_top and closed_u:
        vc = bm.verts.new(ring_centers[-1])
        vc[tag_layer] = part_tag
        c_uv = (0.5, rings_uvs[-1][0][1])
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            u_next = s + 1 if len(rings_uvs[-1]) > n_seg else s_next
            verts_c = (v_rings[-1][s], v_rings[-1][s_next], vc) if not flip_winding else (v_rings[-1][s_next], v_rings[-1][s], vc)
            uvs_c = (rings_uvs[-1][s], rings_uvs[-1][u_next], c_uv) if not flip_winding else (rings_uvs[-1][u_next], rings_uvs[-1][s], c_uv)
            try:
                f = bm.faces.new(verts_c)
                f.material_index = mat_idx
                f.smooth = smooth
                for loop, uv in zip(f.loops, uvs_c):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    return v_rings


# Part tags (integers stored in custom int layer on vertices for exact skinning)
TAG_HEAD_NECK   = 1
TAG_HAIR        = 2
TAG_TORSO       = 3
TAG_HOOD        = 4
TAG_ARM_L       = 5
TAG_ARM_R       = 6
TAG_HAND_L      = 7
TAG_HAND_R      = 8
TAG_PELVIS      = 9
TAG_LEG_L       = 10
TAG_LEG_R       = 11
TAG_POCKET_L    = 12
TAG_POCKET_R    = 13
TAG_SHOE_L      = 14
TAG_SHOE_R      = 15
TAG_EYES_BROW   = 16


# ------------------------------------------------------------------------------
# 1. HEAD, FACE, NECK, EARS, EYES, EYEBROWS
# ------------------------------------------------------------------------------

def build_head_and_neck(bm, uv_layer, tag_layer):
    """
    Sculpted realistic-stylized male head & neck (Z = 1.53 to 1.915).
    Front faces -Y. Angle theta = 0 at front (-Y), +pi/2 at +X, -pi/2 at -X, +-pi at +Y.
    """
    n_seg = 40
    # Vertical z profile with extra density around chin, mouth, nose, eyes, brow
    z_levels = [
        1.530, 1.558, 1.585, 1.610, 1.630,
        1.646, 1.660, 1.674, 1.686, 1.696, 1.706,
        1.716, 1.726, 1.736, 1.748, 1.758, 1.768,
        1.778, 1.788, 1.798, 1.810, 1.825, 1.842,
        1.860, 1.878, 1.894, 1.906, 1.916
    ]

    rings_pts = []
    rings_uvs = []

    for z in z_levels:
        ring = []
        uv_ring = []

        # Smooth natural neck-to-head blend (eliminates giraffe neck & sharp chin pinch!)
        t_neck = clamp((z - 1.530) / (1.665 - 1.530), 0.0, 1.0)
        neck_rx = 0.074 * (1.0 - t_neck) + 0.062 * t_neck + (1.0 - smoothstep(1.530, 1.595, z)) * 0.022
        neck_ry = 0.072 * (1.0 - t_neck) + 0.063 * t_neck
        neck_yc = 0.012 * (1.0 - t_neck) + 0.007 * t_neck

        # Skull/face ellipsoid from chin (1.640) to crown (1.920)
        zc = 1.780
        hz = 0.140
        u_z = clamp((z - zc) / hz, -0.992, 0.992)
        s = math.sqrt(max(0.015, 1.0 - u_z * u_z))
        head_rx = 0.091 * s
        head_ry = 0.106 * s
        head_yc = 0.003

        if z < 1.748:
            chin_t = smoothstep(1.640, 1.728, z)
            head_rx *= (0.76 + 0.24 * chin_t)
            head_ry *= (0.87 + 0.13 * chin_t)
            head_yc -= (1.0 - chin_t) * 0.010
        elif z > 1.815:
            head_yc += smoothstep(1.815, 1.88, z) * 0.010

        blend_h = smoothstep(1.628, 1.676, z)
        rx = neck_rx * (1.0 - blend_h) + head_rx * blend_h
        ry = neck_ry * (1.0 - blend_h) + head_ry * blend_h
        yc = neck_yc * (1.0 - blend_h) + head_yc * blend_h

        v_uv = 0.24 + (z - 1.53) / (1.92 - 1.53) * 0.72

        for i in range(n_seg):
            frac = i / n_seg
            theta = (frac - 0.5) * 2.0 * math.pi
            sin_t = math.sin(theta)
            cos_t = math.cos(theta)

            x = rx * sin_t
            y = yc - ry * cos_t
            front_w = max(0.0, cos_t)

            # Sculpted chin protruding smoothly over neck (z ~ 1.658)
            if 1.635 < z < 1.695 and front_w > 0.0:
                chin_bump = math.exp(-((z - 1.660) / 0.022) ** 2) * (front_w ** 2.0)
                y -= 0.019 * chin_bump
                x *= (1.0 + 0.04 * chin_bump * (1.0 - abs(sin_t)))

            # Defined mandibular jaw corner at sides (z ~ 1.700)
            if 1.665 < z < 1.748:
                jaw_ang = math.exp(-((abs(theta) - 1.15) / 0.42) ** 2)
                jaw_z = math.exp(-((z - 1.700) / 0.025) ** 2)
                x += math.copysign(0.008 * jaw_ang * jaw_z, sin_t)

            # Zygomatic cheekbones (z ~ 1.760)
            cheekbone = math.exp(-((abs(theta) - 0.82) / 0.28) ** 2) * math.exp(-((z - 1.760) / 0.018) ** 2)
            x += math.copysign(0.005 * cheekbone, sin_t)
            y -= 0.004 * cheekbone

            # Eye sockets (z ~ 1.778)
            if 1.758 < z < 1.802 and front_w > 0.4:
                sock_l = math.exp(-(((theta + 0.36) / 0.16) ** 2 + ((z - 1.778) / 0.012) ** 2))
                sock_r = math.exp(-(((theta - 0.36) / 0.16) ** 2 + ((z - 1.778) / 0.012) ** 2))
                y += 0.011 * (sock_l + sock_r)

            # Brow ridge (z ~ 1.802)
            if 1.786 < z < 1.822 and front_w > 0.3:
                brow_w = math.exp(-((z - 1.802) / 0.010) ** 2) * math.exp(-((theta / 0.62) ** 2))
                y -= 0.007 * brow_w

            # Sculpted nose (clean straight bridge + rounded tip at z ~ 1.736)
            if 1.720 < z < 1.798 and abs(theta) < 0.30:
                nose_x = math.exp(-((theta / 0.115) ** 2))
                if z >= 1.736:
                    prof = smoothstep(1.796, 1.736, z) ** 0.85
                else:
                    prof = smoothstep(1.722, 1.736, z) ** 1.35
                y -= 0.019 * nose_x * prof
                ala_l = math.exp(-(((theta + 0.13) / 0.065) ** 2 + ((z - 1.734) / 0.0075) ** 2))
                ala_r = math.exp(-(((theta - 0.13) / 0.065) ** 2 + ((z - 1.734) / 0.0075) ** 2))
                y -= 0.0075 * (ala_l + ala_r)
                x += 0.0025 * (ala_r - ala_l)

            # Sculpted lips (z ~ 1.696)
            if 1.680 < z < 1.714 and abs(theta) < 0.38:
                lip_x = math.exp(-((theta / 0.21) ** 2))
                upper_lip = math.exp(-((z - 1.701) / 0.0055) ** 2) * lip_x
                lower_lip = math.exp(-((z - 1.691) / 0.0060) ** 2) * lip_x
                mouth_groove = math.exp(-((z - 1.696) / 0.0026) ** 2) * lip_x
                y -= 0.0065 * upper_lip + 0.0060 * lower_lip - 0.0035 * mouth_groove
                chin_dip = math.exp(-((z - 1.680) / 0.006) ** 2) * lip_x
                y += 0.0035 * chin_dip

            # Back of neck nape hollow
            if z < 1.74 and cos_t < -0.3:
                back_w = (-cos_t - 0.3) / 0.7
                nape_dip = math.exp(-((z - 1.685) / 0.032) ** 2) * back_w
                y -= 0.008 * nape_dip

            ring.append(Vector((x, y, z)))
            uv_ring.append((frac, v_uv))

        uv_ring.append((1.0, v_uv))
        rings_pts.append(ring)
        rings_uvs.append(uv_ring)

    add_loft(bm, uv_layer, rings_pts, rings_uvs, MAT_SKIN, TAG_HEAD_NECK, tag_layer,
             closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

    # --- Sculpted 3D Ears (Left & Right, aligned with eyes/nose z = 1.768) ---
    for side in (-1, 1):
        n_er = 14
        ear_rings = []
        ear_uvs = []
        profiles = [
            (0.000, 0.015, 0.025,  0.000),
            (0.008, 0.018, 0.030,  0.005),
            (0.014, 0.015, 0.027,  0.008),
            (0.011, 0.007, 0.014,  0.004),
        ]
        for p_idx, (out_d, ry_e, rz_e, y_shift) in enumerate(profiles):
            ring = []
            uv_r = []
            for k in range(n_er):
                a = (k / n_er) * 2.0 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                top_w = 1.15 if sa > 0 else 0.80
                ey = 0.006 + y_shift + ry_e * ca * top_w
                ez = 1.768 + rz_e * sa
                ey += 0.005 * sa
                flare = out_d * (0.55 + 0.55 * max(0.0, ca))
                ex = side * (0.081 + flare)
                ring.append(Vector((ex, ey, ez)))
                uv_r.append((0.15 + 0.05 * ca, 0.08 + 0.04 * sa))
            uv_r.append(uv_r[0])
            ear_rings.append(ring)
            ear_uvs.append(uv_r)

        add_loft(bm, uv_layer, ear_rings, ear_uvs, MAT_SKIN, TAG_HEAD_NECK, tag_layer,
                 closed_u=True, cap_bottom=False, cap_top=True, smooth=True)

    # --- Sculpted 3D Eyeballs (Seated naturally inside sockets for calm almond eye shape) ---
    for side in (-1, 1):
        cx = side * 0.0320
        cy = -0.0815
        cz = 1.7765
        rad = 0.0145
        n_lon = 16
        n_lat = 10
        eye_rings = []
        eye_uvs = []
        for lat in range(1, n_lat):
            phi = (lat / n_lat) * math.pi
            sp = math.sin(phi)
            cp = math.cos(phi)
            ring = []
            uv_r = []
            uv_rad = clamp(phi / (math.pi * 0.45), 0.0, 0.95) * 0.5
            for lon in range(n_lon):
                a = (lon / n_lon) * 2.0 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                px = cx + rad * sp * ca
                py = cy - rad * cp
                pz = cz + rad * sp * sa
                ring.append(Vector((px, py, pz)))
                uv_r.append((0.5 + uv_rad * ca, 0.5 + uv_rad * sa))
            uv_r.append(uv_r[0])
            eye_rings.append(ring)
            eye_uvs.append(uv_r)
        add_loft(bm, uv_layer, eye_rings, eye_uvs, MAT_EYE, TAG_EYES_BROW, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

        # Subtle dark upper lash / eyelid rim hooding the top of the eye for relaxed expression
        lid_rings, lid_uvs = [], []
        for idx in range(7):
            t = idx / 6.0  # 0 = inner corner -> 1 = outer corner
            lx = side * (0.017 + 0.030 * t)
            lz = 1.7785 + 0.0055 * math.sin(t * math.pi)
            ly = -0.0955 + 0.009 * ((t - 0.45) ** 2) * 4.0
            r_lid = 0.0024 * (0.45 + 0.55 * math.sin(t * math.pi))
            ring, uv_r = [], []
            for k in range(6):
                a = (k / 6) * 2.0 * math.pi
                ring.append(Vector((lx, ly - r_lid * math.cos(a), lz + r_lid * math.sin(a))))
                uv_r.append((k / 6, 0.05))
            uv_r.append((1.0, 0.05))
            lid_rings.append(ring)
            lid_uvs.append(uv_r)
        add_loft(bm, uv_layer, lid_rings, lid_uvs, MAT_HAIR, TAG_EYES_BROW, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

    # --- Sculpted 3D Eyebrows (Hugging brow ridge cleanly at z = 1.801) ---
    for side in (-1, 1):
        n_b = 9
        brow_rings = []
        brow_uvs = []
        for idx in range(n_b):
            t = idx / (n_b - 1)
            bx = side * (0.013 + 0.037 * t)
            bz = 1.800 + 0.0055 * math.sin(t * math.pi * 0.88) - 0.002 * (t ** 2)
            by = -0.1005 + 0.019 * (t ** 1.7)
            thick_z = 0.0048 * (1.0 - 0.52 * (t ** 2)) * (0.65 + 0.35 * math.sin(t * math.pi))
            thick_y = 0.0034 * (0.5 + 0.5 * math.sin(t * math.pi))
            ring = []
            uv_r = []
            for k in range(6):
                a = (k / 6) * 2.0 * math.pi
                ring.append(Vector((bx, by - thick_y * math.cos(a), bz + thick_z * math.sin(a))))
                uv_r.append((k / 6, t))
            uv_r.append((1.0, t))
            brow_rings.append(ring)
            brow_uvs.append(uv_r)
        add_loft(bm, uv_layer, brow_rings, brow_uvs, MAT_HAIR, TAG_EYES_BROW, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)


# ------------------------------------------------------------------------------
# 2. LAYERED SHAGGY DARK BROWN HAIR (SCULPTED BASE + ~68 TAPERED CLUMPS)
# ------------------------------------------------------------------------------

def add_hair_lock(bm, uv_layer, tag_layer, spine_pts, widths, thicknesses, twist=0.0):
    """Build a single sculpted 6-sided tapered hair clump along a 3D curve."""
    n_pts = len(spine_pts)
    n_seg = 6
    rings = []
    uvs = []
    up_ref = Vector((0.0, 0.0, 1.0))

    for idx in range(n_pts):
        p = spine_pts[idx]
        if idx == 0:
            tan = (spine_pts[1] - spine_pts[0]).normalized()
        elif idx == n_pts - 1:
            tan = (spine_pts[-1] - spine_pts[-2]).normalized()
        else:
            tan = (spine_pts[idx + 1] - spine_pts[idx - 1]).normalized()

        # Radial outward normal from head center (0, 0.01, 1.81)
        out_dir = (p - Vector((0.0, 0.01, 1.81)))
        if out_dir.length < 1e-4:
            out_dir = Vector((0.0, 1.0, 0.0))
        else:
            out_dir.normalize()

        # Orthogonal frame: side = tan x out_dir, norm = side x tan
        side = tan.cross(out_dir)
        if side.length < 1e-4:
            side = tan.cross(up_ref)
        side.normalize()
        norm = side.cross(tan).normalized()

        t_frac = idx / max(1, n_pts - 1)
        w = widths[idx]
        th = thicknesses[idx]
        rot = twist * t_frac

        ring = []
        uv_r = []
        for k in range(n_seg):
            a = (k / n_seg) * 2.0 * math.pi + rot
            ca, sa = math.cos(a), math.sin(a)
            # Diamond-elliptical cross section gives nice sculpted hair ridge highlights
            off = side * (w * ca) + norm * (th * sa)
            ring.append(p + off)
            uv_r.append((k / n_seg, t_frac))
        uv_r.append((1.0, t_frac))
        rings.append(ring)
        uvs.append(uv_r)

    add_loft(bm, uv_layer, rings, uvs, MAT_HAIR, TAG_HAIR, tag_layer,
             closed_u=True, cap_bottom=True, cap_top=True, smooth=True)


def build_hair(bm, uv_layer, tag_layer):
    """
    Build layered shaggy messy dark brown hair matching Reference Image 1:
    - Base hair scalp volume so zero bald gaps ever show
    - Forehead bangs (choppy locks hanging just above eyebrows)
    - Spiky crown/top tufts flaring organically
    - Sideburns & ear-framing locks
    - Shaggy nape/back locks resting above the hoodie collar
    """
    rng = random.Random(77)

    # 1) Sculpted inner hair volume cap covering scalp (back, top, upper sides)
    n_seg = 28
    n_rings = 14
    cap_rings = []
    cap_uvs = []
    head_c = Vector((0.0, 0.008, 1.805))

    for r_i in range(n_rings):
        t = r_i / (n_rings - 1)  # 0 = lower rim -> 1 = top crown
        ring = []
        uv_r = []
        for s_i in range(n_seg):
            frac = s_i / n_seg
            theta = (frac - 0.5) * 2.0 * math.pi  # 0 = front (-Y)
            cos_t = math.cos(theta)
            sin_t = math.sin(theta)

            # Hairline height varies around the head: high at forehead (1.845), lower at temples (1.76), low at nape (1.69)
            front_w = max(0.0, cos_t)
            back_w = max(0.0, -cos_t)
            side_w = abs(sin_t)
            z_bottom = 1.842 * (front_w ** 1.4) + 1.758 * (side_w ** 1.4) * (1.0 - 0.5 * front_w) + 1.685 * (back_w ** 1.2)
            # Blend smoothly if mixed
            z_bottom = 1.755 + 0.092 * cos_t - 0.068 * max(0.0, -cos_t)
            z_top = 1.924
            z = z_bottom * (1.0 - t) + z_top * t

            # Ellipsoidal radius hugging scalp snugly (no mushroom bowl bulge!)
            u_z = clamp((z - 1.795) / 0.128, -0.98, 0.992)
            s = math.sqrt(max(0.02, 1.0 - u_z * u_z))
            vol = 0.009 + 0.008 * back_w + 0.003 * math.sin(theta * 7.0 + t * 5.0) * (1.0 - t * 0.5)
            rx = (0.085 + vol) * s
            ry = (0.102 + vol) * s
            if r_i == 0:
                rx *= 0.94
                ry *= 0.94

            x = rx * sin_t
            y = 0.009 - ry * cos_t
            ring.append(Vector((x, y, z)))
            uv_r.append((frac, 0.15 + 0.70 * t))
        uv_r.append((1.0, 0.15 + 0.70 * t))
        cap_rings.append(ring)
        cap_uvs.append(uv_r)

    add_loft(bm, uv_layer, cap_rings, cap_uvs, MAT_HAIR, TAG_HAIR, tag_layer,
             closed_u=True, cap_bottom=False, cap_top=True, smooth=True)

    # Helper to compute scalp surface point for lock roots
    def scalp_pt(theta, z_val, offset=0.008):
        u_z = clamp((z_val - 1.795) / 0.128, -0.97, 0.985)
        s = math.sqrt(max(0.03, 1.0 - u_z * u_z))
        rx = (0.086 + offset) * s
        ry = (0.103 + offset) * s
        return Vector((rx * math.sin(theta), 0.008 - ry * math.cos(theta), z_val))

    # 2) Forehead Bangs (11 sharp choppy V-pointed locks just above expressive eyebrows)
    bang_specs = [
        # (theta, root_z, tip_z, flare_out, sweep_x, width, thick)
        (-0.85, 1.878, 1.798, 0.012, -0.012, 0.015, 0.007),
        (-0.68, 1.886, 1.812, 0.013, -0.008, 0.015, 0.007),
        (-0.52, 1.892, 1.804, 0.012, -0.006, 0.014, 0.007),
        (-0.36, 1.896, 1.815, 0.013, -0.004, 0.014, 0.007),
        (-0.20, 1.898, 1.802, 0.014, -0.002, 0.015, 0.008),
        (-0.04, 1.900, 1.814, 0.013,  0.003, 0.014, 0.007),
        ( 0.12, 1.898, 1.801, 0.014,  0.005, 0.015, 0.008),
        ( 0.28, 1.894, 1.814, 0.013,  0.006, 0.014, 0.007),
        ( 0.44, 1.890, 1.805, 0.012,  0.008, 0.015, 0.007),
        ( 0.62, 1.884, 1.812, 0.013,  0.010, 0.015, 0.007),
        ( 0.80, 1.878, 1.798, 0.012,  0.013, 0.015, 0.007),
    ]
    for theta, rz, tz, flare, sx, w, th in bang_specs:
        p0 = scalp_pt(theta, rz, 0.002)
        p1 = scalp_pt(theta, rz * 0.65 + tz * 0.35, 0.012) + Vector((sx * 0.25, -0.004, 0.002))
        p2 = scalp_pt(theta, rz * 0.30 + tz * 0.70, 0.013) + Vector((sx * 0.65, -flare * 0.65, 0.0))
        p3 = scalp_pt(theta, tz, 0.010) + Vector((sx, -flare, -0.003))
        add_hair_lock(
            bm, uv_layer, tag_layer,
            [p0, p1, p2, p3],
            [w * 0.90, w * 0.85, w * 0.50, 0.0012],
            [th * 0.85, th * 0.80, th * 0.48, 0.0010],
        )

    # 3) Crown / Top Spiky Layered Tufts (organic layered sweep matching Ref 1 silhouette!)
    crown_specs = [
        # (theta, start_z, length, lift_z, flare_r, width, thick)
        ( 0.00, 1.908, 0.075, 0.024, 0.056, 0.025, 0.010),
        (-0.45, 1.906, 0.078, 0.022, 0.068, 0.026, 0.010),
        ( 0.45, 1.906, 0.078, 0.020, 0.068, 0.026, 0.010),
        (-0.90, 1.898, 0.082, 0.014, 0.082, 0.028, 0.011),
        ( 0.90, 1.898, 0.082, 0.015, 0.082, 0.028, 0.011),
        (-1.35, 1.888, 0.086, 0.006, 0.088, 0.030, 0.011),
        ( 1.35, 1.888, 0.086, 0.008, 0.088, 0.030, 0.011),
        (-1.80, 1.884, 0.086, 0.002, 0.090, 0.030, 0.011),
        ( 1.80, 1.884, 0.086, 0.004, 0.090, 0.030, 0.011),
        (-2.28, 1.888, 0.088, 0.008, 0.088, 0.030, 0.011),
        ( 2.28, 1.888, 0.088, 0.006, 0.088, 0.030, 0.011),
        (-2.74, 1.894, 0.086, 0.014, 0.082, 0.028, 0.011),
        ( 2.74, 1.894, 0.086, 0.016, 0.082, 0.028, 0.011),
        ( 3.14, 1.898, 0.084, 0.018, 0.080, 0.028, 0.011),
        # Soft central spiky peaks (natural messy hair top)
        (-0.32, 1.910, 0.052, 0.030, 0.044, 0.020, 0.009),
        ( 0.35, 1.910, 0.050, 0.028, 0.046, 0.020, 0.009),
        (-2.75, 1.908, 0.054, 0.028, 0.052, 0.021, 0.009),
        ( 2.72, 1.907, 0.052, 0.026, 0.050, 0.021, 0.009),
    ]
    for theta, sz, length, lz, fr, w, th in crown_specs:
        dir_xy = Vector((math.sin(theta), -math.cos(theta), 0.0))
        p0 = Vector((0.024 * math.sin(theta), 0.008 - 0.026 * math.cos(theta), sz - 0.006))
        p1 = p0 + dir_xy * (fr * 0.45) + Vector((0.0, 0.0, lz * 0.72))
        p2 = p0 + dir_xy * (fr * 0.88) + Vector((0.0, 0.0, lz * 0.78 - 0.008))
        p3 = p0 + dir_xy * (fr * 1.18) + Vector((0.0, 0.0, lz * 0.40 - 0.024))
        add_hair_lock(
            bm, uv_layer, tag_layer,
            [p0, p1, p2, p3],
            [w * 0.95, w * 0.88, w * 0.48, 0.0014],
            [th * 0.9, th * 0.85, th * 0.48, 0.0012],
        )

    # 4) Sideburns & Side-Ear Framing Shaggy Locks (16 wide layered locks: 8 per side)
    for side in (-1, 1):
        side_specs = [
            # (abs_theta, root_z, tip_z, flare_x, shift_y, width, thick)
            (1.06, 1.855, 1.745, 0.016, -0.008, 0.020, 0.009),  # front sideburn
            (1.24, 1.868, 1.740, 0.024, -0.004, 0.024, 0.010),  # cheek/sideburn spike
            (1.42, 1.882, 1.788, 0.036,  0.000, 0.028, 0.011),  # above ear flare
            (1.58, 1.885, 1.770, 0.038,  0.006, 0.030, 0.011),  # upper-mid side tuft
            (1.78, 1.875, 1.740, 0.034,  0.012, 0.030, 0.011),  # behind ear upper
            (1.92, 1.845, 1.705, 0.028,  0.015, 0.028, 0.011),  # behind ear lower
            (2.05, 1.805, 1.665, 0.022,  0.014, 0.026, 0.010),  # lower side-nape feather
            (1.14, 1.810, 1.732, 0.011, -0.006, 0.016, 0.008),  # fine sideburn tip
        ]
        for at, rz, tz, fx, sy, w, th in side_specs:
            theta = side * at
            p0 = scalp_pt(theta, rz, 0.006)
            p1 = scalp_pt(theta, rz * 0.62 + tz * 0.38, 0.016) + Vector((side * fx * 0.45, sy * 0.4, 0.0))
            p2 = scalp_pt(theta, rz * 0.28 + tz * 0.72, 0.018) + Vector((side * fx * 0.90, sy * 0.8, 0.0))
            p3 = scalp_pt(theta, tz, 0.014) + Vector((side * fx, sy, -0.004))
            add_hair_lock(
                bm, uv_layer, tag_layer,
                [p0, p1, p2, p3],
                [w * 0.92, w, w * 0.62, 0.0018],
                [th * 0.85, th, th * 0.62, 0.0015],
            )

    # 5) Back & Nape Shaggy Layered Locks (wide overlapping lush sheets, NO comb-teeth gaps!)
    # Tier A: Upper back / occiput (9 wide overlapping locks)
    for k in range(9):
        frac = k / 8.0
        theta = math.pi * (0.62 + 0.76 * frac) + rng.uniform(-0.04, 0.04)
        if theta > math.pi:
            theta -= 2.0 * math.pi
        rz = 1.894 - 0.008 * abs(frac - 0.5)
        tz = 1.768 + rng.uniform(-0.015, 0.015)
        p0 = scalp_pt(theta, rz, 0.010)
        out = Vector((math.sin(theta), -math.cos(theta), 0.0))
        p1 = scalp_pt(theta, rz * 0.6 + tz * 0.4, 0.020) + out * 0.014
        p2 = scalp_pt(theta, rz * 0.25 + tz * 0.75, 0.020) + out * 0.022
        p3 = scalp_pt(theta, tz, 0.016) + out * 0.026
        add_hair_lock(
            bm, uv_layer, tag_layer,
            [p0, p1, p2, p3],
            [0.032, 0.035, 0.022, 0.0020],
            [0.013, 0.014, 0.009, 0.0016],
        )

    # Tier B: Mid back hair (8 wide overlapping locks)
    for k in range(8):
        frac = k / 7.0
        theta = math.pi * (0.66 + 0.68 * frac) + rng.uniform(-0.04, 0.04)
        if theta > math.pi:
            theta -= 2.0 * math.pi
        rz = 1.838
        tz = 1.692 + rng.uniform(-0.018, 0.018)
        out = Vector((math.sin(theta), -math.cos(theta), 0.0))
        p0 = scalp_pt(theta, rz, 0.010)
        p1 = scalp_pt(theta, 1.785, 0.016) + out * 0.014
        p2 = Vector((0.074 * math.sin(theta), 0.020 - 0.090 * math.cos(theta), 1.732)) + out * 0.013
        p3 = Vector((0.070 * math.sin(theta), 0.022 - 0.088 * math.cos(theta), tz)) + out * 0.018
        add_hair_lock(
            bm, uv_layer, tag_layer,
            [p0, p1, p2, p3],
            [0.030, 0.032, 0.020, 0.0020],
            [0.012, 0.013, 0.008, 0.0016],
        )

    # Tier C: Lower nape shaggy strands resting right above hoodie hood (9 lush feathered locks)
    for k in range(9):
        frac = k / 8.0
        theta = math.pi * (0.70 + 0.60 * frac) + rng.uniform(-0.03, 0.03)
        if theta > math.pi:
            theta -= 2.0 * math.pi
        tz = 1.615 + rng.uniform(-0.016, 0.016) + 0.015 * abs(frac - 0.5)
        out = Vector((math.sin(theta), -math.cos(theta), 0.0))
        p0 = Vector((0.068 * math.sin(theta), 0.016 - 0.082 * math.cos(theta), 1.755))
        p1 = Vector((0.066 * math.sin(theta), 0.018 - 0.076 * math.cos(theta), 1.705)) + out * 0.010
        p2 = Vector((0.066 * math.sin(theta), 0.022 - 0.074 * math.cos(theta), 1.655)) + out * 0.012
        p3 = Vector((0.068 * math.sin(theta), 0.026 - 0.078 * math.cos(theta), tz)) + out * 0.016
        add_hair_lock(
            bm, uv_layer, tag_layer,
            [p0, p1, p2, p3],
            [0.026, 0.028, 0.017, 0.0018],
            [0.011, 0.012, 0.007, 0.0015],
        )


# ------------------------------------------------------------------------------
# 3. RELAXED CHARCOAL HOODIE, UNDERSHIRT, HOOD, DRAWSTRINGS, KANGAROO POCKET
# ------------------------------------------------------------------------------

def torso_surface_radius(z, theta):
    """Analytical torso cross-section radii (rx, ry, y_off) matching Reference Image 1."""
    # Ribbed hem: 0.955..1.015
    # Relaxed body: 1.015..1.48
    # Broad shoulders tapering into neck opening: 1.48..1.575
    if z < 1.015:
        t = smoothstep(0.955, 1.015, z)
        rx = 0.208 + 0.014 * t
        ry = 0.136 + 0.012 * t
        yc = 0.004
    elif z < 1.465:
        t = (z - 1.015) / (1.465 - 1.015)
        # Slight puff above ribbed hem, relaxed drape through waist, broad natural shoulders
        hem_puff = math.sin(clamp(t * 3.5, 0.0, 1.0) * math.pi) * 0.014
        rx = 0.228 + 0.064 * smoothstep(0.25, 0.96, t) + hem_puff * 0.5
        ry = 0.154 + 0.010 * math.sin(t * math.pi) + hem_puff * 0.65
        yc = 0.005 - 0.006 * t
    else:
        # Shoulders slope smoothly in ONE seamless continuous diagonal line from outer deltoid to neck!
        t = smoothstep(1.465, 1.588, z)
        rx = 0.292 * (1.0 - t * 0.65) + 0.018 * math.sin(t * math.pi)
        ry = 0.152 * (1.0 - t * 0.42)
        yc = -0.001 + 0.010 * t

    cos_t = math.cos(theta)  # +1 front (-Y), -1 back (+Y)
    sin_t = math.sin(theta)

    # Squircle-like natural torso cross-section (slightly flatter chest/back, rounded sides)
    squircle = 1.0 + 0.055 * (sin_t ** 2) * (cos_t ** 2)
    rx *= squircle
    ry *= squircle

    # Subtle realistic cloth folds in the hoodie torso
    fold = 0.0
    if 1.02 < z < 1.50:
        # Vertical soft drape waves on back and lower front
        fold += 0.0055 * math.sin(theta * 5.0 + 0.5) * math.sin(clamp((z - 1.02) / 0.45, 0, 1) * math.pi)
        # Diagonal creases pulling from armpits toward mid-chest
        diag = math.sin((z * 26.0) - abs(sin_t) * 4.5)
        fold += 0.0040 * diag * smoothstep(1.22, 1.42, z) * smoothstep(1.52, 1.44, z)
        # Soft bunching right above the ribbed waist hem
        bunch = math.exp(-((z - 1.045) / 0.032) ** 2)
        fold += 0.0075 * bunch * (0.6 + 0.4 * math.cos(theta * 4.0))

    # Slight back posture curve (upper back slightly fuller, lower back slight inward curve)
    if cos_t < 0.0:
        back_w = -cos_t
        ry += 0.010 * math.sin(clamp((z - 1.15) / 0.40, 0, 1) * math.pi) * back_w
        ry -= 0.006 * math.exp(-((z - 1.10) / 0.08) ** 2) * back_w

    return rx + fold, ry + fold, yc


def build_hoodie_and_undershirt(bm, uv_layer, tag_layer):
    # --- 1) Hoodie Torso (Z = 0.955 to 1.572) ---
    n_seg = 40
    z_levels = [
        0.955, 0.970, 0.990, 1.010, 1.018,  # ribbed waist hem
        1.035, 1.060, 1.095, 1.135, 1.180,
        1.225, 1.275, 1.325, 1.375, 1.420,
        1.460, 1.495, 1.522, 1.545, 1.564, 1.574
    ]
    rings_pts = []
    rings_uvs = []
    for z in z_levels:
        ring = []
        uv_r = []
        # Map ribbed hem (0.955..1.015) into UV v [0.0..0.155], body into [0.165..0.98]
        if z <= 1.015:
            v_uv = (z - 0.955) / (1.015 - 0.955) * 0.155
        else:
            v_uv = 0.165 + (z - 1.015) / (1.574 - 1.015) * 0.815

        for i in range(n_seg):
            frac = i / n_seg
            theta = (frac - 0.5) * 2.0 * math.pi
            rx, ry, yc = torso_surface_radius(z, theta)
            x = rx * math.sin(theta)
            y = yc - ry * math.cos(theta)
            # Lower the front neckline slightly to form the hoodie V-opening showing white undershirt!
            z_mod = z
            if z > 1.525:
                front_v = max(0.0, math.cos(theta)) ** 3.0
                z_mod -= 0.036 * front_v * smoothstep(1.525, 1.574, z)
            ring.append(Vector((x, y, z_mod)))
            uv_r.append((frac, v_uv))
        uv_r.append((1.0, v_uv))
        rings_pts.append(ring)
        rings_uvs.append(uv_r)

    # Add inner hem return lip at bottom so hoodie hem has real thickness (not paper-thin!)
    bottom_inner = []
    bottom_uv = []
    for p, uv in zip(rings_pts[0], rings_uvs[0][:-1]):
        bottom_inner.append(Vector((p.x * 0.88, p.y * 0.88, p.z + 0.012)))
        bottom_uv.append((uv[0], 0.02))
    bottom_uv.append((1.0, 0.02))
    rings_pts.insert(0, bottom_inner)
    rings_uvs.insert(0, bottom_uv)

    add_loft(bm, uv_layer, rings_pts, rings_uvs, MAT_HOODIE, TAG_TORSO, tag_layer,
             closed_u=True, cap_bottom=False, cap_top=False, smooth=True)

    # --- 2) White Crew-Neck Undershirt Collar peeking at neckline (Z = 1.50 to 1.582) ---
    n_us = 28
    us_z = [1.500, 1.530, 1.556, 1.574, 1.582, 1.570]
    us_r = [(0.106, 0.094), (0.092, 0.086), (0.082, 0.080), (0.077, 0.076), (0.072, 0.072), (0.068, 0.068)]
    us_rings, us_uvs = [], []
    for idx, (z, (rx, ry)) in enumerate(zip(us_z, us_r)):
        ring, uv_r = [], []
        for i in range(n_us):
            frac = i / n_us
            theta = (frac - 0.5) * 2.0 * math.pi
            # Slight dip at front crew neck
            z_m = z - 0.016 * (max(0.0, math.cos(theta)) ** 2.2) * (1.0 if idx >= 2 else 0.3)
            ring.append(Vector((rx * math.sin(theta), 0.008 - ry * math.cos(theta), z_m)))
            uv_r.append((frac, idx / (len(us_z) - 1)))
        uv_r.append((1.0, idx / (len(us_z) - 1)))
        us_rings.append(ring)
        us_uvs.append(uv_r)
    add_loft(bm, uv_layer, us_rings, us_uvs, MAT_UNDERSHIRT, TAG_TORSO, tag_layer,
             closed_u=True, cap_bottom=False, cap_top=False, smooth=True)

    # --- 3) Sculpted Resting Hood behind neck & upper back (Z = 1.41 to 1.635) ---
    # Built as a rich thick folded cowl wrapping around neck from front collar -> tall sides -> draped back flap
    n_hu = 36
    # Profile loop around the cross-section of the hood tube/cowl (8 rings from inner neck rim -> top rolled rim -> outer drape -> back tuck)
    hood_rings = []
    hood_uvs = []
    profile_steps = [
        # (s_t, radial_out, z_off, back_drape_z, back_drape_y)
        (0.00, 0.000, -0.018,  0.000, 0.000),  # inner collar seam
        (0.15, 0.012,  0.015,  0.018, 0.010),  # inner wall rising
        (0.30, 0.024,  0.044,  0.034, 0.030),  # inner upper fold
        (0.45, 0.038,  0.054,  0.042, 0.058),  # top rolled hood crest
        (0.60, 0.048,  0.038,  0.010, 0.092),  # outer upper back shoulder of hood
        (0.76, 0.046,  0.008, -0.065, 0.096),  # outer lower drape of hood
        (0.90, 0.034, -0.016, -0.115, 0.074),  # bottom rounded U-tip on upper back
        (1.00, 0.012, -0.022, -0.105, 0.038),  # underside tucking onto upper back
    ]
    for p_idx, (st, rout, zoff, bdz, bdy) in enumerate(profile_steps):
        ring, uv_r = [], []
        for i in range(n_hu):
            frac = i / n_hu
            theta = (frac - 0.5) * 2.0 * math.pi  # 0 = front (-Y), +-pi = back (+Y)
            cos_t = math.cos(theta)
            sin_t = math.sin(theta)

            front_w = max(0.0, cos_t)
            back_w = max(0.0, -cos_t)
            side_w = abs(sin_t)

            # Base collar ellipse around neck/shoulders (slightly higher framing chin like Ref 1)
            base_rx = 0.098 + 0.038 * side_w + 0.024 * back_w
            base_ry = 0.094 + 0.020 * back_w
            base_z = 1.576 - 0.032 * (front_w ** 1.8) + 0.018 * (side_w ** 1.5)

            # Front opening narrows into sleek collar crossing, while sides/back bloom into thick resting hood!
            hood_scale = 0.34 + 0.66 * (1.0 - front_w ** 1.6)
            # Soft central fold crease down back of hood (characteristic U-sag in Back view)
            center_dip = math.exp(-((abs(theta) - math.pi) / 0.55) ** 2) * (1.0 if p_idx in (3, 4, 5) else 0.4)

            rx = base_rx + rout * hood_scale + 0.026 * back_w * (1.0 if p_idx in (4, 5) else 0.3)
            ry = base_ry + rout * hood_scale * 0.85
            x = rx * sin_t
            y = 0.010 - ry * cos_t + bdy * (back_w ** 1.35) + 0.014 * side_w * st

            # Rounded triangular/U bottom contour on back view (lowest at center back, rising toward sides)
            z = base_z + zoff * hood_scale + bdz * (back_w ** 1.45) - 0.014 * center_dip
            # Subtle wavy fold creases around hood rim
            z += 0.004 * math.sin(theta * 6.0) * hood_scale

            ring.append(Vector((x, y, z)))
            uv_r.append((frac, 0.25 + 0.65 * st))
        uv_r.append((1.0, 0.25 + 0.65 * st))
        hood_rings.append(ring)
        hood_uvs.append(uv_r)

    add_loft(bm, uv_layer, hood_rings, hood_uvs, MAT_HOODIE, TAG_HOOD, tag_layer,
             closed_u=True, cap_bottom=False, cap_top=False, smooth=True)

    # --- 4) Two Hanging Drawstrings down the upper chest ---
    for side in (-1, 1):
        n_ds = 12
        n_rad = 8
        ds_rings, ds_uvs = [], []
        for idx in range(n_ds):
            t = idx / (n_ds - 1)  # 0 = collar grommet -> 1 = aglet tip
            z = 1.528 * (1.0 - t) + 1.318 * t
            # Follow torso front surface closely + gentle natural drape
            x = side * (0.044 + 0.008 * math.sin(t * math.pi * 0.7) + 0.004 * t)
            _, ry_t, yc_t = torso_surface_radius(z, side * 0.20)
            y = yc_t - ry_t * math.cos(0.20) - 0.009 - 0.003 * math.sin(t * math.pi)
            # Slightly thicker tip aglet at end
            rad = 0.0046 if t < 0.88 else 0.0052
            ring, uv_r = [], []
            for k in range(n_rad):
                a = (k / n_rad) * 2.0 * math.pi
                ring.append(Vector((x + rad * math.cos(a), y + rad * math.sin(a), z)))
                uv_r.append((k / n_rad, 0.05 + 0.08 * t))  # darker ribbed band tone
            uv_r.append((1.0, 0.05 + 0.08 * t))
            ds_rings.append(ring)
            ds_uvs.append(uv_r)
        add_loft(bm, uv_layer, ds_rings, ds_uvs, MAT_HOODIE, TAG_TORSO, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

    # --- 5) Sculpted 3D Front Kangaroo Pocket (Z = 1.022 to 1.225) ---
    # Built as a smooth multi-row 3D pouch curving over the lower front belly with angled side openings
    nx = 15
    nz = 9
    # 2 layers: outer pocket panel + bevel return rim tucking into torso (forming recessed hand openings!)
    pock_verts = [[None] * nx for _ in range(nz)]
    for iz in range(nz):
        vz = iz / (nz - 1)  # 0 = bottom seam (1.022) -> 1 = top seam (1.225)
        z = 1.022 + vz * (1.225 - 1.022)
        # Trapezoidal width profile: wide at bottom/mid-lower, angled inward at upper openings!
        if vz < 0.30:
            half_w = 0.148 + (vz / 0.30) * 0.016  # 0.148 -> 0.164
        else:
            t_ang = (vz - 0.30) / 0.70
            half_w = 0.164 * (1.0 - t_ang) + 0.106 * t_ang

        for ix in range(nx):
            ux = (ix / (nx - 1)) * 2.0 - 1.0  # -1..+1
            x = ux * half_w
            # Map x onto torso curvature
            theta = math.atan2(x, 0.16)
            rx_t, ry_t, yc_t = torso_surface_radius(z, theta)
            y_surf = yc_t - ry_t * math.cos(theta)

            # Pouch outward thickness: tucked flush at top/bottom seams, puffy in center, open at angled sides!
            edge_x = 1.0 - abs(ux)
            edge_z = math.sin(vz * math.pi)
            # Keep angled side lip protruding so hand opening reads clearly!
            if vz > 0.25 and abs(ux) > 0.78:
                # Pocket opening lip curls back slightly into shadow
                if ix == 0 or ix == nx - 1:
                    protrude = 0.001  # tucked back into torso inside shadow opening
                else:
                    protrude = 0.019 * (0.4 + 0.6 * math.sin(vz * math.pi))
            else:
                if iz == 0 or iz == nz - 1 or ix == 0 or ix == nx - 1:
                    protrude = 0.001
                else:
                    protrude = 0.018 * (edge_z ** 0.55) * (0.45 + 0.55 * (edge_x ** 0.45))

            # Subtle soft horizontal fold across middle of kangaroo pocket
            protrude += 0.0025 * math.sin(vz * math.pi * 2.5) * (1.0 - abs(ux))

            v_bm = bm.verts.new(Vector((x, y_surf - protrude, z)))
            v_bm[tag_layer] = TAG_TORSO
            pock_verts[iz][ix] = v_bm

    for iz in range(nz - 1):
        for ix in range(nx - 1):
            v00 = pock_verts[iz][ix]
            v10 = pock_verts[iz][ix + 1]
            v11 = pock_verts[iz + 1][ix + 1]
            v01 = pock_verts[iz + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.material_index = MAT_HOODIE
            f.smooth = True
            u0 = 0.35 + (ix / (nx - 1)) * 0.30
            u1 = 0.35 + ((ix + 1) / (nx - 1)) * 0.30
            v0 = 0.22 + (iz / (nz - 1)) * 0.24
            v1 = 0.22 + ((iz + 1) / (nz - 1)) * 0.24
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv


# ------------------------------------------------------------------------------
# 4. HOODIE SLEEVES & SCULPTED HANDS (AT EXACT X = +-0.31)
# ------------------------------------------------------------------------------

def build_sleeves_and_hands(bm, uv_layer, tag_layer):
    for side in (-1, 1):
        arm_tag = TAG_ARM_L if side < 0 else TAG_ARM_R
        hand_tag = TAG_HAND_L if side < 0 else TAG_HAND_R
        arm_x = side * 0.31

        # --- Hoodie Sleeve (Z = 0.945 to 1.535) ---
        # Sleek natural sloping drop-shoulder flowing cleanly into X = +-0.31 (zero step!)
        n_seg = 24
        sleeve_levels = [
            # (z, cx_offset_from_armx, rx, ry, is_cuff)
            (0.945,  0.000, 0.044, 0.046, True),   # wrist cuff bottom
            (0.965,  0.000, 0.047, 0.049, True),   # wrist cuff mid
            (0.990,  0.000, 0.050, 0.052, True),   # wrist cuff top seam
            (1.006,  0.000, 0.062, 0.065, False),  # puffy bunching above cuff
            (1.038,  0.000, 0.066, 0.069, False),
            (1.085,  0.000, 0.064, 0.067, False),
            (1.135,  0.000, 0.065, 0.069, False),
            (1.185,  0.000, 0.066, 0.071, False),  # elbow crease region
            (1.235,  0.000, 0.067, 0.072, False),
            (1.290,  0.000, 0.068, 0.073, False),
            (1.345, -0.004, 0.067, 0.074, False),
            (1.395, -0.010, 0.066, 0.074, False),
            (1.440, -0.024, 0.063, 0.072, False),  # smooth continuous slope matching torso
            (1.482, -0.048, 0.054, 0.066, False),  # blends invisibly into torso shoulder slope
            (1.518, -0.082, 0.040, 0.052, False),  # tucked cleanly inside upper shoulder
        ]

        rings_pts, rings_uvs = [], []
        for idx, (z, dx, rx, ry, is_cuff) in enumerate(sleeve_levels):
            cx = arm_x + side * dx
            ring, uv_r = [], []
            if is_cuff:
                v_uv = (z - 0.945) / (0.995 - 0.945) * 0.150
            else:
                v_uv = 0.170 + (z - 0.995) / (1.535 - 0.995) * 0.78

            for i in range(n_seg):
                frac = i / n_seg
                theta = (frac - 0.5) * 2.0 * math.pi
                # Natural hoodie sleeve cloth folds (elbow creases + forearm bunching)
                fold = 0.0
                if not is_cuff and 1.00 < z < 1.44:
                    fold += 0.0045 * math.sin(z * 42.0 + theta * 2.0) * smoothstep(1.44, 1.04, z)
                    # Slight forward elbow bend drape
                    fold += 0.0035 * math.cos(theta * 3.0 + z * 12.0)
                x = cx + (rx + fold) * math.sin(theta)
                y = 0.002 - (ry + fold) * math.cos(theta)
                # Slight forward curve at elbow/forearm
                y -= 0.008 * math.sin(clamp((z - 0.95) / 0.50, 0, 1) * math.pi)
                ring.append(Vector((x, y, z)))
                uv_r.append((frac, v_uv))
            uv_r.append((1.0, v_uv))
            rings_pts.append(ring)
            rings_uvs.append(uv_r)

        # Inner cuff return lip around wrist
        cuff_in, cuff_uv = [], []
        for p, uv in zip(rings_pts[0], rings_uvs[0][:-1]):
            cuff_in.append(Vector((arm_x + (p.x - arm_x) * 0.65, p.y * 0.65, p.z + 0.015)))
            cuff_uv.append((uv[0], 0.02))
        cuff_uv.append((1.0, 0.02))
        rings_pts.insert(0, cuff_in)
        rings_uvs.insert(0, cuff_uv)

        add_loft(bm, uv_layer, rings_pts, rings_uvs, MAT_HOODIE, arm_tag, tag_layer,
                 closed_u=True, cap_bottom=False, cap_top=True, smooth=True)

        # --- Sculpted Anatomical Hand (Wrist Z=0.96 -> Palm Z=0.855 -> Fingers Z=0.775) ---
        # Palm faces INWARD toward body (-side), back of hand faces OUTWARD (+side), thumb forward (-Y) & inward
        n_hseg = 16
        palm_levels = [
            # (z, rx_thick, ry_width, x_off, y_off)
            (0.962, 0.025, 0.033,  0.000,  0.000),  # wrist tucked inside cuff
            (0.940, 0.024, 0.035,  0.000, -0.002),  # wrist base
            (0.915, 0.022, 0.042,  0.002, -0.004),  # upper palm / thumb base
            (0.885, 0.020, 0.045,  0.002, -0.003),  # mid palm
            (0.858, 0.017, 0.043,  0.000, -0.001),  # knuckles
        ]
        p_rings, p_uvs = [], []
        for idx, (z, rx, ry, dx, dy) in enumerate(palm_levels):
            ring, uv_r = [], []
            for i in range(n_hseg):
                frac = i / n_hseg
                a = frac * 2.0 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                # Slight cup inward on palm side
                cup = -0.0025 * side if (side * ca < 0 and idx >= 2) else 0.0
                px = arm_x + side * dx + rx * ca + cup
                py = dy + ry * sa
                ring.append(Vector((px, py, z)))
                uv_r.append((0.5 + 0.3 * frac, 0.04 + 0.14 * (idx / (len(palm_levels) - 1))))
            uv_r.append((0.8, 0.04 + 0.14 * (idx / (len(palm_levels) - 1))))
            p_rings.append(ring)
            p_uvs.append(uv_r)
        add_loft(bm, uv_layer, p_rings, p_uvs, MAT_SKIN, hand_tag, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

        # Four fingers hanging naturally with subtle relaxed inward curl
        finger_specs = [
            # (y_pos, length, radius, curl_in)
            (-0.030, 0.078, 0.0102, 0.014),  # index
            (-0.009, 0.085, 0.0106, 0.017),  # middle
            ( 0.012, 0.079, 0.0100, 0.019),  # ring
            ( 0.031, 0.062, 0.0088, 0.020),  # pinky
        ]
        for fy, flen, frad, curl in finger_specs:
            f_rings, f_uvs = [], []
            n_fseg = 8
            for k in range(6):
                t = k / 5.0
                fz = 0.863 - flen * t
                # Relaxed gentle curl inward toward thigh (-side)
                fx = arm_x - side * (curl * (t ** 1.7))
                rad = frad * (1.0 - 0.30 * t)
                if k == 5:
                    rad *= 0.65
                ring, uv_r = [], []
                for s_i in range(n_fseg):
                    a = (s_i / n_fseg) * 2.0 * math.pi
                    ring.append(Vector((fx + rad * 0.92 * math.cos(a), fy + rad * math.sin(a), fz)))
                    uv_r.append((0.55 + 0.15 * (s_i / n_fseg), 0.04 + 0.10 * t))
                uv_r.append((0.70, 0.04 + 0.10 * t))
                f_rings.append(ring)
                f_uvs.append(uv_r)
            add_loft(bm, uv_layer, f_rings, f_uvs, MAT_SKIN, hand_tag, tag_layer,
                     closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

        # Thumb on front-inner edge (-Y, inward toward X=0)
        th_rings, th_uvs = [], []
        for k in range(5):
            t = k / 4.0
            tx = arm_x - side * (0.008 + 0.022 * t)
            ty = -0.032 - 0.022 * t + 0.006 * (t ** 2)
            tz = 0.916 - 0.074 * t
            rad = 0.0115 * (1.0 - 0.28 * t)
            ring, uv_r = [], []
            for s_i in range(8):
                a = (s_i / 8) * 2.0 * math.pi
                ring.append(Vector((tx + rad * math.cos(a), ty + rad * math.sin(a), tz)))
                uv_r.append((0.40 + 0.10 * (s_i / 8), 0.04 + 0.10 * t))
            uv_r.append((0.50, 0.04 + 0.10 * t))
            th_rings.append(ring)
            th_uvs.append(uv_r)
        add_loft(bm, uv_layer, th_rings, th_uvs, MAT_SKIN, hand_tag, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)


# ------------------------------------------------------------------------------
# 5. RELAXED FADED DENIM CARGO JEANS + 3D CARGO POCKETS + BACK POCKETS
# ------------------------------------------------------------------------------

def build_cargo_jeans(bm, uv_layer, tag_layer):
    """
    Relaxed baggy dark blue-grey denim cargo jeans (Z = 0.045 to 0.995):
    - Pelvis / Waist / Hips (Z = 0.77 to 0.995)
    - Wide straight-leg trousers centered on X = +-0.14 with stacked ankle folds
    - Distinct 3D gusseted cargo pockets with overhanging top flaps on outer thighs
    - 3D pentagonal back patch pockets
    """
    # --- 1) Pelvis / Upper Jeans Block (Z = 0.76 to 0.995) ---
    n_pseg = 36
    pelvis_levels = [
        # (z, rx, ry, yc, crotch_pinch)
        (0.750, 0.230, 0.130, 0.005, 0.58),
        (0.788, 0.236, 0.137, 0.006, 0.30),
        (0.830, 0.236, 0.142, 0.006, 0.10),
        (0.875, 0.228, 0.142, 0.005, 0.00),
        (0.920, 0.220, 0.138, 0.004, 0.00),
        (0.960, 0.214, 0.134, 0.003, 0.00),
        (0.995, 0.208, 0.130, 0.003, 0.00),
    ]
    p_rings, p_uvs = [], []
    for z, rx, ry, yc, pinch in pelvis_levels:
        ring, uv_r = [], []
        v_uv = clamp((z - 0.045) / (0.995 - 0.045), 0.0, 1.0)
        for i in range(n_pseg):
            frac = i / n_pseg
            theta = (frac - 0.5) * 2.0 * math.pi
            cos_t = math.cos(theta)
            sin_t = math.sin(theta)
            squircle = 1.0 + 0.07 * (sin_t ** 2) * (cos_t ** 2)
            # Pinch gently along front/back midline near crotch so pelvis blends cleanly into legs
            mid_pinch = 1.0 - pinch * 0.38 * (abs(cos_t) ** 3.0)
            # Subtle glute fullness on back (cos_t < 0, z around 0.80..0.90)
            glute = 0.012 * max(0.0, -cos_t) * math.sin(clamp((z - 0.76) / 0.18, 0, 1) * math.pi)
            # Subtle zipper fly ridge at front midline
            fly = 0.004 * (max(0.0, cos_t) ** 12.0) * smoothstep(0.78, 0.88, z)
            x = rx * squircle * sin_t
            y = yc - (ry * squircle * mid_pinch + glute + fly) * cos_t
            ring.append(Vector((x, y, z)))
            uv_r.append((frac, v_uv))
        uv_r.append((1.0, v_uv))
        p_rings.append(ring)
        p_uvs.append(uv_r)

    add_loft(bm, uv_layer, p_rings, p_uvs, MAT_DENIM, TAG_PELVIS, tag_layer,
             closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

    # --- 2) Left & Right Wide Baggy Pant Legs (Z = 0.042 to 0.845, X = +-0.14) ---
    for side in (-1, 1):
        leg_tag = TAG_LEG_L if side < 0 else TAG_LEG_R
        leg_x = side * 0.14
        n_lseg = 24
        leg_levels = [
            # (z, rx, ry, x_shift, y_shift, stack_amp)
            (0.052, 0.095, 0.110,  0.000, -0.010, 0.000),  # hem resting over shoe collar (shows sneakers cleanly!)
            (0.078, 0.104, 0.117,  0.000, -0.007, 0.008),  # stacked ankle fold 1
            (0.112, 0.096, 0.107,  0.000, -0.003, 0.007),  # stacked ankle crease
            (0.152, 0.102, 0.111,  0.000, -0.001, 0.006),  # stacked ankle fold 2
            (0.200, 0.096, 0.105,  0.000,  0.002, 0.004),  # lower calf
            (0.270, 0.096, 0.106,  0.000,  0.004, 0.003),  # mid shin
            (0.350, 0.097, 0.108,  0.000,  0.002, 0.004),  # below knee
            (0.425, 0.100, 0.110,  0.000, -0.004, 0.005),  # knee (subtle front knee drape)
            (0.500, 0.104, 0.114,  0.000, -0.002, 0.003),  # lower thigh
            (0.580, 0.109, 0.118, -0.002,  0.000, 0.002),  # mid thigh (cargo pocket zone)
            (0.665, 0.114, 0.123, -0.005,  0.002, 0.002),  # upper thigh
            (0.745, 0.117, 0.127, -0.010,  0.004, 0.000),  # crotch join
            (0.810, 0.115, 0.126, -0.018,  0.005, 0.000),  # smoothly tucked inside pelvis block
        ]

        l_rings, l_uvs = [], []
        for idx, (z, rx, ry, dx, dy, stamp) in enumerate(leg_levels):
            cx = leg_x + side * dx
            ring, uv_r = [], []
            v_uv = clamp((z - 0.042) / (0.995 - 0.042), 0.0, 1.0)
            for i in range(n_lseg):
                frac = i / n_lseg
                theta = (frac - 0.5) * 2.0 * math.pi  # 0 = front (-Y)
                cos_t = math.cos(theta)
                sin_t = math.sin(theta)
                # Natural denim folds & baggy waves
                wave = (
                    stamp * math.sin(theta * 3.0 + z * 28.0 + side * 0.7)
                    + 0.0035 * math.cos(theta * 4.0 + z * 10.0)
                )
                # Keep inner thigh seam from crossing X=0 aggressively
                x = cx + (rx + wave) * sin_t
                if side < 0 and x > 0.008:
                    x = 0.008
                elif side > 0 and x < -0.008:
                    x = -0.008
                y = dy - (ry + wave) * cos_t
                ring.append(Vector((x, y, z)))
                uv_r.append((frac, v_uv))
            uv_r.append((1.0, v_uv))
            l_rings.append(ring)
            l_uvs.append(uv_r)

        # Inner cuff thickness return lip at ankle hem
        hem_in, hem_uv = [], []
        for p, uv in zip(l_rings[0], l_uvs[0][:-1]):
            hem_in.append(Vector((leg_x + (p.x - leg_x) * 0.76, -0.012 + (p.y + 0.012) * 0.76, p.z + 0.014)))
            hem_uv.append((uv[0], 0.015))
        hem_uv.append((1.0, 0.015))
        l_rings.insert(0, hem_in)
        l_uvs.insert(0, hem_uv)

        add_loft(bm, uv_layer, l_rings, l_uvs, MAT_DENIM, leg_tag, tag_layer,
                 closed_u=True, cap_bottom=False, cap_top=True, smooth=True)

        # --- 3) 3D Gusseted Cargo Pocket on Outer Thigh (Z = 0.445 to 0.655) ---
        pock_tag = TAG_POCKET_L if side < 0 else TAG_POCKET_R
        # Outer surface of thigh around z=0.55 is at x ≈ side * (0.14 + 0.107) = side * 0.247
        # Build main boxy gusseted pouch (Z = 0.445 to 0.610, Y = -0.072 to +0.074)
        def add_cargo_box(z0, z1, y0, y1, x_in, x_out, pleat=0.0, taper_top=0.0, u_base=0.25):
            # 4 loops along X (from tucked inside thigh -> outer gusset -> front face)
            # Each loop is a rounded rectangle in (Y, Z) with 16 points
            n_loop = 16
            # Generate rounded rectangle perimeter points in normalized (ny, nz) in [-1..+1]
            perim = []
            for k in range(n_loop):
                a = (k / n_loop) * 2.0 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                # Superellipse for crisp rounded rectangular pocket corners
                sy = math.copysign(abs(ca) ** 0.42, ca)
                sz = math.copysign(abs(sa) ** 0.42, sa)
                perim.append((sy, sz))

            yc = 0.5 * (y0 + y1)
            hy = 0.5 * (y1 - y0)
            zc = 0.5 * (z0 + z1)
            hz = 0.5 * (z1 - z0)

            depth_steps = [
                (0.00, 0.96, 0.96),  # inner root tucked into thigh surface
                (0.35, 1.00, 1.00),  # gusset side wall
                (0.85, 1.00, 1.00),  # outer crisp edge
                (1.00, 0.90, 0.90),  # beveled outer face
            ]
            c_rings, c_uvs = [], []
            for d_idx, (dt, sy_sc, sz_sc) in enumerate(depth_steps):
                ring, uv_r = [], []
                for k, (sy, sz) in enumerate(perim):
                    py = yc + hy * sy * sy_sc
                    pz = zc + hz * sz * sz_sc
                    # Follow thigh cylinder curvature slightly along Y
                    curve_in = 0.014 * (sy * sy)
                    # Optional vertical pleat indentation on center of pouch
                    pleat_in = pleat * math.exp(-((sy / 0.18) ** 2)) * dt
                    # Taper top thickness if flap
                    top_taper = taper_top * max(0.0, sz)
                    px = side * (x_in + (x_out - x_in - top_taper) * dt - curve_in - pleat_in)
                    ring.append(Vector((px, py, pz)))
                    u_v = u_base + 0.08 * sy
                    v_v = clamp((pz - 0.042) / (0.995 - 0.042), 0.02, 0.98)
                    uv_r.append((u_v, v_v))
                uv_r.append(uv_r[0])
                c_rings.append(ring)
                c_uvs.append(uv_r)

            add_loft(bm, uv_layer, c_rings, c_uvs, MAT_DENIM, pock_tag, tag_layer,
                     closed_u=True, cap_bottom=False, cap_top=True, smooth=True)

        # Main gusseted cargo pouch
        add_cargo_box(
            z0=0.445, z1=0.612, y0=-0.070, y1=0.072,
            x_in=0.228, x_out=0.268, pleat=0.005, taper_top=0.004,
            u_base=0.25 if side < 0 else 0.75
        )
        # Distinct overhanging top cargo flap (Z = 0.585 to 0.652, slightly wider & protruding over pouch!)
        add_cargo_box(
            z0=0.586, z1=0.652, y0=-0.074, y1=0.076,
            x_in=0.232, x_out=0.276, pleat=0.000, taper_top=0.014,
            u_base=0.25 if side < 0 else 0.75
        )

        # --- 4) 3D Back Patch Pocket (Pentagonal pocket on seat, Z = 0.755 to 0.905) ---
        # Subtle raised patch hugging the rear glute curve (visible cleanly in Back view!)
        bp_nx, bp_nz = 7, 7
        bp_verts = [[None] * bp_nx for _ in range(bp_nz)]
        for iz in range(bp_nz):
            vz = iz / (bp_nz - 1)  # 0 = bottom point -> 1 = flat top rim
            for ix in range(bp_nx):
                ux = (ix / (bp_nx - 1)) * 2.0 - 1.0  # -1..+1
                # Pentagonal bottom V-point!
                z_bot = 0.755 + 0.022 * abs(ux)
                z = z_bot * (1.0 - vz) + 0.905 * vz
                x_center = side * 0.098
                half_w = 0.064 * (0.92 + 0.08 * vz)
                x = x_center + ux * half_w
                # Compute back surface Y of pelvis at (x, z)
                rx_p = 0.226
                ry_p = 0.146
                cos_est = math.sqrt(max(0.08, 1.0 - (x / rx_p) ** 2))
                y_back = 0.006 + ry_p * cos_est
                # Slight raised patch thickness (flush on edges, +7mm across patch body)
                is_edge = (iz == 0 or iz == bp_nz - 1 or ix == 0 or ix == bp_nx - 1)
                raise_y = 0.001 if is_edge else 0.0085
                v_bm = bm.verts.new(Vector((x, y_back + raise_y, z)))
                v_bm[tag_layer] = TAG_PELVIS
                bp_verts[iz][ix] = v_bm

        for iz in range(bp_nz - 1):
            for ix in range(bp_nx - 1):
                v00 = bp_verts[iz][ix]
                v10 = bp_verts[iz][ix + 1]
                v11 = bp_verts[iz + 1][ix + 1]
                v01 = bp_verts[iz + 1][ix]
                # Flip winding so normal faces +Y (backward)
                f = bm.faces.new((v00, v01, v11, v10))
                f.material_index = MAT_DENIM
                f.smooth = True
                u0 = 0.04 + (ix / (bp_nx - 1)) * 0.14
                u1 = 0.04 + ((ix + 1) / (bp_nx - 1)) * 0.14
                v0 = 0.74 + (iz / (bp_nz - 1)) * 0.16
                v1 = 0.74 + ((iz + 1) / (bp_nz - 1)) * 0.16
                for loop, uv in zip(f.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                    loop[uv_layer].uv = uv


# ------------------------------------------------------------------------------
# 6. CASUAL BEIGE & GREY LOW-TOP SNEAKERS (FLAT ON Z = 0.00)
# ------------------------------------------------------------------------------

def build_sneakers(bm, uv_layer, tag_layer):
    """
    Casual beige/off-white & grey low-top sneakers matching Reference Image 1:
    - Outsole flat on Z = 0.000
    - Centered around X = +-0.14, heel Y = +0.088 to toe Y = -0.222
    - Slight natural outward toe-out (~4 degrees) matching Reference Image 1
    - Distinct midsole, curved vamp/toe box, padded ankle collar, tongue, and 3D laces
    """
    for side in (-1, 1):
        shoe_tag = TAG_SHOE_L if side < 0 else TAG_SHOE_R
        cx = side * 0.140
        toe_yaw = side * math.radians(-4.5)  # subtle natural outward splay
        cos_y = math.cos(toe_yaw)
        sin_y = math.sin(toe_yaw)

        def to_world(lx, ly, lz):
            rx = lx * cos_y - ly * sin_y
            ry = lx * sin_y + ly * cos_y
            return Vector((cx + rx, ry, lz))

        # --- 1) Main Sneaker Body (Sole + Midsole + Upper + Padded Collar) ---
        # Parametric shoe contour around horizontal cross-sections from Z = 0.000 to Z = 0.112
        n_seg = 28
        # Vertical rings: (z, scale_x, scale_y_front, scale_y_back, v_uv)
        shoe_levels = [
            (0.000, 0.94, 0.96, 0.95, 0.01),  # outsole bottom flat on Z = 0.000
            (0.007, 1.00, 1.00, 1.00, 0.06),  # tread edge
            (0.025, 1.00, 1.00, 1.00, 0.23),  # top of cream cupsole midsole
            (0.030, 0.96, 0.97, 0.96, 0.26),  # upper seam inset
            (0.048, 0.93, 0.93, 0.93, 0.42),  # lower upper / toe cap
            (0.066, 0.87, 0.78, 0.89, 0.56),  # toe box crest / vamp rise
            (0.086, 0.80, 0.52, 0.84, 0.70),  # instep / heel counter
            (0.104, 0.74, 0.30, 0.80, 0.80),  # ankle collar rim
            (0.112, 0.66, 0.22, 0.72, 0.84),  # collar top tuck
        ]

        s_rings, s_uvs = [], []
        for l_idx, (z, sx, sy_f, sy_b, v_uv) in enumerate(shoe_levels):
            ring, uv_r = [], []
            for i in range(n_seg):
                frac = i / n_seg
                a = frac * 2.0 * math.pi  # 0 = toe (-Y), pi = heel (+Y)
                ca = math.cos(a)  # +1 toe, -1 heel
                sa = math.sin(a)  # +-1 sides

                # Anatomical shoe last footprint
                if ca >= 0:
                    # Front half (ball of foot -> rounded toe)
                    ly = -0.220 * (ca ** 0.92) * sy_f
                    # Ball of foot slightly wider than narrow toe tip
                    width_mod = 1.0 - 0.16 * (ca ** 2.2)
                    lx = 0.062 * sa * sx * width_mod
                    # Slight upward toe-spring on upper front edge (not bottom Z=0!)
                    z_mod = z + (0.004 * (ca ** 2.5) if l_idx >= 1 and l_idx <= 3 else 0.0)
                else:
                    # Rear half (midfoot -> rounded heel)
                    b = -ca
                    ly = 0.086 * (b ** 0.95) * sy_b
                    width_mod = 0.88 + 0.08 * (1.0 - b)
                    lx = 0.056 * sa * sx * width_mod
                    z_mod = z

                # Slightly shift toe center outward/inward anatomically (big toe on inner side)
                lx -= side * 0.005 * max(0.0, ca)

                # UV u maps length from heel (0.0) to toe (1.0)
                u_len = clamp((0.088 - ly) / (0.088 + 0.222), 0.0, 1.0)
                ring.append(to_world(lx, ly, z_mod))
                uv_r.append((u_len, v_uv))
            uv_r.append(uv_r[0])
            s_rings.append(ring)
            s_uvs.append(uv_r)

        add_loft(bm, uv_layer, s_rings, s_uvs, MAT_SNEAKERS, shoe_tag, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

        # --- 2) Raised Shoe Tongue (visible peeking under jeans cuff) ---
        t_rings, t_uvs = [], []
        tongue_pts = [
            (-0.125, 0.064, 0.026),
            (-0.095, 0.082, 0.029),
            (-0.068, 0.100, 0.031),
            (-0.048, 0.118, 0.030),
        ]
        for idx, (ty, tz, tw) in enumerate(tongue_pts):
            ring, uv_r = [], []
            for k in range(8):
                a = (k / 8) * 2.0 * math.pi
                lx = tw * math.cos(a)
                lz = tz + 0.007 * math.sin(a)
                ring.append(to_world(lx, ty, lz))
                uv_r.append((0.55 + 0.1 * (k / 8), 0.88 + 0.10 * (idx / 3)))
            uv_r.append(uv_r[0])
            t_rings.append(ring)
            t_uvs.append(uv_r)
        add_loft(bm, uv_layer, t_rings, t_uvs, MAT_SNEAKERS, shoe_tag, tag_layer,
                 closed_u=True, cap_bottom=True, cap_top=True, smooth=True)

        # --- 3) Criss-Cross 3D Shoelaces (5 crisp lace bars across instep) ---
        for l_i in range(5):
            lt = l_i / 4.0
            ly_a = -0.138 + lt * 0.068
            lz_a = 0.065 + lt * 0.036
            hw = 0.028 + 0.005 * lt
            for cross in (-1, 1):
                # Each lace crosses slightly diagonally
                l_rings, l_uvs = [], []
                for s in range(5):
                    st = s / 4.0
                    lx = -hw + 2.0 * hw * st
                    ly = ly_a + cross * 0.008 * (st - 0.5)
                    # Arch cleanly over the tongue/instep
                    lz = lz_a + 0.009 * math.sin(st * math.pi)
                    rad = 0.0030
                    ring, uv_r = [], []
                    for k in range(6):
                        a = (k / 6) * 2.0 * math.pi
                        ring.append(to_world(lx, ly + rad * math.cos(a), lz + rad * math.sin(a)))
                        uv_r.append((0.5, 0.93))
                    uv_r.append((0.5, 0.93))
                    l_rings.append(ring)
                    l_uvs.append(uv_r)
                add_loft(bm, uv_layer, l_rings, l_uvs, MAT_SNEAKERS, shoe_tag, tag_layer,
                         closed_u=True, cap_bottom=True, cap_top=True, smooth=True)


# ==============================================================================
# ARMATURE & EXACT ANALYTICAL SKINNING (17 BONES, MAX 4 INFLUENCES, SUM = 1.0)
# ==============================================================================

def create_armature():
    arm_data = bpy.data.armatures.new("Armature")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    arm_obj.location = (0.0, 0.0, 0.0)
    arm_obj.rotation_euler = (0.0, 0.0, 0.0)
    arm_obj.scale = (1.0, 1.0, 1.0)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = arm_data.edit_bones

    created = {}
    for name, parent_name, head, tail, use_connect in RIG_BONES:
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


def compute_vertex_weights(co, tag):
    """
    Compute clean, artifact-free, smooth analytical bone weights for a vertex
    at Blender world position `co` with part `tag`.
    Returns dict {bone_name: weight} normalized to sum = 1.0, max 4 bones.
    """
    x, y, z = co.x, co.y, co.z
    w = {}

    if tag == TAG_EYES_BROW:
        w["head"] = 1.0

    elif tag == TAG_HAIR:
        # Upper/mid hair follows head 100%; lowest nape strands blend softly into neck
        if z >= 1.69:
            w["head"] = 1.0
        else:
            t = smoothstep(1.60, 1.69, z)
            w["head"] = 0.65 + 0.35 * t
            w["neck"] = 0.35 * (1.0 - t)

    elif tag == TAG_HEAD_NECK:
        # Smooth anatomical blend: chest (<=1.56) -> neck (1.56..1.72) -> head (>=1.72)
        if z >= 1.725:
            w["head"] = 1.0
        elif z >= 1.645:
            t = smoothstep(1.645, 1.725, z)
            w["head"] = t
            w["neck"] = 1.0 - t
        elif z >= 1.565:
            t = smoothstep(1.565, 1.645, z)
            w["neck"] = 0.45 + 0.55 * t
            w["chest"] = 0.55 * (1.0 - t)
        else:
            t = smoothstep(1.525, 1.565, z)
            w["neck"] = 0.45 * t
            w["chest"] = 1.0 - 0.45 * t

    elif tag == TAG_HOOD:
        # Hood rests on shoulders/upper back (mostly chest, slight neck follow at collar rim)
        if z >= 1.575 and y < 0.08:
            t = smoothstep(1.575, 1.625, z) * 0.25
            w["neck"] = t
            w["chest"] = 1.0 - t
        else:
            t = smoothstep(1.38, 1.46, z)
            w["chest"] = 0.85 + 0.15 * t
            w["spine"] = 0.15 * (1.0 - t)

    elif tag == TAG_TORSO:
        # Smooth spine chain: hips (0.95..1.10) -> spine (1.10..1.38) -> chest (1.38..1.58)
        if z <= 1.04:
            t = smoothstep(0.95, 1.08, z)
            w["hips"] = 1.0 - 0.55 * t
            w["spine"] = 0.55 * t
        elif z <= 1.24:
            t = smoothstep(1.04, 1.24, z)
            w["hips"] = 0.45 * (1.0 - t)
            w["spine"] = 0.55 + 0.45 * t
        elif z <= 1.46:
            t = smoothstep(1.24, 1.46, z)
            w["spine"] = 1.0 - t
            w["chest"] = t
        else:
            # Upper chest/neck rim
            t_neck = smoothstep(1.545, 1.585, z) * (1.0 - smoothstep(0.08, 0.14, abs(x))) * 0.45
            w["chest"] = 1.0 - t_neck
            if t_neck > 0.001:
                w["neck"] = t_neck

        # Slight shoulder pull near outer upper shoulders (|x| > 0.22, z > 1.40) so armpits deform seamlessly
        if abs(x) > 0.215 and z > 1.38:
            arm_b = "upperArmL" if x < 0 else "upperArmR"
            sh_w = smoothstep(0.215, 0.295, abs(x)) * smoothstep(1.38, 1.49, z) * 0.40
            if sh_w > 0.001:
                scale = 1.0 - sh_w
                for k in list(w.keys()):
                    w[k] *= scale
                w[arm_b] = sh_w

    elif tag in (TAG_ARM_L, TAG_ARM_R):
        is_l = (tag == TAG_ARM_L)
        u_arm = "upperArmL" if is_l else "upperArmR"
        l_arm = "lowerArmL" if is_l else "lowerArmR"
        hand = "handL" if is_l else "handR"

        # Shoulder cap smoothly blends into chest at inner shoulder (|x| < 0.29, z > 1.40)
        if z >= 1.39:
            chest_w = smoothstep(0.295, 0.220, abs(x)) * smoothstep(1.38, 1.49, z)
            chest_w = max(chest_w, smoothstep(1.47, 1.520, z) * 0.80)
            chest_w = clamp(chest_w, 0.0, 0.96)
            w["chest"] = chest_w
            w[u_arm] = 1.0 - chest_w
        elif z >= 1.25:
            w[u_arm] = 1.0
        elif z >= 1.15:
            # Smooth elbow bend around Z = 1.20
            t = smoothstep(1.15, 1.25, z)
            w[u_arm] = t
            w[l_arm] = 1.0 - t
        elif z >= 0.97:
            w[l_arm] = 1.0
        else:
            # Wrist cuff blend around Z = 0.93..0.97
            t = smoothstep(0.93, 0.97, z)
            w[l_arm] = 0.70 + 0.30 * t
            w[hand] = 0.30 * (1.0 - t)

    elif tag in (TAG_HAND_L, TAG_HAND_R):
        is_l = (tag == TAG_HAND_L)
        l_arm = "lowerArmL" if is_l else "lowerArmR"
        hand = "handL" if is_l else "handR"
        if z <= 0.92:
            w[hand] = 1.0
        else:
            t = smoothstep(0.92, 0.965, z)
            w[hand] = 1.0 - 0.65 * t
            w[l_arm] = 0.65 * t

    elif tag == TAG_PELVIS:
        # Waist/hips block: smoothly blends spine at top, hips in middle, and thighs at bottom!
        if z >= 0.92:
            t = smoothstep(0.92, 1.00, z)
            w["hips"] = 1.0 - 0.35 * t
            w["spine"] = 0.35 * t
        elif z >= 0.85:
            w["hips"] = 1.0
        else:
            # Lower pelvis blends softly into left/right thigh so hip flexion is smooth
            t_low = smoothstep(0.85, 0.755, z) * 0.65
            if abs(x) < 0.04:
                # Midline stays primarily on hips + balanced thigh split
                w["hips"] = 1.0 - t_low * 0.45
                w["thighL"] = t_low * 0.225
                w["thighR"] = t_low * 0.225
            else:
                th = "thighL" if x < 0 else "thighR"
                side_w = smoothstep(0.02, 0.12, abs(x))
                th_w = t_low * side_w
                w["hips"] = 1.0 - th_w
                w[th] = th_w

    elif tag in (TAG_LEG_L, TAG_LEG_R):
        is_l = (tag == TAG_LEG_L)
        thigh = "thighL" if is_l else "thighR"
        shin = "shinL" if is_l else "shinR"
        foot = "footL" if is_l else "footR"

        if z >= 0.73:
            # Upper thigh blends smoothly into hips
            t = smoothstep(0.73, 0.84, z)
            w["hips"] = 0.75 * t
            w[thigh] = 1.0 - 0.75 * t
        elif z >= 0.50:
            w[thigh] = 1.0
        elif z >= 0.38:
            # Smooth knee bend around Z = 0.44
            t = smoothstep(0.38, 0.50, z)
            w[thigh] = t
            w[shin] = 1.0 - t
        elif z >= 0.11:
            w[shin] = 1.0
        else:
            # Lower cuff drapes slightly over ankle/foot
            t = smoothstep(0.04, 0.11, z)
            w[shin] = 0.65 + 0.35 * t
            w[foot] = 0.35 * (1.0 - t)

    elif tag in (TAG_POCKET_L, TAG_POCKET_R):
        # Cargo pockets follow outer thigh cleanly (rigidly attached to thigh)
        thigh = "thighL" if tag == TAG_POCKET_L else "thighR"
        shin = "shinL" if tag == TAG_POCKET_L else "shinR"
        if z >= 0.48:
            w[thigh] = 1.0
        else:
            t = smoothstep(0.42, 0.48, z)
            w[thigh] = 0.80 + 0.20 * t
            w[shin] = 0.20 * (1.0 - t)

    elif tag in (TAG_SHOE_L, TAG_SHOE_R):
        is_l = (tag == TAG_SHOE_L)
        shin = "shinL" if is_l else "shinR"
        foot = "footL" if is_l else "footR"
        if z <= 0.082:
            w[foot] = 1.0
        else:
            # Top ankle collar blends subtly into shin
            t = smoothstep(0.082, 0.115, z) * 0.35
            w[foot] = 1.0 - t
            w[shin] = t

    else:
        w["hips"] = 1.0

    # Prune tiny weights, keep max 4 influences, normalize strictly to sum = 1.0
    items = [(k, v) for k, v in w.items() if v > 1e-5]
    items.sort(key=lambda kv: kv[1], reverse=True)
    items = items[:4]
    total = sum(v for _, v in items)
    if total <= 1e-6:
        return {"hips": 1.0}
    return {k: v / total for k, v in items}


def build_character():
    clear_scene()
    mats = create_materials()

    # Build all character geometry into one clean BMesh
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    tag_layer = bm.verts.layers.int.new("PartTag")

    build_head_and_neck(bm, uv_layer, tag_layer)
    build_hair(bm, uv_layer, tag_layer)
    build_hoodie_and_undershirt(bm, uv_layer, tag_layer)
    build_sleeves_and_hands(bm, uv_layer, tag_layer)
    build_cargo_jeans(bm, uv_layer, tag_layer)
    build_sneakers(bm, uv_layer, tag_layer)

    # Each loft already guarantees consistent outward normals; skip blind global recalc
    # Store part tags per vertex index before converting to Mesh
    bm.verts.ensure_lookup_table()
    vert_tags = [v[tag_layer] for v in bm.verts]

    mesh = bpy.data.meshes.new("PersonajeHoodieCargoMesh")
    bm.to_mesh(mesh)
    bm.free()

    # Ensure feet sit EXACTLY at Z = 0.000
    min_z = min(v.co.z for v in mesh.vertices)
    if abs(min_z) > 1e-5:
        for v in mesh.vertices:
            v.co.z -= min_z

    mesh.update()

    obj = bpy.data.objects.new("PersonajeHoodieCargo", mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)

    for m in mats:
        obj.data.materials.append(m)

    # Create exact 17-bone Armature
    arm_obj = create_armature()

    # Create vertex groups matching all 17 bones
    vgroups = {}
    for name, *_ in RIG_BONES:
        vgroups[name] = obj.vertex_groups.new(name=name)

    # Assign analytical normalized skin weights
    for v_idx, v in enumerate(mesh.vertices):
        weights = compute_vertex_weights(v.co, vert_tags[v_idx])
        for bname, bw in weights.items():
            vgroups[bname].add([v_idx], bw, "REPLACE")

    # Parent mesh to armature with Identity transform and add Armature modifier
    obj.parent = arm_obj
    obj.matrix_parent_inverse = Matrix.Identity(4)
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True

    # Print quick build stats
    mesh.calc_loop_triangles()
    z_vals = [v.co.z for v in mesh.vertices]
    print(f"[BUILD] Verts: {len(mesh.vertices)}, Polys: {len(mesh.polygons)}, Tris: {len(mesh.loop_triangles)}")
    print(f"[BUILD] Z bounds: {min(z_vals):.4f} .. {max(z_vals):.4f}")

    # Save .blend with all textures packed
    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"[BUILD] Saved BLEND: {BLEND_OUT}")

    # Export game-ready GLB (Y-up facing +Z, embedded textures, clean 17-bone skin)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_skins=True,
        export_influence_nb=4,
        export_all_influences=False,
        export_def_bones=True,
        export_animations=False,
    )
    print(f"[BUILD] Exported GLB: {GLB_OUT}")


if __name__ == "__main__":
    build_character()
