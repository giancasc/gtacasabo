"""
Procedural 3D Asset Builder: Vintage Brown Leather Duffel Bag (Bolso de Cuero Marron)
Built 100% from scratch in Blender 5.3 matching Reference Image 3 (VISTA FRONTAL & VISTA LATERAL).

Outputs:
  - c:/Users/pc/Downloads/gtacasabo-main/assets/bolso_cuero/bolso_cuero.blend (packed PBR textures)
  - c:/Users/pc/Downloads/gtacasabo-main/assets/models/bolso_cuero.glb (game-ready glTF 2.0)
  - Verification & studio EEVEE renders in artifact directory (turnaround + close-up detail)
"""

import os
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------------
# PATHS
# ---------------------------------------------------------------------------
ROOT_DIR = r"c:\Users\pc\Downloads\gtacasabo-main"
ASSET_DIR = os.path.join(ROOT_DIR, "assets", "bolso_cuero")
TEX_DIR = os.path.join(ASSET_DIR, "textures")
BLEND_PATH = os.path.join(ASSET_DIR, "bolso_cuero.blend")
GLB_PATH = os.path.join(ROOT_DIR, "assets", "models", "bolso_cuero.glb")
ARTIFACT_DIR = r"C:\Users\pc\.gemini\antigravity\brain\e5d15bd1-9656-433a-9e3e-47312967bcb2"
TURNAROUND_PATH = os.path.join(ARTIFACT_DIR, "turnaround_bolso_cuero.png")
DETAIL_PATH = os.path.join(ARTIFACT_DIR, "detail_bolso_cuero.png")

os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
os.makedirs(ARTIFACT_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# DIMENSIONS (Real-world meters, Blender Z-up, Front facing -Y)
# ---------------------------------------------------------------------------
BODY_HALF_X = 0.256      # Main barrel seam-to-seam half-length (end panels pillow out to ~0.270 -> 0.54 m total)
BODY_END_PILLOW = 0.014  # Convex end-panel bulge
BODY_HALF_Y = 0.130      # Max half-depth at lower cheeks (~0.26 m total)
BODY_HEIGHT = 0.280      # Top crown height (~0.28 m)
STRAP_X = 0.104          # Front/back vertical strap X positions (+/- 0.104 m)
STRAP_W = 0.032          # Vertical strap width (3.2 cm)

# ---------------------------------------------------------------------------
# PROCEDURAL PBR TEXTURE SYNTHESIS (NUMPY -> PACKED PNG, <= 1024x1024)
# ---------------------------------------------------------------------------
def _tileable_value_noise(size, grid, seed):
    rng = np.random.default_rng(seed)
    base = rng.random((grid, grid), dtype=np.float32)
    y = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    yi = np.floor(y).astype(np.int32)
    xi = np.floor(x).astype(np.int32)
    yf = y - yi
    xf = x - xi
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    yi1 = (yi + 1) % grid
    xi1 = (xi + 1) % grid
    c00 = base[np.ix_(yi, xi)]
    c10 = base[np.ix_(yi, xi1)]
    c01 = base[np.ix_(yi1, xi)]
    c11 = base[np.ix_(yi1, xi1)]
    nx0 = c00 * (1.0 - u[None, :]) + c10 * u[None, :]
    nx1 = c01 * (1.0 - u[None, :]) + c11 * u[None, :]
    return nx0 * (1.0 - v[:, None]) + nx1 * v[:, None]


def _fbm(size, octaves, seed_base):
    acc = np.zeros((size, size), dtype=np.float32)
    amp_sum = 0.0
    for idx, (grid, amp) in enumerate(octaves):
        acc += amp * _tileable_value_noise(size, grid, seed_base + idx * 37)
        amp_sum += amp
    return acc / max(amp_sum, 1e-6)


def _pebble_grain(size, freq, seed):
    """Fine organic leather pebble pores."""
    n1 = _tileable_value_noise(size, freq, seed)
    n2 = _tileable_value_noise(size, int(freq * 1.5), seed + 19)
    n3 = _tileable_value_noise(size, freq * 2, seed + 73)
    r1 = 1.0 - np.abs(n1 * 2.0 - 1.0)
    r2 = 1.0 - np.abs(n2 * 2.0 - 1.0)
    pebble = (r1 ** 0.7) * 0.6 + (r2 ** 0.8) * 0.3 + n3 * 0.1
    return np.clip(pebble, 0.0, 1.0)


def _height_to_normal(height, strength=2.2):
    """Convert tileable heightfield [0..1] to OpenGL tangent-space Normal map RGB [0..1]."""
    dx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    dy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len
    rgb = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(rgb, 0.0, 1.0)


def _save_and_pack_image(name, rgb_or_gray, filepath, is_data=False):
    h, w = rgb_or_gray.shape[:2]
    if rgb_or_gray.ndim == 2:
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, 0] = rgb_or_gray
        rgba[:, :, 1] = rgb_or_gray
        rgba[:, :, 2] = rgb_or_gray
    else:
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = rgb_or_gray

    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    img = bpy.data.images.new(name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color' if is_data else 'sRGB'
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = filepath
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


def generate_textures():
    """Generate and pack all procedural PBR textures (<= 1024x1024)."""
    imgs = {}

    # ------------------------------------------------------------------
    # 1. COGNAC DISTRESSED VINTAGE LEATHER (Main Body & Pockets, 1024x1024)
    #    V in [0.14, 1.00]: distressed mottled warm cognac leather
    #    V in [0.00, 0.11]: cognac leather hem strip with fine horizontal topstitching
    # ------------------------------------------------------------------
    sz = 1024
    mottle_lg = _fbm(sz, [(4, 1.0), (8, 0.75), (16, 0.45), (32, 0.25)], seed_base=101)
    mottle_md = _fbm(sz, [(12, 1.0), (24, 0.6), (48, 0.35)], seed_base=211)
    crease_n  = _fbm(sz, [(6, 1.0), (14, 0.65), (28, 0.35)], seed_base=307)
    creases = np.power(1.0 - np.abs(crease_n * 2.0 - 1.0), 3.2)
    pebble = _pebble_grain(sz, 96, seed=409)

    t_patina = np.clip((mottle_lg - 0.25) / 0.55, 0.0, 1.0)
    t_wear   = np.clip((mottle_md - 0.45) / 0.40, 0.0, 1.0)

    c_dark = np.array([0.40, 0.22, 0.11], dtype=np.float32)
    c_mid  = np.array([0.64, 0.41, 0.23], dtype=np.float32)
    c_hi   = np.array([0.78, 0.55, 0.34], dtype=np.float32)

    albedo = c_dark[None, None, :] * (1.0 - t_patina[:, :, None]) + c_mid[None, None, :] * t_patina[:, :, None]
    albedo = albedo * (1.0 - 0.34 * t_wear[:, :, None]) + c_hi[None, None, :] * (0.34 * t_wear[:, :, None])
    albedo *= (1.0 - 0.14 * creases[:, :, None])
    albedo *= (0.93 + 0.11 * pebble[:, :, None])

    height = 0.50 * mottle_md + 0.32 * pebble - 0.28 * creases
    rough = np.clip(0.58 - 0.14 * t_wear + 0.12 * (1.0 - t_patina) + 0.10 * creases - 0.06 * pebble, 0.36, 0.78)

    # Fine horizontal pocket topstitching in V < 0.11
    v_grid = np.linspace(0.0, 1.0, sz, endpoint=False, dtype=np.float32)[:, None]
    u_grid = np.linspace(0.0, 1.0, sz, endpoint=False, dtype=np.float32)[None, :]
    hem_mask = (v_grid < 0.11)
    edge_dark = np.exp(-((v_grid - 0.015) / 0.012) ** 2) * 0.24 + np.exp(-((v_grid - 0.095) / 0.012) ** 2) * 0.18
    albedo = np.where(hem_mask[:, :, None], albedo * (1.0 - edge_dark[:, :, None]), albedo)

    stitch_v = np.exp(-((v_grid - 0.055) / 0.0024) ** 2)
    dash = ((np.sin(u_grid * 2.0 * math.pi * 92.0)) > 0.0).astype(np.float32)
    hole = ((np.sin(u_grid * 2.0 * math.pi * 92.0)) <= 0.0).astype(np.float32)
    stitch_mask = stitch_v * dash * (v_grid < 0.11)
    hole_mask   = stitch_v * hole * (v_grid < 0.11)
    thread_col = np.array([0.78, 0.61, 0.40], dtype=np.float32)
    albedo = albedo * (1.0 - stitch_mask[:, :, None] * 0.75) + thread_col[None, None, :] * (stitch_mask[:, :, None] * 0.75)
    albedo *= (1.0 - hole_mask[:, :, None] * 0.35)
    height = height + stitch_mask * 0.30 - hole_mask * 0.22

    albedo = np.clip(albedo, 0.0, 1.0)
    normal = _height_to_normal(height, strength=2.8)

    imgs["cognac_albedo"] = _save_and_pack_image("Tex_Cognac_Albedo", albedo, os.path.join(TEX_DIR, "leather_cognac_albedo.png"), False)
    imgs["cognac_rough"]  = _save_and_pack_image("Tex_Cognac_Rough",  rough,  os.path.join(TEX_DIR, "leather_cognac_rough.png"),  True)
    imgs["cognac_normal"] = _save_and_pack_image("Tex_Cognac_Normal", normal, os.path.join(TEX_DIR, "leather_cognac_normal.png"), True)

    # ------------------------------------------------------------------
    # 2. CHESTNUT SADDLE LEATHER (Straps, Handles, Corner Patches, Pad, 1024x1024)
    #    U in [0.00..1.00]: burnished dark edges at U=0/1 + fine saddle topstitching at U=0.11 & U=0.89
    #    Non-stitched parts (rolled handles, piping) map U into [0.26..0.74]
    # ------------------------------------------------------------------
    sz2 = 1024
    cm_lg  = _fbm(sz2, [(6, 1.0), (14, 0.65), (28, 0.35)], seed_base=503)
    cm_peb = _pebble_grain(sz2, 112, seed=613)
    ch_dark = np.array([0.27, 0.13, 0.065], dtype=np.float32)
    ch_mid  = np.array([0.45, 0.24, 0.13],  dtype=np.float32)
    ch_hi   = np.array([0.55, 0.32, 0.18],  dtype=np.float32)

    ct = np.clip((cm_lg - 0.28) / 0.50, 0.0, 1.0)
    ch_alb = ch_dark[None, None, :] * (1.0 - ct[:, :, None]) + ch_mid[None, None, :] * ct[:, :, None]
    ch_alb = ch_alb * 0.86 + ch_hi[None, None, :] * (0.14 * cm_peb[:, :, None])

    u2 = np.linspace(0.0, 1.0, sz2, endpoint=False, dtype=np.float32)[None, :]
    v2 = np.linspace(0.0, 1.0, sz2, endpoint=False, dtype=np.float32)[:, None]

    # Burnished darker outer edges along U=0 and U=1
    burnish = np.exp(-((u2 - 0.0) / 0.055) ** 2) + np.exp(-((u2 - 1.0) / 0.055) ** 2)
    ch_alb *= (1.0 - 0.42 * np.clip(burnish[:, :, None], 0.0, 1.0))

    # Crisp, fine vintage saddle-stitching along U = 0.115 and U = 0.885
    groove = np.exp(-((u2 - 0.115) / 0.008) ** 2) + np.exp(-((u2 - 0.885) / 0.008) ** 2)
    st_u   = np.exp(-((u2 - 0.115) / 0.0042) ** 2) + np.exp(-((u2 - 0.885) / 0.0042) ** 2)
    st_dash = (np.sin(v2 * 2.0 * math.pi * 68.0) > 0.0).astype(np.float32)
    st_hole = (np.sin(v2 * 2.0 * math.pi * 68.0) <= 0.0).astype(np.float32)
    st_mask  = np.clip(st_u * st_dash, 0.0, 1.0)
    st_hmask = np.clip(st_u * st_hole, 0.0, 1.0)

    thread_ch = np.array([0.74, 0.55, 0.34], dtype=np.float32)
    ch_alb *= (1.0 - 0.22 * groove[:, :, None])
    ch_alb = ch_alb * (1.0 - 0.78 * st_mask[:, :, None]) + thread_ch[None, None, :] * (0.78 * st_mask[:, :, None])
    ch_alb *= (1.0 - 0.40 * st_hmask[:, :, None])
    ch_alb = np.clip(ch_alb, 0.0, 1.0)

    ch_h = 0.45 * cm_lg + 0.35 * cm_peb - 0.24 * groove + 0.35 * st_mask - 0.25 * st_hmask
    ch_rough = np.clip(0.50 - 0.08 * ct + 0.08 * (1.0 - cm_peb) + 0.18 * st_mask, 0.34, 0.72)
    ch_norm = _height_to_normal(ch_h, strength=3.0)

    imgs["chestnut_albedo"] = _save_and_pack_image("Tex_Chestnut_Albedo", ch_alb,   os.path.join(TEX_DIR, "leather_chestnut_albedo.png"), False)
    imgs["chestnut_rough"]  = _save_and_pack_image("Tex_Chestnut_Rough",  ch_rough, os.path.join(TEX_DIR, "leather_chestnut_rough.png"),  True)
    imgs["chestnut_normal"] = _save_and_pack_image("Tex_Chestnut_Normal", ch_norm,  os.path.join(TEX_DIR, "leather_chestnut_normal.png"), True)

    # ------------------------------------------------------------------
    # 3. AGED GUNMETAL / ANTIQUE BRONZE METAL (512x512)
    # ------------------------------------------------------------------
    szm = 512
    brush = _tileable_value_noise(szm, 128, seed=701)
    brush_streak = np.mean(np.stack([np.roll(brush, k, axis=1) for k in range(-4, 5)], axis=0), axis=0)
    patina_m = _fbm(szm, [(8, 1.0), (16, 0.6), (32, 0.3)], seed_base=733)

    m_dark = np.array([0.34, 0.30, 0.25], dtype=np.float32)
    m_hi   = np.array([0.60, 0.54, 0.46], dtype=np.float32)
    mt = np.clip(0.55 * patina_m + 0.45 * brush_streak, 0.0, 1.0)
    m_alb = m_dark[None, None, :] * (1.0 - mt[:, :, None]) + m_hi[None, None, :] * mt[:, :, None]
    m_rough = np.clip(0.33 + 0.14 * (1.0 - patina_m) + 0.06 * (brush_streak - 0.5), 0.22, 0.52)
    m_norm = _height_to_normal(0.6 * brush_streak + 0.4 * patina_m, strength=1.2)

    imgs["metal_albedo"] = _save_and_pack_image("Tex_Metal_Albedo", m_alb,   os.path.join(TEX_DIR, "metal_hardware_albedo.png"), False)
    imgs["metal_rough"]  = _save_and_pack_image("Tex_Metal_Rough",  m_rough, os.path.join(TEX_DIR, "metal_hardware_rough.png"),  True)
    imgs["metal_normal"] = _save_and_pack_image("Tex_Metal_Normal", m_norm,  os.path.join(TEX_DIR, "metal_hardware_normal.png"), True)

    # ------------------------------------------------------------------
    # 4. DARK WOVEN ZIPPER TAPE (128x128)
    # ------------------------------------------------------------------
    szt = 128
    ut = np.linspace(0, 1, szt, endpoint=False, dtype=np.float32)[None, :]
    vt = np.linspace(0, 1, szt, endpoint=False, dtype=np.float32)[:, None]
    twill = 0.5 + 0.5 * np.sin((ut * 32.0 + vt * 32.0) * 2.0 * math.pi)
    t_alb = np.zeros((szt, szt, 3), dtype=np.float32)
    t_alb[:, :, 0] = 0.15 + 0.05 * twill
    t_alb[:, :, 1] = 0.08 + 0.03 * twill
    t_alb[:, :, 2] = 0.045 + 0.02 * twill
    t_norm = _height_to_normal(twill, strength=1.4)

    imgs["tape_albedo"] = _save_and_pack_image("Tex_Tape_Albedo", t_alb,  os.path.join(TEX_DIR, "zipper_tape_albedo.png"), False)
    imgs["tape_normal"] = _save_and_pack_image("Tex_Tape_Normal", t_norm, os.path.join(TEX_DIR, "zipper_tape_normal.png"), True)

    return imgs


def build_materials(imgs):
    """Create clean glTF-compatible Principled BSDF materials using packed PNG textures."""
    mats = {}

    def make_pbr_mat(name, alb_img, rough_img=None, norm_img=None, metallic=0.0,
                     rough_val=0.6, norm_strength=0.65, spec_level=0.45):
        if name in bpy.data.materials:
            bpy.data.materials.remove(bpy.data.materials[name])
        mat = bpy.data.materials.new(name=name)
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        out.location = (400, 0)
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (100, 0)
        bsdf.inputs["Metallic"].default_value = metallic
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = spec_level
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_alb = nt.nodes.new("ShaderNodeTexImage")
        tex_alb.location = (-320, 220)
        tex_alb.image = alb_img
        nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

        if rough_img is not None:
            tex_r = nt.nodes.new("ShaderNodeTexImage")
            tex_r.location = (-320, -40)
            tex_r.image = rough_img
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = rough_val

        if norm_img is not None:
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.location = (-440, -300)
            tex_n.image = norm_img
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.location = (-160, -300)
            nmap.inputs["Strength"].default_value = norm_strength
            nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

        return mat

    mats["cognac"] = make_pbr_mat(
        "Mat_Leather_Cognac",
        imgs["cognac_albedo"], imgs["cognac_rough"], imgs["cognac_normal"],
        metallic=0.0, norm_strength=0.60, spec_level=0.40
    )
    mats["chestnut"] = make_pbr_mat(
        "Mat_Leather_Chestnut",
        imgs["chestnut_albedo"], imgs["chestnut_rough"], imgs["chestnut_normal"],
        metallic=0.0, norm_strength=0.70, spec_level=0.45
    )
    mats["metal"] = make_pbr_mat(
        "Mat_Metal_Hardware",
        imgs["metal_albedo"], imgs["metal_rough"], imgs["metal_normal"],
        metallic=0.86, norm_strength=0.35, spec_level=0.55
    )
    mats["tape"] = make_pbr_mat(
        "Mat_Zipper_Tape",
        imgs["tape_albedo"], None, imgs["tape_normal"],
        metallic=0.0, rough_val=0.86, norm_strength=0.50, spec_level=0.20
    )
    return mats


# ---------------------------------------------------------------------------
# PARAMETRIC DUFFEL BAG BODY SURFACE MATH
# ---------------------------------------------------------------------------
def _base_profile_yz(s):
    """
    Smooth horseshoe/barrel duffel cross-section matching VISTA LATERAL.
    Parameter s in [0, 1] goes counter-clockwise from bottom center (0, 0):
      s = 0.00 -> (Y =  0.000, Z = 0.000)  bottom center
      s = 0.25 -> (Y = +0.130, Z = 0.095)  back widest cheek
      s = 0.50 -> (Y =  0.000, Z = 0.280)  top center crown
      s = 0.75 -> (Y = -0.130, Z = 0.095)  front widest cheek
    """
    s = s % 1.0
    if s <= 0.5:
        sign_y = 1.0
        h = s * 2.0
    else:
        sign_y = -1.0
        h = (1.0 - s) * 2.0

    if h <= 0.16:
        t = h / 0.16
        y = 0.094 * t
        z = 0.0
    elif h <= 0.34:
        t = (h - 0.16) / 0.18
        ang = t * (math.pi * 0.5)
        y = 0.094 + 0.036 * math.sin(ang)
        z = 0.072 * (1.0 - math.cos(ang))
    else:
        t = (h - 0.34) / 0.66
        ang = t * (math.pi * 0.5)
        ca = math.cos(ang)
        sa = math.sin(ang)
        cheek = 0.008 * math.sin(ang * 2.0) * (1.0 - t)
        y = 0.130 * (ca ** 0.94) + cheek
        z = 0.072 + (BODY_HEIGHT - 0.072) * (sa ** 0.92)

    return sign_y * y, z


def body_surface_point(x, s, include_zipper_groove=True, include_slouch=True):
    """Evaluate 3D point (X, Y, Z) on the main duffel barrel."""
    y0, z0 = _base_profile_yz(s)
    xn = x / BODY_HALF_X
    ax = abs(xn)
    y = y0
    z = z0

    if include_slouch:
        z_norm = z0 / BODY_HEIGHT
        crown_dip = -0.0055 * math.cos(xn * math.pi * 0.5) ** 2 * (1.0 - 0.6 * math.exp(-((ax - 0.42) / 0.18) ** 2))
        end_drop = -0.011 * (ax ** 3.2)
        z += (crown_dip + end_drop) * (z_norm ** 1.6)

        lower_full = 0.005 * math.sin(z_norm * math.pi) * (1.0 - 0.35 * ax * ax)
        end_taper_y = 1.0 - 0.045 * (ax ** 3.0) * (0.25 + 0.75 * z_norm)
        y = y * end_taper_y + math.copysign(lower_full, y0) if abs(y0) > 1e-5 else 0.0

        # Subtle organic leather creases on front/back faces
        if 0.10 < z_norm < 0.88 and abs(y0) > 0.06:
            side_sign = 1.0 if y0 > 0 else -1.0
            crease1 = 0.0022 * math.sin(xn * 5.2 + z_norm * 4.5 + side_sign * 0.6)
            crease2 = 0.0016 * math.sin(xn * 9.5 - z_norm * 7.0) * math.sin(z_norm * math.pi)
            strap_dist = min(abs(abs(x) - STRAP_X), 0.04) / 0.04
            y += side_sign * (crease1 + crease2) * (0.35 + 0.65 * strap_dist) * (1.0 - 0.5 * ax * ax)

    if include_zipper_groove:
        ds = abs((s % 1.0) - 0.5)
        if ds < 0.032:
            g = 0.5 * (1.0 + math.cos(math.pi * ds / 0.032))
            z -= 0.0055 * g

    z = 0.0 if z0 <= 1e-6 else max(z, 0.0)
    return Vector((x, y, z))


def body_surface_normal(x, s, include_zipper_groove=False):
    eps_x = 0.002
    eps_s = 0.002
    p_xm = body_surface_point(max(-BODY_HALF_X, x - eps_x), s, include_zipper_groove)
    p_xp = body_surface_point(min(BODY_HALF_X, x + eps_x), s, include_zipper_groove)
    p_sm = body_surface_point(x, (s - eps_s) % 1.0, include_zipper_groove)
    p_sp = body_surface_point(x, (s + eps_s) % 1.0, include_zipper_groove)
    n = (p_sp - p_sm).cross(p_xp - p_xm)
    return n.normalized() if n.length > 1e-9 else Vector((0, 0, 1))


def end_panel_point(side_sign, s, r):
    x_seam = side_sign * BODY_HALF_X
    p_rim = body_surface_point(x_seam, s, include_zipper_groove=False, include_slouch=True)
    center = Vector((x_seam, 0.0, 0.128))
    p = center.lerp(p_rim, r)
    z_norm = max(0.0, min(1.0, p.z / BODY_HEIGHT))
    pillow = BODY_END_PILLOW * (1.0 - r * r) * (0.45 + 0.55 * math.sin(z_norm * math.pi))
    p.x += side_sign * pillow
    p.z = 0.0 if (p_rim.z <= 1e-5 and r > 0.92) else max(p.z, 0.0)
    return p


# ---------------------------------------------------------------------------
# BMESH GEOMETRY HELPERS (LEAN GAME-READY TOPOLOGY)
# ---------------------------------------------------------------------------
def _set_face_uv(face, uv_layer, uvs):
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv


def add_quad_grid(bm, uv_layer, pts_grid, uvs_grid, mat_idx, close_u=False, smooth=True):
    ni = len(pts_grid)
    nj = len(pts_grid[0])
    verts = [[bm.verts.new(pts_grid[i][j]) for j in range(nj)] for i in range(ni)]
    faces = []
    i_end = ni if close_u else ni - 1
    for i in range(i_end):
        i_next = (i + 1) % ni
        for j in range(nj - 1):
            try:
                f = bm.faces.new((verts[i][j], verts[i_next][j], verts[i_next][j + 1], verts[i][j + 1]))
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = smooth
            u00 = uvs_grid[i][j]
            u10 = uvs_grid[i + 1][j] if (i + 1 < len(uvs_grid)) else uvs_grid[0][j]
            u11 = uvs_grid[i + 1][j + 1] if (i + 1 < len(uvs_grid)) else uvs_grid[0][j + 1]
            u01 = uvs_grid[i][j + 1]
            _set_face_uv(f, uv_layer, (u00, u10, u11, u01))
            faces.append(f)
    return verts, faces


def add_tube(bm, uv_layer, points, radii, mat_idx, n_sides=8, closed_loop=False,
             u_range=(0.26, 0.74), v_scale=8.0, cap_ends=False, smooth=True):
    n_pts = len(points)
    if isinstance(radii, (int, float)):
        radii = [float(radii)] * n_pts

    tangents = []
    for i in range(n_pts):
        if closed_loop:
            t = points[(i + 1) % n_pts] - points[(i - 1) % n_pts]
        elif i == 0:
            t = points[1] - points[0]
        elif i == n_pts - 1:
            t = points[-1] - points[-2]
        else:
            t = points[i + 1] - points[i - 1]
        tangents.append(t.normalized() if t.length > 1e-8 else Vector((0, 0, 1)))

    t0 = tangents[0]
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    n0 = t0.cross(ref).normalized()
    b0 = t0.cross(n0).normalized()
    normals = [n0]
    binormals = [b0]

    for i in range(1, n_pts):
        ti_prev, ti = tangents[i - 1], tangents[i]
        axis = ti_prev.cross(ti)
        if axis.length > 1e-6:
            angle = math.acos(max(-1.0, min(1.0, ti_prev.dot(ti))))
            ni = (Matrix.Rotation(angle, 3, axis.normalized()) @ normals[-1]).normalized()
        else:
            ni = normals[-1].copy()
        ni = (ni - ti * ni.dot(ti)).normalized()
        normals.append(ni)
        binormals.append(ti.cross(ni).normalized())

    arc = [0.0]
    for i in range(1, n_pts):
        arc.append(arc[-1] + (points[i] - points[i - 1]).length)

    rings = []
    for i in range(n_pts):
        r = radii[i]
        ring = []
        for k in range(n_sides):
            ang = (2.0 * math.pi * k) / n_sides
            pos = points[i] + normals[i] * (r * math.cos(ang)) + binormals[i] * (r * math.sin(ang))
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    u0, u1 = u_range
    seg_count = n_pts if closed_loop else n_pts - 1
    faces = []
    for i in range(seg_count):
        i_next = (i + 1) % n_pts
        v_a = arc[i] * v_scale
        v_b = (arc[i] + (points[i_next] - points[i]).length) * v_scale
        for k in range(n_sides):
            kn = (k + 1) % n_sides
            ua = u0 + (u1 - u0) * (k / n_sides)
            ub = u0 + (u1 - u0) * ((k + 1) / n_sides)
            try:
                f = bm.faces.new((rings[i][k], rings[i][kn], rings[i_next][kn], rings[i_next][k]))
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = smooth
            _set_face_uv(f, uv_layer, ((ua, v_a), (ub, v_a), (ub, v_b), (ua, v_b)))
            faces.append(f)

    if cap_ends and not closed_loop:
        for end_ring, rev in ((rings[0], True), (rings[-1], False)):
            vc = list(reversed(end_ring)) if rev else list(end_ring)
            try:
                fc = bm.faces.new(vc)
                fc.material_index = mat_idx
                fc.smooth = False
                for lp in fc.loops:
                    lp[uv_layer].uv = (0.5, 0.5)
                faces.append(fc)
            except ValueError:
                pass
    return rings, faces


def add_ribbon(bm, uv_layer, center_pts, width_dirs, thick_dirs, widths, thicks,
               mat_idx, v_scale=4.2, cap_ends=True, smooth_bevel=True):
    """
    Lean 6-vertex beveled leather strap ribbon with real thickness and stitched UVs (U in [0..1]).
    """
    n_pts = len(center_pts)
    if isinstance(widths, (int, float)):
        widths = [float(widths)] * n_pts
    if isinstance(thicks, (int, float)):
        thicks = [float(thicks)] * n_pts

    if smooth_bevel:
        # 6-point chamfered leather cross-section (lean & crisp rounded edges!)
        prof = [
            (-0.44,  0.50, 0.05),
            ( 0.44,  0.50, 0.95),
            ( 0.50,  0.00, 0.99),
            ( 0.44, -0.50, 0.94),
            (-0.44, -0.50, 0.06),
            (-0.50,  0.00, 0.01),
        ]
    else:
        prof = [
            (-0.50,  0.50, 0.02),
            ( 0.50,  0.50, 0.98),
            ( 0.50, -0.50, 0.98),
            (-0.50, -0.50, 0.02),
        ]

    arc = [0.0]
    for i in range(1, n_pts):
        arc.append(arc[-1] + (center_pts[i] - center_pts[i - 1]).length)

    rings = []
    for i in range(n_pts):
        w, th = widths[i], thicks[i]
        wd = width_dirs[i].normalized()
        td = thick_dirs[i].normalized()
        ring = [bm.verts.new(center_pts[i] + wd * (wf * w) + td * (tf * th)) for wf, tf, _ in prof]
        rings.append(ring)

    np_c = len(prof)
    faces = []
    for i in range(n_pts - 1):
        va, vb = arc[i] * v_scale, arc[i + 1] * v_scale
        for k in range(np_c):
            kn = (k + 1) % np_c
            ua, ub = prof[k][2], prof[kn][2]
            try:
                f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = True
            _set_face_uv(f, uv_layer, ((ua, va), (ub, va), (ub, vb), (ua, vb)))
            faces.append(f)

    if cap_ends:
        for end_ring, rev in ((rings[0], True), (rings[-1], False)):
            vc = list(reversed(end_ring)) if rev else list(end_ring)
            try:
                fc = bm.faces.new(vc)
                fc.material_index = mat_idx
                fc.smooth = False
                for lp in fc.loops:
                    lp[uv_layer].uv = (0.5, 0.5)
                faces.append(fc)
            except ValueError:
                pass
    return rings, faces


def add_rivet_dome(bm, uv_layer, center, normal, radius=0.0040, height=0.0024, mat_idx=2, segs=8):
    n = normal.normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()

    r_base = []
    r_mid = []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        ca, sa = math.cos(ang), math.sin(ang)
        r_base.append(bm.verts.new(center + (u * ca + v * sa) * radius - n * 0.0005))
        r_mid.append(bm.verts.new(center + (u * ca + v * sa) * (radius * 0.72) + n * (height * 0.68)))
    apex = bm.verts.new(center + n * height)

    for k in range(segs):
        kn = (k + 1) % segs
        f1 = bm.faces.new((r_base[k], r_base[kn], r_mid[kn], r_mid[k]))
        f1.material_index = mat_idx
        f1.smooth = True
        _set_face_uv(f1, uv_layer, ((0.3, 0.3), (0.7, 0.3), (0.7, 0.7), (0.3, 0.7)))
        f2 = bm.faces.new((r_mid[k], r_mid[kn], apex))
        f2.material_index = mat_idx
        f2.smooth = True
        _set_face_uv(f2, uv_layer, ((0.3, 0.3), (0.7, 0.3), (0.5, 0.5)))


def add_rounded_rect_ring(bm, uv_layer, center, x_axis, y_axis, width, height,
                          corner_r=0.0045, wire_r=0.0026, mat_idx=2, n_sides=6):
    xa, ya = x_axis.normalized(), y_axis.normalized()
    hw, hh = width * 0.5, height * 0.5
    cr = min(corner_r, hw * 0.45, hh * 0.45)

    corners = [
        ( hw - cr,  hh - cr, 0.0,           math.pi * 0.5),
        (-hw + cr,  hh - cr, math.pi * 0.5, math.pi),
        (-hw + cr, -hh + cr, math.pi,       math.pi * 1.5),
        ( hw - cr, -hh + cr, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for cx, cy, a0, a1 in corners:
        for k in range(3):
            a = a0 + (a1 - a0) * (k / 3.0)
            pts.append(center + xa * (cx + cr * math.cos(a)) + ya * (cy + cr * math.sin(a)))
    add_tube(bm, uv_layer, pts, wire_r, mat_idx, n_sides=n_sides, closed_loop=True,
             u_range=(0.0, 1.0), v_scale=12.0, smooth=True)


def add_box_mesh(bm, uv_layer, center, x_axis, y_axis, z_axis, sx, sy, sz, mat_idx, open_bottom=False):
    xa = x_axis.normalized() * (sx * 0.5)
    ya = y_axis.normalized() * (sy * 0.5)
    za = z_axis.normalized() * (sz * 0.5)
    vs = [
        bm.verts.new(center - xa - ya - za),
        bm.verts.new(center + xa - ya - za),
        bm.verts.new(center + xa + ya - za),
        bm.verts.new(center - xa + ya - za),
        bm.verts.new(center - xa - ya + za),
        bm.verts.new(center + xa - ya + za),
        bm.verts.new(center + xa + ya + za),
        bm.verts.new(center - xa + ya + za),
    ]
    quads = [(4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5)]
    if not open_bottom:
        quads.insert(0, (0, 3, 2, 1))
    for q in quads:
        f = bm.faces.new([vs[idx] for idx in q])
        f.material_index = mat_idx
        f.smooth = False
        _set_face_uv(f, uv_layer, ((0.1, 0.1), (0.9, 0.1), (0.9, 0.9), (0.1, 0.9)))


# ---------------------------------------------------------------------------
# ASSET COMPONENT BUILDERS
# ---------------------------------------------------------------------------
def build_main_body_and_ends(bm, uv_layer, mat_cognac, mat_chestnut):
    """1. Main wraparound barrel body + pillowed end panels + perimeter leather piping."""
    nx = 22
    ns = 32
    s_vals = [i / ns for i in range(ns)]
    x_vals = [-BODY_HALF_X + (2.0 * BODY_HALF_X) * (i / (nx - 1)) for i in range(nx)]

    pts_grid, uvs_grid = [], []
    for i in range(ns):
        s = s_vals[i]
        row_p, row_u = [], []
        for j in range(nx):
            x = x_vals[j]
            row_p.append(body_surface_point(x, s, include_zipper_groove=True, include_slouch=True))
            u = (x + BODY_HALF_X) / (2.0 * BODY_HALF_X) * 1.35
            v = 0.16 + 0.82 * (s if s <= 0.5 else (1.0 - s)) * 2.0
            row_u.append((u, v))
        pts_grid.append(row_p)
        uvs_grid.append(row_u)
    uvs_grid.append([(u, 0.16) for (u, _) in uvs_grid[0]])

    add_quad_grid(bm, uv_layer, pts_grid, uvs_grid, mat_cognac, close_u=True, smooth=True)

    # Pillowed End Panels + Perimeter Leather Piping
    r_steps = [0.25, 0.62, 1.00]
    for side_sign in (-1.0, 1.0):
        rings = []
        for r in r_steps:
            ring = []
            for i in range(ns):
                s = s_vals[i]
                p = (body_surface_point(side_sign * BODY_HALF_X, s, include_zipper_groove=True, include_slouch=True)
                     if r >= 0.999 else end_panel_point(side_sign, s, r))
                ring.append(bm.verts.new(p))
            rings.append(ring)

        v_center = bm.verts.new(end_panel_point(side_sign, 0.0, 0.0))
        for i in range(ns):
            i_next = (i + 1) % ns
            tri = (v_center, rings[0][i], rings[0][i_next]) if side_sign > 0 else (v_center, rings[0][i_next], rings[0][i])
            f = bm.faces.new(tri)
            f.material_index = mat_cognac
            f.smooth = True
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (0.5 + co.y * 2.6, 0.18 + (co.z / BODY_HEIGHT) * 0.78)

        for ri in range(len(r_steps) - 1):
            for i in range(ns):
                i_next = (i + 1) % ns
                quad = ((rings[ri][i], rings[ri + 1][i], rings[ri + 1][i_next], rings[ri][i_next])
                        if side_sign > 0 else
                        (rings[ri][i_next], rings[ri + 1][i_next], rings[ri + 1][i], rings[ri][i]))
                f = bm.faces.new(quad)
                f.material_index = mat_cognac
                f.smooth = True
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv_layer].uv = (0.5 + co.y * 2.6, 0.18 + (co.z / BODY_HEIGHT) * 0.78)

        # Perimeter Leather Piping
        pipe_pts = []
        for i in range(ns):
            s = s_vals[i]
            p = body_surface_point(side_sign * BODY_HALF_X, s, include_zipper_groove=False, include_slouch=True)
            n = body_surface_normal(side_sign * BODY_HALF_X, s, include_zipper_groove=False)
            pp = p + n * 0.0018 + Vector((side_sign * 0.0015, 0.0, 0.0))
            pp.z = max(pp.z, 0.0032)
            pipe_pts.append(pp)
        add_tube(bm, uv_layer, pipe_pts, 0.0036, mat_chestnut, n_sides=6, closed_loop=True,
                 u_range=(0.28, 0.72), v_scale=6.0, smooth=True)


def build_bottom_corner_patches(bm, uv_layer, mat_chestnut):
    """
    2. 4 Compact Curved Darker Chestnut Leather Bottom Corner Reinforcements
       matching VISTA FRONTAL & VISTA LATERAL (~6.2 cm wide x 6.0 cm tall, fine stitched curved rim).
    """
    nu = 7
    nr = 3
    for side_x in (-1.0, 1.0):
        for side_y in (-1.0, 1.0):
            # A) Barrel corner patch: starts along bottom edge (s~0.095 / 0.905) and rises ONLY to Z~0.064 (ds=0.125)!
            pts_top, pts_bot, uvs_top = [], [], []
            for iu in range(nu + 1):
                ang = (math.pi * 0.5) * (iu / nu)
                row_t, row_b, row_uv = [], [], []
                for ir in range(nr + 1):
                    rf = ir / nr
                    dx = 0.068 * rf * math.cos(ang)
                    # s from 0.095 to 0.220 gives Z from 0.000 to ~0.064 m (compact corner patch matching Image 3!)
                    ds = 0.125 * rf * math.sin(ang)
                    x = side_x * (BODY_HALF_X - dx)
                    s = (0.095 + ds) if side_y > 0 else (0.905 - ds)
                    p = body_surface_point(x, s, include_zipper_groove=False, include_slouch=True)
                    n = body_surface_normal(x, s, include_zipper_groove=False)
                    thick = 0.0036 if rf < 0.99 else 0.0010
                    pt = p + n * thick
                    pb = p + n * 0.0004
                    pt.z = max(pt.z, 0.0014)
                    pb.z = max(pb.z, 0.0006)
                    row_t.append(pt)
                    row_b.append(pb)
                    # Map rf=1 right near U=0.07 (shows crisp fine stitch line at U=0.115 just inside rim!)
                    u_uv = 0.50 - 0.43 * rf
                    v_uv = (iu / nu) * 0.28
                    row_uv.append((u_uv, v_uv))
                pts_top.append(row_t)
                pts_bot.append(row_b)
                uvs_top.append(row_uv)

            verts_t, _ = add_quad_grid(bm, uv_layer, pts_top, uvs_top, mat_chestnut, close_u=False, smooth=True)
            rim_b = [bm.verts.new(pts_bot[iu][nr]) for iu in range(nu + 1)]
            for iu in range(nu):
                f = bm.faces.new((verts_t[iu][nr], verts_t[iu + 1][nr], rim_b[iu + 1], rim_b[iu]))
                f.material_index = mat_chestnut
                f.smooth = False
                _set_face_uv(f, uv_layer, ((0.02, 0.0), (0.02, 0.15), (0.04, 0.15), (0.04, 0.0)))

            # B) End-panel corner patch (matching VISTA LATERAL bottom-front and bottom-back corners!)
            pts_e, pts_eb, uvs_e = [], [], []
            for iu in range(nu + 1):
                ang = (math.pi * 0.5) * (iu / nu)
                row_t, row_b, row_uv = [], [], []
                for ir in range(nr + 1):
                    rf = ir / nr
                    y_outer, y_inner = 0.116, 0.050
                    z_bot, z_top = 0.003, 0.062
                    yy = side_y * (y_outer - (y_outer - y_inner) * rf * math.cos(ang))
                    zz = z_bot + (z_top - z_bot) * rf * math.sin(ang)
                    max_y = 0.094 + 0.034 * min(1.0, (zz / 0.072) ** 0.65)
                    if abs(yy) > max_y - 0.002:
                        yy = math.copysign(max_y - 0.002, yy)
                    r_est = min(1.0, math.hypot(yy / 0.128, (zz - 0.128) / 0.145))
                    z_n = max(0.0, min(1.0, zz / BODY_HEIGHT))
                    pillow = BODY_END_PILLOW * (1.0 - r_est * r_est) * (0.45 + 0.55 * math.sin(z_n * math.pi))
                    x_base = side_x * (BODY_HALF_X + pillow + 0.0038)
                    thick = 0.0040 if rf < 0.99 else 0.0010
                    row_t.append(Vector((x_base + side_x * thick, yy, zz)))
                    row_b.append(Vector((x_base - side_x * 0.0008, yy, zz)))
                    row_uv.append((0.50 - 0.43 * rf, (iu / nu) * 0.26))
                pts_e.append(row_t)
                pts_eb.append(row_b)
                uvs_e.append(row_uv)

            verts_e, _ = add_quad_grid(bm, uv_layer, pts_e, uvs_e, mat_chestnut, close_u=False, smooth=True)
            rim_eb = [bm.verts.new(pts_eb[iu][nr]) for iu in range(nu + 1)]
            for iu in range(nu):
                f = bm.faces.new((verts_e[iu][nr], verts_e[iu + 1][nr], rim_eb[iu + 1], rim_eb[iu]))
                f.material_index = mat_chestnut
                f.smooth = False
                _set_face_uv(f, uv_layer, ((0.02, 0.0), (0.02, 0.15), (0.04, 0.15), (0.04, 0.0)))


def build_front_back_slip_pockets(bm, uv_layer, mat_cognac):
    """3. Horizontal Front & Back Center Slip Pockets spanning between the two vertical straps."""
    nx = 10
    ns_p = 8
    x_min = -(STRAP_X + 0.004)
    x_max = +(STRAP_X + 0.004)

    for side_y in (-1.0, 1.0):
        s0 = 0.135 if side_y > 0 else 0.865
        s1 = 0.362 if side_y > 0 else 0.638

        pts, uvs = [], []
        for j in range(ns_p + 1):
            fj = j / ns_p
            s = s0 + (s1 - s0) * fj
            row_p, row_u = [], []
            for i in range(nx + 1):
                fi = i / nx
                x = x_min + (x_max - x_min) * fi
                p = body_surface_point(x, s, include_zipper_groove=False, include_slouch=True)
                n = body_surface_normal(x, s, include_zipper_groove=False)
                out_d = 0.0026 + 0.0012 * math.sin(fi * math.pi) + (0.0010 if fj > 0.84 else 0.0)
                pt = p + n * out_d
                pt.z = max(pt.z, 0.002)
                row_p.append(pt)
                u_uv = 0.15 + 0.70 * fi
                v_uv = (0.015 + ((fj - 0.86) / 0.14) * 0.080) if fj >= 0.86 else (0.18 + (fj / 0.86) * 0.45)
                row_u.append((u_uv, v_uv))
            pts.append(row_p)
            uvs.append(row_u)

        verts, _ = add_quad_grid(bm, uv_layer, pts, uvs, mat_cognac, close_u=False, smooth=True)

        lip_in = []
        for i in range(nx + 1):
            x = x_min + (x_max - x_min) * (i / nx)
            p_top = body_surface_point(x, s1, include_zipper_groove=False, include_slouch=True)
            n_top = body_surface_normal(x, s1, include_zipper_groove=False)
            lip_in.append(bm.verts.new(p_top + n_top * 0.0006))
        for i in range(nx):
            f1 = bm.faces.new((verts[ns_p][i], verts[ns_p][i + 1], lip_in[i + 1], lip_in[i]))
            f1.material_index = mat_cognac
            f1.smooth = False
            _set_face_uv(f1, uv_layer, ((0.2, 0.02), (0.4, 0.02), (0.4, 0.04), (0.2, 0.04)))


def build_end_slip_pockets(bm, uv_layer, mat_cognac):
    """4. Curved Left & Right End Slip Pockets (visible in VISTA LATERAL and lower-side VISTA FRONTAL)."""
    ny = 10
    nz = 6
    z_top, z_bot = 0.142, 0.006

    for side_x in (-1.0, 1.0):
        pts, uvs = [], []
        for iz in range(nz + 1):
            fz = iz / nz
            row_p, row_u = [], []
            for iy in range(ny + 1):
                fy = iy / ny
                yn = fy * 2.0 - 1.0
                zz = z_bot + (z_top - z_bot) * fz - 0.003 * (1.0 - yn * yn) * fz
                if zz < 0.072:
                    t = zz / 0.072
                    hw = 0.094 + 0.035 * math.sqrt(max(0.0, 1.0 - (1.0 - t) ** 2))
                else:
                    t = (zz - 0.072) / (BODY_HEIGHT - 0.072)
                    hw = 0.130 * (math.cos(t * math.pi * 0.5) ** 0.85)
                yy = yn * (hw - 0.003)

                r_est = min(1.0, math.hypot(yy / 0.128, (zz - 0.128) / 0.145))
                z_n = max(0.0, min(1.0, zz / BODY_HEIGHT))
                pillow = BODY_END_PILLOW * (1.0 - r_est * r_est) * (0.45 + 0.55 * math.sin(z_n * math.pi))

                edge_fade = math.sin(fy * math.pi) ** 0.55
                pocket_bulge = 0.0018 + (0.0068 * edge_fade) * (0.35 + 0.65 * fz)
                xx = side_x * (BODY_HALF_X + pillow + pocket_bulge)

                row_p.append(Vector((xx, yy, zz)))
                u_uv = 0.15 + 0.70 * fy
                v_uv = (0.015 + ((fz - 0.83) / 0.17) * 0.080) if fz >= 0.83 else (0.20 + (fz / 0.83) * 0.42)
                row_u.append((u_uv, v_uv))
            pts.append(row_p)
            uvs.append(row_u)

        verts, _ = add_quad_grid(bm, uv_layer, pts, uvs, mat_cognac, close_u=False, smooth=True)

        in_row = [bm.verts.new(Vector((pts[nz][iy].x - side_x * 0.0070, pts[nz][iy].y, pts[nz][iy].z - 0.002)))
                  for iy in range(ny + 1)]
        for iy in range(ny):
            f = bm.faces.new((verts[nz][iy], verts[nz][iy + 1], in_row[iy + 1], in_row[iy]))
            f.material_index = mat_cognac
            f.smooth = False
            _set_face_uv(f, uv_layer, ((0.2, 0.02), (0.4, 0.02), (0.4, 0.05), (0.2, 0.05)))


def build_vertical_straps_and_rings(bm, uv_layer, mat_chestnut, mat_metal):
    """
    5. 4 Vertical Chestnut Straps (flush against body!) + Riveted Upper Tabs + 4 Crisp Rectangular Metal Rings.
    """
    ring_anchors = {}

    for side_y in (-1.0, 1.0):
        for side_x in (-1.0, 1.0):
            x_pos = side_x * STRAP_X
            s_start = 0.105 if side_y > 0 else 0.895
            s_end   = 0.432 if side_y > 0 else 0.568
            n_seg = 15

            c_pts, w_dirs, t_dirs = [], [], []
            for k in range(n_seg + 1):
                fk = k / n_seg
                s = s_start + (s_end - s_start) * fk
                p = body_surface_point(x_pos, s, include_zipper_groove=False, include_slouch=True)
                n = body_surface_normal(x_pos, s, include_zipper_groove=False)
                # Flush contact! Clears the 3.8 mm pocket cleanly below fk=0.72 and hugs body tightly near top
                offset = 0.0046 if fk < 0.72 else 0.0032
                cp = p + n * offset
                cp.z = max(cp.z, 0.0026)
                c_pts.append(cp)
                w_dirs.append(Vector((1.0, 0.0, 0.0)))
                t_dirs.append(n)

            add_ribbon(bm, uv_layer, c_pts, w_dirs, t_dirs, STRAP_W, 0.0042,
                       mat_chestnut, v_scale=4.2, cap_ends=True, smooth_bevel=True)

            # Flush Riveted Leather Tab folded around bottom bar of rectangular metal ring
            tab_pts, tab_w, tab_t = [], [], []
            for k in range(6):
                fk = 0.72 + 0.28 * (k / 5.0)
                s = s_start + (s_end - s_start) * fk
                p = body_surface_point(x_pos, s, include_zipper_groove=False, include_slouch=True)
                n = body_surface_normal(x_pos, s, include_zipper_groove=False)
                bulge = 0.0056 + (0.0014 if k >= 4 else 0.0)
                tab_pts.append(p + n * bulge)
                tab_w.append(Vector((1.0, 0.0, 0.0)))
                tab_t.append(n)

            add_ribbon(bm, uv_layer, tab_pts, tab_w, tab_t, STRAP_W + 0.0025, 0.0046,
                       mat_chestnut, v_scale=4.2, cap_ends=True, smooth_bevel=True)

            # Round Brushed Metal Rivet centered in the riveted tab
            s_riv = s_start + (s_end - s_start) * 0.83
            p_riv = body_surface_point(x_pos, s_riv, include_zipper_groove=False, include_slouch=True)
            n_riv = body_surface_normal(x_pos, s_riv, include_zipper_groove=False)
            add_rivet_dome(bm, uv_layer, p_riv + n_riv * 0.0078, n_riv,
                           radius=0.0040, height=0.0024, mat_idx=mat_metal, segs=8)

            # Rectangular Metal Keeper Ring (clearly visible above tab, matching VISTA FRONTAL!)
            p_top = tab_pts[-1]
            n_top = tab_t[-1]
            tang_up = (tab_pts[-1] - tab_pts[-3]).normalized()
            # Tilt ring gently upright so the ring face is super legible in Front view
            ring_up = (tang_up * 0.65 + Vector((0.0, 0.0, 1.0)) * 0.35).normalized()
            ring_h = 0.025
            ring_w = STRAP_W + 0.008
            ring_center = p_top + ring_up * (ring_h * 0.44) + n_top * 0.0006
            add_rounded_rect_ring(
                bm, uv_layer, ring_center,
                x_axis=Vector((1.0, 0.0, 0.0)),
                y_axis=ring_up,
                width=ring_w, height=ring_h,
                corner_r=0.0044, wire_r=0.0026, mat_idx=mat_metal, n_sides=6
            )

            ring_top_bar = ring_center + ring_up * (ring_h * 0.5)
            ring_anchors[(side_y, side_x)] = (ring_top_bar, ring_up, n_top)

    return ring_anchors


def build_handles_and_grip_wrap(bm, uv_layer, ring_anchors, mat_chestnut, mat_metal):
    """
    6. Twin Arched Rolled Leather Handles (A-frame in VISTA LATERAL, clean tapered loop into metal rings)
       + Padded Leather Grip Wrap with 2 small round metal snap buttons.
    """
    handle_apex_z = 0.402
    handle_r = 0.0080

    for side_y in (-1.0, 1.0):
        p_left, t_left, n_left = ring_anchors[(side_y, -1.0)]
        p_right, t_right, n_right = ring_anchors[(side_y, +1.0)]

        n_seg = 22
        pts, radii = [], []
        for k in range(n_seg + 1):
            u = k / n_seg
            ang = u * math.pi
            x_lin = p_left.x + (p_right.x - p_left.x) * u
            x_belly = -math.sin(ang * 2.0) * 0.011
            x = x_lin + x_belly

            z_base = p_left.z * (1.0 - u) + p_right.z * u
            z = z_base + (handle_apex_z - z_base) * (math.sin(ang) ** 0.72)

            y_base = p_left.y * (1.0 - u) + p_right.y * u
            y_peak = side_y * 0.0092
            y = y_base + (y_peak - y_base) * (math.sin(ang) ** 0.78)

            pts.append(Vector((x, y, z)))
            end_pinch = 0.82 + 0.18 * min(1.0, min(u, 1.0 - u) / 0.14)
            radii.append(handle_r * end_pinch)

        add_tube(bm, uv_layer, pts, radii, mat_chestnut, n_sides=8, closed_loop=False,
                 u_range=(0.28, 0.72), v_scale=5.5, cap_ends=True, smooth=True)

        # Clean tapered stitched leather loop wrapping around each ring's top metal bar (NOT boxy!)
        for p_bar, t_bar, n_bar in ((p_left, t_left, n_left), (p_right, t_right, n_right)):
            c_pts = [
                p_bar + Vector((0.0, 0.0, -0.004)),
                p_bar + Vector((0.0, -side_y * 0.001, 0.004)),
                p_bar + Vector((0.0, -side_y * 0.004, 0.014)),
                p_bar + Vector((0.0, -side_y * 0.007, 0.022)),
            ]
            c_w = [Vector((1.0, 0.0, 0.0))] * 4
            c_t = [Vector((0.0, side_y, 0.25)).normalized()] * 4
            add_ribbon(bm, uv_layer, c_pts, c_w, c_t,
                       [0.024, 0.025, 0.020, 0.016], [0.0085, 0.0105, 0.0115, 0.010],
                       mat_chestnut, v_scale=4.5, cap_ends=True, smooth_bevel=True)

    # Padded Leather Handle Grip Wrap clasping BOTH handles at top center
    nw = 10
    ns_w = 14
    wrap_half_x = 0.056
    pts_w, uvs_w = [], []
    for k in range(ns_w):
        ang = (2.0 * math.pi * k) / ns_w
        row_p, row_u = [], []
        for j in range(nw + 1):
            fj = j / nw
            x = -wrap_half_x + 2.0 * wrap_half_x * fj
            arch_z = handle_apex_z - 0.006 * ((x / wrap_half_x) ** 2)
            plump = 1.0 + 0.08 * math.sin(fj * math.pi)
            ry, rz = 0.0205 * plump, 0.0148 * plump
            flap = 0.0018 * math.exp(-(((ang - 3.6) % (2.0 * math.pi)) / 0.5) ** 2)
            row_p.append(Vector((x, (ry + flap) * math.cos(ang), arch_z + (rz + flap) * math.sin(ang))))
            row_u.append((fj, (k / ns_w) * 0.50))
        pts_w.append(row_p)
        uvs_w.append(row_u)
    uvs_w.append([(u, 0.50) for (u, _) in uvs_w[0]])

    verts_w, _ = add_quad_grid(bm, uv_layer, pts_w, uvs_w, mat_chestnut, close_u=True, smooth=True)
    for j_end, rev in ((0, True), (nw, False)):
        ring_end = [verts_w[k][j_end] for k in range(ns_w)]
        if rev:
            ring_end.reverse()
        try:
            fc = bm.faces.new(ring_end)
            fc.material_index = mat_chestnut
            fc.smooth = False
            for lp in fc.loops:
                lp[uv_layer].uv = (0.5, 0.5)
        except ValueError:
            pass

    # 2 Small Round Metal Snap Buttons on front face of grip wrap
    for sx in (-0.036, +0.036):
        z_snap = handle_apex_z - 0.006 * ((sx / wrap_half_x) ** 2) + 0.0065
        add_rivet_dome(bm, uv_layer, Vector((sx, -0.0185, z_snap)),
                       Vector((0.0, -0.88, 0.48)).normalized(),
                       radius=0.0038, height=0.0022, mat_idx=mat_metal, segs=8)


def build_top_zipper(bm, uv_layer, mat_chestnut, mat_tape, mat_metal):
    """
    7. Recessed Central Top Zipper + Dual Stitched Welts + Metallic Zipper Teeth
       + Metal Slider + Hanging Stitched Leather Pull Tab draping clearly over the front-left shoulder!
    """
    spine_pts, spine_norms = [], []

    # Left end down-turn (2 points)
    for k in range(2):
        t = k / 2.0
        z_e = 0.244 + (0.267 - 0.244) * t
        x_e = -(BODY_HALF_X + 0.009 * (1.0 - t * 0.7))
        spine_pts.append(Vector((x_e, 0.0, z_e)))
        spine_norms.append(Vector((-0.85 * (1.0 - t) - 0.15, 0.0, 0.35 + 0.65 * t)).normalized())

    n_top = 18
    for i in range(n_top + 1):
        x = -BODY_HALF_X + (2.0 * BODY_HALF_X) * (i / n_top)
        p = body_surface_point(x, 0.50, include_zipper_groove=True, include_slouch=True)
        spine_pts.append(p + Vector((0.0, 0.0, 0.0015)))
        spine_norms.append(Vector((0.0, 0.0, 1.0)))

    for k in range(1, 3):
        t = k / 2.0
        z_e = 0.267 - (0.267 - 0.244) * t
        x_e = +(BODY_HALF_X + 0.009 * (0.3 + 0.7 * t))
        spine_pts.append(Vector((x_e, 0.0, z_e)))
        spine_norms.append(Vector((0.85 * t + 0.15, 0.0, 1.0 - 0.65 * t)).normalized())

    n_sp = len(spine_pts)
    tape_w = [Vector((0.0, 1.0, 0.0)) for _ in range(n_sp)]

    # Dark woven zipper tape
    add_ribbon(bm, uv_layer, spine_pts, tape_w, spine_norms, 0.022, 0.0020,
               mat_tape, v_scale=6.0, cap_ends=True, smooth_bevel=False)

    # Dual stitched leather zipper welts
    for sy in (-1.0, 1.0):
        welt_pts = [spine_pts[i] + Vector((0.0, sy * 0.0175, 0.0)) + spine_norms[i] * 0.0020 for i in range(n_sp)]
        add_ribbon(bm, uv_layer, welt_pts, tape_w, spine_norms, 0.015, 0.0036,
                   mat_chestnut, v_scale=4.0, cap_ends=True, smooth_bevel=True)

    # Metallic zipper core rail + 44 crisp geometric teeth ridges (open bottom -> 10 tris each = 440 tris!)
    rail_pts = [spine_pts[i] + spine_norms[i] * 0.0026 for i in range(n_sp)]
    add_ribbon(bm, uv_layer, rail_pts, tape_w, spine_norms, 0.0068, 0.0024,
               mat_metal, v_scale=10.0, cap_ends=True, smooth_bevel=False)

    arc = [0.0]
    for i in range(1, n_sp):
        arc.append(arc[-1] + (spine_pts[i] - spine_pts[i - 1]).length)
    total_len = arc[-1]
    n_teeth = 44
    for ti in range(n_teeth):
        target_d = (ti + 0.5) * (total_len / n_teeth)
        seg = 0
        while seg < n_sp - 2 and arc[seg + 1] < target_d:
            seg += 1
        frac = (target_d - arc[seg]) / max(arc[seg + 1] - arc[seg], 1e-6)
        p = spine_pts[seg].lerp(spine_pts[seg + 1], frac)
        n = spine_norms[seg].lerp(spine_norms[seg + 1], frac).normalized()
        tang = (spine_pts[seg + 1] - spine_pts[seg]).normalized()
        add_box_mesh(bm, uv_layer, p + n * 0.0042, tang, Vector((0, 1, 0)), n,
                     sx=0.0046, sy=0.0082, sz=0.0022, mat_idx=mat_metal, open_bottom=True)

    # Metal Zipper Slider + Hanging Leather Pull Tab draping gracefully over upper-left front curve!
    x_sl = -0.212
    p_sl = body_surface_point(x_sl, 0.50, include_zipper_groove=True, include_slouch=True) + Vector((0.0, 0.0, 0.0065))
    add_box_mesh(bm, uv_layer, p_sl, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)),
                 sx=0.017, sy=0.012, sz=0.007, mat_idx=mat_metal)

    # Metal bail angled forward toward -Y
    bail_c = p_sl + Vector((-0.004, -0.010, -0.002))
    add_rounded_rect_ring(
        bm, uv_layer, bail_c,
        x_axis=Vector((1.0, 0.0, 0.0)),
        y_axis=Vector((-0.15, -0.94, -0.30)).normalized(),
        width=0.010, height=0.012, corner_r=0.0025, wire_r=0.0014, mat_idx=mat_metal, n_sides=6
    )

    # Curved leather pull tab draping naturally over the front-left shoulder so it's clearly visible in VISTA FRONTAL!
    pull_s = [0.515, 0.532, 0.550, 0.568, 0.585]
    pull_pts, pull_w, pull_t = [], [], []
    for k, sv in enumerate(pull_s):
        x_k = x_sl - 0.008 - 0.003 * k
        p_surf = body_surface_point(x_k, sv, include_zipper_groove=False, include_slouch=True)
        n_surf = body_surface_normal(x_k, sv, include_zipper_groove=False)
        # Starts near bail and settles cleanly ~6 mm outside the front shoulder
        p_pt = p_surf + n_surf * (0.009 - 0.001 * k)
        if k == 0:
            p_pt = bail_c + Vector((-0.002, -0.007, -0.003))
        pull_pts.append(p_pt)
        pull_w.append(Vector((0.97, -0.22, 0.0)).normalized())
        pull_t.append(n_surf)

    add_ribbon(bm, uv_layer, pull_pts, pull_w, pull_t,
               [0.010, 0.014, 0.015, 0.014, 0.010], [0.0042] * 5,
               mat_chestnut, v_scale=5.5, cap_ends=True, smooth_bevel=True)


def build_side_drings_and_hooks(bm, uv_layer, mat_chestnut, mat_metal):
    """8. Left & Right Side Anchor Tabs + Metal D-Rings + Sculpted Swivel Snap Hooks (Carabiners)."""
    strap_hooks = {}

    for side_x in (-1.0, 1.0):
        z_anchor = 0.214
        r_est = abs(z_anchor - 0.128) / 0.145
        pillow = BODY_END_PILLOW * max(0.0, 1.0 - r_est * r_est) * 0.85
        x_end = side_x * (BODY_HALF_X + pillow)

        # U-Shaped Stitched Leather Anchor Patch
        n_a = 6
        anc_pts, anc_w, anc_t, anc_widths = [], [], [], []
        for k in range(n_a):
            fk = k / (n_a - 1)
            zz = 0.172 + (0.232 - 0.172) * fk
            r_k = abs(zz - 0.128) / 0.145
            pil_k = BODY_END_PILLOW * max(0.0, 1.0 - r_k * r_k) * 0.85
            out_x = 0.0034 + (0.0038 if fk > 0.78 else 0.0)
            anc_pts.append(Vector((side_x * (BODY_HALF_X + pil_k + out_x), 0.0, zz)))
            anc_w.append(Vector((0.0, 1.0, 0.0)))
            anc_t.append(Vector((side_x, 0.0, 0.18 if zz > 0.20 else 0.0)).normalized())
            anc_widths.append(0.036 * (0.58 + 0.42 * math.sin(min(1.0, fk * 3.0) * math.pi * 0.5)))

        add_ribbon(bm, uv_layer, anc_pts, anc_w, anc_t, anc_widths, 0.0044,
                   mat_chestnut, v_scale=4.5, cap_ends=True, smooth_bevel=True)

        # Rivet centered on anchor patch
        add_rivet_dome(bm, uv_layer, Vector((x_end + side_x * 0.0058, 0.0, 0.194)),
                       Vector((side_x, 0.0, 0.05)).normalized(),
                       radius=0.0038, height=0.0022, mat_idx=mat_metal, segs=8)

        # Brushed Metal D-Ring
        dring_x = x_end + side_x * 0.0092
        dring_z_bar = 0.226
        dring_r = 0.0175
        dring_pts = []
        for k in range(4):
            fy = -1.0 + 2.0 * (k / 3.0)
            dring_pts.append(Vector((dring_x, fy * dring_r, dring_z_bar)))
        for k in range(1, 10):
            ang = math.pi * (k / 10.0)
            dring_pts.append(Vector((dring_x + side_x * 0.0045 * math.sin(ang),
                                     dring_r * math.cos(ang),
                                     dring_z_bar - dring_r * 1.15 * math.sin(ang))))
        add_tube(bm, uv_layer, dring_pts, 0.0028, mat_metal, n_sides=6, closed_loop=True,
                 u_range=(0.0, 1.0), v_scale=12.0, smooth=True)

        # Sculpted Metal Swivel Snap Hook (Carabiner)
        d_clip = Vector((dring_x + side_x * 0.0045, 0.0, dring_z_bar - dring_r * 1.05))
        hook_up = Vector((side_x * 0.30, 0.0, 0.954)).normalized()
        hook_out = Vector((side_x * 0.954, 0.0, -0.30)).normalized()
        hook_y = Vector((0.0, 1.0, 0.0))

        # 1) Carabiner teardrop hook looping through D-ring
        hook_loop = []
        for k in range(12):
            ang = 2.0 * math.pi * (k / 12.0)
            u_h = 0.011 * (1.0 - math.cos(ang))
            v_h = 0.0072 * math.sin(ang) * (0.65 + 0.35 * (1.0 + math.cos(ang)) * 0.5)
            hook_loop.append(d_clip + hook_up * (u_h - 0.003) + hook_out * v_h)
        add_tube(bm, uv_layer, hook_loop, 0.0022, mat_metal, n_sides=6, closed_loop=True,
                 u_range=(0.0, 1.0), v_scale=12.0, smooth=True)

        # Thumb latch
        add_box_mesh(bm, uv_layer, d_clip + hook_up * 0.009 + hook_out * 0.0085,
                     hook_out, hook_y, hook_up, sx=0.006, sy=0.0045, sz=0.005, mat_idx=mat_metal)

        # 2) Swivel collar barrel
        sw_p0 = d_clip + hook_up * 0.018
        sw_p1 = d_clip + hook_up * 0.032
        add_tube(bm, uv_layer, [sw_p0, sw_p0.lerp(sw_p1, 0.5), sw_p1],
                 [0.0052, 0.0044, 0.0056], mat_metal, n_sides=8, closed_loop=False,
                 u_range=(0.0, 1.0), v_scale=10.0, cap_ends=True, smooth=True)

        # 3) Upper metal strap-keeper eye
        eye_center = d_clip + hook_up * 0.043
        eye_w_dir = Vector((-side_x * 0.28, 0.96, 0.0)).normalized()
        add_rounded_rect_ring(
            bm, uv_layer, eye_center,
            x_axis=eye_w_dir, y_axis=hook_up,
            width=0.031, height=0.016,
            corner_r=0.0035, wire_r=0.0022, mat_idx=mat_metal, n_sides=6
        )

        strap_hooks[side_x] = (eye_center + hook_up * 0.008, eye_w_dir, hook_up)

    return strap_hooks


def build_shoulder_strap_and_pad(bm, uv_layer, strap_hooks, mat_chestnut, mat_metal):
    """
    9. Detachable Long Arched Leather Shoulder Strap (smooth wide dome arch matching VISTA FRONTAL, peaking ~0.558 m!)
       + Left Doubled-Back Adjustable Segment & Metal Buckle Adjuster
       + Wide Padded Leather Shoulder Pad with 2 stitched keeper loops centered at the top arch!
    """
    p_left, _, _ = strap_hooks[-1.0]
    p_right, _, _ = strap_hooks[+1.0]

    # True smooth cubic Bezier arch (NO pointy V peak! Broad natural shoulder dome matching VISTA FRONTAL!)
    # Control points:
    # P0 = p_left  (~(-0.285, 0, 0.252))
    # P1 = (-0.215, 0, 0.435)
    # P2 = (-0.115, 0, 0.556)
    # P3 = ( 0.000, 0, 0.556)  (left half; mirrored cleanly for right half!)
    b0 = p_left.copy()
    b1 = Vector((p_left.x * 0.78, 0.0, 0.415))
    b2 = Vector((p_left.x * 0.44, 0.0, 0.556))
    b3 = Vector((0.0, 0.0, 0.556))

    def _cubic_bezier(p0, p1, p2, p3, s):
        om = 1.0 - s
        return (om ** 3) * p0 + 3.0 * (om ** 2) * s * p1 + 3.0 * om * (s ** 2) * p2 + (s ** 3) * p3

    def strap_point(t):
        if t <= 0.5:
            return _cubic_bezier(b0, b1, b2, b3, t * 2.0)
        else:
            p_mir = _cubic_bezier(b0, b1, b2, b3, (1.0 - t) * 2.0)
            return Vector((-p_mir.x, p_mir.y, p_mir.z))

    def strap_frame(t):
        eps = 0.004
        p0 = strap_point(max(0.0, t - eps))
        p1 = strap_point(min(1.0, t + eps))
        tang = (p1 - p0).normalized()
        out_xz = Vector((-tang.z, 0.0, tang.x)).normalized()
        if out_xz.z < -0.2:
            out_xz = -out_xz
        # Gentle visual roll (~28 deg) on the rising left/right legs, smoothly 0 deg flat over top shoulder pad!
        u = 2.0 * t - 1.0
        roll = 0.46 * math.sin(u * math.pi) * (1.0 - 0.35 * abs(u))
        w_base = Vector((0.0, 1.0, 0.0))
        w_dir = (w_base * math.cos(roll) + out_xz * math.sin(roll)).normalized()
        t_dir = tang.cross(w_dir).normalized()
        if t_dir.z < 0 and abs(u) < 0.65:
            t_dir = -t_dir
        w_dir = t_dir.cross(tang).normalized()
        return tang, w_dir, t_dir

    # A) Main Continuous Leather Shoulder Strap
    n_seg = 32
    s_pts, s_w, s_t = [], [], []
    for i in range(n_seg + 1):
        t = i / n_seg
        s_pts.append(strap_point(t))
        _, wd, td = strap_frame(t)
        s_w.append(wd)
        s_t.append(td)
    add_ribbon(bm, uv_layer, s_pts, s_w, s_t, 0.026, 0.0042,
               mat_chestnut, v_scale=4.2, cap_ends=True, smooth_bevel=True)

    # B) Right-End Folded Loop around Right Swivel Hook Eye
    r_pts, r_w, r_t = [], [], []
    for k in range(5):
        t = 0.94 + 0.06 * (k / 4.0)
        p = strap_point(t)
        _, wd, td = strap_frame(t)
        r_pts.append(p + td * 0.0045)
        r_w.append(wd)
        r_t.append(td)
    add_ribbon(bm, uv_layer, r_pts, r_w, r_t, 0.026, 0.0038,
               mat_chestnut, v_scale=4.2, cap_ends=True, smooth_bevel=True)

    # C) Left-Side Doubled-Back Adjustable Strap Segment (from left hook t=0 up to buckle t=0.22!)
    t_buckle = 0.22
    d_pts, d_w, d_t = [], [], []
    for k in range(10):
        fk = k / 9.0
        t = t_buckle * fk
        p = strap_point(t)
        _, wd, td = strap_frame(t)
        sep = 0.0044 + 0.0036 * math.sin(fk * math.pi)
        d_pts.append(p + td * sep)
        d_w.append(wd)
        d_t.append(td)
    add_ribbon(bm, uv_layer, d_pts, d_w, d_t, 0.026, 0.0038,
               mat_chestnut, v_scale=4.2, cap_ends=True, smooth_bevel=True)

    # D) Metal Slider Buckle Adjuster on Left Rising Leg
    p_bk = strap_point(t_buckle)
    tang_bk, wd_bk, td_bk = strap_frame(t_buckle)
    bk_center = p_bk + td_bk * 0.0022
    add_rounded_rect_ring(
        bm, uv_layer, bk_center,
        x_axis=wd_bk, y_axis=tang_bk,
        width=0.034, height=0.024,
        corner_r=0.0035, wire_r=0.0024, mat_idx=mat_metal, n_sides=6
    )
    add_box_mesh(bm, uv_layer, bk_center, wd_bk, td_bk, tang_bk,
                 sx=0.032, sy=0.0036, sz=0.0036, mat_idx=mat_metal)

    # E) Wide Padded Leather Shoulder Pad centered at Top Arch (broad curved cushion!)
    t_pad0, t_pad1 = 0.34, 0.66
    n_pad = 14
    pad_pts, pad_w, pad_t, pad_widths, pad_thicks = [], [], [], [], []
    for i in range(n_pad + 1):
        fi = i / n_pad
        t = t_pad0 + (t_pad1 - t_pad0) * fi
        p = strap_point(t)
        _, wd, td = strap_frame(t)
        pad_pts.append(p - td * 0.0018)
        pad_w.append(wd)
        pad_t.append(td)
        taper = math.sin(fi * math.pi) ** 0.35
        pad_widths.append(0.026 + 0.024 * taper)
        pad_thicks.append(0.0065 + 0.0045 * taper)
    add_ribbon(bm, uv_layer, pad_pts, pad_w, pad_t, pad_widths, pad_thicks,
               mat_chestnut, v_scale=3.8, cap_ends=True, smooth_bevel=True)

    # 2 Stitched Leather Keeper Loops on Shoulder Pad
    for t_kp in (0.395, 0.605):
        p_kp = strap_point(t_kp)
        tang_kp, wd_kp, td_kp = strap_frame(t_kp)
        kp_pts, kp_w, kp_t = [], [], []
        for k in range(6):
            ang = (k / 5.0) * math.pi
            kp_pts.append(p_kp + wd_kp * (-0.0175 * math.cos(ang)) + td_kp * (0.0052 * math.sin(ang) + 0.0012))
            kp_w.append(tang_kp)
            kp_t.append((wd_kp * (-math.cos(ang)) * 0.4 + td_kp * math.sin(ang)).normalized())
        add_ribbon(bm, uv_layer, kp_pts, kp_w, kp_t, 0.013, 0.0030,
                   mat_chestnut, v_scale=5.0, cap_ends=True, smooth_bevel=False)


# ---------------------------------------------------------------------------
# MAIN BUILD PIPELINE
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def build_bolso_cuero():
    clear_scene()
    imgs = generate_textures()
    mats = build_materials(imgs)

    mesh = bpy.data.meshes.new("BolsoCuero_Mesh")
    obj = bpy.data.objects.new("BolsoCuero", mesh)
    bpy.context.scene.collection.objects.link(obj)

    for m in (mats["cognac"], mats["chestnut"], mats["metal"], mats["tape"]):
        obj.data.materials.append(m)

    MAT_COGNAC, MAT_CHESTNUT, MAT_METAL, MAT_TAPE = 0, 1, 2, 3

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    build_main_body_and_ends(bm, uv_layer, MAT_COGNAC, MAT_CHESTNUT)
    build_bottom_corner_patches(bm, uv_layer, MAT_CHESTNUT)
    build_front_back_slip_pockets(bm, uv_layer, MAT_COGNAC)
    build_end_slip_pockets(bm, uv_layer, MAT_COGNAC)
    ring_anchors = build_vertical_straps_and_rings(bm, uv_layer, MAT_CHESTNUT, MAT_METAL)
    build_handles_and_grip_wrap(bm, uv_layer, ring_anchors, MAT_CHESTNUT, MAT_METAL)
    build_top_zipper(bm, uv_layer, MAT_CHESTNUT, MAT_TAPE, MAT_METAL)
    strap_hooks = build_side_drings_and_hooks(bm, uv_layer, MAT_CHESTNUT, MAT_METAL)
    build_shoulder_strap_and_pad(bm, uv_layer, strap_hooks, MAT_CHESTNUT, MAT_METAL)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Split sharp edges (> 52 deg) so normals stay razor clean across Blender & glTF 2.0
    sharp_edges = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces
            if (not f0.smooth) or (not f1.smooth) or (e.calc_face_angle(0.0) > math.radians(52.0)):
                sharp_edges.append(e)
    if sharp_edges:
        bmesh.ops.split_edges(bm, edges=sharp_edges)

    # Ensure flat bottom rests strictly on Z = 0.000
    z_min = min(v.co.z for v in bm.verts)
    if abs(z_min) > 1e-6:
        for v in bm.verts:
            v.co.z -= z_min

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    # Enforce Identity transforms
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)

    n_tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    print(f"[BUILD] BolsoCuero built: {len(mesh.vertices)} verts, {len(mesh.polygons)} polys, {n_tris} tris")
    print(f"[BUILD] Bounds X:[{min(xs):.4f}, {max(xs):.4f}] ({max(xs)-min(xs):.4f}m), "
          f"Y:[{min(ys):.4f}, {max(ys):.4f}] ({max(ys)-min(ys):.4f}m), "
          f"Z:[{min(zs):.4f}, {max(zs):.4f}] ({max(zs)-min(zs):.4f}m)")

    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"[SAVE] Saved .blend -> {BLEND_PATH}")

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    print(f"[EXPORT] Exported .glb -> {GLB_PATH} ({os.path.getsize(GLB_PATH) / 1024:.1f} KB)")


# ---------------------------------------------------------------------------
# VERIFICATION & STUDIO EEVEE RENDERING OF RE-IMPORTED GLB
# ---------------------------------------------------------------------------
def _setup_studio_scene():
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 12
    if hasattr(scene.eevee, "use_shadows"):
        scene.eevee.use_shadows = True

    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    vitems = [i.identifier for i in scene.view_settings.bl_rna.properties['view_transform'].enum_items]
    scene.view_settings.view_transform = 'AgX' if 'AgX' in vitems else 'Standard'
    if scene.view_settings.view_transform == 'AgX':
        try:
            scene.view_settings.look = 'AgX - Medium High Contrast'
        except Exception:
            pass
    scene.view_settings.exposure = -0.05

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.78, 0.77, 0.75, 1.0)
        bg.inputs[1].default_value = 0.70

    # Ground floor plane at Z = -0.0005 (soft warm studio grey, never blown out!)
    bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, 0.0, -0.0005))
    floor = bpy.context.active_object
    floor.name = "StudioFloor"
    fmat = bpy.data.materials.new("Mat_StudioFloor")
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.74, 0.73, 0.71, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.92
    floor.data.materials.append(fmat)

    def add_area_light(name, loc, target, energy, size, color):
        ldata = bpy.data.lights.new(name, type='AREA')
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        return lobj

    add_area_light("KeyLight",  (-1.25, -1.55, 1.40), (0.0, 0.0, 0.24), energy=75.0, size=1.1, color=(1.00, 0.96, 0.91))
    add_area_light("FillLight", ( 1.40, -1.10, 0.85), (0.0, 0.0, 0.22), energy=32.0, size=1.4, color=(0.90, 0.94, 1.00))
    add_area_light("RimLight",  ( 0.45,  1.60, 1.15), (0.0, 0.0, 0.28), energy=48.0, size=1.0, color=(1.00, 0.95, 0.88))
    add_area_light("BackKey",   (-0.90,  1.50, 1.05), (0.0, 0.0, 0.22), energy=30.0, size=1.2, color=(0.98, 0.96, 0.92))

    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("RenderCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return scene, cam_obj


def _aim_camera(cam_obj, loc, target, lens=50.0):
    cam_obj.data.lens = lens
    cam_obj.location = Vector(loc)
    cam_obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def _render_to_array(scene, path, width, height):
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    arr = np.empty((height, width, 4), dtype=np.float32)
    img.pixels.foreach_get(arr.ravel())
    bpy.data.images.remove(img)
    return arr


def verify_and_render_glb():
    """Re-import exported .glb into a clean scene, verify specs, and render turnaround + detail views."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    assert len(mesh_objs) >= 1, "No mesh objects found in re-imported GLB!"

    total_tris = 0
    total_verts = 0
    all_pts = []
    for o in mesh_objs:
        mw = o.matrix_world
        m = o.data
        total_verts += len(m.vertices)
        total_tris += sum(len(p.vertices) - 2 for p in m.polygons)
        for v in m.vertices:
            all_pts.append(mw @ v.co)
        print(f"[VERIFY] Object '{o.name}': loc={tuple(round(c, 4) for c in o.location)}, "
              f"rot={tuple(round(c, 4) for c in o.rotation_euler)}, "
              f"scale={tuple(round(c, 4) for c in o.scale)}, "
              f"mats={[mt.name for mt in o.data.materials]}")

    xs = [p.x for p in all_pts]
    ys = [p.y for p in all_pts]
    zs = [p.z for p in all_pts]
    print(f"[VERIFY] Re-imported GLB totals: {total_verts} verts, {total_tris} tris")
    print(f"[VERIFY] Re-imported Bounds: "
          f"X=[{min(xs):.4f}, {max(xs):.4f}] ({max(xs)-min(xs):.4f}m), "
          f"Y=[{min(ys):.4f}, {max(ys):.4f}] ({max(ys)-min(ys):.4f}m), "
          f"Z=[{min(zs):.4f}, {max(zs):.4f}] ({max(zs)-min(zs):.4f}m)")
    print(f"[VERIFY] Embedded Images: {len(bpy.data.images)} -> "
          f"{[(im.name, im.size[0], im.size[1]) for im in bpy.data.images]}")

    scene, cam = _setup_studio_scene()
    tmp_dir = os.path.join(ASSET_DIR, "_tmp_renders")
    os.makedirs(tmp_dir, exist_ok=True)

    # Generously framed 4 true views (Z=0.00 bottom to Z=0.56 shoulder strap apex all fully inside frame!)
    views = [
        ("front", ( 0.00, -1.52, 0.34), (0.0, 0.0, 0.27), 44.0),
        ("side",  ( 1.52,  0.00, 0.34), (0.0, 0.0, 0.27), 44.0),
        ("back",  ( 0.00,  1.52, 0.34), (0.0, 0.0, 0.27), 44.0),
        ("iso34", (-1.18, -1.22, 0.80), (0.0, 0.0, 0.26), 44.0),
    ]
    tiles = {}
    for vname, loc, tgt, lens in views:
        _aim_camera(cam, loc, tgt, lens=lens)
        tpath = os.path.join(tmp_dir, f"{vname}.png")
        tiles[vname] = _render_to_array(scene, tpath, 640, 360)

    # Composite 2x2 grid (Top-Left: Front, Top-Right: Side, Bot-Left: Back, Bot-Right: Elevated 3/4)
    grid = np.ones((720, 1280, 4), dtype=np.float32)
    grid[360:720, 0:640, :]    = tiles["front"]
    grid[360:720, 640:1280, :] = tiles["side"]
    grid[0:360,   0:640, :]    = tiles["back"]
    grid[0:360,   640:1280, :] = tiles["iso34"]
    grid[358:362, :, :3] = 0.22
    grid[:, 638:642, :3] = 0.22

    out_img = bpy.data.images.new("Turnaround_Composite", width=1280, height=720, alpha=True)
    out_img.pixels.foreach_set(grid.ravel())
    out_img.filepath_raw = TURNAROUND_PATH
    out_img.file_format = 'PNG'
    out_img.save()
    bpy.data.images.remove(out_img)
    print(f"[RENDER] Saved turnaround -> {TURNAROUND_PATH}")

    # Close-up Detail Render (1280x720):
    # Shows twin handles + grip wrap with snaps, top zipper + leather pull tab,
    # vertical strap stitching + rivets + rectangular rings, side D-ring + swivel hook, & leather patina!
    _aim_camera(cam, (-0.56, -0.60, 0.43), (-0.09, -0.01, 0.26), lens=54.0)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.filepath = DETAIL_PATH
    bpy.ops.render.render(write_still=True)
    print(f"[RENDER] Saved detail close-up -> {DETAIL_PATH}")

    for vname, _, _, _ in views:
        tpath = os.path.join(tmp_dir, f"{vname}.png")
        if os.path.exists(tpath):
            os.remove(tpath)
    try:
        os.rmdir(tmp_dir)
    except OSError:
        pass


if __name__ == "__main__":
    build_bolso_cuero()
    verify_and_render_glb()
    print("[DONE] All build, export, verify, and render steps succeeded.")
