"""
Procedural Blender 5.3.1 build script for the Guardia Republicana (Uruguay)
Nissan Frontier / NP300 Navara D23 Double Cab Patrol Pickup Truck for GTA Casabo.

Coordinate Convention (for Three.js Y-up glTF export):
  - Blender Forward = -Y (becomes +Z in glTF)
  - Blender Up      = +Z (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  - Blender Left    = +X (becomes +X in glTF; driver steering wheel on left +X; RED lightbar half)
  - Blender Right   = -X (becomes -X in glTF; passenger side -X; BLUE lightbar half)

Rigging & Naming Conventions:
  - 4 separate wheel meshes with exact rotational origins at (x, y, TIRE_RADIUS):
      Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR
  - Dedicated lightbar objects for optional siren animation:
      Siren_Housing, Siren_Left (Mat_Baliza_Red_L), Siren_Right (Mat_Baliza_Blue_R)
  - Auto-wired night lights via material naming:
      Mat_Headlight_LED (white emissive -> _nightFrontMats)
      Mat_Taillight_Red (red emissive -> _nightBackMats)
      Mat_TintedGlass   (transparent dark tinted glass -> auto-glass)

Outputs:
  - assets/models/guardia_republicana_camioneta.glb
  - assets/guardia_republicana_camioneta/guardia_republicana_camioneta.blend
  - assets/guardia_republicana_camioneta/renders/{hero_34,front,side,rear}.png
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from generate_livery import (
    generate_livery_texture,
    generate_mesh_grate_texture,
    side_world_to_uv,
    hood_world_to_uv,
    tailgate_world_to_uv,
    WHITE_UV,
)


# =============================================================================
# PATHS & DIMENSIONS (Real Nissan Frontier NP300 D23 Double Cab: 5.26m L x 1.85m W x 1.81m roof)
# =============================================================================
ASSETS_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(ASSETS_DIR, "models")
RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")

LIVERY_TEX_PATH = os.path.join(TEX_DIR, "guardia_republicana_livery.png")
GRATE_TEX_PATH  = os.path.join(TEX_DIR, "window_mesh_grate.png")
BLEND_OUT_PATH  = os.path.join(SCRIPT_DIR, "guardia_republicana_camioneta.blend")
GLB_OUT_PATH    = os.path.join(MODELS_DIR, "guardia_republicana_camioneta.glb")

WHEELBASE    = 3.150
Y_FRONT_AXLE = -1.600
Y_REAR_AXLE  = Y_FRONT_AXLE + WHEELBASE  # +1.550

TIRE_RADIUS = 0.375           # 750 mm OD standard highway pickup tire (touches Z = 0.0000)
TIRE_WIDTH  = 0.255
TRACK_X     = 0.785           # outer tire face at +/-0.9125 m, tucked cleanly inside +/-0.925 m fenders

ARCH_CENTER_Z = 0.398
ARCH_RADIUS_F = 0.440
ARCH_RADIUS_R = 0.445


# =============================================================================
# MATH & INTERPOLATION UTILITIES
# =============================================================================
def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def eval_hermite(y, pts):
    """Fritsch-Carlson monotone cubic Hermite interpolation (smooth, zero overshoot)."""
    if y <= pts[0][0]:
        return pts[0][1]
    if y >= pts[-1][0]:
        return pts[-1][1]
    n = len(pts)
    for i in range(n - 1):
        y0, v0 = pts[i]
        y1, v1 = pts[i + 1]
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            m = []
            for k in (i, i + 1):
                if k == 0:
                    s = (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0])
                elif k == n - 1:
                    s = (pts[-1][1] - pts[-2][1]) / (pts[-1][0] - pts[-2][0])
                else:
                    sL = (pts[k][1] - pts[k - 1][1]) / (pts[k][0] - pts[k - 1][0])
                    sR = (pts[k + 1][1] - pts[k][1]) / (pts[k + 1][0] - pts[k][0])
                    s = 0.0 if sL * sR <= 0.0 else (2.0 * sL * sR) / (sL + sR)
                m.append(s)
            h = y1 - y0
            t2 = t * t
            t3 = t2 * t
            return (
                (2 * t3 - 3 * t2 + 1) * v0
                + (t3 - 2 * t2 + t) * h * m[0]
                + (-2 * t3 + 3 * t2) * v1
                + (t3 - t2) * h * m[1]
            )
    return pts[-1][1]


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        alpha,
    )


# =============================================================================
# SCENE, MATERIAL & BMESH HELPERS
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def link_object(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def make_material(
    name,
    base_hex,
    roughness=0.50,
    metallic=0.0,
    specular=0.45,
    coat_weight=0.0,
    coat_roughness=0.08,
    emission_hex=None,
    emission_strength=0.0,
    alpha=1.0,
    image_path=None,
    use_image_alpha=False,
    alpha_clip=False,
    repeat_tex=False,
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

    if image_path is not None:
        img = bpy.data.images.load(image_path, check_existing=True)
        img.colorspace_settings.name = "sRGB"
        img.pack()
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        tex_node.extension = "REPEAT" if repeat_tex else "EXTEND"
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
        if use_image_alpha:
            nt.links.new(tex_node.outputs["Alpha"], bsdf.inputs["Alpha"])
    else:
        bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex, alpha)
        bsdf.inputs["Alpha"].default_value = alpha

    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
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

    if alpha_clip:
        try:
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.42
        except Exception:
            pass
    elif alpha < 0.99 or use_image_alpha:
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
    return mat


def build_materials(livery_path, grate_path):
    mats = {}
    # Main glossy white + Guardia Republicana black/white livery paint
    mats["body"] = make_material(
        "Mat_Body_GuardiaRepublicana", "#F3F5F8",
        roughness=0.22, metallic=0.05, specular=0.58,
        coat_weight=0.85, coat_roughness=0.06,
        image_path=livery_path,
    )
    # Matte black automotive trim (grilles, window surrounds, bedliner, step pads, wipers)
    mats["black_trim"] = make_material(
        "Mat_BlackTrim", "#17191D",
        roughness=0.70, metallic=0.04, specular=0.26,
    )
    # Bedliner rough textured black
    mats["bedliner"] = make_material(
        "Mat_Bedliner", "#141619",
        roughness=0.86, metallic=0.02, specular=0.16,
    )
    # Satin black steel (riot wire mesh frames, B-pillar, antenna, lightbar base)
    mats["steel_black"] = make_material(
        "Mat_BlackSteel", "#121418",
        roughness=0.34, metallic=0.55, specular=0.48,
    )
    # Deep matte dark recess (grille inner, wheel wells, exhaust bore, fog pockets)
    mats["dark_recess"] = make_material(
        "Mat_DarkRecess", "#0C0E11",
        roughness=0.90, metallic=0.02, specular=0.12,
    )
    # Interior charcoal upholstery / dashboard
    mats["interior"] = make_material(
        "Mat_InteriorCharcoal", "#24272D",
        roughness=0.84, metallic=0.0, specular=0.16,
    )
    # Tinted automotive glass (matches Three.js /glass|window/ auto-transparency)
    mats["glass"] = make_material(
        "Mat_TintedGlass", "#1C242C",
        roughness=0.06, metallic=0.10, specular=0.78,
        coat_weight=0.85, coat_roughness=0.03,
        alpha=0.56,
    )
    # Protective riot-control diamond wire mesh grate (alpha-clipped tileable RGBA texture)
    mats["wire_grate"] = make_material(
        "Mat_WindowMeshGrate", "#15171A",
        roughness=0.38, metallic=0.65, specular=0.50,
        image_path=grate_path,
        use_image_alpha=True,
        alpha_clip=True,
        repeat_tex=True,
    )
    # Bright polished chrome (Nissan V-Motion grille, mirrors, door handles, badges, rear step bumper)
    mats["chrome"] = make_material(
        "Mat_Chrome", "#DCE2E8",
        roughness=0.09, metallic=0.95, specular=0.88,
    )
    # Brushed aluminum/silver (running board tubes, rear bumper step accent)
    mats["brushed_silver"] = make_material(
        "Mat_BrushedSilver", "#C6CDD5",
        roughness=0.22, metallic=0.88, specular=0.68,
    )
    # Silver painted alloy rims (6-spoke Nissan Frontier rims)
    mats["rim_silver"] = make_material(
        "Mat_RimSilver", "#C0C7CF",
        roughness=0.26, metallic=0.78, specular=0.58,
    )
    # Tire rubber
    mats["tire"] = make_material(
        "Mat_TireRubber", "#1A1B1E",
        roughness=0.84, metallic=0.0, specular=0.18,
    )
    # Brake rotor disc & exhaust steel
    mats["steel"] = make_material(
        "Mat_Steel", "#8A929A",
        roughness=0.34, metallic=0.86, specular=0.52,
    )
    # License plate clean off-white aluminum
    mats["plate"] = make_material(
        "Mat_LicensePlate", "#DFE3E8",
        roughness=0.36, metallic=0.15, specular=0.45,
    )
    # Headlight bright white LED/halogen emitter (auto-wired into _nightFrontMats)
    mats["headlight_led"] = make_material(
        "Mat_Headlight_LED", "#F6F9FF",
        roughness=0.14, metallic=0.0, specular=0.62,
        emission_hex="#FFF8EE", emission_strength=3.2,
    )
    # Clear headlight outer lens cover (crystal clear glossy glass so inner chrome/LEDs shine cleanly!)
    mats["headlight_glass"] = make_material(
        "Mat_Headlight_Glass", "#F0F5FA",
        roughness=0.04, metallic=0.06, specular=0.88,
        coat_weight=0.90, coat_roughness=0.03,
        alpha=0.18,
    )
    # Amber turn signal reflector inside headlights
    mats["amber"] = make_material(
        "Mat_TurnAmber", "#E88B14",
        roughness=0.24, metallic=0.15, specular=0.50,
    )
    # Taillight ruby red housing + emissive (auto-wired into _nightBackMats)
    mats["taillight_red"] = make_material(
        "Mat_Taillight_Red", "#A81016",
        roughness=0.14, metallic=0.12, specular=0.74,
        coat_weight=0.82, coat_roughness=0.05,
        emission_hex="#E41218", emission_strength=1.9,
    )
    # Taillight clear reverse / indicator segment
    mats["taillight_clear"] = make_material(
        "Mat_Taillight_Clear", "#D8DEE6",
        roughness=0.12, metallic=0.25, specular=0.75,
        coat_weight=0.70,
    )
    # Police lightbar Left (+X driver side) = RED LED dome
    mats["baliza_red_l"] = make_material(
        "Mat_Baliza_Red_L", "#D81822",
        roughness=0.10, metallic=0.05, specular=0.88,
        coat_weight=0.92, coat_roughness=0.04,
        emission_hex="#FF222A", emission_strength=2.8,
    )
    # Police lightbar Right (-X passenger side) = BLUE LED dome
    mats["baliza_blue_r"] = make_material(
        "Mat_Baliza_Blue_R", "#1258E8",
        roughness=0.10, metallic=0.05, specular=0.88,
        coat_weight=0.92, coat_roughness=0.04,
        emission_hex="#1E76FF", emission_strength=2.8,
    )
    # Lightbar center clear/white divider lens
    mats["baliza_center"] = make_material(
        "Mat_Baliza_Center", "#DCE4EE",
        roughness=0.14, metallic=0.12, specular=0.78,
        coat_weight=0.85,
        emission_hex="#EEF4FF", emission_strength=0.65,
    )
    # Studio floor
    mats["studio"] = make_material(
        "Mat_StudioFloor", "#ECEFF3",
        roughness=0.86, metallic=0.0, specular=0.08,
    )
    return mats


def finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=38.0, location=(0.0, 0.0, 0.0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    if smooth and len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    link_object(obj, col)

    if smooth and split_angle_deg is not None and split_angle_deg > 0.0:
        mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        mod.use_edge_angle = True
        mod.split_angle = math.radians(split_angle_deg)
        mod.use_edge_sharp = True

    return obj


def set_verts_mat(bm, verts_set, mat_idx, uv_layer=None, uv_const=WHITE_UV):
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            f.material_index = mat_idx
            if uv_layer is not None:
                for loop in f.loops:
                    loop[uv_layer].uv = uv_const


def add_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), uv_layer=None, uv_const=WHITE_UV):
    m = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    set_verts_mat(bm, set(ret["verts"]), mat_idx, uv_layer, uv_const)
    return ret["verts"]


def add_beveled_box(
    bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0),
    bevel=0.012, segs=1, uv_layer=None, uv_const=WHITE_UV
):
    bm_tmp = bmesh.new()
    bmesh.ops.create_cube(bm_tmp, size=1.0, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm_tmp,
            geom=list(bm_tmp.edges),
            offset=bevel,
            segments=segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm_tmp, matrix=xform, verts=bm_tmp.verts)
    vmap = {v: bm.verts.new(v.co) for v in bm_tmp.verts}
    for f in bm_tmp.faces:
        try:
            nf = bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = mat_idx
            if uv_layer is not None:
                for loop in nf.loops:
                    loop[uv_layer].uv = uv_const
        except ValueError:
            pass
    bm_tmp.free()


def add_cylinder(
    bm, center, r1, r2, depth, segs=16, mat_idx=0,
    rot_euler=(0.0, 0.0, 0.0), cap_ends=True, uv_layer=None, uv_const=WHITE_UV
):
    m = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
        matrix=m,
    )
    set_verts_mat(bm, set(ret["verts"]), mat_idx, uv_layer, uv_const)
    return ret["verts"]


def add_tube_between(bm, p0, p1, radius, segs=8, mat_idx=0, cap_ends=True):
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-6:
        return
    mid = (v0 + v1) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=m,
    )
    set_verts_mat(bm, set(ret["verts"]), mat_idx)


def add_tube_chain(bm, points, radius, segs=8, mat_idx=0, closed=False):
    pts = [Vector(p) for p in points]
    n = len(pts)
    if n < 2:
        return
    count = n if closed else n - 1
    for i in range(count):
        add_tube_between(bm, pts[i], pts[(i + 1) % n], radius, segs=segs, mat_idx=mat_idx, cap_ends=True)


# =============================================================================
# 1. NISSAN FRONTIER / NP300 DOUBLE CAB + HOOD PROFILE CURVES
# =============================================================================
def cab_profile_curves():
    """
    Exact Nissan Frontier / NP300 Navara D23 front & double-cab profile curves along Y:
    from nose y = -2.620 to rear cab bulkhead y = +0.770.
    """
    # Centerline upper silhouette: nose -> muscular hood -> raked windshield -> arched cab roof -> rear cab header
    z_center_top = [
        (-2.620, 0.720),  # front bumper upper nose
        (-2.570, 0.900),  # V-Motion grille top lip
        (-2.460, 1.020),  # hood leading edge
        (-2.120, 1.075),  # front hood slope
        (-1.600, 1.125),  # mid hood over front axle
        (-1.140, 1.165),  # rear hood cowl
        (-1.050, 1.185),  # windshield base cowl
        (-0.760, 1.475),  # mid raked windshield
        (-0.460, 1.755),  # windshield top header
        (-0.220, 1.798),  # front roof arch
        ( 0.140, 1.812),  # roof crown apex (over B-pillar / lightbar)
        ( 0.520, 1.798),  # aft roof crown
        ( 0.720, 1.768),  # rear cab header bevel
        ( 0.770, 1.735),  # rear cab vertical edge
    ]

    # Shoulder / beltline height (rising muscular Frontier beltline!)
    z_shoulder = [
        (-2.620, 0.680),
        (-2.540, 0.865),
        (-2.340, 1.005),  # over headlights
        (-1.980, 1.055),  # front fender crest lead
        (-1.600, 1.095),  # front fender crest over front wheel
        (-1.120, 1.125),  # base of A-pillar
        (-0.550, 1.142),  # front door beltline
        ( 0.050, 1.160),  # B-pillar beltline
        ( 0.560, 1.178),  # rear door beltline
        ( 0.770, 1.185),  # rear cab corner matching bed rail!
    ]

    # Outer body half-width (max 0.925 m => 1.850 m wide)
    w_body = [
        (-2.620, 0.560),  # rounded bumper front face
        (-2.550, 0.745),  # bumper cheeks
        (-2.380, 0.865),  # headlight corners
        (-2.060, 0.915),  # front fender flare lead
        (-1.600, 0.928),  # front fender peak width over front wheel
        (-1.100, 0.910),  # front door lead
        (-0.100, 0.905),  # clean sculpted pickup doors
        ( 0.620, 0.908),  # rear cab corner
        ( 0.770, 0.905),  # rear cab bulkhead edge
    ]

    # Lower sill / bumper bottom Z (pickup ground clearance ~0.315 m!)
    z_bottom = [
        (-2.620, 0.345),  # front bumper lower chin
        (-2.450, 0.310),
        (-2.120, 0.310),
        (-1.080, 0.315),  # door rocker sill (running board hangs below this!)
        ( 0.770, 0.320),  # rear cab rocker sill
    ]

    # Greenhouse cant-rail / roof half-width (tumblehome matching front & rear views!)
    w_roof = [
        (-2.620, 0.440),
        (-2.150, 0.680),
        (-1.250, 0.770),
        (-1.050, 0.785),  # windshield base width
        (-0.760, 0.735),  # A-pillar tumblehome
        (-0.460, 0.685),  # windshield top corner
        ( 0.140, 0.682),  # cab roof mid width (~1.36 m across roof)
        ( 0.660, 0.675),  # rear cab top corner
        ( 0.770, 0.668),  # rear cab top edge
    ]

    return z_center_top, z_shoulder, w_body, z_bottom, w_roof


def arch_cutout_z(y, is_front=True):
    y_ax = Y_FRONT_AXLE if is_front else Y_REAR_AXLE
    r_arch = ARCH_RADIUS_F if is_front else ARCH_RADIUS_R
    d = abs(y - y_ax)
    if d < r_arch - 0.002:
        z_a = ARCH_CENTER_Z + math.sqrt(max(0.0, r_arch ** 2 - d ** 2))
        return max(0.312, z_a)
    return None


def build_front_and_cab_shell(col, mats):
    """
    Smooth sculpted Nissan Frontier / NP300 front clip + double cab body shell:
      - Authentic raised-fender-crown / stepped-center Frontier hood with GUARDIA REPUBLICANA text
      - Circular front wheel arch cutout + subtle wheel flare + inner dark wheel-well liner
      - Raked windshield, gently arched roof, front & rear tinted side door windows, black B-pillar
      - Vertical rear cab bulkhead closing cleanly with recessed dark-tinted rear cab glass
    """
    z_top_c, z_sh_c, w_body_c, z_bot_c, w_roof_c = cab_profile_curves()

    y_stations = [
        -2.620, -2.595, -2.550, -2.470, -2.360, -2.220, -2.090,
        # Front wheel arch (-2.040 to -1.160) — 11 smooth stations
        -2.040, -2.000, -1.930, -1.835, -1.720, -1.600, -1.480, -1.365, -1.270, -1.200, -1.160,
        # Cowl, windshield & front door
        -1.095, -1.030, -0.940, -0.800, -0.640, -0.460, -0.280, -0.115,
        # Black B-pillar & rear door
        -0.025, 0.140, 0.340, 0.520, 0.655, 0.725, 0.770,
    ]

    # Materials: 0=body, 1=glass, 2=black_trim, 3=dark_recess, 4=steel_black
    body_mats = [mats["body"], mats["glass"], mats["black_trim"], mats["dark_recess"], mats["steel_black"]]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    rings = []
    ring_meta = []

    for y in y_stations:
        zt = eval_hermite(y, z_top_c)
        zs = eval_hermite(y, z_sh_c)
        wb = eval_hermite(y, w_body_c)
        zb = eval_hermite(y, z_bot_c)
        wr = eval_hermite(y, w_roof_c)

        z_arch = arch_cutout_z(y, is_front=True)
        in_arch = z_arch is not None and z_arch > zb + 0.014
        z_low = z_arch if in_arch else zb

        # Blend smoothly from sculpted hood to raised double-cab greenhouse
        cabin_blend = smoothstep((y - (-1.100)) / 0.12)

        # Lower body side profile (u = 0..4 on +X half)
        flare_boost = 0.016 if in_arch else 0.0
        x0 = wb * (0.860 if not in_arch else 0.960) + flare_boost
        z0 = z_low

        z1 = z_low + (0.075 if not in_arch else lerp(0.0, max(0.035, zs - z_low), 0.18))
        z1 = min(z1, zs - 0.14)
        x1 = wb * (0.980 if not in_arch else 0.996) + flare_boost

        z2 = lerp(z1, zs, 0.38)
        x2 = wb * 1.008 + flare_boost * 0.6

        z3 = lerp(z1, zs, 0.74)
        x3 = wb * 1.000

        z4 = zs
        x4 = wb * 0.945

        # Upper profile (u = 5..10): blend between cab greenhouse and muscular Frontier hood
        # --- Cab greenhouse points ---
        # Notice subtle Frontier rear-window upward kick near y > 0.50!
        rear_kick = 0.042 * smoothstep((y - 0.46) / 0.22)
        x5_c = wb * 0.885
        z5_c = zs + 0.020 + rear_kick
        x6_c = lerp(x5_c, wr, 0.36) + 0.014
        z6_c = lerp(z5_c, zt - 0.036, 0.36)
        x7_c = lerp(x5_c, wr, 0.74) + 0.010
        z7_c = lerp(z5_c, zt - 0.036, 0.74)
        x8_c = wr
        z8_c = zt - 0.026
        x9_c = wr * 0.52
        z9_c = zt - 0.005

        # --- Nissan Frontier Hood points (distinctive raised outer fender bulges!) ---
        in_hood = smoothstep((-1.12 - y) / 0.15) * smoothstep((y - (-2.56)) / 0.14)
        fender_bulge = 0.024 * in_hood
        x5_h = wb * 0.85
        z5_h = lerp(zs, zt, 0.56) + fender_bulge
        x6_h = wb * 0.68
        z6_h = lerp(zs, zt, 0.88) + fender_bulge * 0.85
        x7_h = wb * 0.50
        z7_h = lerp(zs, zt, 0.92) + 0.004 * in_hood
        x8_h = wb * 0.32
        z8_h = lerp(zs, zt, 0.96)
        x9_h = wb * 0.15
        z9_h = lerp(zs, zt, 0.99)

        half_pts = [
            (x0, z0),
            (x1, z1),
            (x2, z2),
            (x3, z3),
            (x4, z4),
            (lerp(x5_h, x5_c, cabin_blend), lerp(z5_h, z5_c, cabin_blend)),
            (lerp(x6_h, x6_c, cabin_blend), lerp(z6_h, z6_c, cabin_blend)),
            (lerp(x7_h, x7_c, cabin_blend), lerp(z7_h, z7_c, cabin_blend)),
            (lerp(x8_h, x8_c, cabin_blend), lerp(z8_h, z8_c, cabin_blend)),
            (lerp(x9_h, x9_c, cabin_blend), lerp(z9_h, z9_c, cabin_blend)),
        ]

        ring = []
        for x, z in half_pts:
            ring.append(bm.verts.new((+x, y, z)))
        ring.append(bm.verts.new((0.0, y, zt)))
        for x, z in reversed(half_pts):
            ring.append(bm.verts.new((-x, y, z)))

        rings.append(ring)
        ring_meta.append((y, in_arch, zb, wb, cabin_blend))

    n_rings = len(rings)
    n_pts = len(rings[0])  # 21

    for i in range(n_rings - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        y_mid = 0.5 * (ring_meta[i][0] + ring_meta[i + 1][0])

        for j in range(n_pts - 1):
            if j < 10:
                u_sym = j
                side_sign = +1  # LEFT (+X)
            else:
                u_sym = 19 - j
                side_sign = -1  # RIGHT (-X)

            f = bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))

            mat_idx = 0  # Mat_Body_GuardiaRepublicana
            uv_mode = "WHITE"

            if u_sym <= 4:
                uv_mode = "SIDE"
                # Subtle dark lower rocker lip under doors
                if u_sym == 0 and -1.10 < y_mid < 0.76:
                    mat_idx = 2
                    uv_mode = "WHITE"
            elif y_mid < -1.04:
                # Hood top panels (u_sym >= 5) -> planar hood UV for "GUARDIA / REPUBLICANA"!
                uv_mode = "HOOD"
            elif -1.04 <= y_mid <= -0.45 and u_sym >= 6:
                # Front windshield & A-pillar
                if u_sym == 6:
                    mat_idx = 0  # White painted A-pillar!
                else:
                    mat_idx = 1  # Dark tinted windshield glass
            elif -0.96 <= y_mid <= 0.68 and 5 <= u_sym <= 7:
                # Side door greenhouse windows + B-pillar + white roof cant-rail
                if u_sym == 7:
                    mat_idx = 0  # White painted roof cant-rail!
                elif -0.12 <= y_mid <= -0.02:
                    mat_idx = 4  # Satin black B-pillar divider!
                elif -0.92 <= y_mid < -0.12:
                    mat_idx = 1  # Front door tinted glass
                    if y_mid < -0.82 and u_sym == 5:
                        mat_idx = 2  # Black mirror sail corner
                elif -0.02 < y_mid <= 0.65:
                    mat_idx = 1  # Rear door tinted glass
                else:
                    mat_idx = 0  # White A/C pillar surround
            else:
                # Roof & C-pillar outer body
                mat_idx = 0

            f.material_index = mat_idx

            for loop in f.loops:
                vco = loop.vert.co
                if mat_idx == 0 and uv_mode == "SIDE":
                    loop[uv_layer].uv = side_world_to_uv(vco.x, vco.y, vco.z, side_sign=side_sign)
                elif mat_idx == 0 and uv_mode == "HOOD":
                    loop[uv_layer].uv = hood_world_to_uv(vco.x, vco.y)
                else:
                    loop[uv_layer].uv = WHITE_UV

    # Close FRONT nose cap cleanly along x=0 centerline so left/right UVs never cross!
    ring_f = rings[0]
    y_f = y_stations[0]
    spine_f = []
    for k in range(10):
        zk = ring_f[k].co.z
        yk = y_f - 0.032 * math.sin(math.pi * (k / 10.0))
        spine_f.append(bm.verts.new((0.0, yk, zk)))
    spine_f.append(ring_f[10])

    for k in range(10):
        # Left (+X) front cap
        verts_l = (ring_f[k], spine_f[k], spine_f[k + 1], ring_f[k + 1]) if k < 9 else (ring_f[9], spine_f[9], ring_f[10])
        fl = bm.faces.new(verts_l)
        fl.material_index = 0
        for loop in fl.loops:
            vco = loop.vert.co
            loop[uv_layer].uv = side_world_to_uv(vco.x, vco.y, vco.z, side_sign=+1) if k <= 4 else WHITE_UV

        # Right (-X) front cap
        rk0, rk1 = ring_f[20 - k], ring_f[20 - (k + 1)]
        verts_r = (spine_f[k], rk0, rk1, spine_f[k + 1]) if k < 9 else (spine_f[9], rk0, ring_f[10])
        fr = bm.faces.new(verts_r)
        fr.material_index = 0
        for loop in fr.loops:
            vco = loop.vert.co
            loop[uv_layer].uv = side_world_to_uv(vco.x, vco.y, vco.z, side_sign=-1) if k <= 4 else WHITE_UV

    # Close REAR CAB vertical bulkhead (ring[-1], y = +0.770) with recessed rear cab window!
    ring_r = rings[-1]
    y_back = y_stations[-1]
    # Build clean grid on rear cab wall: lower solid white wall (z up to ~1.22) + upper frame around rear glass
    # Create an inner window ring on the rear cab wall (x in [-0.57, +0.57], z in [1.26, 1.67])
    w_bx = 0.575
    z_wb = 1.255
    z_wt = 1.675
    # Centerline bottom to top (indices 0..4 = lower solid white wall; 5..10 = around rear glass)
    spine_r_low = [bm.verts.new((0.0, y_back, ring_r[k].co.z)) for k in range(6)]
    for k in range(5):
        fl = bm.faces.new((ring_r[k], ring_r[k + 1], spine_r_low[k + 1], spine_r_low[k]))
        fl.material_index = 0
        for loop in fl.loops:
            loop[uv_layer].uv = WHITE_UV
        fr = bm.faces.new((spine_r_low[k], spine_r_low[k + 1], ring_r[20 - (k + 1)], ring_r[20 - k]))
        fr.material_index = 0
        for loop in fr.loops:
            loop[uv_layer].uv = WHITE_UV

    # Inner rear cab glass rectangle (slightly inset -0.015 m forward into cab!)
    y_gl = y_back - 0.016
    vg_bl = bm.verts.new((+w_bx, y_gl, z_wb))
    vg_br = bm.verts.new((-w_bx, y_gl, z_wb))
    vg_tr = bm.verts.new((-w_bx, y_gl, z_wt))
    vg_tl = bm.verts.new((+w_bx, y_gl, z_wt))
    vg_bc = bm.verts.new((0.0,   y_gl, z_wb))
    vg_tc = bm.verts.new((0.0,   y_gl, z_wt))

    # Rear glass panes (material 1 = Mat_TintedGlass)
    for gverts in ((vg_bl, vg_tl, vg_tc, vg_bc), (vg_bc, vg_tc, vg_tr, vg_br)):
        fg = bm.faces.new(gverts)
        fg.material_index = 1
        for loop in fg.loops:
            loop[uv_layer].uv = WHITE_UV

    # White surround panels connecting outer cab ring (indices 5..10..15) to rear glass border
    # Left C-pillar back face, top header, right C-pillar back face, lower sill under glass
    surround_quads = [
        # Lower sill strip between ring_r[5]/spine_r_low[5] and vg_bl/vg_bc/vg_br
        (ring_r[5], vg_bl, vg_bc, spine_r_low[5]),
        (spine_r_low[5], vg_bc, vg_br, ring_r[15]),
        # Left pillar back strip
        (ring_r[5], ring_r[6], vg_tl, vg_bl),
        (ring_r[6], ring_r[7], vg_tl),
        (ring_r[7], ring_r[8], vg_tl),
        # Top header above rear glass
        (ring_r[8], ring_r[9], vg_tc, vg_tl),
        (ring_r[9], ring_r[10], vg_tc),
        (ring_r[10], ring_r[11], vg_tc),
        (ring_r[11], ring_r[12], vg_tr, vg_tc),
        # Right pillar back strip
        (ring_r[12], ring_r[13], vg_tr),
        (ring_r[13], ring_r[14], vg_tr),
        (ring_r[14], ring_r[15], vg_br, vg_tr),
    ]
    for qv in surround_quads:
        try:
            fs = bm.faces.new(qv)
            fs.material_index = 0
            for loop in fs.loops:
                loop[uv_layer].uv = WHITE_UV
        except ValueError:
            pass

    # Black rubber weatherstrip frame right around rear cab window
    frame_pts = [
        (+w_bx + 0.014, y_back + 0.002, z_wb - 0.012),
        (-w_bx - 0.014, y_back + 0.002, z_wb - 0.012),
        (-w_bx - 0.014, y_back + 0.002, z_wt + 0.012),
        (+w_bx + 0.014, y_back + 0.002, z_wt + 0.012),
    ]
    add_tube_chain(bm, frame_pts, radius=0.014, segs=6, mat_idx=2, closed=True)

    # Inner front wheel-well liner tubs & flat dark underbody floor
    for i in range(n_rings - 1):
        vL0, vL1 = rings[i][0], rings[i + 1][0]
        vR0, vR1 = rings[i][20], rings[i + 1][20]
        in_a0, in_a1 = ring_meta[i][1], ring_meta[i + 1][1]
        if in_a0 or in_a1:
            wL0 = bm.verts.new((+0.55, vL0.co.y, vL0.co.z))
            wL1 = bm.verts.new((+0.55, vL1.co.y, vL1.co.z))
            wR0 = bm.verts.new((-0.55, vR0.co.y, vR0.co.z))
            wR1 = bm.verts.new((-0.55, vR1.co.y, vR1.co.z))
            for verts in ((vL0, vL1, wL1, wL0), (vR1, vR0, wR0, wR1), (wL0, wL1, wR1, wR0)):
                try:
                    f = bm.faces.new(verts)
                    f.material_index = 3
                    for loop in f.loops:
                        loop[uv_layer].uv = WHITE_UV
                except ValueError:
                    pass
        else:
            try:
                f = bm.faces.new((vL0, vL1, vR1, vR0))
                f.material_index = 3
                for loop in f.loops:
                    loop[uv_layer].uv = WHITE_UV
            except ValueError:
                pass

    return finalize_mesh(bm, "Cab_And_Hood_Shell", col, body_mats, smooth=True, split_angle_deg=42.0)


# =============================================================================
# 2. OPEN PICKUP CARGO BED + SCULPTED TAILGATE (y = +0.810 to +2.540)
# =============================================================================
def build_pickup_bed(col, mats):
    """
    Authentic open-top Nissan Frontier double-cab pickup cargo bed:
      - Separate from cab with realistic 4 cm cab-to-bed gap (y = +0.77..+0.81)
      - Circular rear wheel arch cutouts around Y_REAR_AXLE = +1.550 with flared lip & inner liner
      - Seamless continuation of black livery stripe, "REPUBLICANA" text & 3 rear white diagonal stripes
      - Hollow recessed black bedliner cargo box interior + wheel-well humps
      - Sculpted rear tailgate with full tailgate UV ("GUARDIA REPUBLICANA" + Guardia crest)
    """
    # Materials: 0=body, 1=bedliner, 2=dark_recess, 3=black_trim
    bed_mats = [mats["body"], mats["bedliner"], mats["dark_recess"], mats["black_trim"]]
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    y_bed = [
        0.810, 0.940, 1.070,
        # Rear wheel arch (+1.105 to +1.995) — 11 smooth stations
        1.105, 1.145, 1.215, 1.310, 1.425, 1.550, 1.675, 1.790, 1.885, 1.955, 1.995,
        # Rear quarter flank to tailgate corner
        2.120, 2.260, 2.390, 2.485, 2.535,
    ]

    w_bed_pts = [
        (0.810, 0.905),
        (1.120, 0.918),
        (1.550, 0.928),  # subtle muscle over rear wheel arch
        (1.980, 0.916),
        (2.350, 0.898),
        (2.490, 0.875),
        (2.535, 0.845),
    ]
    z_top_pts = [
        (0.810, 1.185),
        (1.550, 1.192),
        (2.400, 1.196),
        (2.535, 1.192),
    ]
    z_bot_pts = [
        (0.810, 0.335),
        (1.100, 0.340),
        (2.000, 0.365),
        (2.380, 0.425),
        (2.535, 0.485),  # rear lower corner clears chrome step bumper cleanly!
    ]

    x_inner = 0.755
    z_floor = 0.655

    # Build left (+1) and right (-1) hollow double-walled bed side shells
    # Cross-section per side: outer bottom(0) -> lower flank(1) -> mid flank(2) -> upper flank(3)
    # -> outer top rail(4) -> inner top rail(5) -> inner bed wall bottom(6)
    side_rings = {+1: [], -1: []}
    meta = []

    for y in y_bed:
        wb = eval_hermite(y, w_bed_pts)
        zt = eval_hermite(y, z_top_pts)
        zb = eval_hermite(y, z_bot_pts)

        z_arch = arch_cutout_z(y, is_front=False)
        in_arch = z_arch is not None and z_arch > zb + 0.014
        z_low = z_arch if in_arch else zb
        flare = 0.015 if in_arch else 0.0

        z1 = min(z_low + (0.075 if not in_arch else lerp(0.0, max(0.035, zt - z_low), 0.18)), zt - 0.16)
        z2 = lerp(z1, zt, 0.38)
        z3 = lerp(z1, zt, 0.74)

        prof = [
            (wb * (0.875 if not in_arch else 0.960) + flare, z_low),   # 0: bottom lip
            (wb * (0.985 if not in_arch else 0.996) + flare, z1),      # 1: lower flank
            (wb * 1.006 + flare * 0.6,                       z2),      # 2: mid flank
            (wb * 0.995,                                     z3),      # 3: upper flank
            (wb * 0.935,                                     zt),      # 4: outer bed rail top
            (x_inner,                                        zt - 0.008),  # 5: inner bed rail top
            (x_inner,                                        z_floor), # 6: inner bed floor edge
        ]

        for s in (+1, -1):
            side_rings[s].append([bm.verts.new((s * px, y, pz)) for px, pz in prof])
        meta.append((y, in_arch, zb, zt))

    # Connect bed side rings
    for s in (+1, -1):
        sr = side_rings[s]
        for i in range(len(sr) - 1):
            r0, r1 = sr[i], sr[i + 1]
            for j in range(6):
                verts = (r0[j], r0[j + 1], r1[j + 1], r1[j]) if s > 0 else (r0[j], r1[j], r1[j + 1], r0[j + 1])
                f = bm.faces.new(verts)
                if j <= 3:
                    f.material_index = 0  # Outer painted bed side (livery!)
                    for loop in f.loops:
                        vco = loop.vert.co
                        loop[uv_layer].uv = side_world_to_uv(vco.x, vco.y, vco.z, side_sign=s)
                elif j == 4:
                    f.material_index = 0  # Clean white top bed rail
                    for loop in f.loops:
                        loop[uv_layer].uv = WHITE_UV
                else:
                    f.material_index = 1  # Dark black spray-in bedliner inner wall
                    for loop in f.loops:
                        loop[uv_layer].uv = WHITE_UV

    # Front bed bulkhead (y = +0.810 outer white wall + inner bedliner wall)
    rL0, rR0 = side_rings[+1][0], side_rings[-1][0]
    for j in range(4):
        f = bm.faces.new((rL0[j], rR0[j], rR0[j + 1], rL0[j + 1]))
        f.material_index = 0
        for loop in f.loops:
            loop[uv_layer].uv = WHITE_UV
    # Top rail of front bulkhead
    ft_front = bm.faces.new((rL0[4], rR0[4], rR0[5], rL0[5]))
    ft_front.material_index = 0
    for loop in ft_front.loops:
        loop[uv_layer].uv = WHITE_UV
    # Inner front bulkhead wall (black bedliner)
    fi_front = bm.faces.new((rL0[5], rR0[5], rR0[6], rL0[6]))
    fi_front.material_index = 1
    for loop in fi_front.loops:
        loop[uv_layer].uv = WHITE_UV

    # Bed floor (black bedliner) + subtle longitudinal floor ribs
    for i in range(len(y_bed) - 1):
        fl = bm.faces.new((side_rings[+1][i][6], side_rings[-1][i][6], side_rings[-1][i + 1][6], side_rings[+1][i + 1][6]))
        fl.material_index = 1
        for loop in fl.loops:
            loop[uv_layer].uv = WHITE_UV

    for rx in (-0.52, -0.34, -0.17, 0.0, 0.17, 0.34, 0.52):
        add_box(bm, center=(rx, 1.66, z_floor + 0.008), size=(0.036, 1.54, 0.016), mat_idx=1, uv_layer=uv_layer)

    # Inner bed wheel-well humps (covered in bedliner)
    for s in (+1, -1):
        add_beveled_box(
            bm, center=(s * (x_inner - 0.085), Y_REAR_AXLE, z_floor + 0.115),
            size=(0.18, 0.72, 0.23), mat_idx=1, bevel=0.035, uv_layer=uv_layer
        )

    # Rear Wheel-Well Liner Tubs & Under-Bed Floor
    for i in range(len(y_bed) - 1):
        vL0, vL1 = side_rings[+1][i][0], side_rings[+1][i + 1][0]
        vR0, vR1 = side_rings[-1][i][0], side_rings[-1][i + 1][0]
        in_a0, in_a1 = meta[i][1], meta[i + 1][1]
        if in_a0 or in_a1:
            wL0 = bm.verts.new((+0.55, vL0.co.y, vL0.co.z))
            wL1 = bm.verts.new((+0.55, vL1.co.y, vL1.co.z))
            wR0 = bm.verts.new((-0.55, vR0.co.y, vR0.co.z))
            wR1 = bm.verts.new((-0.55, vR1.co.y, vR1.co.z))
            for verts in ((vL0, vL1, wL1, wL0), (vR1, vR0, wR0, wR1), (wL0, wL1, wR1, wR0)):
                try:
                    f = bm.faces.new(verts)
                    f.material_index = 2
                    for loop in f.loops:
                        loop[uv_layer].uv = WHITE_UV
                except ValueError:
                    pass
        else:
            try:
                f = bm.faces.new((vL0, vL1, vR1, vR0))
                f.material_index = 2
                for loop in f.loops:
                    loop[uv_layer].uv = WHITE_UV
            except ValueError:
                pass

    # --- SCULPTED REAR TAILGATE (y = +2.535, full tailgate UV!) ---
    rLe, rRe = side_rings[+1][-1], side_rings[-1][-1]
    # Build subdivided tailgate outer face (so gentle horizontal curvature + exact tailgate UV map cleanly!)
    nx_t = 12
    # Vertical z samples from rLe[0..4]
    z_samples = [rLe[k].co.z for k in range(5)]
    x_edges   = [rLe[k].co.x for k in range(5)]
    tg_grid = []
    for k in range(5):
        row = []
        xk_max = x_edges[k]
        zk = z_samples[k]
        for ix in range(nx_t + 1):
            t = ix / nx_t  # 0 (+X left) -> 1 (-X right)
            if ix == 0:
                row.append(rLe[k])
            elif ix == nx_t:
                row.append(rRe[k])
            else:
                x_v = lerp(+xk_max, -xk_max, t)
                # Subtle convex automotive crown (+0.022 m at center) + slight Frontier upper spoiler lip
                arch = math.sin(math.pi * t)
                lip = 0.014 if k == 4 else (0.008 if k == 3 else 0.0)
                y_v = 2.535 + 0.020 * arch + lip
                row.append(bm.verts.new((x_v, y_v, zk)))
        tg_grid.append(row)

    for k in range(4):
        for ix in range(nx_t):
            f = bm.faces.new((tg_grid[k][ix], tg_grid[k][ix + 1], tg_grid[k + 1][ix + 1], tg_grid[k + 1][ix]))
            f.material_index = 0
            for loop in f.loops:
                vco = loop.vert.co
                loop[uv_layer].uv = tailgate_world_to_uv(vco.x, vco.z)

    # Top edge of tailgate (connects tg_grid[4] to inner tailgate top edge)
    inner_top_row = [rLe[5]] + [
        bm.verts.new((lerp(+x_inner, -x_inner, ix / nx_t), 2.465, 1.184))
        for ix in range(1, nx_t)
    ] + [rRe[5]]
    for ix in range(nx_t):
        ft = bm.faces.new((tg_grid[4][ix], tg_grid[4][ix + 1], inner_top_row[ix + 1], inner_top_row[ix]))
        ft.material_index = 0
        for loop in ft.loops:
            loop[uv_layer].uv = WHITE_UV

    # Inner tailgate wall (black bedliner)
    inner_bot_row = [rLe[6]] + [
        bm.verts.new((lerp(+x_inner, -x_inner, ix / nx_t), 2.465, z_floor))
        for ix in range(1, nx_t)
    ] + [rRe[6]]
    for ix in range(nx_t):
        fi = bm.faces.new((inner_top_row[ix], inner_top_row[ix + 1], inner_bot_row[ix + 1], inner_bot_row[ix]))
        fi.material_index = 1
        for loop in fi.loops:
            loop[uv_layer].uv = WHITE_UV

    return finalize_mesh(bm, "Pickup_Bed_Body", col, bed_mats, smooth=True, split_angle_deg=40.0)


# =============================================================================
# 3. PROTECTIVE RIOT-CONTROL WIRE MESH GRATES (WINDSHIELD, SIDE DOORS, REAR CAB)
# =============================================================================
def build_window_grates(col, mats):
    """
    Signature Guardia Republicana riot-control diamond wire-mesh cages over ALL cab windows:
      - Curved front windshield protective steel wire screen + 3D tubular steel frame + A-pillar mounts
      - Left & Right front door window wire mesh screens + 3D black steel perimeter frames
      - Left & Right rear door window wire mesh screens + 3D black steel perimeter frames
      - Rear cab window wire mesh screen + 3D black steel perimeter frame
    Uses crisp alpha-clipped tileable diamond mesh texture (Mat_WindowMeshGrate) at real scale!
    """
    z_top_c, z_sh_c, w_body_c, _, w_roof_c = cab_profile_curves()

    # Materials: 0=wire_grate (diamond steel mesh), 1=steel_black (3D tubular frame & mounts)
    mat_list = [mats["wire_grate"], mats["steel_black"]]
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Diamond mesh tiling scale (tiles per meter -> ~3.8 cm diamond pitch!)
    TILE_U = 3.2
    TILE_V = 3.2

    # --- A. FRONT WINDSHIELD PROTECTIVE GRATE ---
    ws_ny = 6
    ws_nx = 10
    ws_grid = []
    for iy in range(ws_ny + 1):
        ty = iy / ws_ny
        y = lerp(-1.025, -0.470, ty)
        zt = eval_hermite(y, z_top_c)
        wr = eval_hermite(y, w_roof_c)
        # Match windshield half-width just inside white A-pillars
        x_lim = wr * 0.89
        row = []
        for ix in range(ws_nx + 1):
            tx = ix / ws_nx
            x = lerp(-x_lim, +x_lim, tx)
            # Subtle windshield lateral curvature matching cab loft + tight proud offset
            nx_n = abs(x) / (x_lim + 1e-6)
            z_surf = zt - 0.022 * (nx_n ** 2)
            y_off = y - 0.018 - 0.010 * (1.0 - nx_n * nx_n)
            z_off = z_surf + 0.015
            row.append(bm.verts.new((x, y_off, z_off)))
        ws_grid.append(row)

    for iy in range(ws_ny):
        for ix in range(ws_nx):
            f = bm.faces.new((ws_grid[iy][ix], ws_grid[iy][ix + 1], ws_grid[iy + 1][ix + 1], ws_grid[iy + 1][ix]))
            f.material_index = 0
            for loop in f.loops:
                p = loop.vert.co
                # Project UV along windshield plane (X across, arc-length along slope)
                s_slope = (p.y + 1.025) * 1.38
                loop[uv_layer].uv = (p.x * TILE_U, s_slope * TILE_V)

    # 3D black steel perimeter frame tracing windshield grate border
    ws_border = (
        [ws_grid[0][ix].co for ix in range(ws_nx + 1)]
        + [ws_grid[iy][ws_nx].co for iy in range(1, ws_ny + 1)]
        + [ws_grid[ws_ny][ix].co for ix in range(ws_nx - 1, -1, -1)]
        + [ws_grid[iy][0].co for iy in range(ws_ny - 1, 0, -1)]
    )
    add_tube_chain(bm, ws_border, radius=0.013, segs=8, mat_idx=1, closed=True)
    # 4 sturdy side mounting standoffs bolting windshield grate into the A-pillars!
    for iy_m in (1, ws_ny - 1):
        for ix_m, sx_m in ((0, -1), (ws_nx, +1)):
            p_out = ws_grid[iy_m][ix_m].co
            p_in = Vector((p_out.x + sx_m * 0.018, p_out.y + 0.050, p_out.z - 0.018))
            add_tube_between(bm, p_out, p_in, radius=0.011, segs=6, mat_idx=1)

    # --- B. SIDE DOOR WINDOW GRATES (FRONT & REAR DOORS, BOTH SIDES) ---
    def side_glass_pt(side_sign, y, fz, offset=0.018):
        zt = eval_hermite(y, z_top_c)
        zs = eval_hermite(y, z_sh_c)
        wb = eval_hermite(y, w_body_c)
        wr = eval_hermite(y, w_roof_c)
        rear_kick = 0.042 * smoothstep((y - 0.46) / 0.22)
        x5 = wb * 0.885
        z5 = zs + 0.020 + rear_kick
        x7 = lerp(x5, wr, 0.74) + 0.010
        z7 = lerp(z5, zt - 0.036, 0.74)
        x = lerp(x5, x7, fz) + offset
        z = lerp(z5, z7, fz)
        return Vector((side_sign * x, y, z))

    # Build a contoured quad grid for each door window grate
    door_windows = [
        # (y_samples, fz_bot_list, fz_top_list)
        # Front door window (follows A-pillar rake cleanly!)
        (
            [-0.86, -0.76, -0.62, -0.46, -0.28, -0.135],
            [0.08,   0.04,  0.03,  0.03,  0.03,  0.03],
            [0.24,   0.52,  0.80,  0.94,  0.95,  0.95],
        ),
        # Rear door window (follows Frontier upward rear corner kick!)
        (
            [-0.005, 0.14, 0.30, 0.46, 0.58, 0.645],
            [0.03,   0.03, 0.03, 0.04, 0.08, 0.14],
            [0.95,   0.95, 0.94, 0.92, 0.86, 0.76],
        ),
    ]

    for side_sign in (+1, -1):
        for ys, fz_bots, fz_tops in door_windows:
            ny = len(ys) - 1
            nz = 4
            grid = []
            for iy, y in enumerate(ys):
                row = []
                for iz in range(nz + 1):
                    fz = lerp(fz_bots[iy], fz_tops[iy], iz / nz)
                    row.append(bm.verts.new(side_glass_pt(side_sign, y, fz, offset=0.016)))
                grid.append(row)

            for iy in range(ny):
                for iz in range(nz):
                    if side_sign > 0:
                        verts = (grid[iy][iz], grid[iy][iz + 1], grid[iy + 1][iz + 1], grid[iy + 1][iz])
                    else:
                        verts = (grid[iy][iz], grid[iy + 1][iz], grid[iy + 1][iz + 1], grid[iy][iz + 1])
                    f = bm.faces.new(verts)
                    f.material_index = 0
                    for loop in f.loops:
                        p = loop.vert.co
                        loop[uv_layer].uv = (p.y * TILE_U, p.z * TILE_V)

            # 3D black steel perimeter frame around each side window grate
            border = (
                [grid[iy][0].co for iy in range(ny + 1)]
                + [grid[ny][iz].co for iz in range(1, nz + 1)]
                + [grid[iy][nz].co for iy in range(ny - 1, -1, -1)]
                + [grid[0][iz].co for iz in range(nz - 1, 0, -1)]
            )
            add_tube_chain(bm, border, radius=0.011, segs=6, mat_idx=1, closed=True)

    # --- C. REAR CAB WINDOW PROTECTIVE GRATE ---
    w_rx = 0.565
    z_rb = 1.262
    z_rt = 1.668
    y_rg = 0.790
    v_rbl = bm.verts.new((+w_rx, y_rg, z_rb))
    v_rbr = bm.verts.new((-w_rx, y_rg, z_rb))
    v_rtr = bm.verts.new((-w_rx, y_rg, z_rt))
    v_rtl = bm.verts.new((+w_rx, y_rg, z_rt))
    frg = bm.faces.new((v_rbl, v_rbr, v_rtr, v_rtl))
    frg.material_index = 0
    for loop in frg.loops:
        p = loop.vert.co
        loop[uv_layer].uv = (p.x * TILE_U, p.z * TILE_V)

    add_tube_chain(
        bm,
        [(+w_rx, y_rg, z_rb), (-w_rx, y_rg, z_rb), (-w_rx, y_rg, z_rt), (+w_rx, y_rg, z_rt)],
        radius=0.011, segs=6, mat_idx=1, closed=True,
    )

    return finalize_mesh(bm, "Protective_Window_Grates", col, mat_list, smooth=True, split_angle_deg=35.0)


# =============================================================================
# 4. FRONT FASCIA (NISSAN V-MOTION GRILLE, HEADLIGHTS, FOG LIGHTS, FRONT PLATE)
# =============================================================================
def build_front_fascia(col, mats):
    """
    Authentic Nissan Frontier / NP300 Navara D23 front fascia:
      - Bold chrome V-Motion grille surround + black horizontal-slat grille + chrome Nissan badge
      - Angular swept-back headlights (dual projector LEDs, DRL bar, amber corner, clear lens)
      - Wide lower black center air intake + deeply recessed black fog light pockets w/ round lamps
      - Centered front white/gray license plate + lower black air dam
    """
    # 0=black_trim, 1=dark_recess, 2=chrome, 3=headlight_led, 4=headlight_glass, 5=amber, 6=plate
    mat_list = [
        mats["black_trim"],
        mats["dark_recess"],
        mats["chrome"],
        mats["headlight_led"],
        mats["headlight_glass"],
        mats["amber"],
        mats["plate"],
    ]
    bm = bmesh.new()

    # --- A. NISSAN V-MOTION MAIN GRILLE ---
    # Deep matte-black radiator backing box
    add_beveled_box(bm, center=(0.0, -2.595, 0.875), size=(0.82, 0.08, 0.255), mat_idx=1, bevel=0.012)

    # 3 crisp horizontal dark grille slats
    for kz in (0.805, 0.875, 0.945):
        w_slat = 0.72 + (kz - 0.805) * 0.65
        add_beveled_box(bm, center=(0.0, -2.628, kz), size=(w_slat, 0.022, 0.022), mat_idx=0, bevel=0.004)

    # Bold Chrome V-Motion U/V-shaped surround (left leg, bottom bar, right leg, subtle upper chrome brow!)
    v_pts = [
        (+0.435, -2.585, 0.995),
        (+0.395, -2.622, 0.890),
        (+0.320, -2.636, 0.768),
        (+0.220, -2.642, 0.748),
        ( 0.000, -2.646, 0.744),
        (-0.220, -2.642, 0.748),
        (-0.320, -2.636, 0.768),
        (-0.395, -2.622, 0.890),
        (-0.435, -2.585, 0.995),
    ]
    add_tube_chain(bm, v_pts, radius=0.025, segs=10, mat_idx=2, closed=False)
    # Upper thin chrome edge under hood lip
    add_tube_chain(
        bm,
        [(+0.420, -2.585, 0.996), (0.0, -2.620, 1.002), (-0.420, -2.585, 0.996)],
        radius=0.014, segs=8, mat_idx=2, closed=False,
    )

    # Center Chrome Nissan Circular Emblem + Horizontal Bar
    em_y = -2.644
    em_z = 0.878
    # Dark circular backing behind badge
    add_cylinder(bm, center=(0.0, em_y + 0.010, em_z), r1=0.078, r2=0.078, depth=0.018, segs=22, mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0))
    # Outer chrome ring (torus-like segmented tube)
    ring_pts = [
        (0.068 * math.cos(2.0 * math.pi * k / 20), em_y, em_z + 0.068 * math.sin(2.0 * math.pi * k / 20))
        for k in range(20)
    ]
    add_tube_chain(bm, ring_pts, radius=0.011, segs=6, mat_idx=2, closed=True)
    # Horizontal chrome Nissan crossbar across emblem
    add_beveled_box(bm, center=(0.0, em_y - 0.004, em_z), size=(0.168, 0.016, 0.034), mat_idx=2, bevel=0.004)
    # Subtle dark text inset band on crossbar
    add_box(bm, center=(0.0, em_y - 0.011, em_z), size=(0.128, 0.004, 0.014), mat_idx=1)

    # --- B. ANGULAR SWEPT-BACK FRONTIER HEADLIGHTS (LEFT & RIGHT) ---
    # Positive yaw (+s * 0.38) sweeps outer edge BACKWARD (+Y) so headlights sit proud of front nose
    # while wrapping cleanly flush into the curved front fenders!
    for s in (+1, -1):
        yaw = +s * 0.38
        # Dark recessed headlight housing bucket
        add_beveled_box(
            bm, center=(s * 0.630, -2.495, 0.892),
            size=(0.380, 0.135, 0.168), mat_idx=1,
            rot_euler=(0.0, -s * 0.03, yaw), bevel=0.020
        )
        # Inner bright chrome reflector bowl backing
        add_beveled_box(
            bm, center=(s * 0.620, -2.532, 0.894),
            size=(0.335, 0.062, 0.138), mat_idx=2,
            rot_euler=(0.0, -s * 0.03, yaw), bevel=0.014
        )
        # Main inner projector LED headlamp (auto-wired _nightFrontMats!)
        add_cylinder(
            bm, center=(s * 0.545, -2.578, 0.896),
            r1=0.050, r2=0.044, depth=0.042, segs=16, mat_idx=3,
            rot_euler=(math.pi * 0.5, 0.0, yaw)
        )
        # Outer high-beam / secondary reflector lamp
        add_cylinder(
            bm, center=(s * 0.678, -2.525, 0.898),
            r1=0.042, r2=0.036, depth=0.038, segs=14, mat_idx=3,
            rot_euler=(math.pi * 0.5, 0.0, yaw)
        )
        # Frontier signature boomerang LED DRL strip along bottom & inner edge
        add_tube_chain(
            bm,
            [
                (s * 0.455, -2.605, 0.840),
                (s * 0.610, -2.555, 0.834),
                (s * 0.768, -2.468, 0.864),
            ],
            radius=0.010, segs=6, mat_idx=3, closed=False,
        )
        # Outer amber turn signal reflector corner wrapped cleanly along fender side
        add_beveled_box(
            bm, center=(s * 0.798, -2.420, 0.904),
            size=(0.068, 0.095, 0.122), mat_idx=5,
            rot_euler=(0.0, 0.0, +s * 0.50), bevel=0.010
        )
        # Flush clear outer headlight glass lens wrap
        add_beveled_box(
            bm, center=(s * 0.635, -2.542, 0.894),
            size=(0.390, 0.075, 0.164), mat_idx=4,
            rot_euler=(0.0, -s * 0.03, yaw), bevel=0.022
        )

    # --- C. FRONT LICENSE PLATE (CENTERED BELOW GRILLE, PROUD OF CONVEX BUMPER NOSE) ---
    add_beveled_box(bm, center=(0.0, -2.652, 0.640), size=(0.385, 0.024, 0.118), mat_idx=0, bevel=0.005)
    add_beveled_box(bm, center=(0.0, -2.664, 0.640), size=(0.355, 0.012, 0.094), mat_idx=6, bevel=0.003)

    # --- D. LOWER CENTER AIR INTAKE & RECESSED FOG LIGHT POCKETS ---
    # Trapezoidal lower center matte-black air dam grille
    add_beveled_box(bm, center=(0.0, -2.612, 0.478), size=(0.78, 0.085, 0.135), mat_idx=1, bevel=0.015)
    for kz in (0.445, 0.478, 0.511):
        add_box(bm, center=(0.0, -2.652, kz), size=(0.72, 0.016, 0.012), mat_idx=0)

    # Left & Right recessed matte-black fog light housings + round lamps (swept backward with +s * 0.34!)
    for s in (+1, -1):
        yaw_f = +s * 0.34
        # Recessed matte-black trapezoidal bezel pocket cleanly visible in front bumper cheek
        add_beveled_box(
            bm, center=(s * 0.625, -2.548, 0.556),
            size=(0.245, 0.078, 0.122), mat_idx=0,
            rot_euler=(0.0, 0.0, yaw_f), bevel=0.016
        )
        add_beveled_box(
            bm, center=(s * 0.628, -2.566, 0.556),
            size=(0.195, 0.045, 0.090), mat_idx=1,
            rot_euler=(0.0, 0.0, yaw_f), bevel=0.010
        )
        # Round fog lamp housing + chrome bezel + bright emitter
        add_cylinder(
            bm, center=(s * 0.630, -2.582, 0.554),
            r1=0.044, r2=0.042, depth=0.024, segs=16, mat_idx=2,
            rot_euler=(math.pi * 0.5, 0.0, yaw_f)
        )
        add_cylinder(
            bm, center=(s * 0.632, -2.592, 0.554),
            r1=0.034, r2=0.034, depth=0.014, segs=16, mat_idx=3,
            rot_euler=(math.pi * 0.5, 0.0, yaw_f)
        )

    # Subtle lower matte-black bumper skid valance underneath chin
    add_beveled_box(bm, center=(0.0, -2.555, 0.335), size=(1.18, 0.16, 0.052), mat_idx=0, bevel=0.012)

    return finalize_mesh(bm, "Front_Fascia", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 5. REAR FASCIA (VERTICAL TAILLIGHTS, CHROME STEP BUMPER, TAILGATE BADGE, 3RD BRAKE LIGHT)
# =============================================================================
def build_rear_fascia(col, mats):
    """
    Authentic Nissan Frontier rear fascia matching VISTA TRASERA & VISTA LATERAL:
      - Tall vertical wrap-around ruby-red taillights with clear center reverse/indicator segments
      - Brushed silver / chrome rear step bumper with black top step pad + center license plate pocket
      - Centered chrome Nissan badge + black tailgate pull handle
      - High-mount red 3rd brake light at rear cab roof edge
      - Steel exhaust tailpipe angled downward behind rear right wheel
    """
    # 0=taillight_red, 1=taillight_clear, 2=black_trim, 3=dark_recess, 4=chrome, 5=brushed_silver, 6=plate, 7=steel
    mat_list = [
        mats["taillight_red"],
        mats["taillight_clear"],
        mats["black_trim"],
        mats["dark_recess"],
        mats["chrome"],
        mats["brushed_silver"],
        mats["plate"],
        mats["steel"],
    ]
    bm = bmesh.new()

    # --- A. TALL VERTICAL WRAP-AROUND FRONTIER TAILLIGHTS (LEFT & RIGHT) ---
    for s in (+1, -1):
        # Outer dark housing trim wrapping bed rear corner
        add_beveled_box(
            bm, center=(s * 0.818, 2.488, 0.922),
            size=(0.145, 0.165, 0.425), mat_idx=2,
            rot_euler=(0.0, 0.0, s * 0.14), bevel=0.020
        )
        # Main upper ruby-red brake/tail light cluster (auto-wired _nightBackMats!)
        add_beveled_box(
            bm, center=(s * 0.822, 2.502, 1.022),
            size=(0.132, 0.158, 0.195), mat_idx=0,
            rot_euler=(0.0, 0.0, s * 0.14), bevel=0.018
        )
        # Center clear/white reverse & turn indicator horizontal bar
        add_beveled_box(
            bm, center=(s * 0.826, 2.512, 0.900),
            size=(0.128, 0.142, 0.072), mat_idx=1,
            rot_euler=(0.0, 0.0, s * 0.14), bevel=0.010
        )
        # Lower ruby-red tail/reflector cluster
        add_beveled_box(
            bm, center=(s * 0.822, 2.502, 0.790),
            size=(0.132, 0.158, 0.145), mat_idx=0,
            rot_euler=(0.0, 0.0, s * 0.14), bevel=0.018
        )

    # --- B. TAILGATE HANDLE & CENTER CHROME NISSAN BADGE ---
    # Subtle matte-black tailgate latch handle pocket near top center
    add_beveled_box(bm, center=(0.0, 2.556, 1.078), size=(0.175, 0.028, 0.048), mat_idx=2, bevel=0.008)
    add_box(bm, center=(0.0, 2.564, 1.070), size=(0.125, 0.014, 0.022), mat_idx=3)

    # Center Chrome Nissan Circular Emblem (matching VISTA TRASERA!)
    by = 2.566
    bz = 0.992
    add_cylinder(bm, center=(0.0, by - 0.006, bz), r1=0.068, r2=0.068, depth=0.016, segs=22, mat_idx=3, rot_euler=(math.pi * 0.5, 0.0, 0.0))
    ring_pts = [
        (0.060 * math.cos(2.0 * math.pi * k / 20), by, bz + 0.060 * math.sin(2.0 * math.pi * k / 20))
        for k in range(20)
    ]
    add_tube_chain(bm, ring_pts, radius=0.009, segs=6, mat_idx=4, closed=True)
    add_beveled_box(bm, center=(0.0, by + 0.003, bz), size=(0.148, 0.014, 0.028), mat_idx=4, bevel=0.003)

    # --- C. BRUSHED SILVER / CHROME REAR STEP BUMPER ---
    # Left & Right chrome/silver outer bumper wings (wrapping slightly around bed corners)
    for s in (+1, -1):
        add_beveled_box(
            bm, center=(s * 0.575, 2.555, 0.495),
            size=(0.610, 0.195, 0.175), mat_idx=5, bevel=0.026
        )
        # Wrapped corner cheek curving forward toward wheel arch
        add_beveled_box(
            bm, center=(s * 0.855, 2.478, 0.495),
            size=(0.095, 0.220, 0.168), mat_idx=5,
            rot_euler=(0.0, 0.0, -s * 0.22), bevel=0.024
        )
        # Black textured top step pad on outer wing
        add_beveled_box(
            bm, center=(s * 0.560, 2.555, 0.582),
            size=(0.560, 0.145, 0.024), mat_idx=2, bevel=0.006
        )

    # Center depressed matte-black step well + rear license plate pocket
    add_beveled_box(bm, center=(0.0, 2.525, 0.478), size=(0.560, 0.165, 0.152), mat_idx=2, bevel=0.016)
    add_beveled_box(bm, center=(0.0, 2.585, 0.472), size=(0.435, 0.045, 0.128), mat_idx=3, bevel=0.008)
    # Rear white/gray license plate
    add_beveled_box(bm, center=(0.0, 2.606, 0.472), size=(0.375, 0.014, 0.104), mat_idx=6, bevel=0.003)
    # Two small black license plate light housings flanking plate
    for s in (+1, -1):
        add_box(bm, center=(s * 0.220, 2.600, 0.495), size=(0.036, 0.022, 0.032), mat_idx=2)

    # Lower matte-black rear hitch/valance bar under bumper
    add_beveled_box(bm, center=(0.0, 2.500, 0.398), size=(1.10, 0.12, 0.048), mat_idx=3, bevel=0.008)

    # --- D. HIGH-MOUNT 3RD BRAKE LIGHT AT TOP REAR EDGE OF CAB ---
    add_beveled_box(bm, center=(0.0, 0.778, 1.748), size=(0.260, 0.032, 0.036), mat_idx=2, bevel=0.006)
    add_beveled_box(bm, center=(0.0, 0.790, 1.748), size=(0.220, 0.014, 0.022), mat_idx=0, bevel=0.004)

    # --- E. EXHAUST TAILPIPE (visible behind rear wheel in VISTA LATERAL!) ---
    add_tube_chain(
        bm,
        [
            (-0.56, 1.98, 0.39),
            (-0.62, 2.24, 0.37),
            (-0.66, 2.38, 0.335),
        ],
        radius=0.028, segs=12, mat_idx=7, closed=False,
    )
    add_cylinder(
        bm, center=(-0.665, 2.388, 0.332), r1=0.021, r2=0.021, depth=0.025,
        segs=10, mat_idx=3, rot_euler=(math.pi * 0.42, 0.0, -0.18)
    )

    return finalize_mesh(bm, "Rear_Fascia", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 6. GUARDIA REPUBLICANA RED / WHITE / BLUE ROOF LIGHTBAR (RIGGED FOR SIREN!)
# =============================================================================
def build_police_lightbar(col, mats):
    """
    Low-profile aerodynamic police LED lightbar mounted cleanly on the cab roof:
      - Siren_Housing: black mounting feet, black base chassis, center white/clear divider lens
      - Siren_Left:  driver side (+X) glowing RED dome (Mat_Baliza_Red_L)
      - Siren_Right: passenger side (-X) glowing BLUE dome (Mat_Baliza_Blue_R)
    Color layout 100% verified against VISTA FRONTAL, VISTA LATERAL, and VISTA TRASERA!
    """
    y_bar = -0.020
    z_roof = 1.810
    z_base = z_roof + 0.056
    z_dome = z_base + 0.054

    # 1. Siren_Housing (mounts + base + center white divider)
    bm_h = bmesh.new()
    h_mats = [mats["steel_black"], mats["black_trim"], mats["baliza_center"], mats["chrome"]]

    # Twin roof mounting clamp brackets sitting solidly on the roof contour
    for s in (+1, -1):
        add_beveled_box(bm_h, center=(s * 0.495, y_bar, z_roof + 0.022), size=(0.105, 0.210, 0.068), mat_idx=0, bevel=0.010)
        # Curved gutter clamp foot
        add_beveled_box(bm_h, center=(s * 0.555, y_bar, z_roof - 0.002), size=(0.075, 0.185, 0.024), mat_idx=1, rot_euler=(0.0, s * 0.16, 0.0), bevel=0.005)

    # Full-width sleek matte-black lower extrusion tray
    add_beveled_box(bm_h, center=(0.0, y_bar, z_base), size=(1.18, 0.255, 0.036), mat_idx=0, bevel=0.012)
    # Center clear/white divider section (between RED and BLUE halves!)
    add_beveled_box(bm_h, center=(0.0, y_bar, z_dome), size=(0.185, 0.242, 0.088), mat_idx=2, bevel=0.022)
    # Two thin black structural divider ribs flanking the white center
    for s in (+1, -1):
        add_beveled_box(bm_h, center=(s * 0.095, y_bar, z_dome), size=(0.018, 0.246, 0.090), mat_idx=0, bevel=0.004)
    # Top chrome/silver accent strip on center module
    add_beveled_box(bm_h, center=(0.0, y_bar, z_dome + 0.044), size=(0.160, 0.160, 0.010), mat_idx=3, bevel=0.003)

    finalize_mesh(bm_h, "Siren_Housing", col, h_mats, smooth=True, split_angle_deg=36.0)

    # 2. Siren_Left (+X driver side -> RED!)
    bm_l = bmesh.new()
    add_beveled_box(bm_l, center=(+0.345, y_bar, z_dome), size=(0.485, 0.246, 0.092), mat_idx=0, bevel=0.028)
    finalize_mesh(bm_l, "Siren_Left", col, [mats["baliza_red_l"]], smooth=True, split_angle_deg=40.0)

    # 3. Siren_Right (-X passenger side -> BLUE!)
    bm_r = bmesh.new()
    add_beveled_box(bm_r, center=(-0.345, y_bar, z_dome), size=(0.485, 0.246, 0.092), mat_idx=0, bevel=0.028)
    finalize_mesh(bm_r, "Siren_Right", col, [mats["baliza_blue_r"]], smooth=True, split_angle_deg=40.0)


# =============================================================================
# 7. EXTERIOR TRIM (CHROME MIRRORS, HANDLES, SIDE STEPS, ANTENNA, WIPERS) & CABIN INTERIOR
# =============================================================================
def build_exterior_trim_and_cabin(col, mats):
    """
    Signature Frontier exterior trim details + visible charcoal cabin interior:
      - Bright chrome wing mirrors on black stalks (visible in all 3 views!)
      - 4 bright chrome exterior door pull handles
      - Tubular brushed-silver side step running boards with black step pads & brackets
      - Rear roof-mounted black whip radio antenna (angled rearward)
      - Pair of front windshield wipers
      - Complete charcoal interior (dashboard, left-side steering wheel, front/rear seats & headrests)
    """
    # 0=black_trim, 1=chrome, 2=brushed_silver, 3=steel_black, 4=interior, 5=dark_recess, 6=glass
    mat_list = [
        mats["black_trim"],
        mats["chrome"],
        mats["brushed_silver"],
        mats["steel_black"],
        mats["interior"],
        mats["dark_recess"],
        mats["glass"],
    ]
    bm = bmesh.new()

    # --- A. CHROME SIDE WING MIRRORS (LEFT & RIGHT) ---
    for s in (+1, -1):
        # Black triangular door sail mount + angled stalk
        add_beveled_box(bm, center=(s * 0.855, -0.855, 1.185), size=(0.055, 0.115, 0.088), mat_idx=0, bevel=0.010)
        add_tube_between(bm, (s * 0.870, -0.855, 1.195), (s * 0.960, -0.835, 1.225), radius=0.022, segs=8, mat_idx=0)
        # Sculpted bright CHROME mirror housing cap (swept gently backward with +s * 0.14!)
        add_beveled_box(
            bm, center=(s * 0.995, -0.820, 1.242),
            size=(0.145, 0.112, 0.122), mat_idx=1,
            rot_euler=(0.0, 0.0, +s * 0.14), bevel=0.026
        )
        # Black lower bezel lip & mirror glass facing rearward (+Y)
        add_beveled_box(
            bm, center=(s * 0.995, -0.808, 1.200),
            size=(0.135, 0.095, 0.036), mat_idx=0,
            rot_euler=(0.0, 0.0, +s * 0.14), bevel=0.008
        )
        add_box(
            bm, center=(s * 0.995, -0.764, 1.245),
            size=(0.118, 0.008, 0.092), mat_idx=6,
            rot_euler=(0.0, 0.0, +s * 0.14)
        )

    # --- B. 4 CHROME EXTERIOR DOOR HANDLES (placed cleanly along top edge of black band above lettering!) ---
    for s in (+1, -1):
        for y_h, z_h in ((-0.235, 1.045), (0.515, 1.072)):
            # Dark finger pocket recess behind handle
            add_beveled_box(bm, center=(s * 0.900, y_h, z_h), size=(0.018, 0.135, 0.038), mat_idx=5, bevel=0.006)
            # Chrome pull grip bar
            add_beveled_box(bm, center=(s * 0.918, y_h, z_h + 0.003), size=(0.022, 0.148, 0.025), mat_idx=1, bevel=0.007)

    # --- C. TUBULAR SILVER/CHROME SIDE STEP RUNNING BOARDS ---
    for s in (+1, -1):
        x_step = s * 0.895
        z_step = 0.285
        # Main brushed-silver/chrome oval side step tube between front & rear wheels
        add_cylinder(
            bm, center=(x_step, -0.175, z_step),
            r1=0.038, r2=0.038, depth=1.74, segs=14, mat_idx=2,
            rot_euler=(math.pi * 0.5, 0.0, 0.0)
        )
        # Curved black end-caps tapering cleanly into the rocker sill
        for y_end, y_in in ((-1.045, -1.095), (0.695, 0.745)):
            add_tube_between(
                bm, (x_step, y_end, z_step), (s * 0.770, y_in, z_step + 0.018),
                radius=0.034, segs=10, mat_idx=0
            )
        # Black textured top step pads under front & rear doors
        for y_pad in (-0.58, 0.26):
            add_beveled_box(
                bm, center=(x_step - s * 0.005, y_pad, z_step + 0.036),
                size=(0.088, 0.56, 0.016), mat_idx=0, bevel=0.004
            )
        # 3 underbody steel mounting brackets per side
        for y_br in (-0.82, -0.16, 0.48):
            add_tube_between(
                bm, (x_step - s * 0.015, y_br, z_step), (s * 0.62, y_br, z_step + 0.065),
                radius=0.018, segs=6, mat_idx=3
            )

    # --- D. REAR ROOF RADIO WHIP ANTENNA ---
    add_cylinder(bm, center=(0.0, 0.565, 1.808), r1=0.022, r2=0.016, depth=0.024, segs=10, mat_idx=0)
    add_tube_between(bm, (0.0, 0.565, 1.818), (0.0, 0.715, 2.155), radius=0.0045, segs=6, mat_idx=3)

    # --- E. FRONT WINDSHIELD WIPERS ---
    for x0, x1 in ((-0.52, -0.02), (0.04, 0.56)):
        add_tube_between(bm, (x0, -1.055, 1.188), (x1, -1.045, 1.196), radius=0.009, segs=6, mat_idx=0)

    # --- F. CABIN INTERIOR (SUBTLY VISIBLE THROUGH TINTED GLASS & WIRE MESH) ---
    # Dashboard + center console + instrument binnacle
    add_beveled_box(bm, center=(0.0, -0.78, 1.14), size=(1.42, 0.44, 0.24), mat_idx=4, bevel=0.03)
    add_beveled_box(bm, center=(+0.36, -0.74, 1.26), size=(0.38, 0.24, 0.12), mat_idx=5, bevel=0.02)
    add_beveled_box(bm, center=(0.0, -0.45, 0.86), size=(0.24, 0.92, 0.34), mat_idx=4, bevel=0.02)

    # Steering column & steering wheel on driver side (+X = +0.36)
    add_tube_between(bm, (+0.36, -0.76, 1.14), (+0.36, -0.58, 1.23), radius=0.026, segs=8, mat_idx=5)
    sw_pts = [
        (0.36 + 0.165 * math.cos(2.0 * math.pi * k / 18), -0.57 + 0.045 * math.sin(2.0 * math.pi * k / 18), 1.235 + 0.160 * math.sin(2.0 * math.pi * k / 18))
        for k in range(18)
    ]
    add_tube_chain(bm, sw_pts, radius=0.017, segs=6, mat_idx=0, closed=True)

    # Front driver & passenger bucket seats + headrests
    for s in (+1, -1):
        # Seat cushion
        add_beveled_box(bm, center=(s * 0.36, -0.28, 0.84), size=(0.48, 0.46, 0.14), mat_idx=4, bevel=0.03)
        # Reclined backrest
        add_beveled_box(bm, center=(s * 0.36, -0.06, 1.18), size=(0.46, 0.14, 0.56), mat_idx=4, rot_euler=(-0.18, 0.0, 0.0), bevel=0.03)
        # Headrest
        add_beveled_box(bm, center=(s * 0.36, -0.01, 1.54), size=(0.24, 0.11, 0.17), mat_idx=4, bevel=0.025)

    # Rear bench seat + 3 headrests (visible through rear cab window & rear mesh!)
    add_beveled_box(bm, center=(0.0, 0.44, 0.86), size=(1.36, 0.44, 0.14), mat_idx=4, bevel=0.03)
    add_beveled_box(bm, center=(0.0, 0.64, 1.20), size=(1.34, 0.14, 0.54), mat_idx=4, rot_euler=(-0.12, 0.0, 0.0), bevel=0.03)
    for hx in (-0.42, 0.0, +0.42):
        add_beveled_box(bm, center=(hx, 0.66, 1.53), size=(0.22, 0.10, 0.16), mat_idx=4, bevel=0.022)

    # Interior rear-view mirror
    add_beveled_box(bm, center=(0.0, -0.60, 1.61), size=(0.21, 0.04, 0.06), mat_idx=0, bevel=0.01)

    return finalize_mesh(bm, "Exterior_Trim_And_Cabin", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 8. PICKUP LADDER CHASSIS, AXLES & BRAKES
# =============================================================================
def build_chassis_and_brakes(col, mats):
    bm = bmesh.new()
    mat_list = [mats["dark_recess"], mats["steel"], mats["black_trim"]]

    # Ladder-frame main rails + dark floor pan
    for s in (+1, -1):
        add_box(bm, center=(s * 0.44, 0.0, 0.345), size=(0.09, 4.45, 0.11), mat_idx=0)
    add_box(bm, center=(0.0, -0.10, 0.355), size=(1.22, 3.85, 0.075), mat_idx=0)

    # Rear differential pumpkin + front & rear axles + brake rotors/calipers
    add_cylinder(bm, center=(0.0, Y_REAR_AXLE, TIRE_RADIUS), r1=0.115, r2=0.115, depth=0.18, segs=12, mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    for y_ax in (Y_FRONT_AXLE, Y_REAR_AXLE):
        add_cylinder(
            bm, center=(0.0, y_ax, TIRE_RADIUS), r1=0.036, r2=0.036, depth=TRACK_X * 1.82,
            segs=10, mat_idx=0, rot_euler=(0.0, math.pi * 0.5, 0.0)
        )
        for s in (+1, -1):
            # Steel brake rotor disc
            add_cylinder(
                bm, center=(s * (TRACK_X - 0.040), y_ax, TIRE_RADIUS),
                r1=0.165, r2=0.165, depth=0.024,
                segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0)
            )
            # Brake caliper
            add_beveled_box(
                bm, center=(s * (TRACK_X - 0.036), y_ax + 0.115, TIRE_RADIUS + 0.040),
                size=(0.056, 0.092, 0.118), mat_idx=2, bevel=0.010
            )

    return finalize_mesh(bm, "Chassis_And_Brakes", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 9. RIGGED 6-SPOKE NISSAN FRONTIER ALLOY WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
# =============================================================================
def build_pickup_wheel(name, center_xyz, is_left, col, mats):
    """
    Authentic Nissan Frontier 6-spoke silver alloy pickup wheel matching VISTA LATERAL:
      - Chunky rounded street/highway pickup tire (OD = 0.750 m, width = 0.255 m) w/ rain grooves
      - Sculpted 6-spoke silver alloy rim with center hub cap & 6 recessed lug nut pockets
      - Exact rotational origin at center_xyz; min world Z == 0.0000
    """
    bm = bmesh.new()
    # 0=tire, 1=rim_silver, 2=dark_recess, 3=chrome
    mat_list = [mats["tire"], mats["rim_silver"], mats["dark_recess"], mats["chrome"]]

    sign = 1.0 if is_left else -1.0
    hw = TIRE_WIDTH * 0.5
    r_out = TIRE_RADIUS
    r_rim = 0.232
    segs = 28

    tire_prof = [
        (-hw * 0.82, r_rim - 0.008),
        (-hw * 0.96, r_rim + 0.036),
        (-hw * 1.00, r_rim + 0.078),
        (-hw * 0.92, r_out - 0.012),
        (-hw * 0.70, r_out),
        (-hw * 0.36, r_out - 0.003),
        (-hw * 0.30, r_out - 0.010),  # longitudinal groove 1
        (-hw * 0.24, r_out - 0.002),
        ( 0.00,      r_out),
        ( hw * 0.24, r_out - 0.002),
        ( hw * 0.30, r_out - 0.010),  # longitudinal groove 2
        ( hw * 0.36, r_out - 0.003),
        ( hw * 0.70, r_out),
        ( hw * 0.92, r_out - 0.012),
        ( hw * 1.00, r_rim + 0.078),
        ( hw * 0.96, r_rim + 0.036),
        ( hw * 0.82, r_rim - 0.008),
    ]

    rings = []
    for k in range(segs):
        ang = (2.0 * math.pi * k) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new((px, ca * pr, sa * pr)) for px, pr in tire_prof])

    n_p = len(tire_prof)
    for k in range(segs):
        kn = (k + 1) % segs
        for j in range(n_p - 1):
            f = bm.faces.new((rings[k][j], rings[kn][j], rings[kn][j + 1], rings[k][j + 1]))
            f.material_index = 0

    # Rim outer lip & dark inner barrel
    rim_prof = [
        (-hw * 0.78, r_rim - 0.020),
        ( hw * 0.66, r_rim - 0.020),
        ( hw * 0.84, r_rim + 0.003),
        ( hw * 0.88, r_rim - 0.005),
        ( hw * 0.82, r_rim - 0.022),
    ]
    if not is_left:
        rim_prof = [(-px, pr) for px, pr in rim_prof]

    rrings = []
    for k in range(segs):
        ang = (2.0 * math.pi * k) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        rrings.append([bm.verts.new((px, ca * pr, sa * pr)) for px, pr in rim_prof])

    for k in range(segs):
        kn = (k + 1) % segs
        for j in range(len(rim_prof) - 1):
            f = bm.faces.new((rrings[k][j], rrings[kn][j], rrings[kn][j + 1], rrings[k][j + 1]))
            f.material_index = 2 if j == 0 else 1

    # Inner dark backing disc behind spokes
    add_cylinder(
        bm, center=(sign * (hw * 0.12), 0.0, 0.0), r1=r_rim - 0.018, r2=r_rim - 0.018,
        depth=0.018, segs=20, mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )

    # Sculpted silver center hub cap
    x_hub = sign * (hw * 0.70)
    add_cylinder(
        bm, center=(x_hub, 0.0, 0.0), r1=0.078, r2=0.068, depth=0.036,
        segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )
    add_cylinder(
        bm, center=(x_hub + sign * 0.018, 0.0, 0.0), r1=0.030, r2=0.028, depth=0.014,
        segs=14, mat_idx=3, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )

    # 6 Broad Sculpted Silver Spokes (matching Frontier wheels in VISTA LATERAL!)
    n_spokes = 6
    for k in range(n_spokes):
        ang = (2.0 * math.pi * k) / n_spokes
        r_mid = 0.138
        cy = math.cos(ang) * r_mid
        cz = math.sin(ang) * r_mid
        add_beveled_box(
            bm,
            center=(x_hub + sign * 0.008, cy, cz),
            size=(0.026, 0.155, 0.056),
            mat_idx=1,
            rot_euler=(ang, 0.0, 0.0),
            bevel=0.007,
        )

    # 6 Recessed dark lug nut pockets around center hub
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0 + math.pi / 6.0
        add_cylinder(
            bm,
            center=(x_hub + sign * 0.018, math.cos(ang) * 0.052, math.sin(ang) * 0.052),
            r1=0.009, r2=0.008, depth=0.015, segs=6,
            mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0)
        )

    # Exact grounding guarantee: min local Z == -TIRE_RADIUS -> world Z == 0.0000
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z + TIRE_RADIUS) > 1e-4:
        sc = TIRE_RADIUS / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= sc
            v.co.z *= sc

    return finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=38.0, location=center_xyz)


# =============================================================================
# 10. STUDIO LIGHTING, MULTI-ANGLE CAMERAS & BLENDER 5.3 EEVEE RENDERS
# =============================================================================
def build_studio(studio_col, mats):
    bm = bmesh.new()
    w = 60.0
    v0 = bm.verts.new((-w * 0.5, -25.0, -0.001))
    v1 = bm.verts.new(( w * 0.5, -25.0, -0.001))
    v2 = bm.verts.new(( w * 0.5,  25.0, -0.001))
    v3 = bm.verts.new((-w * 0.5,  25.0, -0.001))
    bm.faces.new((v0, v1, v2, v3)).material_index = 0
    finalize_mesh(bm, "Studio_Floor", studio_col, [mats["studio"]], smooth=True, split_angle_deg=None)

    world = bpy.data.worlds.new("Studio_World")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#F4F6F9", 1.0)
        bg.inputs["Strength"].default_value = 0.95

    def add_area(name, loc, tgt, energy, sx, sy, hex_c):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.shape = "RECTANGLE"
        ld.size = sx
        ld.size_y = sy
        ld.energy = energy
        ld.color = hex_to_rgba(hex_c)[:3]
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        lo.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        link_object(lo, studio_col)

    add_area("Key_Light",  ( 6.2, -6.2, 5.8), (0.0, 0.0, 0.95), 1450.0, 7.0, 4.5, "#FFFDF9")
    add_area("Fill_Light", (-6.2, -4.5, 4.2), (0.0, 0.0, 0.95),  900.0, 7.0, 4.5, "#EFF4FF")
    add_area("Rim_Light",  (-1.8,  7.0, 5.0), (0.0, 0.2, 1.00), 1050.0, 7.5, 3.5, "#FFFFFF")

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 360
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 4
    if hasattr(eevee, "use_raytracing"):
        eevee.use_raytracing = False
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True
    if hasattr(eevee, "use_gtao"):
        eevee.use_gtao = False

    try:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0


def render_views(studio_col, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    cdata = bpy.data.cameras.new("Render_Cam")
    cdata.clip_start = 0.1
    cdata.clip_end = 150.0
    cobj = bpy.data.objects.new("Render_Cam", cdata)
    link_object(cobj, studio_col)
    bpy.context.scene.camera = cobj

    views = [
        # (filename, cam_pos, cam_target, lens_mm)
        # Hero 3/4 from front-left (+X, -Y) showing hood, grille, windshield mesh, left livery & red/blue lightbar
        ("hero_34.png", ( 5.50, -6.20, 2.05), (0.0, 0.05, 0.92), 50.0),
        ("front.png",   ( 0.00, -8.20, 1.05), (0.0, 0.00, 0.96), 72.0),
        ("side.png",    (11.00,  0.00, 1.02), (0.0, 0.00, 0.96), 68.0),
        ("rear.png",    ( 0.00,  8.20, 1.05), (0.0, 0.00, 0.96), 72.0),
    ]
    for fname, pos, tgt, lens in views:
        cdata.type = "PERSP"
        cdata.lens = lens
        cobj.location = Vector(pos)
        cobj.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        path = os.path.join(out_dir, fname)
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)


# =============================================================================
# 11. METRICS, BLEND SAVE & GLB EXPORT
# =============================================================================
def compute_metrics(vehicle_col):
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


def main():
    # Step 1: Regenerate crisp 2048x2048 livery + 512x512 RGBA diamond wire mesh grate textures
    generate_livery_texture(LIVERY_TEX_PATH)
    generate_mesh_grate_texture(GRATE_TEX_PATH)

    # Step 2: Build clean scene
    clear_scene()
    mats = build_materials(LIVERY_TEX_PATH, GRATE_TEX_PATH)

    vehicle_col = get_or_create_collection("Guardia_Republicana_Camioneta")
    studio_col  = get_or_create_collection("Studio")

    build_front_and_cab_shell(vehicle_col, mats)
    build_pickup_bed(vehicle_col, mats)
    build_window_grates(vehicle_col, mats)
    build_front_fascia(vehicle_col, mats)
    build_rear_fascia(vehicle_col, mats)
    build_police_lightbar(vehicle_col, mats)
    build_exterior_trim_and_cabin(vehicle_col, mats)
    build_chassis_and_brakes(vehicle_col, mats)

    # 4 separate rigged wheels with exact rotational centers at (x, y, TIRE_RADIUS)
    build_pickup_wheel("Wheel_FL", (+TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), True,  vehicle_col, mats)
    build_pickup_wheel("Wheel_FR", (-TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), False, vehicle_col, mats)
    build_pickup_wheel("Wheel_RL", (+TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), True,  vehicle_col, mats)
    build_pickup_wheel("Wheel_RR", (-TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), False, vehicle_col, mats)

    build_studio(studio_col, mats)
    bpy.context.view_layer.update()

    # Step 3: Print build metrics
    total_tris, per_obj, min_co, max_co = compute_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 72)
    print("GUARDIA REPUBLICANA — NISSAN FRONTIER PICKUP — BUILD METRICS")
    print("=" * 72)
    for obj_name, tris in per_obj:
        print(f"  {obj_name:<32s}: {tris:>6d} tris")
    print("-" * 72)
    print(f"  TOTAL TRIANGLES                 : {total_tris:>6d} tris")
    print(f"  BBOX MIN (X, Y, Z)              : ({min_co.x:+.4f}, {min_co.y:+.4f}, {min_co.z:+.4f}) m")
    print(f"  BBOX MAX (X, Y, Z)              : ({max_co.x:+.4f}, {max_co.y:+.4f}, {max_co.z:+.4f}) m")
    print(f"  DIMENSIONS (W x L x H)          : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 72)

    # Step 4: Save .blend (packed textures) and export .glb
    os.makedirs(os.path.dirname(BLEND_OUT_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT_PATH)
    print(f"  SAVED BLEND                     : {BLEND_OUT_PATH}")

    export_vehicle_glb(vehicle_col, GLB_OUT_PATH)
    glb_kb = os.path.getsize(GLB_OUT_PATH) / 1024.0
    print(f"  EXPORTED GLB                    : {GLB_OUT_PATH} ({glb_kb:.1f} KB)")

    # Step 5: Render multi-angle verification previews
    render_views(studio_col, RENDERS_DIR)
    print(f"  RENDERED VIEWS                  : {RENDERS_DIR}")
    print("=" * 72)


if __name__ == "__main__":
    main()
