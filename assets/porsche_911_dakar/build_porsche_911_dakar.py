"""
Procedural Blender 5.3.1 build script for Model 1 of 8:
Porsche 911 Dakar (992 Off-Road Rally Car) for GTA Casabo.

Coordinate Convention (for Three.js Y-up glTF export):
  - Blender Forward = -Y (becomes +Z in glTF)
  - Blender Up      = +Z (becomes +Y in glTF; lowest tire point touches Z = 0.0)
  - Blender Left    = +X (becomes +X in glTF)

Wheel Rigging Convention:
  - 4 separate mesh objects: Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR
  - Each wheel combines chunky knobby tire + 5-spoke rally rim + hub/lug nuts
  - Origin placed at exact rotational center (x, y, tire_radius)

Triangle Budget: 10,000 - 20,000 triangles total.
"""

import os
import math
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# =============================================================================
# PATHS & CONFIGURATION
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(ASSETS_DIR, "models")
RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")

GLB_PATH = os.path.join(MODELS_DIR, "porsche_911_dakar.glb")
PREVIEW_PATH = os.path.join(RENDERS_DIR, "preview.png")
ARTIFACT_PREVIEW_PATH = r"C:\Users\pc\.gemini\antigravity\brain\97d99497-16c9-4839-a1bc-4147e979d835\porsche_911_dakar_preview.png"

# Dimensions (meters) — Real Porsche 911 (992) Dakar: ~4.53m L x ~1.90m W x ~1.40m roof (~1.53m w/ basket)
WHEELBASE = 2.45
Y_FRONT_AXLE = -1.24
Y_REAR_AXLE = Y_FRONT_AXLE + WHEELBASE  # +1.21

TIRE_RADIUS = 0.365          # 730 mm OD chunky all-terrain tire (min Z = 0.000)
TIRE_WIDTH_F = 0.260
TIRE_WIDTH_R = 0.290
TRACK_X_F = 0.775            # center of front wheel (+/- X)
TRACK_X_R = 0.785            # center of rear wheel (+/- X)

ARCH_RADIUS_F = 0.430        # generous off-road suspension gap
ARCH_RADIUS_R = 0.435


# =============================================================================
# COLOR & MATERIAL UTILITIES
# =============================================================================
def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_material(
    name,
    base_hex,
    roughness=0.55,
    metallic=0.0,
    specular=0.4,
    coat_weight=0.0,
    coat_roughness=0.1,
    emission_hex=None,
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = None
    for node in nt.nodes:
        if node.type == "BSDF_PRINCIPLED":
            bsdf = node
            break
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex, alpha)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission_hex is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_materials():
    mats = {}
    # Matte Shade Green body (#4A5D52)
    mats["body"] = make_material(
        "Mat_Body_ShadeGreen", "#4A5D52",
        roughness=0.48, metallic=0.10, specular=0.38, coat_weight=0.0
    )
    # Matte Black cladding, arches, bumpers, roof rack, trim
    mats["black"] = make_material(
        "Mat_MatteBlack", "#1D1F21",
        roughness=0.74, metallic=0.05, specular=0.26
    )
    # Darker matte recessed grilles / vents / interior
    mats["dark_matte"] = make_material(
        "Mat_DarkRecess", "#111214",
        roughness=0.88, metallic=0.02, specular=0.14
    )
    # Off-road tire rubber
    mats["tire"] = make_material(
        "Mat_TireRubber", "#191A1C",
        roughness=0.86, metallic=0.0, specular=0.18
    )
    # Dark Satin Charcoal rally rims
    mats["rim"] = make_material(
        "Mat_RimCharcoal", "#2E3237",
        roughness=0.34, metallic=0.80, specular=0.52
    )
    # Brushed stainless steel skid plates / exhaust / lug nuts / silver trim
    mats["steel"] = make_material(
        "Mat_SkidSteel", "#A2AAB0",
        roughness=0.36, metallic=0.84, specular=0.55
    )
    # Brake rotor disc
    mats["rotor"] = make_material(
        "Mat_BrakeRotor", "#777D84",
        roughness=0.34, metallic=0.88, specular=0.50
    )
    # Rally Red tow hooks & brake calipers
    mats["red"] = make_material(
        "Mat_RallyRed", "#CC2020",
        roughness=0.34, metallic=0.22, specular=0.45
    )
    # Dark tinted automotive glass
    mats["glass"] = make_material(
        "Mat_TintedGlass", "#0C1217",
        roughness=0.07, metallic=0.14, specular=0.72,
        coat_weight=0.80, coat_roughness=0.04
    )
    # Glossy headlight inner reflector / trim ring
    mats["chrome"] = make_material(
        "Mat_HeadlightChrome", "#C8D2DA",
        roughness=0.12, metallic=0.90, specular=0.75
    )
    # Emissive white LEDs (headlights, 4-point DRLs, roof spotlights)
    mats["led_white"] = make_material(
        "Mat_EmissiveWhite", "#FFFBF0",
        roughness=0.16, metallic=0.0, specular=0.5,
        emission_hex="#FFF8E8", emission_strength=6.0
    )
    # Emissive red rear full-width LED tailbar
    mats["led_red"] = make_material(
        "Mat_EmissiveRed", "#FF1E1E",
        roughness=0.18, metallic=0.0, specular=0.5,
        emission_hex="#FF1410", emission_strength=5.2
    )
    # Emissive amber side markers
    mats["led_amber"] = make_material(
        "Mat_EmissiveAmber", "#FF9214",
        roughness=0.22, metallic=0.0, specular=0.4,
        emission_hex="#FF8A10", emission_strength=3.0
    )
    # Roof gear: Desert sand / matte tan recovery boards
    mats["sand"] = make_material(
        "Mat_RecoverySand", "#BD8D4E",
        roughness=0.76, metallic=0.0, specular=0.22
    )
    # Roof gear: Matte jerrycans (dark red & military olive)
    mats["jerry_red"] = make_material(
        "Mat_JerryRed", "#8D2620",
        roughness=0.68, metallic=0.05, specular=0.28
    )
    mats["jerry_olive"] = make_material(
        "Mat_JerryOlive", "#5B6348",
        roughness=0.72, metallic=0.05, specular=0.25
    )
    # Rally suspension spring yellow
    mats["coil_yellow"] = make_material(
        "Mat_CoilYellow", "#D4A418",
        roughness=0.40, metallic=0.15, specular=0.40
    )
    # Studio floor/backdrop
    mats["studio"] = make_material(
        "Mat_StudioBackdrop", "#CFD4DA",
        roughness=0.88, metallic=0.0, specular=0.10
    )
    return mats


# =============================================================================
# SCENE & MESH HELPERS
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_collection(name):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_object(obj, collection):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    collection.objects.link(obj)


def finalize_mesh(bm, name, collection, materials_list, smooth=True, split_angle_deg=40.0, location=(0.0, 0.0, 0.0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in materials_list:
        mesh.materials.append(m)

    for p in mesh.polygons:
        p.use_smooth = smooth

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    link_object(obj, collection)

    if smooth and split_angle_deg is not None:
        mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        mod.use_edge_angle = True
        mod.split_angle = math.radians(split_angle_deg)
        mod.use_edge_sharp = True

    return obj


def add_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    sx, sy, sz = size
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(ret["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_cylinder(bm, center, radius1, radius2, depth, segs=16, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), cap_ends=True):
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    )
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
        matrix=mat,
    )
    verts = set(ret["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_tube_between(bm, p0, p1, radius, segs=8, mat_idx=0, cap_ends=True):
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-6:
        return []
    mid = (v0 + v1) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mat,
    )
    verts = set(ret["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_mirror_x(bm):
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    ret = bmesh.ops.duplicate(bm, geom=geom)
    dup_verts = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in dup_verts:
        v.co.x = -v.co.x
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def eval_catmull_rom(y, pts):
    """Smooth monotone-clamped Catmull-Rom interpolation on sorted (y, val) pairs."""
    n = len(pts)
    if y <= pts[0][0]:
        return pts[0][1]
    if y >= pts[-1][0]:
        return pts[-1][1]
    for i in range(n - 1):
        y0, v0 = pts[i]
        y1, v1 = pts[i + 1]
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            # Compute tangent slopes via Fritsch-Carlson monotone cubic Hermite (zero overshoot!)
            m = []
            for k in (i, i + 1):
                if k == 0:
                    s = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0])
                elif k == n - 1:
                    s = (pts[-1][1] - pts[-2][1]) / (pts[-1][0] - pts[-2][0])
                else:
                    sL = (pts[k][1] - pts[k - 1][1]) / (pts[k][0] - pts[k - 1][0])
                    sR = (pts[k + 1][1] - pts[k][1]) / (pts[k + 1][0] - pts[k][0])
                    if sL * sR <= 0.0:
                        s = 0.0
                    else:
                        s = 2.0 * sL * sR / (sL + sR)
                m.append(s)
            h = y1 - y0
            t2 = t * t
            t3 = t2 * t
            h00 = 2 * t3 - 3 * t2 + 1
            h10 = t3 - 2 * t2 + t
            h01 = -2 * t3 + 3 * t2
            h11 = t3 - t2
            return h00 * v0 + h10 * h * m[0] + h01 * v1 + h11 * h * m[1]
    return pts[-1][1]


# =============================================================================
# 1. MAIN PORSCHE 911 DAKAR BODY SHELL (SMOOTH 992 SILHOUETTE)
# =============================================================================
def body_profile_curves():
    """
    Exact Porsche 911 (992) Dakar curves along Y (-2.22 nose to +2.20 tail).
    Uses monotone cubic Hermite interpolation so every curve is smooth and kink-free.
    """
    # Centerline upper surface (frunk -> cowl -> windshield -> roof flyline -> fastback -> tail)
    z_center_top = [
        (-2.21, 0.48),
        (-2.14, 0.56),
        (-1.98, 0.64),
        (-1.72, 0.71),
        (-1.38, 0.78),
        (-1.02, 0.855),
        (-0.82, 0.905),   # windshield base cowl
        (-0.56, 1.135),   # steeply raked windshield mid
        (-0.22, 1.365),   # windshield header
        (0.06,  1.402),   # iconic 911 roof apex (~1.40 m)
        (0.36,  1.385),   # aft roof smooth flyline start
        (0.72,  1.310),   # upper rear fastback glass
        (1.12,  1.190),   # mid rear glass
        (1.48,  1.072),   # rear engine deck upper
        (1.84,  0.990),   # rear deck before ducktail
        (2.10,  0.950),   # rear tail top edge
        (2.20,  0.885),   # above full-width LED bar
    ]

    # Fender crest / beltline height (higher than hood in front = signature 911 front humps!)
    z_shoulder = [
        (-2.21, 0.47),
        (-2.12, 0.57),
        (-1.94, 0.69),    # leading edge of headlight pod
        (-1.74, 0.815),   # rising smoothly over iconic round headlight!
        (-1.42, 0.885),   # front fender crest peak (well above hood!)
        (-1.04, 0.895),   # tapering cleanly into cowl
        (-0.78, 0.915),   # door beltline front
        (-0.15, 0.935),   # door beltline mid
        (0.45,  0.960),   # sweeping up into muscular 911 rear haunches
        (0.96,  1.015),   # rear haunch swell over rear wheel
        (1.38,  1.015),   # peak rear hip
        (1.78,  0.975),   # rear quarter tapering to tail
        (2.08,  0.935),
        (2.20,  0.870),
    ]

    # Outer body half-width (992 Dakar body width ~1.84 m, flared arches to ~1.90 m)
    w_body = [
        (-2.21, 0.56),
        (-2.10, 0.72),
        (-1.92, 0.82),
        (-1.60, 0.875),   # front fender swell
        (-1.24, 0.880),
        (-0.88, 0.865),
        (-0.55, 0.840),   # classic 911 sleek waist at doors
        (0.05,  0.842),
        (0.55,  0.868),   # widening powerfully into rear hips
        (1.02,  0.910),   # muscular rear haunches!
        (1.42,  0.908),
        (1.80,  0.860),
        (2.06,  0.775),
        (2.20,  0.640),
    ]

    # Lower sill / rocker Z (lifted off-road ground clearance ~0.235 m)
    z_bottom = [
        (-2.21, 0.34),
        (-2.04, 0.27),
        (-1.76, 0.240),
        (-0.72, 0.235),   # rocker panel height
        (0.68,  0.240),
        (1.74,  0.260),
        (2.04,  0.335),
        (2.20,  0.415),
    ]

    # Greenhouse cant-rail half-width
    w_roof = [
        (-2.21, 0.30),
        (-1.85, 0.42),
        (-1.25, 0.48),
        (-0.82, 0.665),   # windshield bottom corner
        (-0.56, 0.610),   # A-pillar tumblehome
        (-0.20, 0.558),   # roof front header
        (0.24,  0.552),   # roof mid
        (0.70,  0.535),   # rear fastback taper
        (1.14,  0.515),   # C-pillar / rear glass
        (1.52,  0.510),   # engine deck grille width
        (1.94,  0.490),
        (2.20,  0.420),
    ]

    return z_center_top, z_shoulder, w_body, z_bottom, w_roof


def arch_cutout_z(y):
    df = abs(y - Y_FRONT_AXLE)
    if df < ARCH_RADIUS_F - 0.002:
        z_a = TIRE_RADIUS + math.sqrt(max(0.0, ARCH_RADIUS_F ** 2 - df ** 2))
        return max(0.235, z_a)
    dr = abs(y - Y_REAR_AXLE)
    if dr < ARCH_RADIUS_R - 0.002:
        z_a = TIRE_RADIUS + math.sqrt(max(0.0, ARCH_RADIUS_R ** 2 - dr ** 2))
        return max(0.235, z_a)
    return None


def build_body_shell(col, mats):
    """
    High-smoothness parametric Porsche 911 Dakar body shell (46 longitudinal stations x 11 profile pts).
    Smooth transition between front hood/fender crests, raked windshield, curved 911 greenhouse,
    and wide sculpted rear haunches — ZERO abrupt kinks or boxy lower door panels!
    """
    z_top_c, z_sh_c, w_body_c, z_bot_c, w_roof_c = body_profile_curves()

    y_stations = [
        -2.21, -2.17, -2.11, -2.03, -1.93, -1.82, -1.72,
        # Front wheel arch (-1.67 to -0.81) — 11 smooth stations around arch
        -1.670, -1.63, -1.56, -1.46, -1.35, -1.24, -1.13, -1.02, -0.92, -0.85, -0.810,
        # Cowl, raked windshield & sleek doors
        -0.74, -0.64, -0.52, -0.38, -0.22, -0.06, 0.10, 0.28, 0.46, 0.62,
        # Rear wheel arch (+0.775 to +1.645) — 11 smooth stations around arch
        0.775, 0.815, 0.885, 0.985, 1.095, 1.210, 1.325, 1.435, 1.535, 1.605, 1.645,
        # Rear haunches, engine deck & rounded tail
        1.74, 1.85, 1.96, 2.06, 2.14, 2.20,
    ]

    # Materials: 0 = body (Shade Green), 1 = black (rocker/trim), 2 = glass (tinted), 3 = dark_matte (liners)
    body_mats = [mats["body"], mats["black"], mats["glass"], mats["dark_matte"]]

    bm = bmesh.new()
    rings = []

    for y in y_stations:
        zt = eval_catmull_rom(y, z_top_c)
        zs = eval_catmull_rom(y, z_sh_c)
        wb = eval_catmull_rom(y, w_body_c)
        zb = eval_catmull_rom(y, z_bot_c)
        wr = eval_catmull_rom(y, w_roof_c)

        z_arch = arch_cutout_z(y)
        in_arch = z_arch is not None and z_arch > zb + 0.015
        z_low = z_arch if in_arch else zb

        # Smoothly blend between front hood profile (cabin_blend=0) and greenhouse profile (cabin_blend=1)
        # Transition smoothly across the cowl (-0.86 .. -0.72) and rear engine deck (1.36 .. 1.54)
        t_front = smoothstep((y - (-0.86)) / 0.14)
        t_rear = 1.0 - smoothstep((y - 1.34) / 0.20)
        cabin_blend = t_front * t_rear

        # Lower body side curvature (11 profile points: u = 0..10)
        # Notice u=1->u=2 is a SLIM lower rocker band (~0.09 m tall) so the doors stay 100% Shade Green!
        w_low = wb * (0.925 if not in_arch else 0.975)
        w_sill = wb * (0.985 if not in_arch else 0.990)
        w_mid = wb * 1.008
        w_sh = wb * 0.955

        z_sill_top = z_low + 0.095 if not in_arch else lerp(z_low, zs, 0.22)
        z_sill_top = min(z_sill_top, zs - 0.08)
        z_mid = lerp(z_sill_top, zs, 0.52)

        # --- Cabin / Greenhouse Upper Points (u = 5..10) ---
        x_belt_c = wb * 0.875
        z_belt_c = zs + 0.012
        x_win1_c = lerp(x_belt_c, wr, 0.34) + 0.018
        z_win1_c = lerp(z_belt_c, zt - 0.032, 0.36)
        x_win2_c = lerp(x_belt_c, wr, 0.70) + 0.014
        z_win2_c = lerp(z_belt_c, zt - 0.032, 0.72)
        x_rail_c = wr
        z_rail_c = zt - 0.030
        x_crown_c = wr * 0.50
        z_crown_c = zt - 0.007

        # --- Front Hood / Rear Deck Upper Points (u = 5..10) ---
        if y <= 0.0:
            # Front 911 raised fender crest ("frog-eye" humps!) dropping cleanly into sloped center hood
            crest_t = math.exp(-((y + 1.46) / 0.44) ** 2)
            x_crest = wb * 0.76
            z_crest = zs + 0.018 * crest_t

            # Hood side trough between raised fender crest and center hood
            x_trough = wb * 0.55
            z_trough = lerp(zt, z_crest, 0.24) - 0.010 * crest_t

            x_h2 = wb * 0.42
            z_h2 = lerp(z_trough, zt, 0.48)
            x_h3 = wb * 0.29
            z_h3 = lerp(z_trough, zt, 0.82)
            x_h4 = wb * 0.15
            z_h4 = zt - 0.003

            upper_non = [
                (x_crest,  z_crest),
                (x_trough, z_trough),
                (x_h2,     z_h2),
                (x_h3,     z_h3),
                (x_h4,     z_h4),
            ]
        else:
            # Wide rear haunches blending smoothly into fastback rear decklid
            x_haunch = wb * 0.81
            z_haunch = zs + 0.008
            x_d1 = lerp(x_haunch, wr, 0.45)
            z_d1 = lerp(z_haunch, zt, 0.35)
            x_d2 = wr * 1.02
            z_d2 = lerp(z_haunch, zt, 0.72)
            x_d3 = wr * 0.78
            z_d3 = zt - 0.016
            x_d4 = wr * 0.42
            z_d4 = zt - 0.005

            upper_non = [
                (x_haunch, z_haunch),
                (x_d1,     z_d1),
                (x_d2,     z_d2),
                (x_d3,     z_d3),
                (x_d4,     z_d4),
            ]

        upper_cab = [
            (x_belt_c,  z_belt_c),
            (x_win1_c,  z_win1_c),
            (x_win2_c,  z_win2_c),
            (x_rail_c,  z_rail_c),
            (x_crown_c, z_crown_c),
        ]

        # Blend smoothly across cowl and rear deck so there are ZERO triangular spikes!
        upper_pts = [
            (lerp(upper_non[k][0], upper_cab[k][0], cabin_blend),
             lerp(upper_non[k][1], upper_cab[k][1], cabin_blend))
            for k in range(5)
        ]

        pts = [
            (w_low * 0.60 if not in_arch else w_low - 0.28, y, z_low - (0.018 if not in_arch else 0.008)),  # 0: underbody / liner
            (w_low,  y, z_low),                    # 1: bottom rocker / arch lip
            (w_sill, y, z_sill_top),               # 2: top of slim matte-black rocker sill
            (w_mid,  y, z_mid),                    # 3: sculpted lower-mid door/fender
            (w_sh,   y, zs - 0.042),               # 4: upper fender shoulder
            (upper_pts[0][0], y, upper_pts[0][1]), # 5: beltline / front fender crest
            (upper_pts[1][0], y, upper_pts[1][1]), # 6: lower side glass / hood valley
            (upper_pts[2][0], y, upper_pts[2][1]), # 7: upper side glass / hood side
            (upper_pts[3][0], y, upper_pts[3][1]), # 8: roof cant rail / hood mid
            (upper_pts[4][0], y, upper_pts[4][1]), # 9: roof crown mid
            (0.0,             y, zt),              # 10: centerline top
        ]

        rings.append((y, in_arch, [bm.verts.new(p) for p in pts]))

    bm.verts.ensure_lookup_table()
    n_u = len(rings[0][2])

    for i in range(len(rings) - 1):
        y0, arch0, r0 = rings[i]
        y1, arch1, r1 = rings[i + 1]
        ym = 0.5 * (y0 + y1)

        for u in range(n_u - 1):
            try:
                f = bm.faces.new((r0[u], r1[u], r1[u + 1], r0[u + 1]))
            except ValueError:
                continue

            mat_i = 0  # Shade Green body default

            if u == 0:
                mat_i = 3  # dark underbody / wheel well liner
            # Slim lower matte black rocker sill between arches (ONLY u=1!)
            elif u == 1 and (-0.82 <= ym <= 0.78):
                mat_i = 1
            # Front windshield glass (-0.80 .. -0.22, u=6..9)
            elif (-0.80 <= ym <= -0.22) and (u in (6, 7, 8, 9)):
                mat_i = 2
            # Iconic 911 teardrop side windows (-0.54 .. 1.00, u=5..7 tapering cleanly at rear)
            elif (-0.54 <= ym <= 0.76) and (u in (5, 6, 7)):
                mat_i = 2
            elif (0.76 < ym <= 1.02) and (u in (5, 6)):
                mat_i = 2
            # Rear fastback glass (0.48 .. 1.34, u=8..9)
            elif (0.48 <= ym <= 1.34) and (u in (8, 9)):
                mat_i = 2
            # Rear engine deck matte black panel (1.36 .. 1.84, u=8..9)
            elif (1.36 <= ym <= 1.84) and (u in (8, 9)):
                mat_i = 1
            # Front lower bumper valance (ym < -2.02, u=1..2)
            elif (ym < -2.02) and (u in (1, 2)):
                mat_i = 1
            # Rear lower bumper fascia (ym > 1.98, u=1..2)
            elif (ym > 1.98) and (u in (1, 2)):
                mat_i = 1

            f.material_index = mat_i

    # Smooth rounded nose cap & rear tail cap
    def cap_end_ring(ring_verts, y_cap, is_front):
        z_bot = ring_verts[0].co.z
        z_top = ring_verts[-1].co.z
        y_push = y_cap - 0.032 if is_front else y_cap + 0.025

        c0 = bm.verts.new((0.0, y_push, z_bot + 0.015))
        c1 = bm.verts.new((0.0, y_push - (0.010 if is_front else -0.010), lerp(z_bot, z_top, 0.36)))
        c2 = bm.verts.new((0.0, y_push - (0.008 if is_front else -0.008), lerp(z_bot, z_top, 0.68)))
        c3 = bm.verts.new((0.0, y_cap - (0.012 if is_front else -0.010), lerp(z_bot, z_top, 0.88)))

        pairs = [
            (ring_verts[0], ring_verts[1], c0, c0, 1),
            (ring_verts[1], ring_verts[2], c1, c0, 1),
            (ring_verts[2], ring_verts[3], c2, c1, 1 if not is_front else 0),
            (ring_verts[3], ring_verts[4], c3, c2, 0),
            (ring_verts[4], ring_verts[5], c3, c3, 0),
            (ring_verts[5], ring_verts[6], ring_verts[10], c3, 0),
            (ring_verts[6], ring_verts[7], ring_verts[10], ring_verts[10], 0),
            (ring_verts[7], ring_verts[8], ring_verts[10], ring_verts[10], 0),
            (ring_verts[8], ring_verts[9], ring_verts[10], ring_verts[10], 0),
        ]
        for a, b, c, d, mi in pairs:
            pts_f = []
            for v in (a, b, c, d):
                if v not in pts_f:
                    pts_f.append(v)
            if len(pts_f) >= 3:
                try:
                    f = bm.faces.new(pts_f if not is_front else list(reversed(pts_f)))
                    f.material_index = mi
                except ValueError:
                    pass

    cap_end_ring(rings[0][2], y_stations[0], is_front=True)
    cap_end_ring(rings[-1][2], y_stations[-1], is_front=False)

    # Inner dark matte wheel well tubs so no light leaks through the chassis
    for y_axle, r_arch in ((Y_FRONT_AXLE, ARCH_RADIUS_F), (Y_REAR_AXLE, ARCH_RADIUS_R)):
        segs = 12
        inner_x = 0.50
        outer_x = 0.84
        arc_in = []
        arc_out = []
        for k in range(segs + 1):
            ang = math.pi * (k / segs)
            ya = y_axle - math.cos(ang) * (r_arch - 0.008)
            za = max(0.235, TIRE_RADIUS + math.sin(ang) * (r_arch - 0.008))
            arc_in.append(bm.verts.new((inner_x, ya, za)))
            arc_out.append(bm.verts.new((outer_x, ya, za)))
        for k in range(segs):
            try:
                f = bm.faces.new((arc_in[k], arc_in[k + 1], arc_out[k + 1], arc_out[k]))
                f.material_index = 3
            except ValueError:
                pass
        c_hub = bm.verts.new((inner_x, y_axle, 0.28))
        for k in range(segs):
            try:
                f = bm.faces.new((arc_in[k + 1], arc_in[k], c_hub))
                f.material_index = 3
            except ValueError:
                pass

    # Flat underbody chassis floor pan (Z = 0.238)
    v_fl = bm.verts.new((0.58, -1.84, 0.240))
    v_f0 = bm.verts.new((0.0,  -1.84, 0.240))
    v_rl = bm.verts.new((0.58,  1.80, 0.250))
    v_r0 = bm.verts.new((0.0,   1.80, 0.250))
    bm.faces.new((v_f0, v_fl, v_rl, v_r0)).material_index = 3

    add_mirror_x(bm)
    return finalize_mesh(bm, "Body_Shell", col, body_mats, smooth=True, split_angle_deg=48.0)


# =============================================================================
# 2. FLARED MATTE BLACK WHEEL ARCH CLADDING & ROCKER SILLS
# =============================================================================
def build_fender_flares_and_skirts(col, mats):
    bm = bmesh.new()
    # 0 = black, 1 = steel
    mat_list = [mats["black"], mats["steel"]]

    def add_flare(y_axle, r_inner, r_outer, x_base, x_protrude, segs=22):
        ring_profiles = []
        for k in range(segs + 1):
            t = k / segs
            ang = lerp(-0.05, math.pi + 0.05, t)
            ca = -math.cos(ang)
            sa = math.sin(ang)

            yi = y_axle + ca * r_inner
            zi = max(0.23, TIRE_RADIUS + sa * r_inner)
            yo = y_axle + ca * r_outer
            zo = max(0.235, TIRE_RADIUS + sa * r_outer)

            bulge = 0.68 + 0.32 * math.sin(max(0.0, min(math.pi, ang)))
            x_lip = x_base + x_protrude * bulge
            x_body = x_base - 0.040

            p0 = (x_body, yo, zo)
            p1 = (x_lip - 0.010, yo, zo)
            p2 = (x_lip, yi, zi)
            p3 = (x_base - 0.045, yi, zi)
            ring_profiles.append([bm.verts.new(p) for p in (p0, p1, p2, p3)])

        for k in range(segs):
            r0 = ring_profiles[k]
            r1 = ring_profiles[k + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 0

        bm.faces.new(list(reversed(ring_profiles[0]))).material_index = 0
        bm.faces.new(ring_profiles[-1]).material_index = 0

    # Front & rear wide matte-black flares (outer width = ~0.945 m -> ~1.89 m overall body width!)
    add_flare(Y_FRONT_AXLE, ARCH_RADIUS_F - 0.008, ARCH_RADIUS_F + 0.068, x_base=0.872, x_protrude=0.064, segs=22)
    add_flare(Y_REAR_AXLE,  ARCH_RADIUS_R - 0.008, ARCH_RADIUS_R + 0.072, x_base=0.896, x_protrude=0.054, segs=22)

    # Slim matte-black lower rocker cladding + stainless steel rock-slider trim
    add_box(bm, center=(0.822, -0.02, 0.275), size=(0.125, 1.54, 0.090), mat_idx=0)
    add_box(bm, center=(0.884, -0.02, 0.268), size=(0.018, 1.48, 0.030), mat_idx=1)

    # Mudflaps tucked behind front & rear tires
    add_box(bm, center=(0.80, Y_FRONT_AXLE + 0.445, 0.230), size=(0.23, 0.015, 0.145), mat_idx=0, rot_euler=(0.08, 0.0, 0.0))
    add_box(bm, center=(0.81, Y_REAR_AXLE + 0.455, 0.238), size=(0.25, 0.015, 0.155), mat_idx=0, rot_euler=(0.08, 0.0, 0.0))

    add_mirror_x(bm)
    return finalize_mesh(bm, "Fender_Flares_Cladding", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 3. SCULPTED CURVED FRONT & REAR DAKAR BUMPERS, GRILLES, SKIDS & TOW HOOKS
# =============================================================================
def build_bumpers_and_rally_armor(col, mats):
    """
    Smoothly wrapped curved Porsche 992 Dakar front & rear bumpers (NO boxy protruding blocks!),
    recessed cooling intakes with horizontal slats, bumper DRL strips, ribbed stainless steel
    skid plates, forged red aluminum tow hooks, and twin stainless exhaust tips.
    """
    bm = bmesh.new()
    # 0: black, 1: dark_matte, 2: steel, 3: red, 4: led_white, 5: led_amber
    mat_list = [mats["black"], mats["dark_matte"], mats["steel"], mats["red"], mats["led_white"], mats["led_amber"]]

    def add_curved_bumper_wrap(pts_xy, z_lo, z_hi, thickness, mat_idx=0):
        """Sweeps a smooth curved lower bumper apron along an (x, y) contour."""
        rings = []
        n = len(pts_xy)
        for i, (x, y) in enumerate(pts_xy):
            # Outward normal approximation in XY
            if i == 0:
                tx, ty = pts_xy[1][0] - x, pts_xy[1][1] - y
            elif i == n - 1:
                tx, ty = x - pts_xy[-2][0], y - pts_xy[-2][1]
            else:
                tx, ty = pts_xy[i + 1][0] - pts_xy[i - 1][0], pts_xy[i + 1][1] - pts_xy[i - 1][1]
            tl = math.hypot(tx, ty) + 1e-6
            # Perpendicular inward vector
            nx, ny = -ty / tl, tx / tl
            # Ensure normal points inward toward origin
            if x * nx + y * ny > 0:
                nx, ny = -nx, -ny

            xi, yi = x + nx * thickness, y + ny * thickness
            # 4-point beveled profile (subtle lower chin bevel staying outside body skin)
            x_chin = x + nx * 0.014
            y_chin = y + ny * 0.014
            prof = [
                (xi,     yi,     z_lo + 0.01),
                (x_chin, y_chin, z_lo),
                (x,      y,      z_hi),
                (xi,     yi,     z_hi),
            ]
            rings.append([bm.verts.new(p) for p in prof])

        for i in range(n - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = mat_idx
        bm.faces.new(list(reversed(rings[0]))).material_index = mat_idx
        bm.faces.new(rings[-1]).material_index = mat_idx

    # --- FRONT CURVED WRAPAROUND BUMPER (cleanly outside body valance, zero z-fighting!) ---
    front_contour = [
        (-0.905, -1.68),
        (-0.892, -1.84),
        (-0.838, -1.99),
        (-0.725, -2.12),
        (-0.500, -2.205),
        (-0.240, -2.242),
        ( 0.000, -2.252),
        ( 0.240, -2.242),
        ( 0.500, -2.205),
        ( 0.725, -2.12),
        ( 0.838, -1.99),
        ( 0.892, -1.84),
        ( 0.905, -1.68),
    ]
    add_curved_bumper_wrap(front_contour, z_lo=0.295, z_hi=0.495, thickness=0.16, mat_idx=0)

    # Recessed front cooling intakes, horizontal slats & slim LED DRL bars (nested cleanly inside bumper!)
    for sx in (1.0, -1.0):
        add_box(bm, center=(sx * 0.52, -2.155, 0.405), size=(0.30, 0.055, 0.110), mat_idx=1, rot_euler=(0.0, 0.0, sx * -0.34))
        for z_sl in (0.382, 0.428):
            add_box(bm, center=(sx * 0.53, -2.176, z_sl), size=(0.28, 0.020, 0.012), mat_idx=0, rot_euler=(0.0, 0.0, sx * -0.34))
        # Slim white LED bumper DRL light strip right above side intake
        add_box(bm, center=(sx * 0.53, -2.172, 0.478), size=(0.24, 0.018, 0.014), mat_idx=4, rot_euler=(0.0, 0.0, sx * -0.34))
        # Amber front fender side marker
        add_box(bm, center=(sx * 0.898, -1.78, 0.495), size=(0.018, 0.072, 0.022), mat_idx=5, rot_euler=(0.0, 0.0, sx * 0.14))

    # Center grille recess + horizontal slats
    add_box(bm, center=(0.0, -2.238, 0.402), size=(0.52, 0.055, 0.105), mat_idx=1)
    for z_sl in (0.376, 0.402, 0.428):
        add_box(bm, center=(0.0, -2.260, z_sl), size=(0.48, 0.018, 0.011), mat_idx=0)

    # Brushed Stainless Steel Front Skid Plate (angled UP toward -Y for high off-road approach)
    add_box(bm, center=(0.0, -2.14, 0.292), size=(0.72, 0.26, 0.028), mat_idx=2, rot_euler=(-0.45, 0.0, 0.0))
    add_box(bm, center=(0.0, -1.94, 0.232), size=(0.68, 0.24, 0.024), mat_idx=2)
    for rx in (-0.22, -0.075, 0.075, 0.22):
        add_box(bm, center=(rx, -2.145, 0.296), size=(0.028, 0.22, 0.036), mat_idx=2, rot_euler=(-0.45, 0.0, 0.0))

    # Forged Red Aluminum Front Tow Hook (cleanly integrated at nose center, total front Y = -2.285)
    add_box(bm, center=(0.0, -2.225, 0.340), size=(0.125, 0.075, 0.028), mat_idx=3)
    add_box(bm, center=(-0.048, -2.265, 0.340), size=(0.024, 0.055, 0.026), mat_idx=3)
    add_box(bm, center=( 0.048, -2.265, 0.340), size=(0.024, 0.055, 0.026), mat_idx=3)
    add_box(bm, center=(0.0, -2.285, 0.340), size=(0.120, 0.022, 0.026), mat_idx=3)

    # --- REAR CURVED WRAPAROUND BUMPER, SKID PLATE & EXHAUSTS ---
    rear_contour = [
        (-0.915, 1.66),
        (-0.888, 1.83),
        (-0.820, 1.99),
        (-0.690, 2.12),
        (-0.465, 2.20),
        (-0.220, 2.232),
        ( 0.000, 2.240),
        ( 0.220, 2.232),
        ( 0.465, 2.20),
        ( 0.690, 2.12),
        ( 0.820, 1.99),
        ( 0.888, 1.83),
        ( 0.915, 1.66),
    ]
    add_curved_bumper_wrap(rear_contour, z_lo=0.375, z_hi=0.585, thickness=0.16, mat_idx=0)

    # Rear license plate recess & corner reflectors
    add_box(bm, center=(0.0, 2.218, 0.515), size=(0.52, 0.05, 0.13), mat_idx=1)
    for sx in (1.0, -1.0):
        add_box(bm, center=(sx * 0.56, 2.178, 0.555), size=(0.24, 0.020, 0.022), mat_idx=3, rot_euler=(0.0, 0.0, sx * 0.24))

    # Brushed Stainless Steel Rear Skid Plate / Diffuser Armor (sloped UP toward +Y rear)
    add_box(bm, center=(0.0, 2.07, 0.355), size=(0.88, 0.28, 0.030), mat_idx=2, rot_euler=(0.40, 0.0, 0.0))
    for rx in (-0.28, -0.095, 0.095, 0.28):
        add_box(bm, center=(rx, 2.075, 0.355), size=(0.028, 0.24, 0.038), mat_idx=2, rot_euler=(0.40, 0.0, 0.0))

    # Twin Stainless Sport Exhaust Tips
    for sx in (1.0, -1.0):
        add_cylinder(
            bm, center=(sx * 0.42, 2.18, 0.425),
            radius1=0.052, radius2=0.052, depth=0.14, segs=16,
            mat_idx=2, rot_euler=(math.pi * 0.5, 0.0, 0.0)
        )
        add_cylinder(
            bm, center=(sx * 0.42, 2.228, 0.425),
            radius1=0.040, radius2=0.040, depth=0.06, segs=14,
            mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0)
        )

    # Forged Red Aluminum Rear Tow Hook (rear Y = +2.265 -> total length ~4.55 m)
    add_box(bm, center=(0.0, 2.205, 0.388), size=(0.120, 0.075, 0.028), mat_idx=3)
    add_box(bm, center=(-0.046, 2.245, 0.388), size=(0.024, 0.052, 0.026), mat_idx=3)
    add_box(bm, center=( 0.046, 2.245, 0.388), size=(0.024, 0.052, 0.026), mat_idx=3)
    add_box(bm, center=(0.0, 2.264, 0.388), size=(0.116, 0.022, 0.026), mat_idx=3)

    return finalize_mesh(bm, "Bumpers_And_Armor", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 4. ICONIC 911 ROUND HEADLIGHTS, HOOD VENTS, REAR LED BAR, SPOILER & TRIM
# =============================================================================
def build_lights_vents_and_spoiler(col, mats):
    """
    - Iconic protruding tilted round Porsche 911 headlights facing FORWARD & UP (+52 deg X!)
      with dark matte bezels, bright metallic inner ring, glowing projector & 4-point LED DRLs!
    - Flush twin matte-black Dakar front hood air extractor vents angled properly along hood slope!
    - Full-width 992 glowing red rear LED light bar
    - Fixed Porsche 911 Dakar rally ducktail spoiler + engine louvers
    - Tapered aerodynamic 992 side mirrors, clean flush window trim & door handles
    """
    bm = bmesh.new()
    # 0: body, 1: black, 2: dark_matte, 3: chrome, 4: led_white, 5: led_red, 6: steel
    mat_list = [mats["body"], mats["black"], mats["dark_matte"], mats["chrome"], mats["led_white"], mats["led_red"], mats["steel"]]

    # --- 1. ICONIC PORSCHE 911 ROUND/OVAL HEADLIGHTS (PROPERLY AIMED FORWARD & UP!) ---
    # Right-hand rule around +X: positive angle rotates +Z (cylinder face) toward -Y (FORWARD)!
    for sx in (1.0, -1.0):
        hx = sx * 0.645
        hy = -1.870
        hz = 0.728
        # +54 deg around X aims the headlight lens cleanly forward (-Y) and upward (+Z) matching the 911 fender nose!
        # Slight yaw outward (sx * +12 deg around Z) follows the curved front fender contour!
        rot_hl = Euler((math.radians(54.0), 0.0, sx * math.radians(12.0)), "XYZ")
        rot_m = rot_hl.to_matrix().to_4x4()
        fwd_dir = (rot_hl.to_matrix() @ Vector((0.0, 0.0, 1.0))).normalized()

        # Outer Matte Black Bezel Housing (nested cleanly into front fender crest!)
        mat_bezel = Matrix.Translation((hx, hy, hz)) @ rot_m @ Matrix.Diagonal((1.0, 1.18, 1.0, 1.0))
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=22,
            radius1=0.145, radius2=0.130, depth=0.080, matrix=mat_bezel
        )
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 1  # matte black bezel

        # Bright Chrome/Metallic Accent Rim Ring
        c_ring = Vector((hx, hy, hz)) + fwd_dir * 0.032
        mat_ring = Matrix.Translation(c_ring) @ rot_m @ Matrix.Diagonal((1.0, 1.16, 1.0, 1.0))
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=20,
            radius1=0.120, radius2=0.116, depth=0.022, matrix=mat_ring
        )
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 3  # bright metallic ring

        # Deep Dark Inner Projector Bucket
        c_in = Vector((hx, hy, hz)) + fwd_dir * 0.038
        mat_in = Matrix.Translation(c_in) @ rot_m @ Matrix.Diagonal((1.0, 1.15, 1.0, 1.0))
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=18,
            radius1=0.106, radius2=0.104, depth=0.016, matrix=mat_in
        )
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 2  # dark inner reflector

        # Central Glowing LED Main Projector Lens
        c_proj = Vector((hx, hy, hz)) + fwd_dir * 0.048
        mat_proj = Matrix.Translation(c_proj) @ rot_m
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=16,
            radius1=0.048, radius2=0.040, depth=0.018, matrix=mat_proj
        )
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 4  # emissive white LED!

        # Iconic Porsche 4-Point LED Daytime Running Light Dots!
        for ang_deg in (45, 135, 225, 315):
            a = math.radians(ang_deg)
            local_off = Vector((math.cos(a) * 0.072, math.sin(a) * 0.084, 0.048))
            world_p = Vector((hx, hy, hz)) + (rot_hl.to_matrix() @ local_off)
            add_box(bm, center=world_p, size=(0.024, 0.024, 0.014), mat_idx=4, rot_euler=(rot_hl.x, rot_hl.y, rot_hl.z))

    # --- 2. FLUSH TWIN DAKAR / GT3 FRONT HOOD AIR EXTRACTOR VENTS ---
    # Hood slopes DOWN toward -Y: dz/dy = +0.22 -> rotate +0.215 rad around +X!
    for sx in (1.0, -1.0):
        rot_v = (0.215, 0.0, sx * -0.04)
        add_box(bm, center=(sx * 0.195, -1.62, 0.728), size=(0.23, 0.24, 0.018), mat_idx=1, rot_euler=rot_v)
        add_box(bm, center=(sx * 0.195, -1.62, 0.733), size=(0.18, 0.18, 0.014), mat_idx=2, rot_euler=rot_v)
        add_box(bm, center=(sx * 0.195, -1.62, 0.738), size=(0.18, 0.018, 0.010), mat_idx=1, rot_euler=rot_v)

    # Porsche hood crest emblem on nose slope (+0.36 rad around +X)
    add_box(bm, center=(0.0, -2.04, 0.618), size=(0.048, 0.062, 0.010), mat_idx=6, rot_euler=(0.36, 0.0, 0.0))

    # --- 3. FULL-WIDTH 992 REAR LED LIGHT BAR ---
    add_box(bm, center=(0.0, 2.185, 0.842), size=(1.36, 0.062, 0.068), mat_idx=1)
    for sx in (1.0, -1.0):
        add_box(bm, center=(sx * 0.64, 2.145, 0.842), size=(0.22, 0.068, 0.068), mat_idx=1, rot_euler=(0.0, 0.0, sx * 0.36))
    # Continuous glowing red LED light bar
    add_box(bm, center=(0.0, 2.215, 0.845), size=(1.32, 0.022, 0.026), mat_idx=5)
    for sx in (1.0, -1.0):
        add_box(bm, center=(sx * 0.62, 2.172, 0.845), size=(0.22, 0.030, 0.040), mat_idx=5, rot_euler=(0.0, 0.0, sx * 0.36))

    # --- 4. FIXED PORSCHE 911 DAKAR DUCKTAIL / RALLY REAR SPOILER ---
    sp_pts_x = [0.0, 0.26, 0.50, 0.68]

    def make_spoiler_ring(x_val):
        t = abs(x_val) / 0.68
        y_sweep = 0.060 * (t ** 1.8)
        z_drop = 0.028 * (t ** 1.8)
        chord = lerp(0.28, 0.21, t)
        y_le = 1.80 + y_sweep
        y_te = y_le + chord
        z_base = 0.962 - z_drop
        z_lip = 1.090 - z_drop * 1.15
        prof = [
            (x_val, y_le,                z_base + 0.015),
            (x_val, y_le + chord * 0.45, lerp(z_base, z_lip, 0.58) + 0.018),
            (x_val, y_te,                z_lip),
            (x_val, y_te + 0.012,        z_lip - 0.026),
            (x_val, y_le + chord * 0.55, z_base - 0.012),
            (x_val, y_le + 0.02,         z_base - 0.016),
        ]
        return [bm.verts.new(p) for p in prof]

    all_sp = [make_spoiler_ring(-x) for x in reversed(sp_pts_x[1:])] + [make_spoiler_ring(x) for x in sp_pts_x]
    for i in range(len(all_sp) - 1):
        r0, r1 = all_sp[i], all_sp[i + 1]
        for j in range(6):
            jn = (j + 1) % 6
            f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            f.material_index = 1 if j == 2 else 0
    bm.faces.new(list(reversed(all_sp[0]))).material_index = 0
    bm.faces.new(all_sp[-1]).material_index = 0

    # Rear engine deck vertical louver slats (9 Porsche louvers)
    for k in range(-4, 5):
        lx = k * 0.092
        add_box(bm, center=(lx, 1.60, 1.045), size=(0.018, 0.34, 0.022), mat_idx=1, rot_euler=(-0.28, 0.0, 0.0))
    # High-mounted third brake light strip
    add_box(bm, center=(0.0, 1.42, 1.095), size=(0.24, 0.030, 0.015), mat_idx=5, rot_euler=(-0.30, 0.0, 0.0))

    # --- 5. SCULPTED AERODYNAMIC SIDE MIRRORS, FLUSH WINDOW TRIM & DOOR HANDLES ---
    for sx in (1.0, -1.0):
        # Mirror stalk mounted cleanly to door shoulder
        add_tube_between(bm, (sx * 0.78, -0.52, 0.945), (sx * 0.89, -0.49, 0.985), radius=0.018, segs=8, mat_idx=1)
        # Sculpted tapered aerodynamic mirror housing (rounded bullet shape via scaled cone/frustum)
        m_cap = (
            Matrix.Translation((sx * 0.925, -0.485, 0.995))
            @ Euler((0.0, 0.0, sx * -0.14), "XYZ").to_matrix().to_4x4()
            @ Euler((0.0, sx * math.pi * 0.5, 0.0), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((0.72, 1.0, 1.0, 1.0))
        )
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=14,
            radius1=0.058, radius2=0.038, depth=0.145, matrix=m_cap
        )
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 0  # Shade Green body-colored mirror cap

        # Mirror glass insert
        add_box(bm, center=(sx * 0.925, -0.432, 0.992), size=(0.115, 0.010, 0.048), mat_idx=3, rot_euler=(0.0, 0.0, sx * -0.14))

        # Flush matte-black B-pillar tucked cleanly INSIDE the side window glass plane (no poking out!)
        add_tube_between(bm, (sx * 0.735, 0.34, 0.96), (sx * 0.568, 0.30, 1.352), radius=0.018, segs=6, mat_idx=1)

        # Clean A-pillar & iconic 911 teardrop side window upper trim arc
        add_tube_between(bm, (sx * 0.70, -0.78, 0.945), (sx * 0.562, -0.22, 1.345), radius=0.018, segs=8, mat_idx=1)
        add_tube_between(bm, (sx * 0.562, -0.22, 1.345), (sx * 0.556, 0.28, 1.362), radius=0.015, segs=8, mat_idx=1)
        add_tube_between(bm, (sx * 0.556, 0.28, 1.362), (sx * 0.655, 0.88, 1.185), radius=0.015, segs=8, mat_idx=1)
        add_tube_between(bm, (sx * 0.655, 0.88, 1.185), (sx * 0.785, 1.04, 1.020), radius=0.015, segs=8, mat_idx=1)

        # Flush 992 matte black door handle
        add_box(bm, center=(sx * 0.842, 0.22, 0.845), size=(0.018, 0.135, 0.025), mat_idx=1)

    # Front windshield wipers
    add_box(bm, center=(-0.21, -0.80, 0.922), size=(0.42, 0.016, 0.014), mat_idx=1, rot_euler=(0.55, 0.0, 0.10))
    add_box(bm, center=( 0.23, -0.78, 0.932), size=(0.42, 0.016, 0.014), mat_idx=1, rot_euler=(0.55, 0.0, 0.14))

    return finalize_mesh(bm, "Lights_Spoiler_Trim", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 5. ROOF RACK BASKET, 4 RALLY SPOTLIGHTS, SPARE WHEEL, JERRYCANS & RECOVERY BOARDS
# =============================================================================
def build_roof_rack_and_gear(col, mats):
    """
    Sleek low-profile Porsche 911 Dakar roof basket (~1.54 m overall height!),
    4 round glowing front rally spotlights, compact spare wheel, 2 jerrycans,
    and 2 desert-sand recovery boards with tie-down straps.
    """
    bm = bmesh.new()
    # 0: black, 1: led_white, 2: tire, 3: rim, 4: sand, 5: jerry_red, 6: jerry_olive, 7: steel
    mat_list = [
        mats["black"], mats["led_white"], mats["tire"], mats["rim"],
        mats["sand"], mats["jerry_red"], mats["jerry_olive"], mats["steel"],
    ]

    z_base = 1.425
    z_top = 1.498
    x_half = 0.49
    y_front = -0.20
    y_rear = 0.86

    # 4 low-profile roof rack mounting feet
    for fx, fy, fz in ((0.46, -0.12, 1.37), (-0.46, -0.12, 1.37), (0.46, 0.60, 1.33), (-0.46, 0.60, 1.33)):
        add_box(bm, center=(fx, fy, 0.5 * (fz + z_base)), size=(0.040, 0.080, (z_base - fz) + 0.025), mat_idx=0)

    # Lower & upper perimeter tubular basket rails
    corners_lo = [(-x_half, y_front, z_base), (x_half, y_front, z_base), (x_half, y_rear, z_base), (-x_half, y_rear, z_base)]
    corners_hi = [(-x_half + 0.018, y_front + 0.035, z_top), (x_half - 0.018, y_front + 0.035, z_top),
                  (x_half - 0.010, y_rear - 0.018, z_top), (-x_half + 0.010, y_rear - 0.018, z_top)]
    r_tube = 0.014
    for i in range(4):
        ni = (i + 1) % 4
        add_tube_between(bm, corners_lo[i], corners_lo[ni], radius=r_tube, segs=8, mat_idx=0)
        add_tube_between(bm, corners_hi[i], corners_hi[ni], radius=r_tube * 0.88, segs=8, mat_idx=0)
        add_tube_between(bm, corners_lo[i], corners_hi[i], radius=r_tube * 0.85, segs=6, mat_idx=0)

    for yb in (0.00, 0.24, 0.48, 0.70):
        add_tube_between(bm, (-x_half, yb, z_base), (x_half, yb, z_base), radius=0.010, segs=6, mat_idx=0)
        for sx in (1.0, -1.0):
            add_tube_between(bm, (sx * x_half, yb, z_base), (sx * (x_half - 0.014), yb, z_top), radius=0.009, segs=6, mat_idx=0)

    # 4 Front-Facing Round Rally Spot Lights
    for sx in (-0.33, -0.11, 0.11, 0.33):
        add_cylinder(
            bm, center=(sx, y_front - 0.024, z_base + 0.048),
            radius1=0.052, radius2=0.042, depth=0.064, segs=14,
            mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0)
        )
        add_cylinder(
            bm, center=(sx, y_front - 0.057, z_base + 0.048),
            radius1=0.043, radius2=0.043, depth=0.010, segs=14,
            mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0)
        )
        add_box(bm, center=(sx, y_front - 0.01, z_base + 0.012), size=(0.020, 0.022, 0.032), mat_idx=0)

    # Compact Spare Off-Road Wheel nested tightly in rear-left of basket (max Z ~ 1.545 m!)
    sp_c = Vector((0.14, 0.50, z_base + 0.055))
    add_cylinder(bm, center=sp_c, radius1=0.275, radius2=0.275, depth=0.115, segs=18, mat_idx=2)
    add_cylinder(bm, center=sp_c + Vector((0.0, 0.0, 0.008)), radius1=0.165, radius2=0.165, depth=0.118, segs=14, mat_idx=3)
    add_cylinder(bm, center=sp_c + Vector((0.0, 0.0, 0.014)), radius1=0.060, radius2=0.060, depth=0.122, segs=10, mat_idx=0)
    add_box(bm, center=sp_c + Vector((0.0, 0.0, 0.062)), size=(0.55, 0.030, 0.008), mat_idx=0)
    add_box(bm, center=sp_c + Vector((0.0, 0.0, 0.062)), size=(0.030, 0.55, 0.008), mat_idx=0)

    # 2 Expedition Jerrycans (low-profile flat mount)
    add_box(bm, center=(0.24, 0.05, z_base + 0.045), size=(0.29, 0.23, 0.082), mat_idx=5)
    add_box(bm, center=(0.37, 0.05, z_base + 0.050), size=(0.038, 0.055, 0.040), mat_idx=0)
    add_box(bm, center=(0.24, 0.05, z_base + 0.089), size=(0.028, 0.25, 0.009), mat_idx=0)

    add_box(bm, center=(-0.10, 0.05, z_base + 0.045), size=(0.29, 0.23, 0.082), mat_idx=6)
    add_box(bm, center=(-0.23, 0.05, z_base + 0.050), size=(0.038, 0.055, 0.040), mat_idx=0)
    add_box(bm, center=(-0.10, 0.05, z_base + 0.089), size=(0.028, 0.25, 0.009), mat_idx=0)

    # 2 Desert-Sand Recovery Traction Boards (stacked cleanly on right side)
    for idx_b, zb_off in enumerate((0.028, 0.058)):
        bx, by, bz = -0.32, 0.42, z_base + zb_off
        add_box(bm, center=(bx, by, bz), size=(0.23, 0.76, 0.022), mat_idx=4)
        if idx_b == 1:
            for ry in (-0.27, -0.135, 0.0, 0.135, 0.27):
                add_box(bm, center=(bx, by + ry, bz + 0.013), size=(0.20, 0.024, 0.010), mat_idx=4)
    for sy in (0.20, 0.62):
        add_box(bm, center=(-0.32, sy, z_base + 0.078), size=(0.25, 0.026, 0.009), mat_idx=0)

    return finalize_mesh(bm, "Roof_Rack_And_Gear", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 6. LIFTED RALLY SUSPENSION, COILOVERS, BRAKE DISCS & RED CALIPERS
# =============================================================================
def build_suspension_and_brakes(col, mats):
    bm = bmesh.new()
    # 0: black, 1: coil_yellow, 2: rotor, 3: red, 4: steel
    mat_list = [mats["black"], mats["coil_yellow"], mats["rotor"], mats["red"], mats["steel"]]

    wheel_specs = [
        ("FL", +TRACK_X_F, Y_FRONT_AXLE),
        ("FR", -TRACK_X_F, Y_FRONT_AXLE),
        ("RL", +TRACK_X_R, Y_REAR_AXLE),
        ("RR", -TRACK_X_R, Y_REAR_AXLE),
    ]

    for tag, wx, wy in wheel_specs:
        sx = 1.0 if wx > 0 else -1.0
        inner_x = sx * (abs(wx) - 0.062)
        chassis_x = sx * 0.42

        # Brake rotor disc
        add_cylinder(
            bm, center=(inner_x, wy, TIRE_RADIUS),
            radius1=0.172, radius2=0.172, depth=0.026, segs=18,
            mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0)
        )
        # Bright Red Porsche Brake Caliper
        cal_y_off = 0.132 if wy < 0 else -0.132
        add_box(
            bm, center=(inner_x + sx * 0.008, wy + cal_y_off, TIRE_RADIUS + 0.03),
            size=(0.060, 0.085, 0.142), mat_idx=3,
            rot_euler=(0.22 if wy < 0 else -0.22, 0.0, 0.0)
        )

        # Hub upright & control arms
        add_box(bm, center=(sx * (abs(wx) - 0.112), wy, TIRE_RADIUS), size=(0.062, 0.088, 0.175), mat_idx=0)
        add_tube_between(bm, (chassis_x, wy - 0.14, 0.30), (sx * (abs(wx) - 0.115), wy, TIRE_RADIUS - 0.07), radius=0.019, segs=6, mat_idx=0)
        add_tube_between(bm, (chassis_x, wy + 0.14, 0.30), (sx * (abs(wx) - 0.115), wy, TIRE_RADIUS - 0.07), radius=0.019, segs=6, mat_idx=0)
        add_tube_between(bm, (chassis_x, wy, 0.34), (sx * (abs(wx) - 0.095), wy, TIRE_RADIUS), radius=0.023, segs=8, mat_idx=4)

        # Raised rally coilover strut + yellow spring rings
        strut_bot = (sx * (abs(wx) - 0.135), wy, TIRE_RADIUS + 0.02)
        strut_top = (sx * (abs(wx) - 0.215), wy, TIRE_RADIUS + 0.35)
        add_tube_between(bm, strut_bot, strut_top, radius=0.021, segs=8, mat_idx=4)
        for c_i in range(5):
            t = 0.22 + c_i * 0.14
            cx = lerp(strut_bot[0], strut_top[0], t)
            cz = lerp(strut_bot[2], strut_top[2], t)
            add_cylinder(
                bm, center=(cx, wy, cz),
                radius1=0.042, radius2=0.042, depth=0.019, segs=10,
                mat_idx=1, rot_euler=(0.0, sx * 0.22, 0.0)
            )

    return finalize_mesh(bm, "Suspension_And_Brakes", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 7. FOUR RIGGED OFF-ROAD WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
# =============================================================================
def build_offroad_wheel(name, center_xyz, tire_width, is_left, col, mats):
    """
    Single clean mesh object with origin at EXACT rotational center (x, y, TIRE_RADIUS).
    Lowest tread vertex sits at exact Z = 0.000 in world space.
    """
    bm = bmesh.new()
    # 0: tire, 1: rim, 2: steel, 3: black
    mat_list = [mats["tire"], mats["rim"], mats["steel"], mats["black"]]

    sign = 1.0 if is_left else -1.0
    w_half = tire_width * 0.5
    r_outer_carcass = TIRE_RADIUS - 0.012
    r_shoulder = TIRE_RADIUS - 0.024
    r_rim = 0.232
    r_rim_inner = 0.205

    # 1. Tire carcass
    n_rad = 28
    tire_prof = [
        (-w_half * 0.86, r_rim_inner),
        (-w_half * 0.94, r_rim + 0.02),
        (-w_half * 1.02, lerp(r_rim, r_shoulder, 0.55)),
        (-w_half * 0.92, r_shoulder),
        (-w_half * 0.72, r_outer_carcass),
        ( w_half * 0.72, r_outer_carcass),
        ( w_half * 0.92, r_shoulder),
        ( w_half * 1.02, lerp(r_rim, r_shoulder, 0.55)),
        ( w_half * 0.94, r_rim + 0.02),
        ( w_half * 0.86, r_rim_inner),
    ]
    n_p = len(tire_prof)
    t_rings = []
    for i in range(n_rad):
        ang = 2.0 * math.pi * (i / n_rad)
        cy, cz = math.cos(ang), math.sin(ang)
        t_rings.append([bm.verts.new((lx * sign, cy * rr, cz * rr)) for lx, rr in tire_prof])

    for i in range(n_rad):
        ni = (i + 1) % n_rad
        r0, r1 = t_rings[i], t_rings[ni]
        for j in range(n_p):
            jn = (j + 1) % n_p
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 0

    # 2. Chunky staggered all-terrain knobby tread blocks
    n_lugs = 20
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        r_mid = TIRE_RADIUS - 0.008
        for side_s, ang_off in ((-1.0, 0.0), (1.0, math.pi / n_lugs)):
            a2 = ang + ang_off
            ly = math.cos(a2) * r_mid
            lz = math.sin(a2) * r_mid
            rot_x = a2 - math.pi * 0.5
            add_box(
                bm,
                center=(side_s * w_half * 0.50, ly, lz),
                size=(w_half * 0.76, 0.048, 0.016),
                mat_idx=0,
                rot_euler=(rot_x, 0.0, 0.0),
            )

    # 3. Deep-dish rally rim barrel + subtle metallic rim lip
    rim_prof = [
        (-w_half * 0.84, r_rim_inner),
        (-w_half * 0.84, r_rim_inner - 0.018),
        ( w_half * 0.74, r_rim_inner - 0.018),
        ( w_half * 0.88, r_rim + 0.004),
        ( w_half * 0.94, r_rim + 0.004),
        ( w_half * 0.94, r_rim - 0.018),
        ( w_half * 0.72, r_rim_inner),
    ]
    n_rp = len(rim_prof)
    rim_segs = 24
    r_rings = []
    for i in range(rim_segs):
        ang = 2.0 * math.pi * (i / rim_segs)
        cy, cz = math.cos(ang), math.sin(ang)
        r_rings.append([bm.verts.new((lx * sign, cy * rr, cz * rr)) for lx, rr in rim_prof])

    for i in range(rim_segs):
        ni = (i + 1) % rim_segs
        r0, r1 = r_rings[i], r_rings[ni]
        for j in range(n_rp):
            jn = (j + 1) % n_rp
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 2 if j in (3, 4) else 1

    # 4. 5-Spoke Dakar rally wheel face + hub cap + 5 lug nuts
    x_hub = sign * (w_half * 0.42)
    x_outer_spoke = sign * (w_half * 0.76)

    add_cylinder(
        bm, center=(x_hub, 0.0, 0.0),
        radius1=0.072, radius2=0.068, depth=0.065, segs=16,
        mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )
    add_cylinder(
        bm, center=(x_hub + sign * 0.036, 0.0, 0.0),
        radius1=0.034, radius2=0.032, depth=0.014, segs=12,
        mat_idx=3, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )

    for k in range(5):
        ang = 2.0 * math.pi * (k / 5.0)
        dy, dz = math.cos(ang), math.sin(ang)
        r_spoke_mid = 0.138
        spoke_c = (lerp(x_hub + sign * 0.01, x_outer_spoke, 0.55), dy * r_spoke_mid, dz * r_spoke_mid)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, dy, dz)))
        m_spoke = (
            Matrix.Translation(spoke_c)
            @ q_rad.to_matrix().to_4x4()
            @ Euler((0.0, 0.0, sign * 0.18), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((0.030, 0.155, 0.044, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_spoke)
        vs = set(ret["verts"])
        for f in bm.faces:
            if all(v in vs for v in f.verts):
                f.material_index = 1

        lug_ang = ang + math.pi / 5.0
        add_cylinder(
            bm,
            center=(x_hub + sign * 0.032, math.cos(lug_ang) * 0.052, math.sin(lug_ang) * 0.052),
            radius1=0.010, radius2=0.009, depth=0.018, segs=6,
            mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0)
        )

    # Guarantee exact grounding (min local Z == -TIRE_RADIUS -> world Z == 0.000)
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z + TIRE_RADIUS) > 1e-4:
        scale_r = TIRE_RADIUS / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= scale_r
            v.co.z *= scale_r

    return finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=38.0, location=center_xyz)


# =============================================================================
# 8. STUDIO ENVIRONMENT, LIGHTING & HERO 3/4 CAMERA (BLENDER 5.3 EEVEE)
# =============================================================================
def build_studio_and_camera(studio_col, mats):
    # Wide seamless flat studio floor (world background provides seamless light-gray horizon!)
    bm = bmesh.new()
    w = 48.0
    pts_prof = [
        (-16.0, -0.001),
        ( 16.0, -0.001),
    ]
    rings = []
    for d, z in pts_prof:
        rings.append([bm.verts.new((-w * 0.5, d, z)), bm.verts.new((w * 0.5, d, z))])
    bm.faces.new((rings[0][0], rings[0][1], rings[1][1], rings[1][0])).material_index = 0
    finalize_mesh(bm, "Studio_Floor", studio_col, [mats["studio"]], smooth=True, split_angle_deg=None)

    # Crisp light-gray studio world
    world = bpy.data.worlds.new("Studio_World")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#DDE2E8", 1.0)
        bg.inputs["Strength"].default_value = 0.68

    # 3 Soft Studio Area Lights
    def add_area_light(name, loc, target, energy, size_x, size_y, color_hex):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.shape = "RECTANGLE"
        ldata.size = size_x
        ldata.size_y = size_y
        ldata.energy = energy
        ldata.color = hex_to_rgba(color_hex)[:3]
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = loc
        lobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        link_object(lobj, studio_col)
        return lobj

    add_area_light("Key_Light",  (4.8, -5.2, 4.6), (0.0, -0.2, 0.7), energy=980.0, size_x=5.2, size_y=3.4, color_hex="#FFF8F0")
    add_area_light("Fill_Light", (-5.4, -3.8, 3.3), (0.0, 0.0, 0.7), energy=450.0, size_x=5.5, size_y=3.5, color_hex="#EBF2FF")
    add_area_light("Rim_Light",  (-2.6, 5.4, 4.3), (0.0, 0.2, 0.9), energy=720.0, size_x=6.0, size_y=2.4, color_hex="#FFFFFF")

    # Hero 3/4 Front-Left Camera — full car framed cleanly with generous studio margins
    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 50.0
    cdata.clip_start = 0.1
    cdata.clip_end = 100.0
    cobj = bpy.data.objects.new("Hero_Camera", cdata)
    cam_pos = Vector((4.85, -5.75, 1.78))
    cam_tgt = Vector((0.0, -0.05, 0.68))
    cobj.location = cam_pos
    cobj.rotation_euler = (cam_tgt - cam_pos).to_track_quat("-Z", "Y").to_euler()
    link_object(cobj, studio_col)
    bpy.context.scene.camera = cobj

    # Render Settings (Blender 5.3.1 BLENDER_EEVEE)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 16
    if hasattr(eevee, "use_gtao"):
        eevee.use_gtao = True
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True

    try:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0


# =============================================================================
# 9. METRICS, GLB EXPORT & RENDER
# =============================================================================
def compute_vehicle_metrics(vehicle_col):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))

    per_obj = []
    for obj in vehicle_col.objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        me = eval_obj.to_mesh()
        me.calc_loop_triangles()
        tris = len(me.loop_triangles)
        total_tris += tris
        per_obj.append((obj.name, tris))

        mw = eval_obj.matrix_world
        for v in me.vertices:
            wco = mw @ v.co
            min_co.x = min(min_co.x, wco.x)
            min_co.y = min(min_co.y, wco.y)
            min_co.z = min(min_co.z, wco.z)
            max_co.x = max(max_co.x, wco.x)
            max_co.y = max(max_co.y, wco.y)
            max_co.z = max(max_co.z, wco.z)

        eval_obj.to_mesh_clear()

    return total_tris, per_obj, min_co, max_co


def export_vehicle_glb(vehicle_col, filepath):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    active = None
    for obj in vehicle_col.objects:
        if obj.type == "MESH":
            obj.select_set(True)
            if active is None:
                active = obj
    if active is not None:
        bpy.context.view_layer.objects.active = active

    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )


def render_preview(filepath, artifact_copy_path):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    if artifact_copy_path:
        os.makedirs(os.path.dirname(artifact_copy_path), exist_ok=True)
        shutil.copy2(filepath, artifact_copy_path)


# =============================================================================
# MAIN BUILD ENTRYPOINT
# =============================================================================
def main():
    clear_scene()
    mats = build_materials()

    vehicle_col = get_or_create_collection("Porsche_911_Dakar")
    studio_col = get_or_create_collection("Studio")

    build_body_shell(vehicle_col, mats)
    build_fender_flares_and_skirts(vehicle_col, mats)
    build_bumpers_and_rally_armor(vehicle_col, mats)
    build_lights_vents_and_spoiler(vehicle_col, mats)
    build_roof_rack_and_gear(vehicle_col, mats)
    build_suspension_and_brakes(vehicle_col, mats)

    # 4 separate rigged wheels with exact rotational origins at (x, y, TIRE_RADIUS)
    build_offroad_wheel("Wheel_FL", (+TRACK_X_F, Y_FRONT_AXLE, TIRE_RADIUS), TIRE_WIDTH_F, True,  vehicle_col, mats)
    build_offroad_wheel("Wheel_FR", (-TRACK_X_F, Y_FRONT_AXLE, TIRE_RADIUS), TIRE_WIDTH_F, False, vehicle_col, mats)
    build_offroad_wheel("Wheel_RL", (+TRACK_X_R, Y_REAR_AXLE,  TIRE_RADIUS), TIRE_WIDTH_R, True,  vehicle_col, mats)
    build_offroad_wheel("Wheel_RR", (-TRACK_X_R, Y_REAR_AXLE,  TIRE_RADIUS), TIRE_WIDTH_R, False, vehicle_col, mats)

    build_studio_and_camera(studio_col, mats)

    bpy.context.view_layer.update()
    total_tris, per_obj, min_co, max_co = compute_vehicle_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 64)
    print("PORSCHE 911 DAKAR — BUILD METRICS")
    print("=" * 64)
    for name, tris in per_obj:
        print(f"  {name:<26s}: {tris:6d} tris")
    print("-" * 64)
    print(f"  TOTAL TRIANGLES           : {total_tris} tris (budget: 10,000 - 20,000)")
    print(f"  BBOX MIN (X, Y, Z)        : ({min_co.x:.4f}, {min_co.y:.4f}, {min_co.z:.4f})")
    print(f"  BBOX MAX (X, Y, Z)        : ({max_co.x:.4f}, {max_co.y:.4f}, {max_co.z:.4f})")
    print(f"  DIMENSIONS (W x L x H)    : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 64)

    export_vehicle_glb(vehicle_col, GLB_PATH)
    glb_kb = os.path.getsize(GLB_PATH) / 1024.0
    print(f"  GLB EXPORTED              : {GLB_PATH} ({glb_kb:.1f} KB)")

    render_preview(PREVIEW_PATH, ARTIFACT_PREVIEW_PATH)
    print(f"  PREVIEW RENDERED          : {PREVIEW_PATH}")
    print(f"  ARTIFACT COPIED           : {ARTIFACT_PREVIEW_PATH}")
    print("=" * 64)


if __name__ == "__main__":
    main()
