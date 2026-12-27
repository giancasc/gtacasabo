"""
Procedural 3D Character Builder: Personaje Capucha y Lentes (Asset 2 of 3)
Built 100% from scratch in Blender 5.3 with exact 17-bone rig & clean PBR textures.

Outputs:
  - assets/personaje_capucha_lentes/personaje_capucha_lentes.blend
  - assets/models/personaje_capucha_lentes.glb
  - Optional turnaround + pose verification renders via --render-dir <path>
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
from mathutils import Vector

# ---------------------------------------------------------------------------
# PATHS & EXACT 17-BONE SPECIFICATION
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
BLEND_PATH = os.path.join(SCRIPT_DIR, "personaje_capucha_lentes.blend")
GLB_PATH = os.path.join(REPO_ROOT, "assets", "models", "personaje_capucha_lentes.glb")

# (name, parent, head_xyz, tail_xyz, use_connect)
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
# CLEAN, SMOOTH PROCEDURAL PBR TEXTURES (<= 1024x1024, NO CAMO / NO MOIRE!)
# ---------------------------------------------------------------------------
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


def generate_textures():
    """Generate smooth, realistic, subtle matte PBR textures (<= 1024x1024)."""
    os.makedirs(TEX_DIR, exist_ok=True)
    paths = {}
    rng = np.random.default_rng(777)

    # 1. HOODIE COTTON FLEECE (1024x1024 albedo, 512x512 roughness)
    # Uniform medium-dark neutral grey (#505358 -> sRGB 80, 83, 88) with very subtle cotton grain
    N = 1024
    fbm_h = tileable_fbm(N, N, seed=101, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    micro_grain = rng.normal(0.0, 0.012, (N, N)).astype(np.float32)
    v_coord = 1.0 - (yy / float(N))
    # Subtle vertical ribbing ONLY in bottom 13% V strip (used on cuffs & bottom hem)
    rib_mask = np.clip((0.13 - v_coord) / 0.015, 0.0, 1.0)
    rib_wave = np.sin(xx * (2.0 * math.pi / 12.0))
    tone_h = 1.0 + (fbm_h - 0.5) * 0.05 + micro_grain - rib_mask * (0.04 + 0.045 * (0.5 - 0.5 * rib_wave))

    hoodie_rgb = np.array([82.0, 85.0, 89.0], dtype=np.float32)
    paths["hoodie_albedo"] = os.path.join(TEX_DIR, "hoodie_albedo.png")
    save_png(paths["hoodie_albedo"], np.clip(hoodie_rgb[None, None, :] * tone_h[:, :, None], 0, 255).astype(np.uint8))

    M = 512
    rough_h = np.clip(0.87 + (fbm_h[::2, ::2] - 0.5) * 0.06, 0.78, 0.95)
    paths["hoodie_roughness"] = os.path.join(TEX_DIR, "hoodie_roughness.png")
    save_png(paths["hoodie_roughness"], np.repeat((rough_h * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # 2. SWEATPANTS CHARCOAL-BLACK FLEECE (1024x1024 albedo, 512x512 roughness)
    # Smooth matte dark charcoal (#2D2F34 -> sRGB 45, 47, 52) — clearly darker than hoodie!
    fbm_p = tileable_fbm(N, N, seed=202, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))
    micro_p = rng.normal(0.0, 0.012, (N, N)).astype(np.float32)
    tone_p = 1.0 + (fbm_p - 0.5) * 0.055 + micro_p
    pants_rgb = np.array([45.0, 47.0, 52.0], dtype=np.float32)
    paths["pants_albedo"] = os.path.join(TEX_DIR, "pants_albedo.png")
    save_png(paths["pants_albedo"], np.clip(pants_rgb[None, None, :] * tone_p[:, :, None], 0, 255).astype(np.uint8))

    rough_p = np.clip(0.89 + (fbm_p[::2, ::2] - 0.5) * 0.05, 0.80, 0.96)
    paths["pants_roughness"] = os.path.join(TEX_DIR, "pants_roughness.png")
    save_png(paths["pants_roughness"], np.repeat((rough_p * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # 3. SKIN + NATURAL SHORT STUBBLE BEARD (1024x1024 albedo, 512x512 roughness)
    # Exact geometric UV mapping:
    #   V in [0.20, 1.00] maps LINEARLY to world Z in [1.545, 1.915] on Head & Neck!
    #   U = 0.5 is dead-center front face (-Y), U = 0.25 is -X, U = 0.75 is +X
    #   V in [0.00, 0.20] is clean natural skin for Hands & Wrists (zero stubble!)
    fbm_s = tileable_fbm(N, N, seed=303, octaves=(4, 12, 32, 64), weights=(0.35, 0.30, 0.20, 0.15))
    u = xx / float(N)
    v = 1.0 - (yy / float(N))
    z_uv = 1.545 + (v - 0.20) / 0.80 * (1.915 - 1.545)
    head_zone = (v >= 0.20).astype(np.float32)

    # Warm natural male skin tone (#CC9B7C -> sRGB 204, 155, 124)
    skin = np.zeros((N, N, 3), dtype=np.float32)
    skin[:, :, 0] = 206.0
    skin[:, :, 1] = 156.0
    skin[:, :, 2] = 124.0

    # Very subtle organic skin tonal variation
    mottle = (fbm_s - 0.5) * 8.0 + rng.normal(0.0, 1.2, (N, N)).astype(np.float32)
    skin[:, :, 0] += mottle * 0.9
    skin[:, :, 1] += mottle * 0.75
    skin[:, :, 2] += mottle * 0.65

    du = u - 0.5
    abs_du = np.abs(du)

    # Subtle healthy warmth on cheeks & nose
    cheek = (
        np.exp(-(((du + 0.082) / 0.050) ** 2 + ((z_uv - 1.758) / 0.022) ** 2))
        + np.exp(-(((du - 0.082) / 0.050) ** 2 + ((z_uv - 1.758) / 0.022) ** 2))
        + 0.6 * np.exp(-((du / 0.028) ** 2 + ((z_uv - 1.756) / 0.018) ** 2))
    )
    cheek = np.clip(cheek, 0.0, 1.0) * head_zone
    skin[:, :, 0] += cheek * 8.0
    skin[:, :, 1] -= cheek * 3.5
    skin[:, :, 2] -= cheek * 5.0

    # Gentle under-jaw / neck shading
    neck_sh = np.clip((1.675 - z_uv) / 0.065, 0.0, 1.0) * head_zone
    skin *= (1.0 - 0.12 * neck_sh)[:, :, None]

    # Soft eyebrows & eye-socket depth (mostly behind sunglasses, clean if seen obliquely)
    brow = (
        np.exp(-(((du + 0.064) / 0.038) ** 2 + ((z_uv - 1.808) / 0.0055) ** 2))
        + np.exp(-(((du - 0.064) / 0.038) ** 2 + ((z_uv - 1.808) / 0.0055) ** 2))
    )
    brow = np.clip(brow, 0.0, 1.0) * head_zone
    brow_col = np.array([62.0, 46.0, 36.0], dtype=np.float32)
    skin = skin * (1.0 - 0.65 * brow[:, :, None]) + brow_col[None, None, :] * (0.65 * brow[:, :, None])

    # Natural lips aligned EXACTLY to sculpted mouth at Z = 1.716..1.732
    lip_u = np.exp(-((du / 0.042) ** 2 + ((z_uv - 1.727) / 0.0045) ** 2))
    lip_l = np.exp(-((du / 0.038) ** 2 + ((z_uv - 1.717) / 0.0050) ** 2))
    lip_m = np.clip(lip_u + lip_l, 0.0, 1.0) * head_zone
    lip_col = np.array([166.0, 108.0, 92.0], dtype=np.float32)
    skin = skin * (1.0 - 0.58 * lip_m[:, :, None]) + lip_col[None, None, :] * (0.58 * lip_m[:, :, None])
    mouth_crease = np.exp(-((du / 0.040) ** 2 + ((z_uv - 1.722) / 0.0018) ** 2)) * head_zone
    skin *= (1.0 - 0.28 * mouth_crease)[:, :, None]

    # NATURAL SOFT SHORT STUBBLE BEARD (follows jawline, chin, lower cheeks & mustache!)
    # Smooth curved upper cheek contour (dips slightly beside nose/mouth, rises gently toward sideburns!)
    cheek_top = 1.718 + 0.048 * np.clip((abs_du - 0.055) / 0.135, 0.0, 1.0) ** 1.25
    # Smooth lower jaw/under-chin edge
    jaw_bot = 1.658 + 0.034 * np.clip((abs_du - 0.045) / 0.155, 0.0, 1.0) ** 1.15
    horiz_env = np.clip((0.205 - abs_du) / 0.045, 0.0, 1.0)
    upper_env = np.clip((cheek_top - z_uv) / 0.022, 0.0, 1.0)
    lower_env = np.clip((z_uv - jaw_bot) / 0.018, 0.0, 1.0)
    beard_base = horiz_env * upper_env * lower_env

    # Soft goatee / chin area + upper lip mustache curving smoothly around mouth corners
    stache = (
        np.exp(-((du / 0.058) ** 2))
        * np.clip((1.744 - z_uv) / 0.007, 0.0, 1.0)
        * np.clip((z_uv - 1.730) / 0.005, 0.0, 1.0)
    )
    chin_area = np.exp(-((du / 0.072) ** 2 + ((z_uv - 1.690) / 0.024) ** 2)) * 0.85
    # Clean smooth cutout around the lips & immediately under nose
    mouth_cut = np.exp(-((du / 0.048) ** 2 + ((z_uv - 1.722) / 0.010) ** 2))

    beard_mask = np.clip(np.maximum(beard_base * 0.78, np.maximum(stache * 0.82, chin_area)) * (1.0 - 0.92 * mouth_cut), 0.0, 1.0) * head_zone

    # Fine soft salt-and-pepper / dark-brown stubble dots (subtle, natural, NOT a dark bandage!)
    stip = (rng.random((N, N)).astype(np.float32) > 0.66).astype(np.float32)
    stip_smooth = 0.5 * stip + 0.25 * np.roll(stip, 1, axis=0) + 0.25 * np.roll(stip, 1, axis=1)
    stubble_tint = np.array([112.0, 82.0, 64.0], dtype=np.float32)
    hair_col = np.array([58.0, 42.0, 32.0], dtype=np.float32)

    a_under = beard_mask * 0.26
    a_dots = beard_mask * stip_smooth * 0.38
    skin = skin * (1.0 - a_under[:, :, None]) + stubble_tint[None, None, :] * a_under[:, :, None]
    skin = skin * (1.0 - a_dots[:, :, None]) + hair_col[None, None, :] * a_dots[:, :, None]

    # Subtle knuckle warmth in hand zone (V < 0.20)
    hand_zone = (v < 0.20).astype(np.float32)
    knuckle = np.exp(-(((v - 0.10) / 0.028) ** 2)) * hand_zone
    skin[:, :, 0] += knuckle * 5.0
    skin[:, :, 1] -= knuckle * 2.5

    paths["skin_albedo"] = os.path.join(TEX_DIR, "skin_stubble_albedo.png")
    save_png(paths["skin_albedo"], np.clip(skin, 0, 255).astype(np.uint8))

    skin_rough = np.clip(0.58 + beard_mask[::2, ::2] * 0.18 - lip_m[::2, ::2] * 0.12, 0.42, 0.82)
    paths["skin_roughness"] = os.path.join(TEX_DIR, "skin_roughness.png")
    save_png(paths["skin_roughness"], np.repeat((skin_rough * 255.0).astype(np.uint8)[:, :, None], 3, axis=2))

    # 4. BASEBALL CAP DARK CHARCOAL-BROWN TWILL (512x512)
    fbm_c = tileable_fbm(M, M, seed=404, octaves=(4, 16, 48), weights=(0.40, 0.35, 0.25))
    cap_rgb = np.array([72.0, 64.0, 57.0], dtype=np.float32)  # warm charcoal-brown matching Image 2!
    cap_tone = 1.0 + (fbm_c - 0.5) * 0.06 + rng.normal(0.0, 0.012, (M, M)).astype(np.float32)
    paths["cap_albedo"] = os.path.join(TEX_DIR, "cap_albedo.png")
    save_png(paths["cap_albedo"], np.clip(cap_rgb[None, None, :] * cap_tone[:, :, None], 0, 255).astype(np.uint8))

    # 5. SNEAKER UPPER LIGHT GREIGE-BEIGE SUEDE/CANVAS (512x512)
    fbm_sn = tileable_fbm(M, M, seed=505, octaves=(4, 16, 48), weights=(0.40, 0.35, 0.25))
    sn_rgb = np.array([175.0, 170.0, 160.0], dtype=np.float32)
    sn_tone = 1.0 + (fbm_sn - 0.5) * 0.06 + rng.normal(0.0, 0.012, (M, M)).astype(np.float32)
    paths["sneaker_albedo"] = os.path.join(TEX_DIR, "sneaker_albedo.png")
    save_png(paths["sneaker_albedo"], np.clip(sn_rgb[None, None, :] * sn_tone[:, :, None], 0, 255).astype(np.uint8))

    return paths


# ---------------------------------------------------------------------------
# CLEAN PBR MATERIALS (NO HIGH-FREQUENCY BUMP TERMINATOR ARTIFACTS!)
# ---------------------------------------------------------------------------
def load_packed_image(filepath, colorspace="sRGB"):
    img = bpy.data.images.load(filepath, check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_material(name, base_color=None, albedo_path=None, rough_path=None,
                      roughness=0.85, metallic=0.0, coat=0.0, spec_ior=0.35, uv_scale=(1.0, 1.0)):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (460, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (160, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec_ior
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06

    mapping = None
    if albedo_path or rough_path:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        tc.location = (-620, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-440, 0)
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    if albedo_path:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-200, 180)
        tex.image = load_packed_image(albedo_path, "sRGB")
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        if base_color is not None:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.location = (-10, 180)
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
        tex_r.location = (-200, -100)
        tex_r.image = load_packed_image(rough_path, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    return mat


def build_materials(tex_paths):
    return {
        "hoodie": make_pbr_material(
            "Mat_Hoodie",
            albedo_path=tex_paths["hoodie_albedo"],
            rough_path=tex_paths["hoodie_roughness"],
            spec_ior=0.28,
        ),
        "hoodie_dark": make_pbr_material(
            "Mat_Hoodie_Dark",
            base_color=(0.48, 0.48, 0.50),
            albedo_path=tex_paths["hoodie_albedo"],
            roughness=0.92,
            spec_ior=0.18,
        ),
        "hoodie_cord": make_pbr_material(
            "Mat_Hoodie_Cord",
            base_color=(0.78, 0.78, 0.80),
            albedo_path=tex_paths["hoodie_albedo"],
            roughness=0.88,
            spec_ior=0.22,
        ),
        "undershirt": make_pbr_material(
            "Mat_Undershirt",
            base_color=(0.86, 0.86, 0.84),
            roughness=0.88,
            spec_ior=0.24,
        ),
        "skin": make_pbr_material(
            "Mat_Skin",
            albedo_path=tex_paths["skin_albedo"],
            rough_path=tex_paths["skin_roughness"],
            spec_ior=0.38,
        ),
        "cap": make_pbr_material(
            "Mat_Cap",
            albedo_path=tex_paths["cap_albedo"],
            roughness=0.86,
            spec_ior=0.25,
            uv_scale=(2.0, 2.0),
        ),
        "glass_frame": make_pbr_material(
            "Mat_Sunglasses_Frame",
            base_color=(0.015, 0.016, 0.018),
            roughness=0.22,
            metallic=0.02,
            coat=0.30,
            spec_ior=0.50,
        ),
        "glass_lens": make_pbr_material(
            "Mat_Sunglasses_Lens",
            base_color=(0.005, 0.006, 0.008),
            roughness=0.06,
            metallic=0.02,
            coat=0.45,
            spec_ior=0.55,
        ),
        "pants": make_pbr_material(
            "Mat_Pants",
            albedo_path=tex_paths["pants_albedo"],
            rough_path=tex_paths["pants_roughness"],
            spec_ior=0.24,
            uv_scale=(1.5, 1.5),
        ),
        "sneaker_upper": make_pbr_material(
            "Mat_Sneaker_Upper",
            albedo_path=tex_paths["sneaker_albedo"],
            roughness=0.80,
            spec_ior=0.30,
            uv_scale=(2.0, 2.0),
        ),
        "sneaker_panel": make_pbr_material(
            "Mat_Sneaker_Panel",
            base_color=(0.90, 0.89, 0.87),
            albedo_path=tex_paths["sneaker_albedo"],
            roughness=0.82,
            spec_ior=0.28,
            uv_scale=(2.0, 2.0),
        ),
        "sneaker_sole": make_pbr_material(
            "Mat_Sneaker_Sole",
            base_color=(0.84, 0.82, 0.78),
            roughness=0.70,
            spec_ior=0.34,
        ),
        "sneaker_laces": make_pbr_material(
            "Mat_Sneaker_Laces",
            base_color=(0.92, 0.92, 0.90),
            roughness=0.82,
            spec_ior=0.28,
        ),
    }


# ---------------------------------------------------------------------------
# GEOMETRY & NORMAL-VERIFIED MESH HELPERS
# ---------------------------------------------------------------------------
def smoothstep(edge0, edge1, x):
    if abs(edge1 - edge0) <= 1e-9:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def ensure_outward_normals(bm, center_hint=None):
    """Recalculate normals and verify closed/open shells point outward (never inverted!)."""
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if center_hint is not None and len(bm.faces) > 0:
        # Check average dot product of face normal with (face_center - center_hint)
        dots = 0.0
        for f in bm.faces:
            fc = f.calc_center_median()
            dots += f.normal.dot(fc - center_hint)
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
    """
    Create a clean outward-facing quad strip from ordered rings.
    Optional v_values supplies exact per-ring UV V coordinates!
    """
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


# ---------------------------------------------------------------------------
# 1. SCULPTED MALE HEAD, FACE, EARS & NECK (EXACT WORLD-Z UV ALIGNMENT!)
# ---------------------------------------------------------------------------
def build_head_and_neck(mat_skin):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    z_levels = [
        1.545, 1.575, 1.605, 1.635, 1.658,  # sturdy neck
        1.672, 1.686, 1.700, 1.714, 1.722,  # chin & lower lip
        1.730, 1.740, 1.752, 1.766, 1.780,  # upper lip, nose, cheeks
        1.793, 1.806, 1.818, 1.836, 1.858,  # eyes, brow, forehead
        1.880, 1.898, 1.908,                # cranium (cleanly inside cap!)
    ]
    n_seg = 36
    rings = []
    v_vals = []

    for z in z_levels:
        # Exact linear V mapping matching skin_stubble_albedo.png!
        v_vals.append(0.20 + 0.80 * (z - 1.545) / (1.915 - 1.545))
        ring = []

        if z < 1.662:
            t = (z - 1.545) / (1.662 - 1.545)
            rx = lerp(0.060, 0.053, t)
            ry_f = lerp(0.056, 0.054, t)
            ry_b = lerp(0.056, 0.053, t)
            yc = lerp(0.008, 0.002, t)
        else:
            h = (z - 1.662) / (1.910 - 1.662)
            # Head width: strong masculine jaw, cleanly narrower than cap above Z=1.82!
            if h < 0.34:
                uh = h / 0.34
                rx = lerp(0.044, 0.074, uh ** 0.70)
            elif h < 0.72:
                uh = (h - 0.34) / 0.38
                rx = lerp(0.074, 0.075, math.sin(uh * math.pi * 0.5))
            else:
                uh = (h - 0.72) / 0.28
                # Taper cleanly inside cap crown (cap rx=0.086)
                rx = 0.074 * math.sqrt(max(0.03, 1.0 - uh * uh))

            if h < 0.26:
                uh = h / 0.26
                ry_f = lerp(0.072, 0.100, uh ** 0.58)
                ry_b = lerp(0.054, 0.084, uh ** 0.75)
            elif h < 0.68:
                uh = (h - 0.26) / 0.42
                ry_f = lerp(0.100, 0.092, uh)
                ry_b = lerp(0.084, 0.092, math.sin(uh * math.pi * 0.65))
            else:
                uh = (h - 0.68) / 0.32
                c = math.sqrt(max(0.03, 1.0 - uh * uh))
                ry_f = 0.088 * c  # stays strictly inside cap (cap ry_f=0.106)!
                ry_b = 0.090 * c
            yc = 0.004

        for s in range(n_seg):
            theta = (s / float(n_seg)) * 2.0 * math.pi - math.pi
            sin_t, cos_t = math.sin(theta), math.cos(theta)
            ry = ry_f if cos_t >= 0.0 else ry_b
            x = rx * sin_t
            y = yc - ry * cos_t

            # Sculpted masculine facial features on front hemisphere
            if cos_t > 0.0 and z >= 1.662:
                chin = math.exp(-((theta / 0.42) ** 2) - (((z - 1.685) / 0.020) ** 2))
                y -= 0.011 * chin
                jaw = math.exp(-(((abs(theta) - 1.02) / 0.34) ** 2) - (((z - 1.716) / 0.026) ** 2))
                x += math.copysign(0.0045 * jaw, sin_t)

                if abs(theta) < 0.60:
                    ulip = math.exp(-((theta / 0.26) ** 2) - (((z - 1.727) / 0.0055) ** 2))
                    llip = math.exp(-((theta / 0.24) ** 2) - (((z - 1.717) / 0.0058) ** 2))
                    crease = math.exp(-((theta / 0.24) ** 2) - (((z - 1.722) / 0.0024) ** 2))
                    mento = math.exp(-((theta / 0.28) ** 2) - (((z - 1.704) / 0.0065) ** 2))
                    y -= 0.007 * ulip + 0.0065 * llip - 0.0038 * crease - 0.0035 * mento

                # Sculpted straight male nose (clear in side view!)
                if abs(theta) < 0.40 and 1.744 <= z <= 1.802:
                    nz = (1.800 - z) / (1.800 - 1.756)
                    if 0.0 <= nz <= 1.16:
                        prof = math.sin(min(1.0, nz) * math.pi * 0.5) ** 1.15
                        if nz > 1.0:
                            prof *= max(0.0, 1.0 - (nz - 1.0) / 0.16)
                        nw = math.exp(-((theta / 0.145) ** 2))
                        y -= 0.023 * prof * nw
                    wing = math.exp(-(((abs(theta) - 0.145) / 0.08) ** 2) - (((z - 1.755) / 0.0065) ** 2))
                    y -= 0.0065 * wing
                    x += math.copysign(0.0035 * wing, sin_t)

                eye_sock = math.exp(-(((abs(theta) - 0.35) / 0.17) ** 2) - (((z - 1.790) / 0.014) ** 2))
                y += 0.007 * eye_sock
                cheek = math.exp(-(((abs(theta) - 0.60) / 0.24) ** 2) - (((z - 1.764) / 0.020) ** 2))
                x += math.copysign(0.004 * cheek, sin_t)
                y -= 0.0035 * cheek

            ring.append(Vector((x, y, z)))
        rings.append(ring)

    add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_values=v_vals)

    # Compact ears
    for side in (-1.0, 1.0):
        e_rings = []
        for i in range(6):
            t = i / 5.0
            ze = lerp(1.746, 1.806, t)
            s_env = math.sin(max(0.10, t * math.pi))
            e_rings.append([
                Vector((side * (0.073 + 0.011 * s_env * (0.5 + 0.5 * math.cos(a))),
                        0.010 + 0.015 * s_env * math.sin(a), ze))
                for a in [k * 2.0 * math.pi / 10.0 for k in range(10)]
            ])
        add_lofted_tube(bm, uv_layer, e_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.22, 0.26), v_range=(0.60, 0.72))

    return create_mesh_object("HeadNeck", bm, mat_skin, "head", center_hint=Vector((0.0, 0.0, 1.75)))


# ---------------------------------------------------------------------------
# 2. BASEBALL CAP (CLEAN CLEARANCE OVER FOREHEAD + CURVED FORWARD BILL)
# ---------------------------------------------------------------------------
def build_baseball_cap(mat_cap):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Snug 6-panel dark charcoal-brown crown cleanly outside head cranium (Z=1.812..1.930)
    z_steps = 11
    n_seg = 32
    rings = []
    for i in range(z_steps):
        t = i / float(z_steps - 1)
        z = lerp(1.812, 1.930, math.sin(t * math.pi * 0.5))
        c = math.cos(t * math.pi * 0.5)
        # Generous dome so skull NEVER pokes through!
        rx = 0.086 * max(0.06, c ** 0.68)
        ry_f = 0.108 * max(0.06, c ** 0.66)
        ry_b = 0.106 * max(0.06, c ** 0.68)
        ring = []
        for s in range(n_seg):
            theta = (s / float(n_seg)) * 2.0 * math.pi - math.pi
            sin_t, cos_t = math.sin(theta), math.cos(theta)
            ry = ry_f if cos_t >= 0.0 else ry_b
            z_off = -0.004 * (1.0 - t) * max(0.0, cos_t) + 0.006 * (1.0 - t) * (abs(sin_t) ** 1.5)
            ring.append(Vector((rx * sin_t, 0.003 - ry * cos_t, z + z_off)))
        rings.append(ring)

    add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_range=(0.0, 0.65))

    # Curved forward-projecting baseball visor/bill (clearly visible from front AND side!)
    bm_b = bmesh.new()
    uv_b = bm_b.loops.layers.uv.new("UVMap")
    n_u, n_v = 18, 8
    top_g, bot_g = [], []
    for iv in range(n_v):
        fv = iv / float(n_v - 1)
        rt, rb = [], []
        for iu in range(n_u):
            fu = (iu / float(n_u - 1)) * 2.0 - 1.0
            ang = fu * 1.15
            root_x = 0.086 * math.sin(ang)
            root_y = 0.003 - 0.106 * math.cos(ang)
            root_z = 1.815 - 0.003 * math.cos(ang) + 0.005 * (abs(math.sin(ang)) ** 1.5)

            tip_x = 0.084 * math.sin(fu * 1.22) * (1.0 - 0.06 * fu * fu)
            tip_y = -0.218 + 0.064 * (fu * fu) + 0.024 * (fu ** 4)
            tip_z = 1.808 - 0.017 * (fu * fu)

            px = lerp(root_x, tip_x, fv)
            py = lerp(root_y, tip_y, fv)
            pz = lerp(root_z, tip_z, fv) + 0.005 * math.sin(fv * math.pi) * (1.0 - 0.5 * fu * fu)
            th = 0.0052 * (1.0 - 0.25 * fv)
            rt.append(bm_b.verts.new(Vector((px, py, pz + th * 0.5))))
            rb.append(bm_b.verts.new(Vector((px, py, pz - th * 0.5))))
        top_g.append(rt)
        bot_g.append(rb)

    for iv in range(n_v - 1):
        for iu in range(n_u - 1):
            u0, u1 = iu / float(n_u - 1), (iu + 1) / float(n_u - 1)
            v0, v1 = 0.68 + 0.30 * (iv / float(n_v - 1)), 0.68 + 0.30 * ((iv + 1) / float(n_v - 1))
            f1 = bm_b.faces.new((top_g[iv][iu], top_g[iv + 1][iu], top_g[iv + 1][iu + 1], top_g[iv][iu + 1]))
            for lp, uv in zip(f1.loops, [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]):
                lp[uv_b].uv = uv
            f2 = bm_b.faces.new((bot_g[iv][iu], bot_g[iv][iu + 1], bot_g[iv + 1][iu + 1], bot_g[iv + 1][iu]))
            for lp, uv in zip(f2.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                lp[uv_b].uv = uv
    for iu in range(n_u - 1):
        bm_b.faces.new((top_g[-1][iu], bot_g[-1][iu], bot_g[-1][iu + 1], top_g[-1][iu + 1]))
        bm_b.faces.new((bot_g[0][iu], top_g[0][iu], top_g[0][iu + 1], bot_g[0][iu + 1]))
    for iv in range(n_v - 1):
        bm_b.faces.new((top_g[iv][0], top_g[iv + 1][0], bot_g[iv + 1][0], bot_g[iv][0]))
        bm_b.faces.new((bot_g[iv][-1], bot_g[iv + 1][-1], top_g[iv + 1][-1], top_g[iv][-1]))

    obj_crown = create_mesh_object("BaseballCapCrown", bm, mat_cap, "cap", center_hint=Vector((0.0, 0.0, 1.86)))
    obj_bill = create_mesh_object("BaseballCapBill", bm_b, mat_cap, "cap", center_hint=Vector((0.0, -0.15, 1.81)))
    return [obj_crown, obj_bill]


# ---------------------------------------------------------------------------
# 3. CLASSIC BLACK WAYFARER SUNGLASSES
# ---------------------------------------------------------------------------
def build_sunglasses(mat_frame, mat_lens):
    bm_f = bmesh.new()
    uv_f = bm_f.loops.layers.uv.new("UVMap")
    bm_l = bmesh.new()
    uv_l = bm_l.loops.layers.uv.new("UVMap")

    n_rim = 24
    for side in (-1.0, 1.0):
        cx = side * 0.0365
        cz = 1.787

        def wayfarer_pt(ang, scale=1.0):
            ca, sa = math.cos(ang), math.sin(ang)
            sx = math.copysign(abs(ca) ** 0.58, ca)
            sz = math.copysign(abs(sa) ** 0.58, sa)
            flare = 1.0 + 0.08 * sz + 0.05 * (sx * side) * (0.5 + 0.5 * sz)
            px = cx + 0.0275 * scale * sx * flare
            pz = cz + 0.0205 * scale * sz * (1.0 - 0.05 * (sx * side))
            py = -0.118 + 0.012 * ((abs(px) / 0.074) ** 1.8) - 0.002 * sz
            return Vector((px, py, pz))

        out_f, out_b, in_f, in_b = [], [], [], []
        for s in range(n_rim):
            ang = (s / float(n_rim)) * 2.0 * math.pi
            po = wayfarer_pt(ang, 1.20)
            pi = wayfarer_pt(ang, 0.94)
            if math.sin(ang) > 0.2:
                po.z += 0.0025 * math.sin(ang)
            out_f.append(bm_f.verts.new(po + Vector((0, -0.0032, 0))))
            out_b.append(bm_f.verts.new(po + Vector((0,  0.0032, 0))))
            in_f.append(bm_f.verts.new(pi  + Vector((0, -0.0028, 0))))
            in_b.append(bm_f.verts.new(pi  + Vector((0,  0.0028, 0))))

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

        # Slightly convex glossy dark black lens (double-sided solid lens slab!)
        l_front = [bm_l.verts.new(wayfarer_pt(s * 2 * math.pi / n_rim, 0.97) + Vector((0, -0.0012, 0))) for s in range(n_rim)]
        l_back = [bm_l.verts.new(wayfarer_pt(s * 2 * math.pi / n_rim, 0.97) + Vector((0,  0.0012, 0))) for s in range(n_rim)]
        c_front = bm_l.verts.new(Vector((cx, -0.120 + 0.012 * ((abs(cx) / 0.074) ** 1.8), cz)))
        c_back = bm_l.verts.new(Vector((cx, -0.117 + 0.012 * ((abs(cx) / 0.074) ** 1.8), cz)))
        for s in range(n_rim):
            sn = (s + 1) % n_rim
            bm_l.faces.new((l_front[s], l_front[sn], c_front))
            bm_l.faces.new((l_back[sn], l_back[s], c_back))
            bm_l.faces.new((l_front[s], l_back[s], l_back[sn], l_front[sn]))

        # Temple arms going cleanly back to ears
        arm_pts = [
            (side * 0.070, -0.105, 1.802, 0.0032, 0.0058),
            (side * 0.076, -0.082, 1.803, 0.0024, 0.0054),
            (side * 0.078, -0.040, 1.803, 0.0020, 0.0046),
            (side * 0.078,  0.004, 1.801, 0.0018, 0.0038),
            (side * 0.076,  0.026, 1.790, 0.0016, 0.0030),
        ]
        arm_rings = [
            [Vector((ax - wx, ay, az - wz)), Vector((ax + wx, ay, az - wz)),
             Vector((ax + wx, ay, az + wz)), Vector((ax - wx, ay, az + wz))]
            for ax, ay, az, wx, wz in arm_pts
        ]
        add_lofted_tube(bm_f, uv_f, arm_rings, closed_u=True, cap_bottom=True, cap_top=True)

    # Nose bridge
    br_pts = [
        (-0.015, -0.118, 1.800, 0.0032, 0.0044),
        ( 0.000, -0.121, 1.802, 0.0032, 0.0042),
        ( 0.015, -0.118, 1.800, 0.0032, 0.0044),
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
    ]


# ---------------------------------------------------------------------------
# 4. HOOD (UP) — MEDIUM-DARK GREY, WIDE & NATURALLY DRAPED, SEAMLESS COLLAR!
# ---------------------------------------------------------------------------
def build_hood(mat_hoodie, mat_hoodie_dark):
    """
    Build the raised hood as TWO cleanly separated, normal-verified surfaces:
    1. Outer hood shell + thick rounded front rim lip + smooth draped collar skirt
       seating seamlessly onto hoodie chest & shoulders (EXACT SAME Mat_Hoodie grey!).
    2. Recessed dark inner cavity lining (1.8cm inside outer shell — ZERO Z-fighting!).
    """
    bm_out = bmesh.new()
    uv_out = bm_out.loops.layers.uv.new("UVMap")
    bm_in = bmesh.new()
    uv_in = bm_in.loops.layers.uv.new("UVMap")

    n_u = 34  # around opening from left throat (-1) -> top crown (0) -> right throat (+1)
    n_v = 16  # from front face rim (0) -> rear center seam (1)

    def hood_outer_pt(u_norm, v_norm):
        abs_u = abs(u_norm)
        sgn = 1.0 if u_norm >= 0.0 else -1.0

        # Front face-opening arch (v=0): broad soft oval/teardrop framing face & cap
        # Widest ~0.126m around temples/cheeks, softly rounded peak at Z=1.972,
        # curves naturally down to collar front (X=+-0.042, Z=1.568)
        if abs_u < 0.84:
            x_f = 0.128 * math.sin((abs_u / 0.84) * math.pi * 0.82) * sgn
            # Slightly fuller arch near top (not a narrow cone!)
            x_f *= (0.94 + 0.06 * smoothstep(0.0, 0.30, abs_u))
        else:
            t_th = (abs_u - 0.84) / 0.16
            x_f = lerp(0.128 * math.sin(math.pi * 0.82), 0.036, t_th) * sgn

        z_f = lerp(1.972, 1.560, abs_u ** 1.55)
        z_f += 0.006 * math.exp(-((abs_u / 0.22) ** 2))  # gentle soft hood peak

        y_f = -0.146 + 0.022 * (abs_u ** 1.15) - 0.008 * math.exp(-(((abs_u - 0.45) / 0.28) ** 2))

        # Back center profile (v=1): generous boxy-draped hood crown (Image 2 Side + Back!)
        z_b = lerp(1.964, 1.545, abs_u ** 1.22)
        y_b = (
            0.098
            + 0.072 * math.sin(min(1.0, abs_u * 1.12) * math.pi * 0.84)
            - 0.022 * math.exp(-(((abs_u - 0.82) / 0.16) ** 2))
            + 0.012 * smoothstep(0.84, 1.0, abs_u)
        )

        # Smooth rounded 3D hood surface from front rim (v=0) to back center seam (v=1)
        ang_v = v_norm * (math.pi * 0.5)
        x_bulge = 1.0 + 0.18 * math.sin(v_norm * math.pi) * (1.0 - 0.25 * abs_u)
        # Near collar base (abs_u > 0.72), widen gently onto upper shoulders/trapezius!
        collar_w = smoothstep(0.70, 1.0, abs_u)
        x_head = x_f * math.cos(ang_v) * x_bulge
        x_sh = 0.145 * math.sin((1.0 - v_norm) * math.pi * 0.92) * sgn
        x = lerp(x_head, x_sh, collar_w * smoothstep(0.10, 0.85, v_norm))

        y = lerp(y_f, y_b, math.sin(ang_v) ** 0.90)
        z = lerp(z_f, z_b, v_norm ** 1.05) + 0.010 * math.sin(v_norm * math.pi) * (1.0 - abs_u)

        # Soft organic drapery folds (subtle, smooth cotton folds matching Image 2!)
        fold_side = 0.004 * math.sin(abs_u * 9.0 - v_norm * 4.5) * math.sin(v_norm * math.pi) * smoothstep(0.25, 0.85, abs_u)
        nape_fold = 0.005 * math.sin(abs_u * 22.0) * math.exp(-(((abs_u - 0.82) / 0.14) ** 2)) * smoothstep(0.35, 1.0, v_norm)
        rim_roll = 0.006 * math.sin(min(1.0, v_norm / 0.15) * math.pi)

        rad = math.hypot(x, y - 0.01) + 1e-6
        x += (x / rad) * (fold_side + rim_roll * 0.6)
        y += ((y - 0.01) / rad) * (fold_side + nape_fold + rim_roll * 0.6)
        z += rim_roll * 0.3 * (1.0 - abs_u)
        return Vector((x, y, z))

    # Outer hood grid
    out_g = []
    for iv in range(n_v):
        vn = iv / float(n_v - 1)
        out_g.append([bm_out.verts.new(hood_outer_pt((iu / float(n_u - 1)) * 2.0 - 1.0, vn)) for iu in range(n_u)])

    for iv in range(n_v - 1):
        v0 = lerp(0.22, 0.96, iv / float(n_v - 1))
        v1 = lerp(0.22, 0.96, (iv + 1) / float(n_v - 1))
        for iu in range(n_u - 1):
            u0, u1 = iu / float(n_u - 1), (iu + 1) / float(n_u - 1)
            # Winding verified outward: (iv, iu) -> (iv, iu+1) -> (iv+1, iu+1) -> (iv+1, iu)
            f = bm_out.faces.new((out_g[iv][iu], out_g[iv][iu + 1], out_g[iv + 1][iu + 1], out_g[iv + 1][iu]))
            for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                lp[uv_out].uv = uv

    # Thick rounded front rim lip returning inward 1.6cm (same grey fabric!)
    lip_a, lip_b = [], []
    hc = Vector((0.0, 0.01, 1.78))
    for iu in range(n_u):
        un = (iu / float(n_u - 1)) * 2.0 - 1.0
        p0 = hood_outer_pt(un, 0.0)
        inward = (hc - p0)
        inward.z *= 0.5
        inward.normalize()
        lip_a.append(bm_out.verts.new(p0 + inward * 0.008 + Vector((0, -0.004, 0))))
        lip_b.append(bm_out.verts.new(p0 + inward * 0.018 + Vector((0,  0.010, 0))))
    for iu in range(n_u - 1):
        f1 = bm_out.faces.new((out_g[0][iu + 1], out_g[0][iu], lip_a[iu], lip_a[iu + 1]))
        f2 = bm_out.faces.new((lip_a[iu + 1], lip_a[iu], lip_b[iu], lip_b[iu + 1]))
        for f in (f1, f2):
            for lp in f.loops:
                lp[uv_out].uv = (iu / float(n_u), 0.30)

    # Smooth thick front throat collar band wrapping seamlessly around base of hood (Z=1.54..1.60)
    col_rings = []
    for ir in range(5):
        fr = ir / 4.0
        zc = lerp(1.535, 1.592, fr)
        rx_c = lerp(0.145, 0.118, fr)
        ry_fc = lerp(0.132, 0.116, fr)
        ry_bc = lerp(0.135, 0.125, fr)
        ring_c = []
        for s in range(32):
            th = (s / 32.0) * 2.0 * math.pi - math.pi
            st, ct = math.sin(th), math.cos(th)
            ry = ry_fc if ct >= 0.0 else ry_bc
            # Soft V-dip at front center revealing tiny white undershirt peek!
            v_dip = -0.022 * (max(0.0, ct) ** 3) * fr
            ring_c.append(Vector((rx_c * st, 0.004 - ry * ct, zc + v_dip)))
        col_rings.append(ring_c)
    add_lofted_tube(bm_out, uv_out, col_rings, closed_u=True, u_range=(0.0, 1.0), v_range=(0.24, 0.42))

    # Inner dark cavity lining (strictly inset 1.8cm from outer shell so NEVER Z-fights!)
    in_g = []
    for iv in range(1, n_v):
        vn = iv / float(n_v - 1)
        row_i = []
        for iu in range(n_u):
            un = (iu / float(n_u - 1)) * 2.0 - 1.0
            po = hood_outer_pt(un, vn)
            dv = (hc - po)
            dv.z *= 0.55
            if dv.length > 1e-5:
                dv.normalize()
            row_i.append(bm_in.verts.new(po + dv * 0.018))
        in_g.append(row_i)

    for iv in range(len(in_g) - 1):
        for iu in range(n_u - 1):
            # Explicitly INWARD facing toward face!
            f = bm_in.faces.new((in_g[iv][iu + 1], in_g[iv][iu], in_g[iv + 1][iu], in_g[iv + 1][iu + 1]))
            for lp in f.loops:
                lp[uv_in].uv = (0.5, 0.5)

    # Outer hood: outward normals verified against head center!
    obj_out = create_mesh_object("HoodOuter", bm_out, mat_hoodie, "hood", center_hint=Vector((0.0, 0.02, 1.76)))

    # Inner hood: keep strictly inward-facing normals (do NOT invert outward!)
    bm_in.normal_update()
    # Verify inner faces point TOWARD center_hint
    dots = sum(f.normal.dot(hc - f.calc_center_median()) for f in bm_in.faces)
    if dots < 0.0:
        bmesh.ops.reverse_faces(bm_in, faces=bm_in.faces)
        bm_in.normal_update()
    mesh_in = bpy.data.meshes.new("HoodInner")
    bm_in.to_mesh(mesh_in)
    bm_in.free()
    mesh_in.polygons.foreach_set("use_smooth", [True] * len(mesh_in.polygons))
    mesh_in.materials.append(mat_hoodie_dark)
    obj_in = bpy.data.objects.new("HoodInner", mesh_in)
    bpy.context.collection.objects.link(obj_in)
    obj_in["part_tag"] = "hood"

    return [obj_out, obj_in]


# ---------------------------------------------------------------------------
# 5. WHITE UNDERSHIRT COLLAR PEEK & HOODIE DRAWSTRINGS
# ---------------------------------------------------------------------------
def build_undershirt_and_drawstrings(mat_undershirt, mat_cord):
    # Clean crisp off-white crew-neck undershirt triangle peeking inside front V-collar
    bm_u = bmesh.new()
    uv_u = bm_u.loops.layers.uv.new("UVMap")
    u_rings = []
    for iz in range(5):
        tz = iz / 4.0
        z = lerp(1.535, 1.592, tz)
        rx = lerp(0.088, 0.070, tz)
        ry = lerp(0.095, 0.078, tz)
        ring = []
        for s in range(18):
            th = (s / 18.0) * 2.0 * math.pi - math.pi
            z_dip = -0.008 * (max(0.0, math.cos(th)) ** 2) * tz
            ring.append(Vector((rx * math.sin(th), 0.002 - ry * math.cos(th), z + z_dip)))
        u_rings.append(ring)
    add_lofted_tube(bm_u, uv_u, u_rings, closed_u=True, cap_bottom=True, cap_top=False)
    obj_u = create_mesh_object("UndershirtCollar", bm_u, mat_undershirt, "undershirt", center_hint=Vector((0, 0, 1.56)))

    # Hanging front hoodie drawstrings (cleanly hugging chest contour down to Z=1.32)
    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")
    for side in (-1.0, 1.0):
        c_rings = []
        for i in range(14):
            t = i / 13.0
            z = lerp(1.565, 1.325, t)
            x = side * (0.038 + 0.012 * (t ** 0.85))
            # Sample actual torso surface at front so cord rests cleanly 5mm proud of chest!
            th = math.atan2(x, 0.145)
            surf = torso_surface_point(min(1.54, z), th)
            y = surf.y - 0.007
            r = 0.0044 if t < 0.90 else 0.0048
            c_rings.append([
                Vector((x + r * math.cos(a), y + r * math.sin(a), z))
                for a in [k * 2.0 * math.pi / 8.0 for k in range(8)]
            ])
        # Build bottom-to-top so normals point cleanly outward
        c_rings.reverse()
        add_lofted_tube(bm_c, uv_c, c_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.0, 1.0), v_range=(0.25, 0.65))
    obj_c = create_mesh_object("HoodieDrawstrings", bm_c, mat_cord, "drawstrings")
    return [obj_u, obj_c]


# ---------------------------------------------------------------------------
# 6. HOODIE TORSO + SMOOTH TRAPEZIUS SHOULDERS + RIBBED HEM + KANGAROO POCKET
# ---------------------------------------------------------------------------
def torso_surface_point(z, theta):
    sin_t, cos_t = math.sin(theta), math.cos(theta)  # +1 front (-Y), -1 back (+Y)

    if z < 0.995:
        t = (z - 0.935) / (0.995 - 0.935)
        rx = lerp(0.200, 0.212, t)
        ry_f = lerp(0.125, 0.136, t)
        ry_b = lerp(0.122, 0.132, t)
    elif z < 1.16:
        t = (z - 0.995) / (1.16 - 0.995)
        rx = lerp(0.212, 0.218, t) + 0.007 * math.sin(t * math.pi)
        ry_f = lerp(0.136, 0.141, t) + 0.007 * math.sin(t * math.pi)
        ry_b = lerp(0.132, 0.135, t) + 0.006 * math.sin(t * math.pi)
    elif z < 1.44:
        t = (z - 1.16) / (1.44 - 1.16)
        rx = lerp(0.218, 0.275, smoothstep(0.0, 1.0, t))
        ry_f = lerp(0.141, 0.142, math.sin(t * math.pi * 0.6))
        ry_b = lerp(0.135, 0.136, math.sin(t * math.pi * 0.6))
    else:
        # Smooth anatomical trapezius-to-shoulder dome (Z=1.44..1.585) — ZERO boxy steps!
        t = (z - 1.44) / (1.585 - 1.44)
        # Smooth cosine shoulder curve blending right into hood collar (rx=0.118)
        rx = lerp(0.275, 0.115, smoothstep(0.0, 1.0, t ** 1.15))
        ry_f = lerp(0.142, 0.106, smoothstep(0.0, 1.0, t))
        ry_b = lerp(0.136, 0.112, smoothstep(0.0, 1.0, t))

    sq_x = math.copysign(abs(sin_t) ** 0.88, sin_t)
    sq_y = math.copysign(abs(cos_t) ** 0.88, cos_t)
    ry = ry_f if cos_t >= 0.0 else ry_b

    x = rx * sq_x
    y = -ry * sq_y + 0.004

    # Gentle organic hoodie fabric folds (smooth, never bumpy/noisy!)
    if 1.00 <= z <= 1.50:
        env = smoothstep(1.00, 1.05, z) * smoothstep(1.50, 1.44, z)
        fold_arm = 0.0038 * math.sin(z * 26.0 - abs(sin_t) * 4.0) * (abs(sin_t) ** 1.3)
        back_pool = 0.0048 * math.sin((z - 1.00) * 38.0) * max(0.0, -cos_t) * smoothstep(1.22, 1.02, z)
        rad = math.hypot(x, y) + 1e-6
        disp = (fold_arm + back_pool) * env
        x += (x / rad) * disp
        y += (y / rad) * disp

    return Vector((x, y, z))


def build_hoodie_torso_and_pocket(mat_hoodie, mat_hoodie_dark):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    z_list = [
        0.935, 0.955, 0.975, 0.995,  # ribbed bottom hem -> UV V in [0.00, 0.12]
        1.018, 1.050, 1.090, 1.135, 1.180, 1.225, 1.270, 1.315,
        1.360, 1.400, 1.438, 1.472, 1.502, 1.528, 1.552, 1.570, 1.585,
    ]
    n_seg = 40
    rings = [[torso_surface_point(z, (s / float(n_seg)) * 2.0 * math.pi - math.pi) for s in range(n_seg)] for z in z_list]
    v_vals = [
        (z - 0.935) / 0.060 * 0.12 if z <= 0.995 else 0.18 + (z - 0.995) / (1.585 - 0.995) * 0.80
        for z in z_list
    ]
    v_rings = add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=False, cap_top=True,
                              u_range=(0.0, 1.0), v_values=v_vals)

    # Bottom hem return lip
    inner_hem = []
    for s in range(n_seg):
        p = rings[0][s]
        inner_hem.append(bm.verts.new(Vector((p.x * 0.88, p.y * 0.88, 0.946))))
    for s in range(n_seg):
        sn = (s + 1) % n_seg
        f = bm.faces.new((v_rings[0][sn], v_rings[0][s], inner_hem[s], inner_hem[sn]))
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, 0.05)

    obj_torso = create_mesh_object("HoodieTorso", bm, mat_hoodie, "torso", center_hint=Vector((0, 0, 1.26)))

    # Kangaroo Pocket (3D sculpted patch hugging torso front cleanly)
    bm_p = bmesh.new()
    uv_p = bm_p.loops.layers.uv.new("UVMap")
    bm_ps = bmesh.new()
    uv_ps = bm_ps.loops.layers.uv.new("UVMap")

    n_pu, n_pv = 14, 9
    p_front, p_back = [], []
    for iv in range(n_pv):
        fv = iv / float(n_pv - 1)
        z = lerp(1.002, 1.215, fv)
        half_th = lerp(0.84, 0.87, fv / 0.24) if fv < 0.24 else lerp(0.87, 0.56, ((fv - 0.24) / 0.76) ** 0.92)
        rf, rb = [], []
        for iu in range(n_pu):
            fu = (iu / float(n_pu - 1)) * 2.0 - 1.0
            base = torso_surface_point(z, fu * half_th)
            nrm = Vector((base.x, base.y, 0.0)).normalized()
            puff = 0.011 + 0.007 * (1.0 - fu * fu) * math.sin(fv * math.pi)
            rf.append(bm_p.verts.new(base + nrm * puff))
            rb.append(bm_p.verts.new(base + nrm * 0.001))
        p_front.append(rf)
        p_back.append(rb)

    for iv in range(n_pv - 1):
        v0, v1 = lerp(0.24, 0.64, iv / float(n_pv - 1)), lerp(0.24, 0.64, (iv + 1) / float(n_pv - 1))
        for iu in range(n_pu - 1):
            u0, u1 = iu / float(n_pu - 1), (iu + 1) / float(n_pu - 1)
            f = bm_p.faces.new((p_front[iv][iu], p_front[iv][iu + 1], p_front[iv + 1][iu + 1], p_front[iv + 1][iu]))
            for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                lp[uv_p].uv = uv
    for iu in range(n_pu - 1):
        bm_p.faces.new((p_front[-1][iu], p_front[-1][iu + 1], p_back[-1][iu + 1], p_back[-1][iu]))
        bm_p.faces.new((p_back[0][iu], p_back[0][iu + 1], p_front[0][iu + 1], p_front[0][iu]))
    for iv in range(n_pv - 1):
        bm_p.faces.new((p_back[iv][0], p_front[iv][0], p_front[iv + 1][0], p_back[iv + 1][0]))
        bm_p.faces.new((p_front[iv][-1], p_back[iv][-1], p_back[iv + 1][-1], p_front[iv + 1][-1]))

    # Dark recessed side hand-entry shadow strips
    for side_idx in (0, -1):
        sa, sb = [], []
        for iv in range(2, n_pv):
            fv = iv / float(n_pv - 1)
            z = lerp(1.002, 1.215, fv)
            half_th = lerp(0.87, 0.56, (max(0.0, fv - 0.24) / 0.76) ** 0.92)
            th = (-1.0 if side_idx == 0 else 1.0) * (half_th + 0.016)
            base = torso_surface_point(z, th)
            nrm = Vector((base.x, base.y, 0.0)).normalized()
            sa.append(bm_ps.verts.new(base + nrm * 0.002))
            sb.append(bm_ps.verts.new(base + nrm * 0.010))
        for k in range(len(sa) - 1):
            q = (sa[k], sb[k], sb[k + 1], sa[k + 1]) if side_idx == 0 else (sb[k], sa[k], sa[k + 1], sb[k + 1])
            f = bm_ps.faces.new(q)
            for lp in f.loops:
                lp[uv_ps].uv = (0.5, 0.5)

    obj_pkt = create_mesh_object("KangarooPocket", bm_p, mat_hoodie, "pocket", center_hint=Vector((0, 0, 1.10)))
    obj_pkts = create_mesh_object("KangarooPocketShadow", bm_ps, mat_hoodie_dark, "pocket", center_hint=Vector((0, 0, 1.10)))
    return [obj_torso, obj_pkt, obj_pkts]


# ---------------------------------------------------------------------------
# 7. SMOOTH ROUNDED SHOULDERS + RELAXED SLEEVES + RIBBED CUFFS (X = +-0.31)
# ---------------------------------------------------------------------------
def build_sleeves(mat_hoodie):
    """
    Smooth swept-centerline sleeves using orthonormal frames along a curved
    shoulder-to-wrist spine! Completely eliminates any boxy shoulder steps!
    """
    objs = []
    for side, tag in ((-1.0, "sleeveL"), (1.0, "sleeveR")):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")

        # Ordered BOTTOM-TO-TOP (wrist cuff Z=0.930 -> elbow -> deltoid -> tucked inside shoulder!)
        # (center_vec, rx_perp, ry_frontback, is_rib)
        spine_pts = [
            (Vector((side * 0.310, -0.002, 0.930)), 0.047, 0.050, True),   # wrist cuff edge
            (Vector((side * 0.310, -0.002, 0.958)), 0.050, 0.053, True),   # ribbed cuff mid
            (Vector((side * 0.310, -0.003, 0.985)), 0.056, 0.060, True),   # cuff-to-sleeve seam
            (Vector((side * 0.310, -0.004, 1.008)), 0.072, 0.078, False),  # stacked cotton pooling
            (Vector((side * 0.310, -0.003, 1.058)), 0.071, 0.077, False),  # forearm
            (Vector((side * 0.310, -0.001, 1.120)), 0.069, 0.075, False),
            (Vector((side * 0.310,  0.001, 1.185)), 0.071, 0.077, False),  # elbow
            (Vector((side * 0.310,  0.002, 1.250)), 0.070, 0.076, False),  # lower bicep
            (Vector((side * 0.310,  0.002, 1.320)), 0.073, 0.080, False),  # mid bicep
            (Vector((side * 0.308,  0.002, 1.385)), 0.076, 0.084, False),  # upper bicep
            (Vector((side * 0.296,  0.002, 1.438)), 0.078, 0.088, False),  # rounded deltoid curve!
            (Vector((side * 0.268,  0.002, 1.472)), 0.080, 0.092, False),  # smooth shoulder cap!
            (Vector((side * 0.225,  0.002, 1.482)), 0.078, 0.095, False),  # blends seamlessly inside torso!
            (Vector((side * 0.175,  0.002, 1.472)), 0.070, 0.090, False),  # anchored inside chest
        ]

        n_seg = 24
        rings = []
        v_vals = []
        for idx, (pt, rx, ry, is_rib) in enumerate(spine_pts):
            # Compute smooth tangent along centerline (bottom -> top)
            if idx == 0:
                tang = (spine_pts[1][0] - pt).normalized()
            elif idx == len(spine_pts) - 1:
                tang = (pt - spine_pts[idx - 1][0]).normalized()
            else:
                tang = (spine_pts[idx + 1][0] - spine_pts[idx - 1][0]).normalized()

            # Build clean right-handed orthonormal frame (n_lat, n_fb, tang)
            n_fb = Vector((0.0, 1.0, 0.0))  # front-back axis (+Y)
            n_lat = n_fb.cross(tang).normalized()  # lateral axis in XZ plane

            ring = []
            for s in range(n_seg):
                ang = (s / float(n_seg)) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)

                # Subtle organic sleeve creases along forearm/elbow (smooth!)
                fold = 0.0
                if 3 <= idx <= 9:
                    fold = 0.0035 * math.sin(idx * 2.2 + ang * 2.0 * side) + 0.002 * math.cos(idx * 2.9 - ang * 3.0)

                # Keep clean inner clearance against torso/pants below armpit
                rx_eff = rx + fold
                world_offset = n_lat * (rx_eff * ca) + n_fb * ((ry + fold) * sa)
                wp = pt + world_offset
                if idx <= 9 and side * wp.x < 0.242:
                    # Gently flatten inner sleeve wall slightly so clean gap exists to torso/hip
                    wp.x = side * max(0.244, abs(wp.x))
                ring.append(wp)

            rings.append(ring)
            if is_rib:
                v_vals.append(lerp(0.01, 0.12, idx / 2.0))
            else:
                v_vals.append(lerp(0.18, 0.96, (idx - 3) / float(len(spine_pts) - 4)))

        v_rings = add_lofted_tube(bm, uv_layer, rings, closed_u=True, cap_bottom=False, cap_top=True,
                                  u_range=(0.0, 1.0), v_values=v_vals)

        # Inner cuff lip
        cuff_in = [bm.verts.new(Vector((side * 0.310 + 0.032 * math.cos(s * 2 * math.pi / n_seg),
                                        -0.002 + 0.035 * math.sin(s * 2 * math.pi / n_seg),
                                        0.946))) for s in range(n_seg)]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            f = bm.faces.new((v_rings[0][sn], v_rings[0][s], cuff_in[s], cuff_in[sn]))
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 0.04)

        objs.append(create_mesh_object(f"Hoodie_{tag}", bm, mat_hoodie, tag, center_hint=Vector((side * 0.31, 0.0, 1.25))))
    return objs


# ---------------------------------------------------------------------------
# 8. FULL-VOLUME SCULPTED MALE HANDS (OUTWARD NORMALS VERIFIED!)
# ---------------------------------------------------------------------------
def build_hands(mat_skin):
    objs = []
    for side, tag in ((-1.0, "handL"), (1.0, "handR")):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        cx = side * 0.310

        # Wrist & Palm built BOTTOM-TO-TOP (knuckles Z=0.850 -> wrist inside cuff Z=0.955)
        palm_stations = [
            (0.850, 0.019, 0.043, -0.003, 0.005),  # knuckle ridge (fuller realistic thickness!)
            (0.874, 0.022, 0.045, -0.004, 0.004),  # mid palm
            (0.902, 0.023, 0.041, -0.004, 0.002),  # upper palm
            (0.928, 0.024, 0.032, -0.002, 0.000),  # wrist joint
            (0.954, 0.026, 0.030, -0.002, 0.000),  # wrist inside cuff
        ]
        n_p = 16
        p_rings = []
        for pz, rx, ry, cy, x_off in palm_stations:
            ring = []
            for s in range(n_p):
                ang = (s / float(n_p)) * 2.0 * math.pi
                ca, sa = math.cos(ang), math.sin(ang)
                sq_x = math.copysign(abs(ca) ** 0.78, ca)
                sq_y = math.copysign(abs(sa) ** 0.80, sa)
                ring.append(Vector((cx + side * x_off + rx * sq_x, cy + ry * sq_y, pz)))
            p_rings.append(ring)
        add_lofted_tube(bm, uv_layer, p_rings, closed_u=True, cap_bottom=True, cap_top=True,
                        u_range=(0.1, 0.9), v_range=(0.03, 0.16))

        # 4 Sculpted Fingers built BOTTOM-TO-TOP (tip -> knuckle) for clean outward normals
        fingers = [
            (-0.032, 0.072, 0.0102),  # Index
            (-0.010, 0.080, 0.0106),  # Middle
            ( 0.011, 0.074, 0.0100),  # Ring
            ( 0.031, 0.060, 0.0088),  # Pinky
        ]
        for fy, flen, frad in fingers:
            f_rings = []
            for k in range(5, -1, -1):  # bottom tip (k=5) -> top knuckle (k=0)
                t = k / 5.0
                zf = 0.856 - flen * t
                xf = cx + side * (0.005 - 0.012 * (t ** 1.6))
                yf = fy - 0.003 * (1.0 - t)
                r = frad * lerp(1.0, 0.72, t ** 1.15)
                f_rings.append([
                    Vector((xf + r * 0.95 * math.cos(a), yf + r * math.sin(a), zf))
                    for a in [s * 2.0 * math.pi / 10.0 for s in range(10)]
                ])
            add_lofted_tube(bm, uv_layer, f_rings, closed_u=True, cap_bottom=True, cap_top=True,
                            u_range=(0.2, 0.8), v_range=(0.03, 0.15))

        # Full sculpted Thumb built BOTTOM-TO-TOP (tip -> palm base)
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
                        u_range=(0.2, 0.8), v_range=(0.03, 0.15))

        objs.append(create_mesh_object(f"Hand_{tag}", bm, mat_skin, tag, center_hint=Vector((cx, -0.01, 0.87))))
    return objs


# ---------------------------------------------------------------------------
# 9. CHARCOAL-BLACK RELAXED SWEATPANTS (ZERO HIP LEDGES + BACK RIGHT POCKET!)
# ---------------------------------------------------------------------------
def build_sweatpants(mat_pants):
    objs = []

    # --- A. SMOOTH PELVIS / HIPS (Z = 0.725..0.968) ---
    bm_pel = bmesh.new()
    uv_pel = bm_pel.loops.layers.uv.new("UVMap")

    pel_z = [0.728, 0.760, 0.798, 0.838, 0.878, 0.916, 0.946, 0.968]
    n_p = 36
    pel_rings = []
    for z in pel_z:
        t = (z - 0.728) / (0.968 - 0.728)
        # Smooth hip curve widest ~0.222m at Z=0.80, tapering cleanly into waistband 0.194m
        rx = lerp(0.218, 0.194, t ** 1.35) + 0.010 * math.sin(t * math.pi)
        ry_f = lerp(0.118, 0.116, t) + 0.008 * math.sin(t * math.pi)
        ry_b = lerp(0.130, 0.116, t) + 0.012 * math.sin(t * math.pi)
        ring = []
        for s in range(n_p):
            th = (s / float(n_p)) * 2.0 * math.pi - math.pi
            st, ct = math.sin(th), math.cos(th)
            sq_x = math.copysign(abs(st) ** 0.86, st)
            sq_y = math.copysign(abs(ct) ** 0.86, ct)
            ry = ry_f if ct >= 0.0 else ry_b
            x = rx * sq_x
            y = -ry * sq_y + 0.005
            crotch = smoothstep(0.80, 0.728, z) * math.exp(-((st / 0.28) ** 2))
            y *= (1.0 - 0.25 * crotch)
            if ct < -0.1:
                glute = math.exp(-(((abs(st) - 0.52) / 0.34) ** 2)) * math.sin(t * math.pi)
                y += 0.009 * glute * (-ct)
            ring.append(Vector((x, y, z)))
        pel_rings.append(ring)

    add_lofted_tube(bm_pel, uv_pel, pel_rings, closed_u=True, cap_bottom=True, cap_top=True,
                    u_range=(0.0, 1.0), v_range=(0.72, 1.00))

    # Single Back Right Patch Pocket (viewer's right in Back view = -X side!)
    pk_u, pk_v = 7, 7
    pk_f, pk_b = [], []
    for iv in range(pk_v):
        fv = iv / float(pk_v - 1)
        pz = lerp(0.775, 0.885, fv)
        tz = (pz - 0.728) / (0.968 - 0.728)
        rx_p = lerp(0.218, 0.194, tz ** 1.35) + 0.010 * math.sin(tz * math.pi)
        ry_bp = lerp(0.130, 0.116, tz) + 0.012 * math.sin(tz * math.pi)
        th_min = lerp(-2.72, -2.76, fv)
        th_max = lerp(-2.14, -2.06, fv)
        rf, rb = [], []
        for iu in range(pk_u):
            fu = iu / float(pk_u - 1)
            th = lerp(th_min, th_max, fu)
            st, ct = math.sin(th), math.cos(th)
            sq_x = math.copysign(abs(st) ** 0.86, st)
            sq_y = math.copysign(abs(ct) ** 0.86, ct)
            glute = math.exp(-(((abs(st) - 0.52) / 0.34) ** 2)) * math.sin(tz * math.pi)
            bx = rx_p * sq_x
            by = -ry_bp * sq_y + 0.005 + 0.009 * glute * (-ct)
            nrm = Vector((bx, by, 0.0)).normalized()
            rf.append(bm_pel.verts.new(Vector((bx, by, pz)) + nrm * (0.0075 + 0.002 * math.sin(fu * math.pi))))
            rb.append(bm_pel.verts.new(Vector((bx, by, pz)) + nrm * 0.001))
        pk_f.append(rf)
        pk_b.append(rb)
    for iv in range(pk_v - 1):
        for iu in range(pk_u - 1):
            f = bm_pel.faces.new((pk_f[iv][iu], pk_f[iv][iu + 1], pk_f[iv + 1][iu + 1], pk_f[iv + 1][iu]))
            for lp in f.loops:
                lp[uv_pel].uv = (0.3 + 0.15 * iu / pk_u, 0.78 + 0.12 * iv / pk_v)
    for iu in range(pk_u - 1):
        bm_pel.faces.new((pk_f[-1][iu], pk_f[-1][iu + 1], pk_b[-1][iu + 1], pk_b[-1][iu]))
        bm_pel.faces.new((pk_b[0][iu], pk_b[0][iu + 1], pk_f[0][iu + 1], pk_f[0][iu]))
    for iv in range(pk_v - 1):
        bm_pel.faces.new((pk_b[iv][0], pk_f[iv][0], pk_f[iv + 1][0], pk_b[iv + 1][0]))
        bm_pel.faces.new((pk_f[iv][-1], pk_b[iv][-1], pk_b[iv + 1][-1], pk_f[iv + 1][-1]))

    objs.append(create_mesh_object("PantsPelvis", bm_pel, mat_pants, "pants_pelvis", center_hint=Vector((0, 0, 0.85))))

    # Short front center waist drawstring (visible just below hoodie hem!)
    bm_wc = bmesh.new()
    uv_wc = bm_wc.loops.layers.uv.new("UVMap")
    for side in (-1.0, 1.0):
        wc_rings = []
        for k in range(6, -1, -1):  # bottom-to-top
            tk = k / 6.0
            wz = lerp(0.942, 0.852 if side < 0 else 0.865, tk)
            wx = side * (0.008 + 0.011 * tk)
            wy = -0.128 - 0.003 * math.sin(tk * math.pi)
            wc_rings.append([
                Vector((wx + 0.0038 * math.cos(a), wy + 0.0038 * math.sin(a), wz))
                for a in [j * 2.0 * math.pi / 6.0 for j in range(6)]
            ])
        add_lofted_tube(bm_wc, uv_wc, wc_rings, closed_u=True, cap_bottom=True, cap_top=True)
    objs.append(create_mesh_object("PantsWaistCord", bm_wc, mat_pants, "pants_pelvis"))

    # --- B. RELAXED SWEATPANT LEGS (BUILT BOTTOM-TO-TOP, SMOOTHLY TUCKED INTO PELVIS!) ---
    for side, tag in ((-1.0, "legL"), (1.0, "legR")):
        bm_l = bmesh.new()
        uv_l = bm_l.loops.layers.uv.new("UVMap")

        # Ordered BOTTOM-TO-TOP (ankle cuff Z=0.086 -> knee -> upper thigh cleanly inside pelvis!)
        # Notice top stations taper gently INWARD (`cx = +-0.105, rx = 0.095` -> outer edge `0.200 < pelvis 0.224`)
        # so there is ZERO boxy shelf poking out on the outer hips!
        leg_stations = [
            (0.086, side * 0.140, -0.012, 0.064, 0.078, 0.002),  # ankle cuff over sneaker
            (0.108, side * 0.140, -0.010, 0.075, 0.086, 0.004),  # gathered cuff top
            (0.136, side * 0.140, -0.007, 0.092, 0.100, 0.009),  # stacked ankle fold 2
            (0.172, side * 0.140, -0.005, 0.085, 0.093, 0.007),  # crease valley
            (0.212, side * 0.140, -0.002, 0.090, 0.099, 0.008),  # stacked ankle fold 1
            (0.265, side * 0.140,  0.000, 0.087, 0.096, 0.006),  # lower calf
            (0.330, side * 0.140,  0.000, 0.089, 0.097, 0.006),  # mid calf
            (0.395, side * 0.140, -0.002, 0.091, 0.099, 0.006),  # upper calf
            (0.455, side * 0.140, -0.003, 0.090, 0.097, 0.006),  # knee
            (0.525, side * 0.140, -0.001, 0.094, 0.101, 0.005),  # lower thigh
            (0.600, side * 0.138,  0.001, 0.098, 0.106, 0.005),  # mid thigh
            (0.675, side * 0.132,  0.003, 0.101, 0.110, 0.004),  # upper thigh (outer ~0.233 -> clamped softly)
            (0.745, side * 0.118,  0.004, 0.100, 0.112, 0.002),  # merges smoothly into pelvis!
            (0.810, side * 0.100,  0.005, 0.092, 0.108, 0.000),  # strictly inside pelvis (outer 0.192 < 0.222!)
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
                    rx_eff = min(rx, 0.096)
                wave = math.sin(idx * 1.8 + ang * 2.0 * side) * 0.55 + math.cos(idx * 2.5 - ang * 3.0) * 0.45
                px = cx + (rx_eff + famp * wave) * ca
                py = cy + (ry + famp * wave) * sa
                # Ensure outer hip contour never juts outside smooth pelvis silhouette!
                if z > 0.68 and abs(px) > 0.220:
                    px = math.copysign(0.220, px)
                ring.append(Vector((px, py, z)))
            l_rings.append(ring)

        v_rings = add_lofted_tube(bm_l, uv_l, l_rings, closed_u=True, cap_bottom=False, cap_top=True,
                                  u_range=(0.0, 1.0), v_range=(0.0, 0.72))

        cuff_in = [bm_l.verts.new(Vector((side * 0.140 + 0.048 * math.cos(s * 2 * math.pi / n_seg),
                                          -0.012 + 0.062 * math.sin(s * 2 * math.pi / n_seg),
                                          0.096))) for s in range(n_seg)]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            f = bm_l.faces.new((v_rings[0][sn], v_rings[0][s], cuff_in[s], cuff_in[sn]))
            for lp in f.loops:
                lp[uv_l].uv = (0.5, 0.02)

        objs.append(create_mesh_object(f"Pants_{tag}", bm_l, mat_pants, tag, center_hint=Vector((side * 0.14, 0.0, 0.45))))

    return objs


# ---------------------------------------------------------------------------
# 10. LIGHT GREY-BEIGE LOW-TOP CASUAL SNEAKERS (FLAT ON Z = 0.000)
# ---------------------------------------------------------------------------
def sneaker_outline_xy(ang, side, scale_x=1.0, scale_y=1.0):
    ca, sa = math.cos(ang), math.sin(ang)
    if ca >= 0.0:
        y_loc = -0.055 - 0.177 * (ca ** 0.88) * scale_y
        w = (0.054 * (1.0 - 0.18 * (ca ** 2.2)) + 0.004 * math.sin(ca * math.pi)) * scale_x
        asym = -side * 0.0045 * (ca ** 1.6)
    else:
        h = -ca
        y_loc = -0.055 + 0.121 * (h ** 0.92) * scale_y
        w = lerp(0.052, 0.042, h ** 1.1) * scale_x
        asym = 0.0
    x_loc = w * sa + asym
    a_sp = side * math.radians(3.5)
    cs, ss = math.cos(a_sp), math.sin(a_sp)
    return side * 0.140 + (x_loc * cs - y_loc * ss), (x_loc * ss + y_loc * cs)


def build_sneakers(mat_upper, mat_panel, mat_sole, mat_laces):
    objs = []
    n_seg = 28
    for side, tag in ((-1.0, "shoeL"), (1.0, "shoeR")):
        shoe_c = Vector((side * 0.14, -0.08, 0.04))

        # Sole (Z = 0.000..0.027)
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.new("UVMap")
        s_rings = []
        for sz, sx, sy in [(0.000, 0.97, 0.985), (0.005, 1.00, 1.000), (0.008, 0.99, 0.995),
                           (0.012, 1.01, 1.005), (0.024, 1.00, 1.000), (0.027, 0.95, 0.975)]:
            s_rings.append([Vector((*sneaker_outline_xy((s / float(n_seg)) * 2 * math.pi - math.pi, side, sx, sy), sz))
                            for s in range(n_seg)])
        add_lofted_tube(bm_s, uv_s, s_rings, closed_u=True, cap_bottom=True, cap_top=True)
        objs.append(create_mesh_object(f"SneakerSole_{tag}", bm_s, mat_sole, tag, center_hint=shoe_c))

        # Upper body (Z = 0.024..0.104)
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
                    z_top = lerp(0.088, 0.056, ((ca - 0.25) / 0.75) ** 0.78)
                elif ca > -0.35:
                    z_top = lerp(0.102, 0.088, (ca + 0.35) / 0.60)
                else:
                    z_top = 0.104
                sc_x = lerp(0.985, 0.28, (fv ** 1.35) * ((ca - 0.15) / 0.85) ** 0.65) if ca > 0.15 else lerp(0.985, 0.76, fv ** 1.2)
                px, py = sneaker_outline_xy(ang, side, sc_x, lerp(0.985, 0.78 if ca > 0 else 0.90, fv ** 1.25))
                if ca > 0.0:
                    py = lerp(py, -0.058, (fv ** 1.8) * (ca ** 0.8) * 0.72)
                ring.append(Vector((px, py, lerp(0.023, z_top, fv ** 0.86))))
            u_rings.append(ring)
        add_lofted_tube(bm_u, uv_u, u_rings, closed_u=True, cap_bottom=False, cap_top=True)
        objs.append(create_mesh_object(f"SneakerUpper_{tag}", bm_u, mat_upper, tag, center_hint=shoe_c))

        # Subtle toe-cap & heel overlay panels (offset 2.5mm cleanly outside upper so zero Z-fighting!)
        bm_ov = bmesh.new()
        uv_ov = bm_ov.loops.layers.uv.new("UVMap")
        toe_r = []
        for iv in range(4):
            fv = iv / 3.0
            toe_r.append([Vector((*sneaker_outline_xy(lerp(-1.15, 1.15, k / 12.0), side, lerp(1.015, 0.94, fv), lerp(1.015, 0.96, fv)), lerp(0.024, 0.043, fv))) for k in range(13)])
        add_lofted_tube(bm_ov, uv_ov, toe_r, closed_u=False, u_range=(0, 1), v_range=(0, 0.4))
        heel_r = []
        for iv in range(4):
            fv = iv / 3.0
            heel_r.append([Vector((*sneaker_outline_xy(lerp(math.pi - 1.05, math.pi + 1.05, k / 10.0), side, lerp(1.015, 0.91, fv), lerp(1.015, 0.96, fv)), lerp(0.025, 0.072, fv))) for k in range(11)])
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
            y0, y1 = lerp(-0.148, -0.072, t0), lerp(-0.148, -0.072, t1)
            z0, z1 = lerp(0.063, 0.095, t0), lerp(0.063, 0.095, t1)
            w0 = lerp(0.026, 0.029, t0)
            for cross in (-1.0, 1.0):
                p0 = loc2w(-cross * w0, y0, z0 - 0.002)
                pm = loc2w(0.0, (y0 + y1) * 0.5, (z0 + z1) * 0.5 + (0.004 if cross > 0 else 0.002))
                p1 = loc2w(cross * w0, y1, z1 - 0.002)
                l_rings = []
                for sk in range(5):
                    u = sk / 4.0
                    pt = ((1 - u) ** 2) * p0 + 2 * (1 - u) * u * pm + (u ** 2) * p1
                    l_rings.append([
                        pt + Vector((0, -0.0032, -0.0016)), pt + Vector((0,  0.0032, -0.0016)),
                        pt + Vector((0,  0.0032,  0.0016)), pt + Vector((0, -0.0032,  0.0016)),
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
        if parent_name is not None:
            eb.parent = created[parent_name]
            eb.use_connect = use_connect
        created[name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def compute_vertex_weights(part_tag, co):
    x, y, z = co.x, co.y, co.z
    w = {}

    if part_tag in ("cap", "sunglasses"):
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
    elif part_tag == "hood":
        if z >= 1.725:
            w["head"] = 1.0
        elif z >= 1.635:
            t = smoothstep(1.635, 1.725, z)
            w["head"] = t
            w["neck"] = (1.0 - t) * 0.85
            w["chest"] = (1.0 - t) * 0.15
        elif z >= 1.555:
            t = smoothstep(1.555, 1.635, z)
            w["neck"] = t * 0.85
            w["chest"] = 1.0 - t * 0.85
        else:
            w["chest"] = 1.0
    elif part_tag == "undershirt":
        t = smoothstep(1.550, 1.595, z)
        w["neck"], w["chest"] = 0.60 * t, 1.0 - 0.60 * t
    elif part_tag == "drawstrings":
        t = smoothstep(1.320, 1.440, z)
        w["chest"], w["spine"] = t, 1.0 - t
    elif part_tag in ("torso", "pocket"):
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
        if part_tag == "torso" and abs(x) > 0.195 and z > 1.380:
            arm_w = 0.42 * smoothstep(0.195, 0.275, abs(x)) * smoothstep(1.380, 1.485, z)
        sc = 1.0 - arm_w
        if wh > 0: w["hips"] = wh * sc
        if ws > 0: w["spine"] = ws * sc
        if wc > 0: w["chest"] = wc * sc
        if arm_w > 0: w["upperArmL" if x < 0 else "upperArmR"] = arm_w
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
        elif z >= 0.965:
            wu, wl, wh = 0.0, 1.0, 0.0
        else:
            t = smoothstep(0.920, 0.965, z)
            wu, wl, wh = 0.0, t, 1.0 - t
        sc = 1.0 - chest_w
        if chest_w > 0: w["chest"] = chest_w
        if wu > 0: w[u_arm] = wu * sc
        if wl > 0: w[l_arm] = wl * sc
        if wh > 0: w[hand] = wh * sc
    elif part_tag in ("handL", "handR"):
        is_l = (part_tag == "handL")
        l_arm, hand = ("lowerArmL", "handL") if is_l else ("lowerArmR", "handR")
        if z > 0.922:
            t = smoothstep(0.922, 0.955, z)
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
        elif z >= 0.130:
            w[shin] = 1.0
        else:
            t = smoothstep(0.080, 0.130, z)
            w[shin], w[foot] = 0.55 + 0.45 * t, 0.45 * (1.0 - t)
    elif part_tag in ("shoeL", "shoeR"):
        is_l = (part_tag == "shoeL")
        shin, foot = ("shinL", "footL") if is_l else ("shinR", "footR")
        if z <= 0.078:
            w[foot] = 1.0
        else:
            t = smoothstep(0.078, 0.106, z)
            w[shin], w[foot] = 0.45 * t, 1.0 - 0.45 * t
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
    char_obj.name = "PersonajeCapuchaLentes"
    char_obj.data.name = "PersonajeCapuchaLentesMesh"
    char_obj.location = (0.0, 0.0, 0.0)
    char_obj.rotation_mode = "XYZ"
    char_obj.rotation_euler = (0.0, 0.0, 0.0)
    char_obj.scale = (1.0, 1.0, 1.0)
    char_obj.parent = arm_obj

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
        f"  Materials: {len(bpy.data.materials)}, Embedded Images: {len(bpy.data.images)}"
    )
    assert unweighted == 0 and over_4 == 0
    assert abs(z_min) < 0.005 and 1.93 <= z_max <= 2.02
    return arm, meshes


# ---------------------------------------------------------------------------
# FAST STUDIO RENDERING: TRUE 4-VIEW TURNAROUND + 2-POSE + HEAD CLOSEUP
# ---------------------------------------------------------------------------
def setup_fast_studio_scene(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 10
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

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.90, 0.91, 0.93, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.10

    bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0, 0, -0.001))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("FloorMat")
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.92, 0.93, 0.94, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.95
    floor.data.materials.append(fmat)

    # Fast crisp Sun lights (3x faster than large area lights on low-spec CPU!)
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

    add_sun("KeySun",  (52, 0, -32), 2.4, 14.0, (1.0, 0.98, 0.95))
    add_sun("FillSun", (60, 0,  42), 1.1, 25.0, (0.93, 0.96, 1.0))
    add_sun("RimSun",  (45, 0, 175), 1.2, 18.0, (1.0, 1.0, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj


def duplicate_character(arm, meshes, loc_x, rot_z_deg):
    new_arm = arm.copy()
    new_arm.data = arm.data
    new_arm.rotation_mode = "XYZ"   # CRITICAL: glTF import defaults to QUATERNION!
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

    # CRITICAL: Switch imported Armature from QUATERNION to XYZ so rotation_euler actually rotates!
    arm.rotation_mode = "XYZ"
    arm.location = (-1.65, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, 0.0)  # Front (-Y facing camera)

    # True 4-view turnaround: Front (0), Right Side (+90, facing right like Image 2!), Back (180), Front 3/4 (+35)
    dup_side_a, dup_side_m = duplicate_character(arm, meshes, -0.55,  90.0)
    dup_back_a, dup_back_m = duplicate_character(arm, meshes,  0.55, 180.0)
    dup_34_a,   dup_34_m   = duplicate_character(arm, meshes,  1.65,  35.0)

    cam_obj.data.type = "ORTHO"
    cam_obj.data.ortho_scale = 4.65
    cam_obj.location = Vector((0.0, -5.0, 0.99))
    cam_obj.rotation_euler = (Vector((0.0, 0.0, 0.99)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()

    scene.render.resolution_x = 1120
    scene.render.resolution_y = 560
    turnaround_path = os.path.join(render_dir, "turnaround_capucha_lentes.png")
    scene.render.filepath = turnaround_path
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {turnaround_path}")

    for obj in [dup_side_a, dup_back_a, dup_34_a] + dup_side_m + dup_back_m + dup_34_m:
        bpy.data.objects.remove(obj, do_unlink=True)

    # SHEET 2: Walk Stride + Arms Raised/Head Turn + Head Close-Up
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

    arm.location = (-1.20, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, math.radians(32.0))
    apply_pose(arm, {
        "hips": (3, 0, -6), "spine": (4, 0, 5), "chest": (3, 0, 8),
        "neck": (0, 0, -14), "head": (-4, 0, -20),
        "upperArmL": (28, 0, 12), "lowerArmL": (-36, 0, 0),
        "upperArmR": (-28, 0, -12), "lowerArmR": (-22, 0, 0),
        "thighL": (-28, 0, 0), "shinL": (22, 0, 0), "footL": (8, 0, 0),
        "thighR": (24, 0, 0), "shinR": (34, 0, 0), "footR": (-12, 0, 0),
    })

    p2_a, p2_m = duplicate_character(arm, meshes, 0.00, -24.0)
    apply_pose(p2_a, {
        "spine": (-4, 0, -6), "chest": (-3, 0, -8),
        "neck": (4, 0, 16), "head": (4, 6, 26),
        "upperArmL": (-55, 0, 44), "lowerArmL": (-52, 0, 0), "handL": (0, 0, -12),
        "upperArmR": (-42, 0, -54), "lowerArmR": (-62, 0, 0),
        "thighL": (-14, 0, 6), "shinL": (22, 0, 0),
        "thighR": (10, 0, -6), "shinR": (14, 0, 0),
    })

    p3_a, p3_m = duplicate_character(arm, meshes, 1.25, 22.0)
    apply_pose(p3_a, {"neck": (0, 0, -6), "head": (2, 0, -8)})
    p3_a.scale = (2.15, 2.15, 2.15)
    p3_a.location = (1.25, 0.0, -2.62)

    cam_obj.data.ortho_scale = 4.15
    pose_path = os.path.join(render_dir, "pose_test_capucha_lentes.png")
    scene.render.filepath = pose_path
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {pose_path}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-dir", type=str, default=None)
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    print("[1/5] Generating clean matte PBR textures (<= 1024x1024)...")
    tex_paths = generate_textures()
    print("[2/5] Building PBR materials & packing textures...")
    mats = build_materials(tex_paths)
    print("[3/5] Modeling character geometry from scratch...")
    parts = []
    parts.append(build_head_and_neck(mats["skin"]))
    parts.extend(build_baseball_cap(mats["cap"]))
    parts.extend(build_sunglasses(mats["glass_frame"], mats["glass_lens"]))
    parts.extend(build_hood(mats["hoodie"], mats["hoodie_dark"]))
    parts.extend(build_undershirt_and_drawstrings(mats["undershirt"], mats["hoodie_cord"]))
    parts.extend(build_hoodie_torso_and_pocket(mats["hoodie"], mats["hoodie_dark"]))
    parts.extend(build_sleeves(mats["hoodie"]))
    parts.extend(build_hands(mats["skin"]))
    parts.extend(build_sweatpants(mats["pants"]))
    parts.extend(build_sneakers(mats["sneaker_upper"], mats["sneaker_panel"], mats["sneaker_sole"], mats["sneaker_laces"]))
    print("[4/5] Building exact 17-bone Armature & analytical skinning...")
    arm_obj = build_armature()
    char_obj = join_and_skin_character(parts, arm_obj)
    print("[5/5] Saving .blend and exporting .glb...")
    export_and_save(char_obj, arm_obj)

    if args.render_dir:
        print("[RENDER] Verifying re-imported GLB & rendering turnaround + pose sheets...")
        render_inspection_sheets(args.render_dir)
    else:
        verify_reimported_glb()
    print("[DONE] All build and verification steps succeeded!")


if __name__ == "__main__":
    main()
