"""
Procedural 3D Builder: Brazos y Manos (Agarre de Moto)
Built 100% from scratch in Blender 5.3 with articulated finger + clavicle rig,
PBR textures, and 3 animation actions/poses:
  1. Neutral_Open  - Mano abierta y brazo neutro (matches reference turnaround)
  2. Fist_Closed   - Mano cerrada (brazo neutro)
  3. Moto_Grip     - Posicion de hombros, brazos y mano cerrada de agarre de moto

Outputs:
  - assets/brazos_moto/brazos_moto.blend
  - assets/models/brazos_moto.glb
  - Verification renders via --render-dir <path>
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
from mathutils import Vector, Matrix, Euler, Quaternion

# ---------------------------------------------------------------------------
# PATHS & CONVENTIONS
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
BLEND_PATH = os.path.join(SCRIPT_DIR, "brazos_moto.blend")
GLB_PATH = os.path.join(REPO_ROOT, "assets", "models", "brazos_moto.glb")

# Coordinate convention (matches src/humanoid.js & build_personaje_anuel.py):
#   Character faces -Y in Blender (+Z in Three.js via export_yup=True).
#   L = -X (viewer's left in front view), R = +X (viewer's right in front view).
#   Z is up (shoulders ~1.48 m, elbows ~1.20 m, wrists ~0.935 m, tips ~0.76 m).


# ---------------------------------------------------------------------------
# MATH & PNG UTILITIES
# ---------------------------------------------------------------------------
def clamp(x, a, b):
    return max(a, min(b, x))


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(edge0, edge1, x):
    if abs(edge1 - edge0) <= 1e-9:
        return 1.0 if x >= edge1 else 0.0
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def save_png(filepath, arr_uint8):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    arr = np.ascontiguousarray(arr_uint8, dtype=np.uint8)
    h, w, c = arr.shape
    color_type = 6 if c == 4 else 2
    raw_rows = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    ihdr = struct.pack("!IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw_rows, level=6))
        + chunk(b"IEND", b"")
    )
    with open(filepath, "wb") as f:
        f.write(png_bytes)


def fbm2d(u, v, seed=0, octaves=4):
    """Fast tileable procedural value noise in [0, 1]."""
    out = np.zeros_like(u, dtype=np.float32)
    amp = 0.5
    freq = 1.0
    norm = 0.0
    for i in range(octaves):
        p = seed * 13.37 + i * 7.13
        n = (
            np.sin((u * freq + p) * 2.0 * math.pi)
            * np.cos((v * freq - p * 0.7) * 2.0 * math.pi)
        )
        n2 = np.sin(((u + v) * freq * 1.414 + p * 1.3) * 2.0 * math.pi)
        out += amp * (0.5 + 0.25 * n + 0.25 * n2)
        norm += amp
        amp *= 0.5
        freq *= 2.0
    return np.clip(out / max(norm, 1e-6), 0.0, 1.0)


def hash_noise(h, w, scale, seed=0):
    rng = np.random.default_rng(seed)
    gh = max(2, h // scale)
    gw = max(2, w // scale)
    grid = rng.random((gh, gw), dtype=np.float32)
    # Bilinear upsample
    ys = np.linspace(0, gh, h, endpoint=False)
    xs = np.linspace(0, gw, w, endpoint=False)
    y0 = np.floor(ys).astype(np.int32) % gh
    x0 = np.floor(xs).astype(np.int32) % gw
    y1 = (y0 + 1) % gh
    x1 = (x0 + 1) % gw
    fy = (ys - np.floor(ys)).astype(np.float32)[:, None]
    fx = (xs - np.floor(xs)).astype(np.float32)[None, :]
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    top = grid[y0[:, None], x0[None, :]] * (1.0 - fx) + grid[y0[:, None], x1[None, :]] * fx
    bot = grid[y1[:, None], x0[None, :]] * (1.0 - fx) + grid[y1[:, None], x1[None, :]] * fx
    return top * (1.0 - fy) + bot * fy


def height_to_normal(height, strength=3.0):
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nz = np.ones_like(height)
    nx = -gx
    ny = -gy
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5),
        (ny * inv_len * 0.5 + 0.5),
        (nz * inv_len * 0.5 + 0.5),
    ], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------
# PROCEDURAL PBR TEXTURES
# ---------------------------------------------------------------------------
def generate_textures():
    os.makedirs(TEX_DIR, exist_ok=True)
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # 1. Dark charcoal cotton fleece sweatshirt sleeve fabric
    n1 = hash_noise(size, size, 32, seed=11)
    n2 = hash_noise(size, size, 12, seed=23)
    n3 = hash_noise(size, size, 4, seed=37)
    weave = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 128.0) * np.sin(yy * 2.0 * math.pi * 128.0)
    fleece = 0.45 * n1 + 0.30 * n2 + 0.15 * n3 + 0.10 * weave

    # Subtle organic cotton fleece variation (no horizontal puffer stripes!)
    # Use soft low-frequency blotches + subtle diagonal drapery instead of repeating horizontal bands
    drape = (
        0.5
        + 0.22 * (n1 - 0.5)
        + 0.14 * np.sin((xx * 2.0 + yy * 1.5 + 0.4 * n1) * 2.0 * math.pi)
    )
    drape = np.clip(drape, 0.0, 1.0)

    base_val = 0.205 + 0.065 * (fleece - 0.5) + 0.032 * (drape - 0.5)
    # Slight cool charcoal tint matching reference
    sleeve_rgb = np.stack([
        base_val * 0.98,
        base_val * 0.99,
        base_val * 1.02,
    ], axis=-1)
    sleeve_rgb = np.clip(sleeve_rgb * 255.0, 0, 255).astype(np.uint8)
    save_png(os.path.join(TEX_DIR, "sleeve_albedo.png"), sleeve_rgb)

    sleeve_h = 0.45 * weave + 0.35 * n3 + 0.20 * n2
    save_png(os.path.join(TEX_DIR, "sleeve_normal.png"), height_to_normal(sleeve_h, strength=1.5))

    sleeve_rough = np.clip(0.86 + 0.08 * (n2 - 0.5) - 0.04 * (drape - 0.5), 0.76, 0.96)
    save_png(os.path.join(TEX_DIR, "sleeve_roughness.png"), np.repeat((sleeve_rough * 255).astype(np.uint8)[:, :, None], 3, axis=-1))

    # 2. Ribbed knit wrist cuff & collar trim texture
    rib_wave = 0.5 + 0.5 * np.cos(xx * 2.0 * math.pi * 44.0)
    rib_sharp = np.power(rib_wave, 0.75)
    micro_rib = 0.5 + 0.5 * np.sin(yy * 2.0 * math.pi * 96.0 + rib_wave * 0.8)
    cuff_n = hash_noise(size, size, 8, seed=55)
    cuff_val = 0.15 + 0.105 * rib_sharp + 0.025 * (micro_rib - 0.5) + 0.02 * (cuff_n - 0.5)
    cuff_rgb = np.stack([
        cuff_val * 0.97,
        cuff_val * 0.98,
        cuff_val * 1.02,
    ], axis=-1)
    save_png(os.path.join(TEX_DIR, "cuff_albedo.png"), np.clip(cuff_rgb * 255.0, 0, 255).astype(np.uint8))

    cuff_h = 0.78 * rib_sharp + 0.16 * micro_rib + 0.06 * cuff_n
    save_png(os.path.join(TEX_DIR, "cuff_normal.png"), height_to_normal(cuff_h, strength=6.5))

    # 3. Warm realistic human skin texture
    sn1 = hash_noise(size, size, 48, seed=71)
    sn2 = hash_noise(size, size, 16, seed=83)
    sn3 = hash_noise(size, size, 4, seed=97)
    pores = 0.5 * sn2 + 0.5 * sn3
    # Warm realistic peach-tan skin matching reference image (richer saturation under studio light)
    r = 0.80 + 0.055 * (sn1 - 0.5) + 0.025 * (pores - 0.5)
    g = 0.53 + 0.045 * (sn1 - 0.5) + 0.020 * (pores - 0.5)
    b = 0.39 + 0.038 * (sn1 - 0.5) + 0.018 * (pores - 0.5)
    # Soft blush modulation along V (slightly rosier toward tips/knuckles)
    blush = np.clip((yy - 0.52) / 0.48, 0.0, 1.0)
    r += 0.035 * blush
    g -= 0.032 * blush
    b -= 0.030 * blush
    skin_rgb = np.clip(np.stack([r, g, b], axis=-1) * 255.0, 0, 255).astype(np.uint8)
    save_png(os.path.join(TEX_DIR, "skin_albedo.png"), skin_rgb)

    skin_rough = np.clip(0.56 + 0.10 * (pores - 0.5) - 0.05 * blush, 0.40, 0.72)
    save_png(os.path.join(TEX_DIR, "skin_roughness.png"), np.repeat((skin_rough * 255).astype(np.uint8)[:, :, None], 3, axis=-1))


# ---------------------------------------------------------------------------
# MATERIALS
# ---------------------------------------------------------------------------
def load_image(path, colorspace="sRGB"):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_material(name, albedo_path, normal_path=None, roughness_path=None,
                      roughness_val=0.8, normal_strength=0.8, sss=0.0, specular=0.35):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (500, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular

    tex_coord = nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-700, 0)

    albedo_node = nodes.new("ShaderNodeTexImage")
    albedo_node.location = (-360, 240)
    albedo_node.image = load_image(albedo_path, "sRGB")
    links.new(tex_coord.outputs["UV"], albedo_node.inputs["Vector"])
    links.new(albedo_node.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_path and os.path.exists(roughness_path):
        rough_node = nodes.new("ShaderNodeTexImage")
        rough_node.location = (-360, -20)
        rough_node.image = load_image(roughness_path, "Non-Color")
        links.new(tex_coord.outputs["UV"], rough_node.inputs["Vector"])
        links.new(rough_node.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = roughness_val

    if normal_path and os.path.exists(normal_path):
        norm_img = nodes.new("ShaderNodeTexImage")
        norm_img.location = (-360, -300)
        norm_img.image = load_image(normal_path, "Non-Color")
        links.new(tex_coord.outputs["UV"], norm_img.inputs["Vector"])

        norm_map = nodes.new("ShaderNodeNormalMap")
        norm_map.location = (-80, -300)
        norm_map.inputs["Strength"].default_value = normal_strength
        links.new(norm_img.outputs["Color"], norm_map.inputs["Color"])
        links.new(norm_map.outputs["Normal"], bsdf.inputs["Normal"])

    if sss > 0.0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = sss
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.012
        if "Subsurface Radius" in bsdf.inputs:
            bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.22)

    return mat


def make_solid_material(name, color, roughness=0.5, specular=0.45, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    return mat


def create_materials():
    sleeve_mat = make_pbr_material(
        "Mat_Sleeve_Charcoal",
        os.path.join(TEX_DIR, "sleeve_albedo.png"),
        os.path.join(TEX_DIR, "sleeve_normal.png"),
        os.path.join(TEX_DIR, "sleeve_roughness.png"),
        normal_strength=0.65,
        specular=0.18,
    )
    cuff_mat = make_pbr_material(
        "Mat_Cuff_Ribbed",
        os.path.join(TEX_DIR, "cuff_albedo.png"),
        os.path.join(TEX_DIR, "cuff_normal.png"),
        roughness_val=0.88,
        normal_strength=0.95,
        specular=0.14,
    )
    skin_mat = make_pbr_material(
        "Mat_Skin_Hand",
        os.path.join(TEX_DIR, "skin_albedo.png"),
        None,
        os.path.join(TEX_DIR, "skin_roughness.png"),
        sss=0.18,
        specular=0.38,
    )
    nail_mat = make_solid_material("Mat_Fingernail", (0.76, 0.56, 0.47), roughness=0.32, specular=0.45)
    lining_mat = make_solid_material("Mat_Sleeve_Lining", (0.075, 0.075, 0.082), roughness=0.95, specular=0.05)
    grip_mat = make_solid_material("Mat_Handlebar_Rubber", (0.10, 0.10, 0.11), roughness=0.72, specular=0.25)
    metal_mat = make_solid_material("Mat_Handlebar_Chrome", (0.72, 0.74, 0.78), roughness=0.22, metallic=0.95)
    return {
        "sleeve": sleeve_mat,
        "cuff": cuff_mat,
        "skin": skin_mat,
        "nail": nail_mat,
        "lining": lining_mat,
        "grip": grip_mat,
        "metal": metal_mat,
    }


# ---------------------------------------------------------------------------
# GEOMETRY HELPERS (LOFTED TUBES, UV, SMOOTHING, WEIGHTS)
# ---------------------------------------------------------------------------
def build_basis_frame(tangent):
    t = tangent.normalized()
    ref = Vector((0.0, -1.0, 0.0)) if abs(t.dot(Vector((0.0, -1.0, 0.0)))) < 0.92 else Vector((1.0, 0.0, 0.0))
    n = (ref - t * ref.dot(t)).normalized()
    b = t.cross(n).normalized()
    return n, b


def link_obj(obj, collection=None):
    col = collection or bpy.context.scene.collection
    if obj.name not in col.objects:
        col.objects.link(obj)
    return obj


def set_smooth(obj):
    if obj.type != "MESH":
        return
    mesh = obj.data
    n_polys = len(mesh.polygons)
    if n_polys > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * n_polys)
    mesh.update()


def assign_weights_dict(obj, bone_names, weight_fn):
    """Deterministically assigns vertex group weights from a callback."""
    groups = {}
    for name in bone_names:
        vg = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
        groups[name] = vg
    for v in obj.data.vertices:
        wmap = weight_fn(v.co)
        total = sum(max(0.0, val) for val in wmap.values())
        if total <= 1e-8:
            continue
        for bname, w in wmap.items():
            if w > 1e-4 and bname in groups:
                groups[bname].add([v.index], w / total, "REPLACE")


# ---------------------------------------------------------------------------
# SLEEVE, RAGLAN SHOULDER, COLLAR TRIM & RIBBED CUFF
# ---------------------------------------------------------------------------
def sleeve_centerline_and_radii(t, side_sign):
    """
    Parametric centerline from raglan neck edge (t=0.0) -> shoulder -> elbow -> wrist cuff (t=1.0).
    Returns (pos: Vector, rx: float [medial-lateral], ry: float [front-back], roll_extra: float).
    side_sign: -1 for L, +1 for R.
    """
    # Key control points inspired directly by the 3 reference views (FRONT, SIDE, BACK)
    pts = [
        (0.00, 0.125,  0.000, 1.605, 0.044, 0.068),  # High raglan collar edge
        (0.08, 0.168, -0.004, 1.568, 0.056, 0.082),  # Upper raglan slope
        (0.18, 0.228, -0.004, 1.522, 0.068, 0.090),  # Shoulder ridge / deltoid top
        (0.28, 0.268,  0.000, 1.455, 0.070, 0.085),  # Mid deltoid
        (0.38, 0.282,  0.006, 1.375, 0.066, 0.074),  # Upper biceps
        (0.50, 0.296,  0.016, 1.280, 0.062, 0.067),  # Lower biceps
        (0.60, 0.305,  0.022, 1.198, 0.058, 0.064),  # Elbow crook (bowed outward & slightly back)
        (0.72, 0.302,  0.002, 1.112, 0.056, 0.059),  # Upper forearm
        (0.84, 0.294, -0.024, 1.032, 0.054, 0.056),  # Mid forearm
        (0.93, 0.288, -0.044, 0.978, 0.058, 0.058),  # Soft fabric blouse/gather above cuff
        (0.97, 0.286, -0.050, 0.956, 0.050, 0.050),  # Transition into cuff
        (1.00, 0.285, -0.055, 0.942, 0.042, 0.042),  # Top edge of ribbed cuff
    ]
    # Piecewise smooth interpolation (Catmull-Rom-like via cubic blend)
    i = 0
    for k in range(len(pts) - 1):
        if pts[k][0] <= t <= pts[k + 1][0]:
            i = k
            break
    t0, x0, y0, z0, rx0, ry0 = pts[i]
    t1, x1, y1, z1, rx1, ry1 = pts[i + 1]
    u = clamp((t - t0) / max(t1 - t0, 1e-6), 0.0, 1.0)
    us = u * u * (3.0 - 2.0 * u)
    pos = Vector((
        side_sign * lerp(x0, x1, us),
        lerp(y0, y1, us),
        lerp(z0, z1, us),
    ))
    rx = lerp(rx0, rx1, us)
    ry = lerp(ry0, ry1, us)
    return pos, rx, ry


def build_sleeve_assembly(side_name, side_sign, mats, collection):
    """Creates Sleeve, Collar Trim, and Ribbed Cuff meshes for one side (L or R)."""
    # 1. SLEEVE BODY
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_rings = 46
    n_seg = 32
    rings = []

    for r in range(n_rings):
        t = r / (n_rings - 1)
        center, rx, ry = sleeve_centerline_and_radii(t, side_sign)
        t_prev = max(0.0, t - 0.015)
        t_next = min(1.0, t + 0.015)
        c_prev, _, _ = sleeve_centerline_and_radii(t_prev, side_sign)
        c_next, _, _ = sleeve_centerline_and_radii(t_next, side_sign)
        tangent = (c_next - c_prev).normalized()

        # Frame oriented cleanly so front/back & inner/outer folds match reference
        # At shoulder/collar edge, keep X tilt smooth so raglan opening looks crisp
        n_vec, b_vec = build_basis_frame(tangent)
        if side_sign < 0:
            b_vec = -b_vec  # mirror angle phase cleanly

        ring_verts = []
        for s in range(n_seg):
            ang = 2.0 * math.pi * s / n_seg
            ca = math.cos(ang)
            sa = math.sin(ang)

            # Elliptical cross-section aligned with world front/back (y) and lateral (x)
            # Smooth cotton sweatshirt fabric folds: gentle longitudinal drape, soft elbow creases,
            # subtle diagonal forearm wrinkles, and soft fabric blouse above cuff (NO puffer rings!)
            elbow_mask = math.exp(-((t - 0.59) / 0.14) ** 2)
            inner_elbow = 0.5 * (1.0 + ca)  # smooth cosine blend (no hard horizontal pinch line!)
            inner_elbow = inner_elbow * inner_elbow
            forearm_mask = math.exp(-((t - 0.78) / 0.14) ** 2)
            blouse_mask = math.exp(-((t - 0.918) / 0.052) ** 2)
            shoulder_mask = math.exp(-((t - 0.28) / 0.15) ** 2)
            collar_fade = smoothstep(0.0, 0.14, t)

            fold = 0.0
            # Soft longitudinal/diagonal drapery along shoulder & biceps
            fold += 0.0026 * shoulder_mask * math.sin(ang * 2.0 + t * 8.0 + side_sign * 0.5)
            fold += 0.0018 * math.sin(ang * 3.0 - t * 6.0 + side_sign * 0.8) * collar_fade
            # Smooth inner-elbow creases
            fold += 0.0032 * elbow_mask * inner_elbow * (
                0.65 * math.sin(t * 28.0 + sa * 1.1) + 0.35 * math.cos(ang * 2.0 + t * 14.0)
            )
            # Soft diagonal forearm folds
            fold += 0.0022 * forearm_mask * math.sin(ang * 2.0 - t * 14.0 + 0.7 * ca)
            # Single soft gentle blouse puff right above ribbed cuff
            fold += 0.0040 * blouse_mask * (0.78 + 0.22 * math.sin(ang * 2.0 + 0.6))
            # Very subtle raglan shoulder seam indentation
            seam_dist = t - (0.22 + 0.025 * ca)
            seam_ridge = -0.0010 * math.exp(-((seam_dist) / 0.014) ** 2)
            fold = (fold + seam_ridge) * collar_fade

            # Extra volume along outer curve of upper arm, flat/curved inner raglan edge
            local_n = ca * (ry + fold)
            local_b = sa * (rx + fold)

            # Slight forward slope of the top raglan collar opening (matches side view)
            pos = center + n_vec * local_n + b_vec * local_b
            if t < 0.12:
                pos.z += (0.12 - t) / 0.12 * (-0.018 * ca)
                # Tuck inner edge slightly inward so collar forms that clean diagonal slice
                inner_bias = max(0.0, -sa)
                pos.x -= side_sign * (0.12 - t) / 0.12 * 0.014 * inner_bias

            v = bm.verts.new(pos)
            ring_verts.append(v)
        rings.append(ring_verts)

    for r in range(n_rings - 1):
        v0 = r / (n_rings - 1)
        v1 = (r + 1) / (n_rings - 1)
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            u0 = s / n_seg
            u1 = (s + 1) / n_seg
            f = bm.faces.new((rings[r][s], rings[r][sn], rings[r + 1][sn], rings[r + 1][s]))
            f.material_index = 0
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    # Dark inner shoulder lining cap recessed slightly inside so there are no backface holes
    top_ring = rings[0]
    top_center = sum((v.co for v in top_ring), Vector()) / len(top_ring)
    inward_dir = Vector((side_sign * 0.018, 0.0, -0.025))
    inner_ring = []
    for v in top_ring:
        p = lerp(v.co, top_center, 0.18) + inward_dir
        inner_ring.append(bm.verts.new(p))
    inner_center = bm.verts.new(top_center + inward_dir * 1.8)
    for s in range(n_seg):
        sn = (s + 1) % n_seg
        f1 = bm.faces.new((top_ring[sn], top_ring[s], inner_ring[s], inner_ring[sn]))
        f1.material_index = 1
        f2 = bm.faces.new((inner_ring[sn], inner_ring[s], inner_center))
        f2.material_index = 1

    # Bottom lip closure into cuff
    bot_ring = rings[-1]
    bot_center = sum((v.co for v in bot_ring), Vector()) / len(bot_ring)
    bot_v = bm.verts.new(bot_center + Vector((0.0, 0.0, -0.012)))
    for s in range(n_seg):
        sn = (s + 1) % n_seg
        f = bm.faces.new((bot_ring[s], bot_ring[sn], bot_v))
        f.material_index = 1

    top_pts = [v.co.copy() for v in top_ring]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Sleeve_{side_name}")
    bm.to_mesh(mesh)
    bm.free()

    sleeve_obj = bpy.data.objects.new(f"Sleeve_{side_name}", mesh)
    sleeve_obj.data.materials.append(mats["sleeve"])
    sleeve_obj.data.materials.append(mats["lining"])
    set_smooth(sleeve_obj)
    link_obj(sleeve_obj, collection)

    # 2. RIBBED COLLAR TRIM (matches dark ribbed diagonal neck band in reference)
    bm_col = bmesh.new()
    uv_col = bm_col.loops.layers.uv.new("UVMap")
    c_mid = sum(top_pts, Vector()) / len(top_pts)
    neck_dir = Vector((-side_sign * 0.65, 0.0, 0.76)).normalized()
    col_rings = []
    col_profile = [
        (0.00, 0.99),
        (0.006, 1.035),
        (0.016, 1.045),
        (0.022, 1.01),
        (0.020, 0.93),
    ]
    for offset, scale in col_profile:
        ring = []
        for p in top_pts:
            rel = p - c_mid
            np_co = c_mid + rel * scale + neck_dir * offset
            ring.append(bm_col.verts.new(np_co))
        col_rings.append(ring)
    for r in range(len(col_rings) - 1):
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            f = bm_col.faces.new((col_rings[r][s], col_rings[r][sn], col_rings[r + 1][sn], col_rings[r + 1][s]))
            f.loops[0][uv_col].uv = (s / n_seg, r / 4.0)
            f.loops[1][uv_col].uv = ((s + 1) / n_seg, r / 4.0)
            f.loops[2][uv_col].uv = ((s + 1) / n_seg, (r + 1) / 4.0)
            f.loops[3][uv_col].uv = (s / n_seg, (r + 1) / 4.0)
    bmesh.ops.recalc_face_normals(bm_col, faces=bm_col.faces)
    col_mesh = bpy.data.meshes.new(f"CollarTrim_{side_name}")
    bm_col.to_mesh(col_mesh)
    bm_col.free()
    col_obj = bpy.data.objects.new(f"CollarTrim_{side_name}", col_mesh)
    col_obj.data.materials.append(mats["cuff"])
    set_smooth(col_obj)
    link_obj(col_obj, collection)

    # 3. RIBBED WRIST CUFF (with physical vertical rib geometry + high-detail normal map)
    bm_cuff = bmesh.new()
    uv_cuff = bm_cuff.loops.layers.uv.new("UVMap")
    cuff_top, _, _ = sleeve_centerline_and_radii(1.0, side_sign)
    cuff_prev, _, _ = sleeve_centerline_and_radii(0.95, side_sign)
    cuff_axis = (cuff_top - cuff_prev).normalized()
    # Slight downward continuation toward wrist
    cuff_axis = (cuff_axis * 0.7 + Vector((0.0, -0.18, -0.98)) * 0.3).normalized()
    cn, cb = build_basis_frame(cuff_axis)

    cuff_len = 0.056
    cuff_seg = 48
    cuff_prof = [
        (-0.008, 0.044, 0.044),  # slightly tucked inside sleeve blouse
        ( 0.000, 0.043, 0.043),
        ( 0.016, 0.041, 0.041),
        ( 0.036, 0.038, 0.038),
        ( 0.050, 0.0355, 0.0365),
        ( 0.056, 0.0345, 0.0355),  # rounded lower lip
        ( 0.056, 0.0285, 0.0315),  # thickness return around wrist
    ]
    cuff_rings = []
    for r_idx, (dist, rx, ry) in enumerate(cuff_prof):
        center = cuff_top + cuff_axis * dist
        ring = []
        rib_amp = 0.0011 if 1 <= r_idx <= 5 else 0.0
        for s in range(cuff_seg):
            ang = 2.0 * math.pi * s / cuff_seg
            rib = rib_amp * math.cos(ang * 24.0)
            p = center + cn * (math.cos(ang) * (ry + rib)) + cb * (math.sin(ang) * (rx + rib))
            ring.append(bm_cuff.verts.new(p))
        cuff_rings.append(ring)

    for r in range(len(cuff_rings) - 1):
        for s in range(cuff_seg):
            sn = (s + 1) % cuff_seg
            f = bm_cuff.faces.new((cuff_rings[r][s], cuff_rings[r][sn], cuff_rings[r + 1][sn], cuff_rings[r + 1][s]))
            f.loops[0][uv_cuff].uv = (s / cuff_seg, r / (len(cuff_rings) - 1))
            f.loops[1][uv_cuff].uv = ((s + 1) / cuff_seg, r / (len(cuff_rings) - 1))
            f.loops[2][uv_cuff].uv = ((s + 1) / cuff_seg, (r + 1) / (len(cuff_rings) - 1))
            f.loops[3][uv_cuff].uv = (s / cuff_seg, (r + 1) / (len(cuff_rings) - 1))

    bmesh.ops.recalc_face_normals(bm_cuff, faces=bm_cuff.faces)
    cuff_mesh = bpy.data.meshes.new(f"Cuff_{side_name}")
    bm_cuff.to_mesh(cuff_mesh)
    bm_cuff.free()
    cuff_obj = bpy.data.objects.new(f"Cuff_{side_name}", cuff_mesh)
    cuff_obj.data.materials.append(mats["cuff"])
    set_smooth(cuff_obj)
    link_obj(cuff_obj, collection)

    cuff_end = cuff_top + cuff_axis * cuff_len
    return sleeve_obj, col_obj, cuff_obj, cuff_end, cuff_axis


# ---------------------------------------------------------------------------
# ANATOMICAL HAND (PALM + 4 FINGERS + THUMB + FINGERNAILS)
# ---------------------------------------------------------------------------
def build_hand_assembly(side_name, side_sign, mats, collection, cuff_end=None, cuff_axis=None):
    """
    Builds a clean, smooth anatomical human hand emerging from the wrist cuff.
    Rest orientation:
      - Wrist at top, hand extends downward along -Z (with slight forward tilt -Y).
      - Palm faces INWARD (-side_sign * X) toward the body.
      - Thumb is on the FORWARD edge (-Y).
      - Matches VISTA FRONTAL, VISTA LATERAL, VISTA TRASERA in the reference image.
    Returns (hand_obj, hand_joints_dict).
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Anchor wrist directly at the exact center of the ribbed cuff opening
    wrist = (cuff_end - cuff_axis * 0.004) if (cuff_end is not None and cuff_axis is not None) else Vector((side_sign * 0.285, -0.056, 0.892))
    # Local hand basis:
    #   forward_dir (radial / thumb side) = -Y slightly down
    #   palm_normal (inward toward torso) = -side_sign * X
    #   down_dir (toward fingertips)      = -Z slightly forward
    down_dir = Vector((0.0, -0.14, -0.99)).normalized()
    palm_in = Vector((-side_sign, 0.0, 0.0)).normalized()
    # Ensure orthogonality
    thumb_dir = down_dir.cross(palm_in).normalized()
    if thumb_dir.y > 0:
        thumb_dir = -thumb_dir  # thumb points toward -Y (front)

    def hpt(d_down, d_thumb, d_in):
        return wrist + down_dir * d_down + thumb_dir * d_thumb + palm_in * d_in

    # 1. WRIST + PALM LOFT (smooth rounded rectangular cross-section)
    palm_rings = []
    # (d_down, half_width_thumb_pinky, half_thick_palm_back, center_thumb, center_in)
    palm_prof = [
        (-0.028, 0.028, 0.021,  0.000,  0.000),  # inside cuff
        ( 0.000, 0.030, 0.021,  0.000,  0.000),  # wrist crease
        ( 0.024, 0.037, 0.020,  0.003,  0.001),  # carpal widen
        ( 0.050, 0.043, 0.019,  0.004,  0.002),  # mid palm (thenar fullness)
        ( 0.078, 0.044, 0.017,  0.002,  0.001),  # MCP bridge
        ( 0.095, 0.043, 0.014,  0.000,  0.000),  # knuckle line
        ( 0.104, 0.039, 0.010, -0.001, -0.001),  # soft web closure
    ]
    p_seg = 24
    for r_idx, (dd, hw, ht, ct, ci) in enumerate(palm_prof):
        ring = []
        for s in range(p_seg):
            ang = 2.0 * math.pi * s / p_seg
            ca = math.cos(ang)  # thumb (+1) <-> pinky (-1)
            sa = math.sin(ang)  # palm_in (+1) <-> dorsal (-1)
            # Superellipse rounding so palm feels naturally flat yet soft
            sq_c = math.copysign(abs(ca) ** 0.78, ca)
            sq_s = math.copysign(abs(sa) ** 0.72, sa)
            # Subtle thenar eminence (thumb pad bulge on inner palm, radial side)
            thenar = 0.0
            if sa > 0.1 and ca > 0.05 and 0.018 <= dd <= 0.078:
                t_dd = math.sin((dd - 0.018) / 0.060 * math.pi)
                thenar = 0.0085 * t_dd * ca * sa
            # Subtle knuckle ridge on dorsal side near dd=0.090
            knuckle = 0.0
            if sa < -0.15 and 0.078 <= dd <= 0.100:
                knuckle = 0.0026 * (0.5 + 0.5 * math.cos(ca * math.pi * 3.5)) * (-sa)
            p = hpt(dd, ct + sq_c * hw, ci + sq_s * ht + thenar - knuckle)
            ring.append(bm.verts.new(p))
        palm_rings.append(ring)

    for r in range(len(palm_rings) - 1):
        v0 = r / (len(palm_rings) - 1) * 0.55
        v1 = (r + 1) / (len(palm_rings) - 1) * 0.55
        for s in range(p_seg):
            sn = (s + 1) % p_seg
            f = bm.faces.new((palm_rings[r][s], palm_rings[r][sn], palm_rings[r + 1][sn], palm_rings[r + 1][s]))
            f.material_index = 0
            f.loops[0][uv_layer].uv = (s / p_seg, v0)
            f.loops[1][uv_layer].uv = ((s + 1) / p_seg, v0)
            f.loops[2][uv_layer].uv = ((s + 1) / p_seg, v1)
            f.loops[3][uv_layer].uv = (s / p_seg, v1)

    # Cap top wrist & bottom palm web
    top_p_c = bm.verts.new(hpt(-0.028, 0.0, 0.0))
    for s in range(p_seg):
        sn = (s + 1) % p_seg
        bm.faces.new((palm_rings[0][sn], palm_rings[0][s], top_p_c)).material_index = 0
    bot_p_c = bm.verts.new(hpt(0.107, -0.001, -0.001))
    for s in range(p_seg):
        sn = (s + 1) % p_seg
        bm.faces.new((palm_rings[-1][s], palm_rings[-1][sn], bot_p_c)).material_index = 0

    # Helper to loft a finger tube + dorsal fingernail plate
    def add_finger(joints_world, radii_x, radii_y, nail_mat_idx=1, seg=14):
        """
        joints_world: list of 4 Vector points [base_mcp, pip, dip, tip]
        radii_x: lateral (thumb-pinky) radius per joint
        radii_y: dorsal-palmar radius per joint
        """
        # Interpolate smoothly into 11 rings along the finger
        samples = []
        for seg_idx in range(3):
            p0 = joints_world[seg_idx]
            p1 = joints_world[seg_idx + 1]
            rx0, rx1 = radii_x[seg_idx], radii_x[seg_idx + 1]
            ry0, ry1 = radii_y[seg_idx], radii_y[seg_idx + 1]
            steps = 3 if seg_idx < 2 else 4
            for k in range(steps):
                u = k / steps
                # Slight knuckle swelling right at joint start/end
                swell = 1.0 + 0.07 * math.cos(u * 2.0 * math.pi) if seg_idx > 0 or u > 0.3 else 1.0
                samples.append((lerp(p0, p1, u), lerp(rx0, rx1, u) * swell, lerp(ry0, ry1, u) * swell, seg_idx + u))
        samples.append((joints_world[-1], radii_x[-1] * 0.65, radii_y[-1] * 0.65, 3.0))

        f_rings = []
        for idx, (pos, rx, ry, t_f) in enumerate(samples):
            if idx == 0:
                tang = (samples[1][0] - pos).normalized()
            elif idx == len(samples) - 1:
                tang = (pos - samples[idx - 1][0]).normalized()
            else:
                tang = (samples[idx + 1][0] - samples[idx - 1][0]).normalized()
            # Keep dorsal aligned to -palm_in (for fingers) or outward
            n_ref = -palm_in
            n_d = (n_ref - tang * n_ref.dot(tang))
            if n_d.length < 1e-5:
                n_d = thumb_dir
            else:
                n_d.normalize()
            b_d = tang.cross(n_d).normalized()
            ring = []
            for s in range(seg):
                ang = 2.0 * math.pi * s / seg
                # ca = +1 is dorsal (nail side)
                ca = math.cos(ang)
                sa = math.sin(ang)
                # Slightly flatter palmar pad
                r_n = ry * (1.0 if ca >= 0 else 0.94)
                p = pos + n_d * (ca * r_n) + b_d * (sa * rx)
                ring.append(bm.verts.new(p))
            f_rings.append(ring)

        for r in range(len(f_rings) - 1):
            t0 = samples[r][3]
            t1 = samples[r + 1][3]
            for s in range(seg):
                sn = (s + 1) % seg
                ang_mid = 2.0 * math.pi * (s + 0.5) / seg
                is_nail = (t0 >= 2.38 and t1 <= 3.05 and math.cos(ang_mid) > 0.52)
                f = bm.faces.new((f_rings[r][s], f_rings[r][sn], f_rings[r + 1][sn], f_rings[r + 1][s]))
                f.material_index = nail_mat_idx if is_nail else 0
                u0 = s / seg
                u1 = (s + 1) / seg
                f.loops[0][uv_layer].uv = (u0, 0.55 + t0 * 0.14)
                f.loops[1][uv_layer].uv = (u1, 0.55 + t0 * 0.14)
                f.loops[2][uv_layer].uv = (u1, 0.55 + t1 * 0.14)
                f.loops[3][uv_layer].uv = (u0, 0.55 + t1 * 0.14)

        tip_dir = (joints_world[-1] - joints_world[-2]).normalized()
        tip_v = bm.verts.new(joints_world[-1] + tip_dir * (radii_y[-1] * 0.58))
        for s in range(seg):
            sn = (s + 1) % seg
            f = bm.faces.new((f_rings[-1][s], f_rings[-1][sn], tip_v))
            f.material_index = 0

    # Define anatomically accurate 4 finger chains in clean straight-ish rest pose
    # (gentle natural curl will be applied in Neutral_Open pose action!)
    finger_specs = {
        "index":  ( 0.030, 0.088, [0.044, 0.025, 0.021], [0.0102, 0.0086, 0.0076, 0.0066], [0.0098, 0.0082, 0.0072, 0.0060]),
        "middle": ( 0.009, 0.092, [0.048, 0.028, 0.022], [0.0106, 0.0088, 0.0078, 0.0068], [0.0102, 0.0085, 0.0074, 0.0062]),
        "ring":   (-0.012, 0.089, [0.045, 0.026, 0.021], [0.0100, 0.0083, 0.0074, 0.0064], [0.0096, 0.0080, 0.0070, 0.0058]),
        "pinky":  (-0.032, 0.082, [0.035, 0.020, 0.017], [0.0086, 0.0070, 0.0062, 0.0054], [0.0082, 0.0068, 0.0060, 0.0050]),
    }

    joints = {"wrist": wrist, "palm_tip": hpt(0.088, 0.0, 0.0)}
    for fname, (off_thumb, base_down, lens, rxs, rys) in finger_specs.items():
        p0 = hpt(base_down, off_thumb, 0.000)
        p1 = p0 + down_dir * lens[0] + palm_in * 0.002
        p2 = p1 + down_dir * lens[1] + palm_in * 0.004
        p3 = p2 + down_dir * lens[2] + palm_in * 0.004
        # Add subtle natural finger splay on index & pinky
        if fname == "index":
            p1 += thumb_dir * 0.003; p2 += thumb_dir * 0.005; p3 += thumb_dir * 0.006
        elif fname == "pinky":
            p1 -= thumb_dir * 0.003; p2 -= thumb_dir * 0.005; p3 -= thumb_dir * 0.006
        add_finger([p0, p1, p2, p3], rxs, rys)
        joints[fname] = [p0, p1, p2, p3]

    # THUMB (opposable radial position, slightly forward & inward)
    t0 = hpt(0.026, 0.026, 0.009)
    t1 = hpt(0.058, 0.050, 0.019)
    t2 = hpt(0.086, 0.061, 0.023)
    t3 = hpt(0.112, 0.064, 0.024)
    add_finger(
        [t0, t1, t2, t3],
        [0.0145, 0.0120, 0.0102, 0.0086],
        [0.0135, 0.0110, 0.0092, 0.0076],
    )
    joints["thumb"] = [t0, t1, t2, t3]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Hand_{side_name}")
    bm.to_mesh(mesh)
    bm.free()

    hand_obj = bpy.data.objects.new(f"Hand_{side_name}", mesh)
    hand_obj.data.materials.append(mats["skin"])
    hand_obj.data.materials.append(mats["nail"])
    set_smooth(hand_obj)
    link_obj(hand_obj, collection)
    return hand_obj, joints


# ---------------------------------------------------------------------------
# ARMATURE RIG (CLAVICLE + ARM + WRIST + FULL 5-FINGER ARTICULATION)
# ---------------------------------------------------------------------------
def build_armature(joints_L, joints_R, collection):
    arm_data = bpy.data.armatures.new("Armature_BrazosMoto")
    arm_obj = bpy.data.objects.new("Armature_BrazosMoto", arm_data)
    link_obj(arm_obj, collection)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Center chest/neck root
    add_bone("chest_root", (0.0, 0.0, 1.44), (0.0, 0.0, 1.60), None, False)

    for side_name, side_sign, hj in [("L", -1, joints_L), ("R", 1, joints_R)]:
        clav_h = (side_sign * 0.115, 0.000, 1.565)
        shld = (side_sign * 0.258, 0.000, 1.475)
        elbw = (side_sign * 0.305, 0.022, 1.198)
        wrst = tuple(hj["wrist"])
        palm_end = tuple(hj["palm_tip"])

        add_bone(f"clavicle{side_name}", clav_h, shld, "chest_root", False)
        add_bone(f"upperArm{side_name}", shld, elbw, f"clavicle{side_name}", True)
        add_bone(f"lowerArm{side_name}", elbw, wrst, f"upperArm{side_name}", True)
        add_bone(f"hand{side_name}", wrst, palm_end, f"lowerArm{side_name}", True)

        for fname in ["thumb", "index", "middle", "ring", "pinky"]:
            pts = hj[fname]
            b1 = f"{fname}1{side_name}"
            b2 = f"{fname}2{side_name}"
            b3 = f"{fname}3{side_name}"
            add_bone(b1, pts[0], pts[1], f"hand{side_name}", False)
            add_bone(b2, pts[1], pts[2], b1, True)
            add_bone(b3, pts[2], pts[3], b2, True)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Set clean XYZ rotation mode on all pose bones for predictable curling
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    return arm_obj


# ---------------------------------------------------------------------------
# DETERMINISTIC ANALYTICAL SKINNING WEIGHTS
# ---------------------------------------------------------------------------
def bind_and_weight_meshes(arm_obj, side_name, side_sign, sleeve_obj, col_obj, cuff_obj, hand_obj, hj):
    bone_names = [b.name for b in arm_obj.data.bones]

    for obj in (sleeve_obj, col_obj, cuff_obj, hand_obj):
        obj.parent = arm_obj
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm_obj

    # Collar trim follows clavicle rigidly
    assign_weights_dict(col_obj, bone_names, lambda co: {f"clavicle{side_name}": 1.0})

    # Cuff follows lowerArm/wrist blend
    def cuff_w(co):
        t = smoothstep(0.955, 0.895, co.z)
        return {
            f"lowerArm{side_name}": 1.0 - 0.18 * t,
            f"hand{side_name}": 0.18 * t,
        }
    assign_weights_dict(cuff_obj, bone_names, cuff_w)

    # Sleeve smooth blend across clavicle -> upperArm -> lowerArm
    def sleeve_w(co):
        w_clav = 1.0 - smoothstep(1.56, 1.43, co.z)
        w_low = smoothstep(1.25, 1.14, co.z)
        w_up = max(0.0, 1.0 - w_clav - w_low)
        return {
            f"clavicle{side_name}": w_clav,
            f"upperArm{side_name}": w_up,
            f"lowerArm{side_name}": w_low,
        }
    assign_weights_dict(sleeve_obj, bone_names, sleeve_w)

    # Hand: exact closest-bone weight with smooth blend at knuckles & phalanges
    finger_segs = {}
    for fname in ["thumb", "index", "middle", "ring", "pinky"]:
        pts = hj[fname]
        finger_segs[fname] = [
            (f"{fname}1{side_name}", pts[0], pts[1]),
            (f"{fname}2{side_name}", pts[1], pts[2]),
            (f"{fname}3{side_name}", pts[2], pts[3]),
        ]

    def dist_to_seg(p, a, b):
        ab = b - a
        denom = ab.length_squared
        if denom < 1e-10:
            return (p - a).length, 0.0
        t = clamp((p - a).dot(ab) / denom, 0.0, 1.0)
        return (p - (a + ab * t)).length, t

    def hand_w(co):
        best_dist = 1e9
        best_fname = None
        best_idx = 0
        best_t = 0.0
        for fname, segs in finger_segs.items():
            for idx, (_, a, b) in enumerate(segs):
                d, t = dist_to_seg(co, a, b)
                if d < best_dist:
                    best_dist = d
                    best_fname = fname
                    best_idx = idx
                    best_t = t

        # Threshold: vertices far from fingers belong to palm/wrist
        thresh = 0.022 if best_fname == "thumb" else 0.0145
        if best_dist > thresh:
            w_low = smoothstep(0.898, 0.932, co.z)
            return {f"hand{side_name}": 1.0 - w_low, f"lowerArm{side_name}": w_low}

        # Special soft transition at thumb CMC base
        if best_fname == "thumb" and best_idx == 0 and best_t < 0.45:
            wt = smoothstep(0.05, 0.45, best_t)
            return {f"hand{side_name}": 1.0 - wt, f"thumb1{side_name}": wt}

        # Soft transition from MCP knuckle into palm
        if best_idx == 0 and best_t < 0.25:
            wf = smoothstep(0.0, 0.25, best_t)
            return {f"hand{side_name}": 1.0 - wf, f"{best_fname}1{side_name}": wf}

        seg_name = finger_segs[best_fname][best_idx][0]
        return {seg_name: 1.0}

    assign_weights_dict(hand_obj, bone_names, hand_w)


# ---------------------------------------------------------------------------
# POSE HELPERS & 3 ACTIONS (Neutral_Open, Fist_Closed, Moto_Grip)
# ---------------------------------------------------------------------------
def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def apply_finger_curl(arm_obj, side_name, side_sign, finger_name, angles_deg):
    """
    Applies anatomically correct flexion curl to a finger/thumb around the bone's local bend axis.
    Automatically computes the exact axis toward the palm center in world space so curls
    always fold INWARD into the palm regardless of rest roll!
    """
    palm_in_world = Vector((-side_sign, 0.0, 0.0))
    for i, deg in enumerate(angles_deg, start=1):
        bname = f"{finger_name}{i}{side_name}"
        pb = arm_obj.pose.bones.get(bname)
        if not pb:
            continue
        # Compute bone rest Y axis (head->tail) and bend axis perpendicular to Y and palm_in
        mat = pb.bone.matrix_local.to_3x3()
        bone_y = (mat @ Vector((0.0, 1.0, 0.0))).normalized()
        if finger_name == "thumb":
            # Thumb curls across toward palm + slightly toward pinky (+Y)
            bend_target = (palm_in_world * 0.72 + Vector((0.0, 0.69, 0.0))).normalized()
        else:
            bend_target = palm_in_world
        axis_world = bone_y.cross(bend_target)
        if axis_world.length < 1e-5:
            continue
        axis_world.normalize()
        # Convert to bone local space
        axis_local = (mat.inverted() @ axis_world).normalized()
        q = Quaternion(axis_local, math.radians(deg))
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = q


def rotate_bone_world_axis(arm_obj, bone_name, axis_world, deg):
    pb = arm_obj.pose.bones.get(bone_name)
    if not pb:
        return
    mat = pb.bone.matrix_local.to_3x3()
    axis_local = (mat.inverted() @ Vector(axis_world).normalized()).normalized()
    q = Quaternion(axis_local, math.radians(deg))
    if pb.rotation_mode != "QUATERNION":
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = q
    else:
        pb.rotation_quaternion = q @ pb.rotation_quaternion


def set_pose_neutral_open(arm_obj):
    reset_pose(arm_obj)
    for side_name, side_sign in [("L", -1), ("R", 1)]:
        # Very subtle relaxed natural finger curl matching uploaded reference image
        apply_finger_curl(arm_obj, side_name, side_sign, "index",  [14, 18, 12])
        apply_finger_curl(arm_obj, side_name, side_sign, "middle", [18, 22, 14])
        apply_finger_curl(arm_obj, side_name, side_sign, "ring",   [22, 26, 16])
        apply_finger_curl(arm_obj, side_name, side_sign, "pinky",  [26, 30, 18])
        apply_finger_curl(arm_obj, side_name, side_sign, "thumb",  [10, 14, 8])


def set_pose_fist_closed(arm_obj):
    reset_pose(arm_obj)
    for side_name, side_sign in [("L", -1), ("R", 1)]:
        # Firm closed fist: fingers fold deeply into the palm, thumb wraps across front
        apply_finger_curl(arm_obj, side_name, side_sign, "index",  [78, 92, 62])
        apply_finger_curl(arm_obj, side_name, side_sign, "middle", [82, 95, 65])
        apply_finger_curl(arm_obj, side_name, side_sign, "ring",   [86, 96, 66])
        apply_finger_curl(arm_obj, side_name, side_sign, "pinky",  [88, 96, 68])
        apply_finger_curl(arm_obj, side_name, side_sign, "thumb",  [42, 52, 32])


def set_pose_moto_grip(arm_obj):
    """
    Authentic motorcycle handlebar grip pose:
      - Shoulders protracted forward & slightly engaged/elevated (clavicle)
      - Upper arms pitched forward & slightly abducted out to match handlebar width
      - Elbows bent naturally in a relaxed control stance
      - Wrists aligned with angled handlebars (palms facing down/slightly forward)
      - Fingers wrapped firmly around a ~16mm radius grip cylinder
    """
    reset_pose(arm_obj)
    for side_name, side_sign in [("L", -1), ("R", 1)]:
        # 1. Clavicle: roll shoulder forward toward handlebars (-Y) and slightly upward
        rotate_bone_world_axis(arm_obj, f"clavicle{side_name}", (0.0, 0.0, 1.0), -side_sign * 14.0)
        rotate_bone_world_axis(arm_obj, f"clavicle{side_name}", (0.0, 1.0, 0.0), -side_sign * 6.0)

        # 2. Upper arm: swing forward toward -Y & keep elbows comfortably wide for wide handlebar
        rotate_bone_world_axis(arm_obj, f"upperArm{side_name}", (1.0, 0.0, 0.0), -54.0)
        rotate_bone_world_axis(arm_obj, f"upperArm{side_name}", (0.0, 1.0, 0.0), side_sign * 20.0)
        rotate_bone_world_axis(arm_obj, f"upperArm{side_name}", (0.0, 0.0, 1.0), side_sign * 4.0)

        # 3. Lower arm (elbow bend): bend upward/forward toward wide handlebar grips
        rotate_bone_world_axis(arm_obj, f"lowerArm{side_name}", (1.0, 0.0, 0.0), -46.0)
        rotate_bone_world_axis(arm_obj, f"lowerArm{side_name}", (0.0, 0.0, 1.0), side_sign * 6.0)

        # 4. Hand/wrist: pronate palm downward to sit naturally on top of the handlebar grip
        rotate_bone_world_axis(arm_obj, f"hand{side_name}", (0.0, 1.0, 0.0), -side_sign * 12.0)
        rotate_bone_world_axis(arm_obj, f"hand{side_name}", (0.0, 0.0, 1.0), -side_sign * 68.0)
        rotate_bone_world_axis(arm_obj, f"hand{side_name}", (1.0, 0.0, 0.0), 10.0)

        # 5. Fingers wrapped securely around handlebar grip (~16mm radius cylinder inside palm)
        apply_finger_curl(arm_obj, side_name, side_sign, "index",  [68, 82, 52])
        apply_finger_curl(arm_obj, side_name, side_sign, "middle", [72, 84, 54])
        apply_finger_curl(arm_obj, side_name, side_sign, "ring",   [74, 86, 54])
        apply_finger_curl(arm_obj, side_name, side_sign, "pinky",  [76, 86, 56])
        apply_finger_curl(arm_obj, side_name, side_sign, "thumb",  [38, 48, 28])


def record_action(arm_obj, name, pose_fn):
    act = bpy.data.actions.new(name=name)
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    arm_obj.animation_data.use_nla = False
    arm_obj.animation_data.action = act
    pose_fn(arm_obj)
    bpy.context.view_layer.update()
    for frame in (1, 20):
        bpy.context.scene.frame_set(frame)
        pose_fn(arm_obj)
        for pb in arm_obj.pose.bones:
            pb.keyframe_insert(data_path="location", frame=frame)
            if pb.rotation_mode == "QUATERNION":
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            else:
                pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    # Push onto NLA track so glTF exports all 3 named animations reliably
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    track.mute = True
    strip = track.strips.new(name, 1, act)
    strip.name = name
    return act


# ---------------------------------------------------------------------------
# OPTIONAL MOTORCYCLE HANDLEBAR REFERENCE GUIDE (NOT EXPORTED TO GLB)
# ---------------------------------------------------------------------------
def build_handlebar_guide(arm_obj, mats, collection):
    """Creates a clean handlebar tube + rubber grips positioned under the Moto_Grip palms."""
    set_pose_moto_grip(arm_obj)
    bpy.context.view_layer.update()

    # Read posed hand mid-palm / knuckle positions to place grips cleanly inside curled fingers
    hand_l = arm_obj.matrix_world @ arm_obj.pose.bones["handL"].head
    hand_r = arm_obj.matrix_world @ arm_obj.pose.bones["handR"].head
    tail_l = arm_obj.matrix_world @ arm_obj.pose.bones["handL"].tail
    tail_r = arm_obj.matrix_world @ arm_obj.pose.bones["handR"].tail
    mid1_l = arm_obj.matrix_world @ arm_obj.pose.bones["middle1L"].tail
    mid1_r = arm_obj.matrix_world @ arm_obj.pose.bones["middle1R"].tail
    grip_l = lerp(tail_l, mid1_l, 0.35) + Vector((0.0, -0.012, -0.030))
    grip_r = lerp(tail_r, mid1_r, 0.35) + Vector((0.0, -0.012, -0.030))
    center_bar = lerp(grip_l, grip_r, 0.5) + Vector((0.0, -0.060, -0.045))

    bm = bmesh.new()

    def add_tube(p0, p1, radius, mat_idx, seg=20):
        vec = p1 - p0
        length = vec.length
        if length < 1e-4:
            return
        mid = (p0 + p1) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(vec.normalized())
        xform = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=seg,
            radius1=radius, radius2=radius, depth=length, matrix=xform
        )
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = mat_idx

    # Rubber grips
    dir_l = (grip_l - center_bar).normalized()
    dir_r = (grip_r - center_bar).normalized()
    add_tube(grip_l - dir_l * 0.075, grip_l + dir_l * 0.075, 0.017, 0)
    add_tube(grip_r - dir_r * 0.075, grip_r + dir_r * 0.075, 0.017, 0)
    # Chrome center bar
    add_tube(grip_l - dir_l * 0.075, center_bar, 0.012, 1)
    add_tube(grip_r - dir_r * 0.075, center_bar, 0.012, 1)

    mesh = bpy.data.meshes.new("Handlebar_Guide")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Handlebar_Guide", mesh)
    obj.data.materials.append(mats["grip"])
    obj.data.materials.append(mats["metal"])
    set_smooth(obj)
    link_obj(obj, collection)
    return obj


# ---------------------------------------------------------------------------
# STUDIO LIGHTING & VERIFICATION RENDERS
# ---------------------------------------------------------------------------
def setup_studio(scene):
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 768
    scene.render.resolution_y = 576
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.eevee.taa_render_samples = 12

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.94, 0.94, 0.96, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    def add_area(name, loc, target, energy, size, color=(1.0, 1.0, 1.0)):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)
        return lo

    add_area("KeyLight",  (-1.8, -2.4, 2.4), (0.0, 0.0, 1.15), 220.0, 2.2, (1.0, 0.98, 0.95))
    add_area("FillLight", ( 2.2, -1.6, 1.5), (0.0, 0.0, 1.15), 110.0, 2.8, (0.92, 0.95, 1.0))
    add_area("RimLight",  ( 0.0,  2.2, 2.0), (0.0, 0.0, 1.25), 160.0, 2.4, (1.0, 1.0, 1.0))

    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("RenderCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj


def aim_camera(cam_obj, loc, target, lens=50.0):
    cam_obj.data.lens = lens
    cam_obj.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def render_verification_views(scene, cam_obj, arm_obj, actions, guide_col, render_dir):
    os.makedirs(render_dir, exist_ok=True)
    # Disable NLA evaluation during manual pose rendering so active action poses render verbatim!
    prev_use_nla = arm_obj.animation_data.use_nla
    arm_obj.animation_data.use_nla = False

    # 1. Neutral Open - Front / Side
    arm_obj.animation_data.action = actions["Neutral_Open"]
    set_pose_neutral_open(arm_obj)
    bpy.context.view_layer.update()
    guide_col.hide_render = True

    aim_camera(cam_obj, (0.0, -2.25, 1.18), (0.0, 0.0, 1.18), lens=55.0)
    scene.render.filepath = os.path.join(render_dir, "neutral_front.png")
    bpy.ops.render.render(write_still=True)

    aim_camera(cam_obj, (2.15, -0.05, 1.18), (0.0, 0.0, 1.18), lens=55.0)
    scene.render.filepath = os.path.join(render_dir, "neutral_side.png")
    bpy.ops.render.render(write_still=True)

    # 2. Close-up of open hand (right side +X)
    aim_camera(cam_obj, (0.28, -0.62, 0.84), (0.285, -0.06, 0.84), lens=70.0)
    scene.render.filepath = os.path.join(render_dir, "hand_open_closeup.png")
    bpy.ops.render.render(write_still=True)

    # 3. Fist Closed - close-up
    arm_obj.animation_data.action = actions["Fist_Closed"]
    set_pose_fist_closed(arm_obj)
    bpy.context.view_layer.update()
    aim_camera(cam_obj, (0.28, -0.58, 0.86), (0.285, -0.06, 0.86), lens=70.0)
    scene.render.filepath = os.path.join(render_dir, "hand_fist_closeup.png")
    bpy.ops.render.render(write_still=True)

    # 4. Moto Grip - 3/4 view + side view + first-person handlebar view
    arm_obj.animation_data.action = actions["Moto_Grip"]
    set_pose_moto_grip(arm_obj)
    bpy.context.view_layer.update()
    guide_col.hide_render = False

    aim_camera(cam_obj, (1.18, -1.38, 1.62), (0.0, -0.32, 1.28), lens=42.0)
    scene.render.filepath = os.path.join(render_dir, "moto_grip_34.png")
    bpy.ops.render.render(write_still=True)

    aim_camera(cam_obj, (1.85, -0.25, 1.28), (0.0, -0.22, 1.28), lens=48.0)
    scene.render.filepath = os.path.join(render_dir, "moto_grip_side.png")
    bpy.ops.render.render(write_still=True)

    aim_camera(cam_obj, (0.0, 0.12, 1.68), (0.0, -0.52, 1.20), lens=26.0)
    scene.render.filepath = os.path.join(render_dir, "moto_grip_pov.png")
    bpy.ops.render.render(write_still=True)

    arm_obj.animation_data.use_nla = prev_use_nla


# ---------------------------------------------------------------------------
# MAIN
# ---------------------------------------------------------------------------
def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-dir", type=str, default="")
    return parser.parse_args(argv)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    print("[brazos_moto] Generating procedural PBR textures...")
    generate_textures()
    mats = create_materials()

    main_col = bpy.data.collections.new("BrazosMoto")
    scene.collection.children.link(main_col)
    guide_col = bpy.data.collections.new("Moto_Ref_Guide")
    scene.collection.children.link(guide_col)

    print("[brazos_moto] Building sleeves, collars, cuffs & anatomical hands...")
    sleeve_L, col_L, cuff_L, cuff_end_L, cuff_axis_L = build_sleeve_assembly("L", -1, mats, main_col)
    sleeve_R, col_R, cuff_R, cuff_end_R, cuff_axis_R = build_sleeve_assembly("R",  1, mats, main_col)
    hand_L, joints_L = build_hand_assembly("L", -1, mats, main_col, cuff_end_L, cuff_axis_L)
    hand_R, joints_R = build_hand_assembly("R",  1, mats, main_col, cuff_end_R, cuff_axis_R)

    print("[brazos_moto] Building articulated armature & skinning weights...")
    arm_obj = build_armature(joints_L, joints_R, main_col)
    bind_and_weight_meshes(arm_obj, "L", -1, sleeve_L, col_L, cuff_L, hand_L, joints_L)
    bind_and_weight_meshes(arm_obj, "R",  1, sleeve_R, col_R, cuff_R, hand_R, joints_R)

    print("[brazos_moto] Creating 3 pose actions (Neutral_Open, Fist_Closed, Moto_Grip)...")
    actions = {
        "Neutral_Open": record_action(arm_obj, "Neutral_Open", set_pose_neutral_open),
        "Fist_Closed":  record_action(arm_obj, "Fist_Closed",  set_pose_fist_closed),
        "Moto_Grip":    record_action(arm_obj, "Moto_Grip",    set_pose_moto_grip),
    }

    print("[brazos_moto] Building non-exported handlebar alignment guide...")
    build_handlebar_guide(arm_obj, mats, guide_col)

    # Restore Neutral_Open as the default visible pose when opening the .blend file
    arm_obj.animation_data.action = actions["Neutral_Open"]
    set_pose_neutral_open(arm_obj)
    bpy.context.scene.frame_set(1)
    guide_col.hide_viewport = True
    guide_col.hide_render = True

    cam_obj = setup_studio(scene)

    os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"[brazos_moto] Saved {BLEND_PATH}")

    # Export GLB containing ONLY BrazosMoto collection (armature + meshes + 3 actions)
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in main_col.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
    )
    print(f"[brazos_moto] Exported {GLB_PATH}")

    if args.render_dir:
        print(f"[brazos_moto] Rendering verification views to {args.render_dir}...")
        render_verification_views(scene, cam_obj, arm_obj, actions, guide_col, args.render_dir)
        print("[brazos_moto] Renders complete!")


if __name__ == "__main__":
    main()
