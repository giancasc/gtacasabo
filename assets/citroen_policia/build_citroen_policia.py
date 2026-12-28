"""
Procedural Blender 5.3.1 build script for the Citroen C-Elysee Uruguay National Police
(URPM Z11) Patrol Sedan for GTA Casabo.

Coordinate Convention (for Three.js Y-up glTF export):
  - Blender Forward = -Y (becomes +Z in glTF)
  - Blender Up      = +Z (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  - Blender Left    = +X (becomes +X in glTF; driver steering wheel on left +X)
  - Blender Right   = -X (becomes -X in glTF; single exhaust on right -X)

Rigging & Naming Conventions:
  - 4 separate wheel meshes with exact rotational origins at (x, y, TIRE_RADIUS):
      Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR
  - Dedicated lightbar objects for optional siren animation:
      Siren_Housing, Siren_Left (Mat_Baliza_Blue_L), Siren_Right (Mat_Baliza_Blue_R)
  - Auto-wired night lights via material naming:
      Mat_Headlight_LED (white emissive -> _nightFrontMats)
      Mat_Taillight_Red (red emissive -> _nightBackMats)
      Mat_TintedGlass   (transparent dark tinted glass -> auto-glass)

Outputs:
  - assets/models/citroen_policia.glb
  - assets/citroen_policia/citroen_policia.blend
  - assets/citroen_policia/renders/{hero_34,front,side,rear}.png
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

from generate_livery import generate_livery_texture, world_to_uv


# =============================================================================
# PATHS & DIMENSIONS (Real Citroen C-Elysee: 4.43 m L x 1.75 m W x 1.47 m roof)
# =============================================================================
ASSETS_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(ASSETS_DIR, "models")
RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")

LIVERY_TEX_PATH = os.path.join(TEX_DIR, "citroen_policia_livery.png")
BLEND_OUT_PATH = os.path.join(SCRIPT_DIR, "citroen_policia.blend")
GLB_OUT_PATH = os.path.join(MODELS_DIR, "citroen_policia.glb")

WHEELBASE = 2.650
Y_FRONT_AXLE = -1.340
Y_REAR_AXLE = Y_FRONT_AXLE + WHEELBASE  # +1.310

TIRE_RADIUS = 0.310           # 620 mm OD compact sedan tire (touches Z = 0.000)
TIRE_WIDTH = 0.205
TRACK_X = 0.752               # outer tire face at +/-0.8545 m, tucked cleanly inside +/-0.875 m body

ARCH_CENTER_Z = 0.316
ARCH_RADIUS_F = 0.354
ARCH_RADIUS_R = 0.354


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
        tex_node.extension = "EXTEND"
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    else:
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
    if alpha < 0.99:
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
    return mat


def build_materials(livery_path):
    mats = {}
    # Main glossy white + police livery automotive paint (single unified texture!)
    mats["body"] = make_material(
        "Mat_Body_Police", "#F1F4F7",
        roughness=0.22, metallic=0.06, specular=0.58,
        coat_weight=0.85, coat_roughness=0.06,
        image_path=livery_path,
    )
    # Matte black automotive plastic trim (grilles, B-pillar, window surrounds, mirror bases, lower lip)
    mats["black_trim"] = make_material(
        "Mat_BlackTrim", "#181A1E",
        roughness=0.68, metallic=0.04, specular=0.28,
    )
    # Gloss black B-pillar / lightbar base accent
    mats["gloss_black"] = make_material(
        "Mat_GlossBlack", "#101216",
        roughness=0.20, metallic=0.08, specular=0.55, coat_weight=0.5,
    )
    # Deep matte dark recess (grille inner, wheel wells, exhaust bore, hole recesses, cabin interior)
    mats["dark_recess"] = make_material(
        "Mat_DarkRecess", "#0E1013",
        roughness=0.88, metallic=0.02, specular=0.14,
    )
    # Interior charcoal upholstery / dashboard
    mats["interior"] = make_material(
        "Mat_InteriorCharcoal", "#24282E",
        roughness=0.84, metallic=0.0, specular=0.18,
    )
    # Tinted automotive glass (matches Three.js /glass|window/ auto-transparency)
    mats["glass"] = make_material(
        "Mat_TintedGlass", "#1C2A34",
        roughness=0.06, metallic=0.10, specular=0.75,
        coat_weight=0.85, coat_roughness=0.03,
        alpha=0.52,
    )
    # Rear detainee perforated security window panel (cool frosted gray-blue metallic polycarbonate)
    mats["security_panel"] = make_material(
        "Mat_SecurityPanel", "#9BB0B4",
        roughness=0.42, metallic=0.14, specular=0.40,
    )
    # Bright polished chrome (Citroen double chevrons, headlight reflectors, fog rings)
    mats["chrome"] = make_material(
        "Mat_Chrome", "#DCE2E8",
        roughness=0.08, metallic=0.95, specular=0.85,
    )
    # Silver painted alloy rims (7-spoke C-Elysee rims)
    mats["rim_silver"] = make_material(
        "Mat_RimSilver", "#BCC3CB",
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
    # Headlight bright white LED/halogen emitter (auto-wired into _nightFrontMats)
    mats["headlight_led"] = make_material(
        "Mat_Headlight_LED", "#F5F8FF",
        roughness=0.14, metallic=0.0, specular=0.60,
        emission_hex="#FFF8EC", emission_strength=3.2,
    )
    # Clear headlight outer lens cover
    mats["headlight_glass"] = make_material(
        "Mat_Headlight_Glass", "#E8F0F6",
        roughness=0.05, metallic=0.05, specular=0.85,
        alpha=0.28,
    )
    # Subtle amber turn signal reflector inside headlight
    mats["amber"] = make_material(
        "Mat_TurnAmber", "#E88B14",
        roughness=0.24, metallic=0.15, specular=0.50,
    )
    # Taillight ruby red housing + emissive (auto-wired into _nightBackMats)
    mats["taillight_red"] = make_material(
        "Mat_Taillight_Red", "#A81218",
        roughness=0.14, metallic=0.12, specular=0.72,
        coat_weight=0.80, coat_roughness=0.05,
        emission_hex="#E01418", emission_strength=1.8,
    )
    # Taillight clear reverse / indicator horizontal bar
    mats["taillight_clear"] = make_material(
        "Mat_Taillight_Clear", "#D8DEE6",
        roughness=0.12, metallic=0.25, specular=0.75,
        coat_weight=0.70,
    )
    # Police lightbar Left & Right cobalt blue LED domes (distinct materials for siren flashing!)
    mats["baliza_l"] = make_material(
        "Mat_Baliza_Blue_L", "#1558E8",
        roughness=0.10, metallic=0.05, specular=0.85,
        coat_weight=0.90, coat_roughness=0.04,
        emission_hex="#1E74FF", emission_strength=2.6,
    )
    mats["baliza_r"] = make_material(
        "Mat_Baliza_Blue_R", "#1558E8",
        roughness=0.10, metallic=0.05, specular=0.85,
        coat_weight=0.90, coat_roughness=0.04,
        emission_hex="#1E74FF", emission_strength=2.6,
    )
    # Lightbar center clear/white divider lens
    mats["baliza_center"] = make_material(
        "Mat_Baliza_Center", "#2C3848",
        roughness=0.22, metallic=0.30, specular=0.60,
    )
    # Studio floor
    mats["studio"] = make_material(
        "Mat_StudioFloor", "#E8ECF0",
        roughness=0.86, metallic=0.0, specular=0.10,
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


def set_verts_mat(bm, verts_set, mat_idx, uv_layer=None, uv_const=(0.5, 0.5)):
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            f.material_index = mat_idx
            if uv_layer is not None:
                for loop in f.loops:
                    loop[uv_layer].uv = uv_const


def add_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), uv_layer=None, uv_const=(0.5, 0.5)):
    m = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    set_verts_mat(bm, set(ret["verts"]), mat_idx, uv_layer, uv_const)
    return ret["verts"]


def add_beveled_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), bevel=0.010, segs=1, uv_layer=None, uv_const=(0.5, 0.5)):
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


def add_cylinder(bm, center, r1, r2, depth, segs=16, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), cap_ends=True, uv_layer=None, uv_const=(0.5, 0.5)):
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


# =============================================================================
# 1. CITROEN C-ELYSEE PARAMETRIC BODY SHELL (3-BOX COMPACT SEDAN)
# =============================================================================
def body_profile_curves():
    """
    Exact Citroen C-Elysee compact 3-box sedan profile curves along Y (-2.215 nose to +2.215 tail).
    Matched directly to the front, side, and rear orthographic reference views.
    """
    # Centerline upper silhouette: nose -> hood -> raked windshield -> arched roof -> rear glass -> trunk deck -> tail
    z_center_top = [
        (-2.215, 0.545),  # front bumper upper nose
        (-2.165, 0.650),  # grille upper chrome lip
        (-2.070, 0.715),  # hood leading edge
        (-1.820, 0.775),  # front hood slope
        (-1.440, 0.840),  # mid hood
        (-1.060, 0.895),  # rear hood
        (-0.880, 0.920),  # windshield base cowl
        (-0.620, 1.150),  # mid raked windshield
        (-0.320, 1.385),  # windshield header
        (-0.100, 1.445),  # front roof arch
        ( 0.160, 1.468),  # roof crown apex (over B-pillar)
        ( 0.480, 1.452),  # aft roof crown
        ( 0.760, 1.402),  # rear window header
        ( 1.060, 1.235),  # mid rear windshield
        ( 1.380, 1.028),  # base of rear glass / trunk front
        ( 1.680, 1.005),  # flat-sloping trunk lid mid
        ( 1.980, 0.980),  # trunk lid lip
        ( 2.130, 0.945),  # trunk rear upper corner
        ( 2.215, 0.790),  # rear trunk/bumper step
    ]

    # Shoulder / beltline height (crisp C-Elysee rising character line from front fender to taillight)
    z_shoulder = [
        (-2.215, 0.520),
        (-2.140, 0.615),
        (-1.980, 0.695),  # over headlights
        (-1.680, 0.765),  # front fender arch crest
        (-1.340, 0.810),  # over front wheel
        (-0.940, 0.860),  # base of A-pillar / front door start
        (-0.300, 0.885),  # front door beltline
        ( 0.350, 0.915),  # rear door beltline
        ( 0.950, 0.952),  # C-pillar / rear quarter beltline
        ( 1.380, 0.975),  # over rear wheel / trunk deck seam
        ( 1.780, 0.962),  # rear quarter flank
        ( 2.080, 0.925),  # above taillight
        ( 2.215, 0.775),
    ]

    # Outer body half-width (max 0.875 m => 1.750 m wide)
    w_body = [
        (-2.215, 0.500),  # rounded front bumper nose
        (-2.140, 0.680),  # front bumper cheeks
        (-1.980, 0.805),  # front headlight corners
        (-1.720, 0.860),  # front fender lead
        (-1.340, 0.875),  # front fender max width over front wheel
        (-0.920, 0.865),  # front door lead
        ( 0.000, 0.862),  # sleek slab doors
        ( 0.880, 0.868),  # rear door trail
        ( 1.310, 0.875),  # rear quarter over rear wheel
        ( 1.750, 0.855),  # rear fender taper
        ( 2.020, 0.780),  # rear bumper corner
        ( 2.155, 0.665),  # rear bumper wrap
        ( 2.215, 0.490),  # rear center flat
    ]

    # Lower sill / bumper bottom Z (road car clearance ~0.165 m)
    z_bottom = [
        (-2.215, 0.215),  # front bumper lower chin
        (-2.060, 0.180),
        (-1.760, 0.170),
        (-0.920, 0.165),  # door rocker sill
        ( 0.900, 0.168),
        ( 1.760, 0.185),
        ( 2.080, 0.215),
        ( 2.215, 0.240),  # rear bumper lower valance
    ]

    # Greenhouse cant-rail / roof half-width (tumblehome matches front & rear reference views!)
    w_roof = [
        (-2.215, 0.360),
        (-1.800, 0.560),
        (-1.150, 0.665),
        (-0.880, 0.700),  # windshield base width
        (-0.620, 0.650),  # A-pillar tumblehome
        (-0.320, 0.600),  # windshield top corner
        ( 0.160, 0.596),  # roof mid width (~1.19 m across roof rails!)
        ( 0.760, 0.585),  # rear window top corner
        ( 1.080, 0.640),  # C-pillar tumblehome
        ( 1.380, 0.695),  # rear glass base width
        ( 1.850, 0.650),  # trunk lid width
        ( 2.130, 0.565),
        ( 2.215, 0.440),
    ]

    return z_center_top, z_shoulder, w_body, z_bottom, w_roof


def arch_cutout_z(y):
    df = abs(y - Y_FRONT_AXLE)
    if df < ARCH_RADIUS_F - 0.002:
        z_a = ARCH_CENTER_Z + math.sqrt(max(0.0, ARCH_RADIUS_F ** 2 - df ** 2))
        return max(0.168, z_a)
    dr = abs(y - Y_REAR_AXLE)
    if dr < ARCH_RADIUS_R - 0.002:
        z_a = ARCH_CENTER_Z + math.sqrt(max(0.0, ARCH_RADIUS_R ** 2 - dr ** 2))
        return max(0.168, z_a)
    return None


def build_body_shell(col, mats):
    """
    Smooth sculpted Citroen C-Elysee body shell with:
      - Exact 3-box compact sedan silhouette (hood, raked windshield, arched roof, rear glass, short trunk)
      - Circular front & rear wheel arch cutouts + inner wheel-arch returns
      - Continuous perimeter UV unwrap on lower painted panels (single Mat_Body_Police texture!)
      - Crisp front/rear windshield glass, front tinted side glass, black B-pillar, and recessed rear security windows
    """
    z_top_c, z_sh_c, w_body_c, z_bot_c, w_roof_c = body_profile_curves()

    y_stations = [
        -2.215, -2.195, -2.155, -2.095, -2.010, -1.900, -1.780,
        # Front wheel arch (-1.694 to -0.986) — 11 smooth stations
        -1.694, -1.662, -1.605, -1.525, -1.435, -1.340, -1.245, -1.155, -1.075, -1.018, -0.986,
        # Cowl, windshield & front door
        -0.915, -0.840, -0.720, -0.580, -0.440, -0.300, -0.150, -0.020,
        # B-pillar & rear door
        0.055, 0.220, 0.420, 0.620, 0.780, 0.900,
        # Rear wheel arch (+0.956 to +1.664) — 11 smooth stations
        0.956, 0.988, 1.045, 1.125, 1.215, 1.310, 1.405, 1.495, 1.575, 1.632, 1.664,
        # Rear quarter, trunk deck & sculpted rear bumper
        1.760, 1.880, 1.995, 2.095, 2.165, 2.200, 2.215,
    ]

    # Materials:
    # 0 = body (Mat_Body_Police with livery texture)
    # 1 = glass (Mat_TintedGlass)
    # 2 = black_trim (window borders, B-pillar, rocker lip)
    # 3 = dark_recess (wheel well liners, underbody)
    # 4 = security_panel (rear detainee frosted side window panel)
    body_mats = [
        mats["body"],
        mats["glass"],
        mats["black_trim"],
        mats["dark_recess"],
        mats["security_panel"],
    ]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Build 21-point symmetric cross-section ring at each Y station:
    # Indices 0..9 = LEFT side (+X) bottom-to-top
    # Index 10     = CENTERLINE (X = 0)
    # Indices 11..20 = RIGHT side (-X) top-to-bottom (mirror of 9..0)
    rings = []
    ring_meta = []

    for y in y_stations:
        zt = eval_hermite(y, z_top_c)
        zs = eval_hermite(y, z_sh_c)
        wb = eval_hermite(y, w_body_c)
        zb = eval_hermite(y, z_bot_c)
        wr = eval_hermite(y, w_roof_c)

        z_arch = arch_cutout_z(y)
        in_arch = z_arch is not None and z_arch > zb + 0.014
        z_low = z_arch if in_arch else zb

        # Blend smoothly between hood/trunk deck and raised greenhouse cabin
        t_front = smoothstep((y - (-0.915)) / 0.14)
        t_rear = 1.0 - smoothstep((y - 1.310) / 0.16)
        cabin_blend = t_front * t_rear

        # Lower body side profile (u = 0..4 on +X half)
        # u=0: under-sill tuck
        # u=1: lower rocker / bumper cheek bottom
        # u=2: lower door crease (slight outward swell)
        # u=3: mid door flank (where POLICIA & navy stripe live — clean convex sedan flank!)
        # u=4: beltline shoulder crease
        x0 = wb * (0.865 if not in_arch else 0.960)
        z0 = z_low

        z1 = z_low + (0.065 if not in_arch else lerp(0.0, max(0.03, zs - z_low), 0.18))
        z1 = min(z1, zs - 0.11)
        x1 = wb * (0.975 if not in_arch else 0.992)

        z2 = lerp(z1, zs, 0.34)
        x2 = wb * 1.006

        z3 = lerp(z1, zs, 0.72)
        x3 = wb * 1.002

        z4 = zs
        x4 = wb * 0.950

        # Upper profile (u = 5..10): blend between cabin greenhouse and hood/trunk
        # --- Cabin points ---
        x5_c = wb * 0.875
        z5_c = zs + 0.018
        x6_c = lerp(x5_c, wr, 0.36) + 0.016
        z6_c = lerp(z5_c, zt - 0.034, 0.36)
        x7_c = lerp(x5_c, wr, 0.74) + 0.012
        z7_c = lerp(z5_c, zt - 0.034, 0.74)
        x8_c = wr
        z8_c = zt - 0.026
        x9_c = wr * 0.52
        z9_c = zt - 0.005

        # --- Hood / Trunk deck points ---
        # Subtle sculpted hood longitudinal creases around x = 0.58 * wb
        hood_crease = 0.010 if (-2.05 < y < -0.95) else 0.004
        x5_h = wb * 0.84
        z5_h = lerp(zs, zt, 0.38) + hood_crease
        x6_h = wb * 0.66
        z6_h = lerp(zs, zt, 0.68) + hood_crease
        x7_h = wb * 0.48
        z7_h = lerp(zs, zt, 0.84)
        x8_h = wb * 0.30
        z8_h = lerp(zs, zt, 0.94)
        x9_h = wb * 0.15
        z9_h = lerp(zs, zt, 0.985)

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

        # Build full ring (21 verts): +X bottom->top, center top, -X top->bottom
        ring = []
        for x, z in half_pts:
            ring.append(bm.verts.new((+x, y, z)))
        ring.append(bm.verts.new((0.0, y, zt)))
        for x, z in reversed(half_pts):
            ring.append(bm.verts.new((-x, y, z)))

        rings.append(ring)
        ring_meta.append((y, in_arch, zb, wb, cabin_blend))

    # Connect rings with quads and assign exact material + UVs
    n_rings = len(rings)
    n_pts = len(rings[0])  # 21

    for i in range(n_rings - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        y_mid = 0.5 * (ring_meta[i][0] + ring_meta[i + 1][0])

        for j in range(n_pts - 1):
            # Side & symmetric band index u_sym in 0..9 (0=bottom sill, 3=upper flank, 4=beltline, 5..7=side window, 8..9=roof)
            if j < 10:
                u_sym = j
                side_sign = +1  # LEFT side (+X)
            else:
                u_sym = 19 - j
                side_sign = -1  # RIGHT side (-X)

            f = bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))

            # Determine material index
            mat_idx = 0  # Mat_Body_Police
            is_lower_livery = (u_sym <= 4)

            # Front windshield glass (-0.84 <= y <= -0.30, upper panels u_sym in 6..9)
            if -0.84 <= y_mid <= -0.30 and u_sym >= 6:
                if u_sym == 6:
                    mat_idx = 0  # White painted A-pillar outer frame!
                else:
                    mat_idx = 1  # Tinted windshield glass
                is_lower_livery = False

            # Rear windshield glass (+0.78 <= y <= +1.34, upper panels u_sym in 6..9)
            elif 0.78 <= y_mid <= 1.34 and u_sym >= 6:
                if u_sym == 6:
                    mat_idx = 0  # White painted C-pillar!
                else:
                    mat_idx = 1  # Tinted rear glass
                is_lower_livery = False

            # Side windows (-0.72 <= y <= +0.94, u_sym in 5..7)
            elif -0.72 <= y_mid <= 0.94 and 5 <= u_sym <= 7:
                is_lower_livery = False
                if u_sym == 7:
                    # Painted WHITE roof cant-rail above the side windows!
                    mat_idx = 0
                elif -0.04 <= y_mid <= 0.08:
                    mat_idx = 2  # Matte/gloss black B-pillar divider!
                elif -0.64 <= y_mid < -0.04:
                    # Front door window (clean dark tinted glass)
                    mat_idx = 1
                    if y_mid < -0.56 and u_sym == 5:
                        mat_idx = 2  # Black mirror sail triangle
                elif 0.08 < y_mid <= 0.80:
                    # Rear door window -> Perforated Detainee Security Panel!
                    mat_idx = 4
                else:
                    mat_idx = 0  # Painted A/C pillar surround

            # Subtle dark lower rocker lip on very bottom face under doors
            if u_sym == 0 and -0.92 < y_mid < 0.90:
                mat_idx = 2
                is_lower_livery = False

            f.material_index = mat_idx

            # Assign UVs
            for loop in f.loops:
                vco = loop.vert.co
                if mat_idx == 0 and is_lower_livery:
                    loop[uv_layer].uv = world_to_uv(vco.x, vco.y, vco.z, side_sign=side_sign)
                else:
                    loop[uv_layer].uv = (0.5, 0.5)

    # Close FRONT nose cap (ring 0) smoothly with center vertices so x<0 and x>0 never cross UVs!
    def build_end_cap(ring_end, y_end, is_front):
        # Create inner front/rear closing strip along x=0 from bottom to top
        z_bot_e = ring_end[0].co.z
        z_top_e = ring_end[10].co.z
        # Build vertical centerline spine verts matching ring_end u_sym=0..9
        spine = []
        for k in range(10):
            zk = ring_end[k].co.z
            # Slight aerodynamic curvature protruding +0.025 m at centerline
            yk = y_end + (-0.028 if is_front else +0.028) * math.sin(math.pi * (k / 10.0))
            spine.append(bm.verts.new((0.0, yk, zk)))
        spine.append(ring_end[10])  # shared top center vert

        # Left side (+X): connect ring_end[k] <-> spine[k]
        for k in range(10):
            if k < 9:
                verts = (ring_end[k], spine[k], spine[k + 1], ring_end[k + 1]) if is_front else (ring_end[k], ring_end[k + 1], spine[k + 1], spine[k])
            else:
                verts = (ring_end[9], spine[9], ring_end[10]) if is_front else (ring_end[9], ring_end[10], spine[9])
            f = bm.faces.new(verts)
            f.material_index = 0
            for loop in f.loops:
                vco = loop.vert.co
                if k <= 4:
                    loop[uv_layer].uv = world_to_uv(vco.x, vco.y, vco.z, side_sign=+1)
                else:
                    loop[uv_layer].uv = (0.5, 0.5)

        # Right side (-X): ring_end[20-k] <-> spine[k]
        for k in range(10):
            rk0 = ring_end[20 - k]
            rk1 = ring_end[20 - (k + 1)]
            if k < 9:
                verts = (spine[k], rk0, rk1, spine[k + 1]) if is_front else (spine[k], spine[k + 1], rk1, rk0)
            else:
                verts = (spine[9], rk0, ring_end[10]) if is_front else (spine[9], ring_end[10], rk0)
            f = bm.faces.new(verts)
            f.material_index = 0
            for loop in f.loops:
                vco = loop.vert.co
                if k <= 4:
                    loop[uv_layer].uv = world_to_uv(vco.x, vco.y, vco.z, side_sign=-1)
                else:
                    loop[uv_layer].uv = (0.5, 0.5)

    build_end_cap(rings[0], y_stations[0], is_front=True)
    build_end_cap(rings[-1], y_stations[-1], is_front=False)

    # Build inner wheel-arch liner tubs & flat dark underbody floor so car is 100% solid from below!
    for i in range(n_rings - 1):
        vL0, vL1 = rings[i][0], rings[i + 1][0]
        vR0, vR1 = rings[i][20], rings[i + 1][20]
        in_a0, in_a1 = ring_meta[i][1], ring_meta[i + 1][1]
        if in_a0 or in_a1:
            # Push inner wheel well liner inward to x = +/-0.56 m
            wL0 = bm.verts.new((+0.55, vL0.co.y, vL0.co.z))
            wL1 = bm.verts.new((+0.55, vL1.co.y, vL1.co.z))
            wR0 = bm.verts.new((-0.55, vR0.co.y, vR0.co.z))
            wR1 = bm.verts.new((-0.55, vR1.co.y, vR1.co.z))
            for verts in ((vL0, vL1, wL1, wL0), (vR1, vR0, wR0, wR1), (wL0, wL1, wR1, wR0)):
                try:
                    f = bm.faces.new(verts)
                    f.material_index = 3
                    for loop in f.loops:
                        loop[uv_layer].uv = (0.5, 0.5)
                except ValueError:
                    pass
        else:
            try:
                f = bm.faces.new((vL0, vL1, vR1, vR0))
                f.material_index = 3
                for loop in f.loops:
                    loop[uv_layer].uv = (0.5, 0.5)
            except ValueError:
                pass

    return finalize_mesh(bm, "Body_Shell", col, body_mats, smooth=True, split_angle_deg=42.0)


# =============================================================================
# 2. REAR DETAINEE PERFORATED SECURITY WINDOW HOLES (8 HOLES PER SIDE)
# =============================================================================
def build_rear_security_holes(col, mats):
    """
    Distinctive Uruguay URPM patrol rear side window feature:
    2 rows of 4 recessed circular dark ventilation holes on BOTH rear door security panels,
    plus crisp black perimeter window trim moldings along the greenhouse.
    """
    bm = bmesh.new()
    mat_list = [mats["dark_recess"], mats["black_trim"], mats["security_panel"]]

    z_top_c, z_sh_c, w_body_c, _, w_roof_c = body_profile_curves()

    def surface_pt(side_sign, y, frac_z):
        """Return point & outward unit normal right on the rear door window surface."""
        zs = eval_hermite(y, z_sh_c) + 0.018
        zt = eval_hermite(y, z_top_c) - 0.034
        wb = eval_hermite(y, w_body_c) * 0.875
        wr = eval_hermite(y, w_roof_c)
        x5 = wb
        z5 = zs
        x7 = lerp(x5, wr, 0.74) + 0.012
        z7 = lerp(z5, zt, 0.74)
        x = lerp(x5, x7, frac_z) + 0.010
        z = lerp(z5, z7, frac_z)
        # Normal tilted slightly upward due to window tumblehome
        dx = x7 - x5
        dz = z7 - z5
        n = Vector((side_sign * dz, 0.0, -dx)).normalized()
        return Vector((side_sign * x, y, z)), n

    # 2 rows of 4 circular holes matching reference side view
    row_configs = [
        # Upper row (4 holes following arched roofline)
        [(0.19, 0.63), (0.37, 0.66), (0.55, 0.64), (0.72, 0.56)],
        # Lower row (4 holes slightly offset)
        [(0.18, 0.30), (0.37, 0.32), (0.56, 0.31), (0.74, 0.28)],
    ]

    for side_sign in (+1, -1):
        for row in row_configs:
            for y_h, fz in row:
                pos, nrm = surface_pt(side_sign, y_h, fz)
                q = Vector((0.0, 0.0, 1.0)).rotation_difference(nrm)
                # Subtle dark trim ring + deep dark circular ventilation bore
                m_ring = Matrix.Translation(pos + nrm * 0.004) @ q.to_matrix().to_4x4()
                ret_o = bmesh.ops.create_cone(
                    bm, cap_ends=True, cap_tris=False, segments=14,
                    radius1=0.034, radius2=0.030, depth=0.012, matrix=m_ring
                )
                set_verts_mat(bm, set(ret_o["verts"]), 1)

                m_in = Matrix.Translation(pos + nrm * 0.008) @ q.to_matrix().to_4x4()
                ret_i = bmesh.ops.create_cone(
                    bm, cap_ends=True, cap_tris=False, segments=14,
                    radius1=0.025, radius2=0.025, depth=0.010, matrix=m_in
                )
                set_verts_mat(bm, set(ret_i["verts"]), 0)

        # Black window frame trim strip along lower beltline & upper window arch weatherstrip
        pts_belt = []
        pts_arch = []
        for k in range(16):
            yk = lerp(-0.66, 0.82, k / 15.0)
            p_b, n_b = surface_pt(side_sign, yk, 0.02)
            p_t, n_t = surface_pt(side_sign, yk, 0.96)
            pts_belt.append(p_b + n_b * 0.008)
            pts_arch.append(p_t + n_t * 0.008)
        for k in range(len(pts_belt) - 1):
            add_tube_between(bm, pts_belt[k], pts_belt[k + 1], radius=0.011, segs=6, mat_idx=1)
            add_tube_between(bm, pts_arch[k], pts_arch[k + 1], radius=0.011, segs=6, mat_idx=1)

    return finalize_mesh(bm, "Window_Security_Details", col, mat_list, smooth=True, split_angle_deg=35.0)


# =============================================================================
# 3. FRONT FASCIA (CITROEN DOUBLE CHEVRON GRILLE, HEADLIGHTS, LOWER GRILLE, FOGS)
# =============================================================================
def build_front_fascia(col, mats):
    """
    Authentic Citroen C-Elysee front fascia:
      - Wide upper black grille with iconic chrome double-chevron bars meeting in center
      - Swept-back angular headlights with chrome reflectors, LED bulbs & clear glass covers
      - Wide trapezoidal lower black slatted bumper intake
      - Round chrome-ringed fog lights in black lower corner bezels
      - Subtle recessed front license plate pad
    """
    bm = bmesh.new()
    # 0=black_trim, 1=dark_recess, 2=chrome, 3=headlight_led, 4=headlight_glass, 5=amber, 6=body_white
    mat_list = [
        mats["black_trim"],
        mats["dark_recess"],
        mats["chrome"],
        mats["headlight_led"],
        mats["headlight_glass"],
        mats["amber"],
        mats["body"],
    ]
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # --- A. UPPER GRILLE OPENING (sits cleanly proud of nose cap at Y ≈ -2.248) ---
    segs_g = 12
    x_grid = [lerp(-0.45, 0.45, i / segs_g) for i in range(segs_g + 1)]

    def front_y(x, z):
        # Match Body_Shell front nose curvature cleanly + stand proud by ~10 mm
        ax = abs(x)
        curve_x = 0.24 * (ax ** 2.2)
        curve_z = -0.024 * math.sin(math.pi * max(0.0, min(1.0, (z - 0.21) / 0.48)))
        return -2.228 + curve_x + curve_z

    for i in range(segs_g):
        xa, xb = x_grid[i], x_grid[i + 1]
        za_b, zb_b = 0.535 + 0.018 * abs(xa), 0.535 + 0.018 * abs(xb)
        za_t, zb_t = 0.642 - 0.010 * abs(xa), 0.642 - 0.010 * abs(xb)
        ya_b, yb_b = front_y(xa, za_b), front_y(xb, zb_b)
        ya_t, yb_t = front_y(xa, za_t), front_y(xb, zb_t)
        v0 = bm.verts.new((xa, ya_b, za_b))
        v1 = bm.verts.new((xb, yb_b, zb_b))
        v2 = bm.verts.new((xb, yb_t, zb_t))
        v3 = bm.verts.new((xa, ya_t, za_t))
        f = bm.faces.new((v0, v1, v2, v3))
        f.material_index = 1

    # Perimeter black surround trim around upper grille
    top_pts = [Vector((x, front_y(x, 0.640) - 0.005, 0.642 - 0.010 * abs(x))) for x in x_grid]
    bot_pts = [Vector((x, front_y(x, 0.540) - 0.005, 0.535 + 0.018 * abs(x))) for x in x_grid]
    for i in range(segs_g):
        add_tube_between(bm, top_pts[i], top_pts[i + 1], radius=0.009, segs=6, mat_idx=0)
        add_tube_between(bm, bot_pts[i], bot_pts[i + 1], radius=0.009, segs=6, mat_idx=0)

    # --- B. ICONIC CITROEN DOUBLE CHEVRON CHROME BARS ---
    def build_chevron_bar(z_base, peak_h, thickness=0.012):
        xs_c = [-0.44, -0.30, -0.18, -0.115, -0.055, 0.0, 0.055, 0.115, 0.18, 0.30, 0.44]
        pts = []
        for x in xs_c:
            ax = abs(x)
            dz = peak_h * (1.0 - ax / 0.12) if ax < 0.12 else 0.0
            y = front_y(x, z_base + dz) - 0.012 - (0.008 if ax < 0.12 else 0.0)
            pts.append(Vector((x, y, z_base + dz)))
        for k in range(len(pts) - 1):
            add_tube_between(bm, pts[k], pts[k + 1], radius=thickness, segs=8, mat_idx=2)

    build_chevron_bar(z_base=0.606, peak_h=0.044, thickness=0.012)
    build_chevron_bar(z_base=0.568, peak_h=0.042, thickness=0.012)

    # --- C. SWEPT-BACK ANGULAR CITROEN HEADLIGHTS (LEFT +X & RIGHT -X) ---
    _, _, w_body_c, _, _ = body_profile_curves()
    for s in (+1, -1):
        # Hug exact curved front fender corner proud by +12 mm so headlights are 100% crisp & unoccluded!
        hl_pts = [
            (0.46, -2.215, 0.548, 0.638),
            (0.57, -2.178, 0.554, 0.656),
            (0.69, -2.100, 0.570, 0.676),
            (0.79, -1.985, 0.598, 0.694),
            (0.848, -1.860, 0.632, 0.696),
        ]
        for k in range(len(hl_pts) - 1):
            x0, y0, zb0, zt0 = hl_pts[k]
            x1, y1, zb1, zt1 = hl_pts[k + 1]
            # Dark smoked inner headlight bucket housing (gives sharp contrast against white paint!)
            v0 = bm.verts.new((s * (x0 + 0.004), y0 - 0.004, zb0))
            v1 = bm.verts.new((s * (x1 + 0.004), y1 - 0.004, zb1))
            v2 = bm.verts.new((s * (x1 + 0.004), y1 - 0.004, zt1))
            v3 = bm.verts.new((s * (x0 + 0.004), y0 - 0.004, zt0))
            f_back = bm.faces.new((v0, v1, v2, v3) if s > 0 else (v1, v0, v3, v2))
            f_back.material_index = 0 if k < 3 else 5  # dark charcoal reflector housing + amber side corner

            # Chrome inner horizontal eyebrow accent bar inside headlight
            zm0 = lerp(zb0, zt0, 0.30)
            zm1 = lerp(zb1, zt1, 0.30)
            add_tube_between(bm, (s * (x0 + 0.008), y0 - 0.010, zm0), (s * (x1 + 0.008), y1 - 0.010, zm1), 0.006, 6, mat_idx=2)

            # Crisp glossy clear outer headlight lens sitting cleanly proud
            c0 = bm.verts.new((s * (x0 + 0.012), y0 - 0.016, zb0 - 0.002))
            c1 = bm.verts.new((s * (x1 + 0.012), y1 - 0.016, zb1 - 0.002))
            c2 = bm.verts.new((s * (x1 + 0.012), y1 - 0.012, zt1 + 0.002))
            c3 = bm.verts.new((s * (x0 + 0.012), y0 - 0.012, zt0 + 0.002))
            f_lens = bm.faces.new((c0, c1, c2, c3) if s > 0 else (c1, c0, c3, c2))
            f_lens.material_index = 4

            # Crisp dark outline bezel around top & bottom of headlight
            add_tube_between(bm, (s * (x0 + 0.010), y0 - 0.015, zt0 + 0.003), (s * (x1 + 0.010), y1 - 0.015, zt1 + 0.003), 0.008, 6, mat_idx=0)
            add_tube_between(bm, (s * (x0 + 0.010), y0 - 0.015, zb0 - 0.003), (s * (x1 + 0.010), y1 - 0.015, zb1 - 0.003), 0.008, 6, mat_idx=0)

        # Dual chrome-ringed halogen/LED reflector bowls clearly visible inside each headlight!
        for x_b, y_b, z_b, r_b, yaw_d in (
            (0.555, -2.192, 0.598, 0.036, -16),
            (0.675, -2.122, 0.616, 0.042, -26),
        ):
            add_cylinder(
                bm, center=(s * x_b, y_b, z_b), r1=r_b + 0.009, r2=r_b + 0.006, depth=0.018,
                segs=14, mat_idx=2, rot_euler=(math.radians(88), 0.0, s * math.radians(yaw_d))
            )
            add_cylinder(
                bm, center=(s * (x_b + 0.002), y_b - 0.006, z_b), r1=r_b, r2=r_b * 0.88, depth=0.016,
                segs=14, mat_idx=3, rot_euler=(math.radians(88), 0.0, s * math.radians(yaw_d))
            )

    # --- D. LOWER TRAPEZOIDAL BLACK BUMPER AIR INTAKE GRILLE (PROUD OF FRONT CAP!) ---
    segs_lg = 10
    for i in range(segs_lg):
        t0, t1 = i / segs_lg, (i + 1) / segs_lg
        x0_t, x1_t = lerp(-0.48, 0.48, t0), lerp(-0.48, 0.48, t1)
        x0_b, x1_b = lerp(-0.41, 0.41, t0), lerp(-0.41, 0.41, t1)
        y0_t, y1_t = front_y(x0_t, 0.345), front_y(x1_t, 0.345)
        y0_b, y1_b = front_y(x0_b, 0.220) + 0.010, front_y(x1_b, 0.220) + 0.010
        v0 = bm.verts.new((x0_b, y0_b, 0.220))
        v1 = bm.verts.new((x1_b, y1_b, 0.220))
        v2 = bm.verts.new((x1_t, y1_t, 0.345))
        v3 = bm.verts.new((x0_t, y0_t, 0.345))
        f = bm.faces.new((v0, v1, v2, v3))
        f.material_index = 1

    # Horizontal black grille slats + outer frame proud of intake backing
    for z_slat in (0.220, 0.250, 0.282, 0.314, 0.345):
        w_slat = lerp(0.41, 0.48, (z_slat - 0.220) / 0.125)
        pts_s = [
            Vector((lerp(-w_slat, w_slat, k / 8.0), front_y(lerp(-w_slat, w_slat, k / 8.0), z_slat) - 0.006, z_slat))
            for k in range(9)
        ]
        r_s = 0.009 if z_slat in (0.220, 0.345) else 0.006
        for k in range(8):
            add_tube_between(bm, pts_s[k], pts_s[k + 1], radius=r_s, segs=6, mat_idx=0)
    # Left & right angled side border bars of lower trapezoidal intake
    for s in (+1, -1):
        add_tube_between(
            bm,
            (s * 0.41, front_y(0.41, 0.220) + 0.004, 0.220),
            (s * 0.48, front_y(0.48, 0.345) - 0.006, 0.345),
            radius=0.009, segs=6, mat_idx=0
        )

    # --- E. ROUND FOG LIGHTS IN BLACK LOWER CORNER BEZELS ---
    for s in (+1, -1):
        x_f = 0.635
        y_f = front_y(x_f, 0.285) + 0.015
        # Black recessed trapezoidal fog bezel tucked cleanly into lower bumper cheek
        add_beveled_box(
            bm, center=(s * x_f, y_f, 0.282), size=(0.145, 0.048, 0.088),
            mat_idx=0, rot_euler=(0.0, 0.0, s * math.radians(-22)), bevel=0.012
        )
        # Chrome fog trim ring
        add_cylinder(
            bm, center=(s * (x_f + 0.005), y_f - 0.022, 0.282), r1=0.039, r2=0.039, depth=0.018,
            segs=14, mat_idx=2, rot_euler=(math.radians(90), 0.0, s * math.radians(-22))
        )
        # Bright fog lamp lens
        add_cylinder(
            bm, center=(s * (x_f + 0.007), y_f - 0.028, 0.282), r1=0.030, r2=0.030, depth=0.014,
            segs=14, mat_idx=3, rot_euler=(math.radians(90), 0.0, s * math.radians(-22))
        )

    # --- F. CLEAN FRONT LICENSE PLATE PAD ---
    add_beveled_box(
        bm, center=(0.0, front_y(0.0, 0.435) - 0.004, 0.435), size=(0.44, 0.020, 0.105),
        mat_idx=6, bevel=0.006, uv_layer=uv_layer, uv_const=(0.5, 0.5)
    )

    for f in bm.faces:
        if f.material_index == 6:
            for loop in f.loops:
                loop[uv_layer].uv = (0.5, 0.5)

    return finalize_mesh(bm, "Front_Fascia", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 4. REAR FASCIA (C-ELYSEE WRAPAROUND TAILLIGHTS, LICENSE RECESS, VALANCE, EXHAUST)
# =============================================================================
def build_rear_fascia(col, mats):
    """
    Authentic Citroen C-Elysee rear fascia:
      - Wraparound ruby-red two-piece taillights with horizontal clear reverse/turn bar
      - Clean sculpted trunk license plate recess with subtle shadow lip
      - Matte black lower rear diffuser lip
      - Single round dark-steel exhaust tailpipe on the RIGHT side (-X)
    """
    bm = bmesh.new()
    # 0=taillight_red, 1=taillight_clear, 2=black_trim, 3=dark_recess, 4=steel, 5=body_white
    mat_list = [
        mats["taillight_red"],
        mats["taillight_clear"],
        mats["black_trim"],
        mats["dark_recess"],
        mats["steel"],
        mats["body"],
    ]
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # --- A. WRAPAROUND C-ELYSEE TAILLIGHTS (CONFORMED FLUSH TO BODY CONTOUR!) ---
    _, _, w_body_c, _, _ = body_profile_curves()
    for s in (+1, -1):
        # Hug exact body_profile_curves width so taillight wraps flush around the rear corner with ZERO flap!
        tl_raw = [
            (0.45, 2.224, 0.675, 0.815),
            (0.58, 2.192, 0.672, 0.825),
            (eval_hermite(2.11, w_body_c) * 0.995, 2.110, 0.680, 0.836),
            (eval_hermite(1.99, w_body_c) * 1.005, 1.990, 0.708, 0.844),
            (eval_hermite(1.86, w_body_c) * 1.005, 1.860, 0.752, 0.842),
        ]
        for k in range(len(tl_raw) - 1):
            x0, y0, zb0, zt0 = tl_raw[k]
            x1, y1, zb1, zt1 = tl_raw[k + 1]
            # 3 vertical bands: lower ruby red, middle clear/white inset on inner half, upper ruby red
            bands = [
                (0.00, 0.35, 0),
                (0.35, 0.64, 1 if k < 2 else 0),
                (0.64, 1.00, 0),
            ]
            for f0, f1, m_idx in bands:
                za0, za1 = lerp(zb0, zt0, f0), lerp(zb0, zt0, f1)
                zc0, zc1 = lerp(zb1, zt1, f0), lerp(zb1, zt1, f1)
                v0 = bm.verts.new((s * x0, y0 + 0.008, za0))
                v1 = bm.verts.new((s * x1, y1 + 0.008, zc0))
                v2 = bm.verts.new((s * x1, y1 + 0.008, zc1))
                v3 = bm.verts.new((s * x0, y0 + 0.008, za1))
                f = bm.faces.new((v1, v0, v3, v2) if s > 0 else (v0, v1, v2, v3))
                f.material_index = m_idx

            # Clean dark outline bezel around taillight perimeter
            add_tube_between(bm, (s * x0, y0 + 0.009, zt0 + 0.002), (s * x1, y1 + 0.009, zt1 + 0.002), 0.006, 6, mat_idx=2)
            add_tube_between(bm, (s * x0, y0 + 0.009, zb0 - 0.002), (s * x1, y1 + 0.009, zb1 - 0.002), 0.006, 6, mat_idx=2)

    # --- B. REAR TRUNK LICENSE PLATE RECESS & UPPER HANDLE LIP ---
    add_beveled_box(
        bm, center=(0.0, 2.238, 0.445), size=(0.48, 0.020, 0.112),
        mat_idx=5, bevel=0.006, uv_layer=uv_layer, uv_const=(0.5, 0.5)
    )
    add_beveled_box(
        bm, center=(0.0, 2.244, 0.510), size=(0.46, 0.016, 0.014),
        mat_idx=2, bevel=0.004
    )

    # --- C. MATTE BLACK LOWER REAR BUMPER VALANCE / DIFFUSER (PROUD OF REAR CAP!) ---
    segs_v = 12
    for i in range(segs_v):
        x0 = lerp(-0.62, 0.62, i / segs_v)
        x1 = lerp(-0.62, 0.62, (i + 1) / segs_v)
        y0 = 2.242 - 0.22 * (x0 * x0)
        y1 = 2.242 - 0.22 * (x1 * x1)
        v0 = bm.verts.new((x0, y0 - 0.025, 0.195))
        v1 = bm.verts.new((x1, y1 - 0.025, 0.195))
        v2 = bm.verts.new((x1, y1 + 0.008, 0.282))
        v3 = bm.verts.new((x0, y0 + 0.008, 0.282))
        f = bm.faces.new((v1, v0, v3, v2))
        f.material_index = 2

    # --- D. SINGLE ROUND STEEL EXHAUST PIPE ON RIGHT SIDE (-X) ---
    add_cylinder(
        bm, center=(-0.46, 2.185, 0.212), r1=0.032, r2=0.030, depth=0.14,
        segs=14, mat_idx=4, rot_euler=(math.radians(90), 0.0, 0.0)
    )
    add_cylinder(
        bm, center=(-0.46, 2.252, 0.212), r1=0.024, r2=0.024, depth=0.016,
        segs=14, mat_idx=3, rot_euler=(math.radians(90), 0.0, 0.0)
    )

    for f in bm.faces:
        if f.material_index == 5:
            for loop in f.loops:
                loop[uv_layer].uv = (0.5, 0.5)

    return finalize_mesh(bm, "Rear_Fascia", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 5. ROOF POLICE LIGHTBAR (SEPARATE SIREN_HOUSING, SIREN_LEFT, SIREN_RIGHT)
# =============================================================================
def build_police_lightbar(col, mats):
    """
    Aerodynamic Uruguay Police cobalt-blue roof lightbar mounted cleanly on roof crown:
      - Siren_Housing: black mounting brackets, aluminum base tray, dark center speaker/controller pod
      - Siren_Left (+X): cobalt blue translucent-look aerodynamic LED dome + internal reflectors
      - Siren_Right (-X): cobalt blue translucent-look aerodynamic LED dome + internal reflectors
    """
    y_bar = -0.02
    z_base = 1.482

    # --- 1. Siren_Housing (brackets, base tray, center pod) ---
    bm_h = bmesh.new()
    h_mats = [mats["black_trim"], mats["gloss_black"], mats["baliza_center"], mats["chrome"]]

    # Left & right rubber roof mounting feet + metal clamp brackets
    for s in (+1, -1):
        # Clamp foot resting flush on curved roof rail (x=±0.50, z=1.44..1.485)
        add_beveled_box(
            bm_h, center=(s * 0.495, y_bar, 1.464), size=(0.085, 0.220, 0.044),
            mat_idx=0, rot_euler=(0.0, s * math.radians(10), 0.0), bevel=0.008
        )
        # Side gutter hook strap
        add_beveled_box(
            bm_h, center=(s * 0.545, y_bar, 1.448), size=(0.025, 0.140, 0.045),
            mat_idx=1, rot_euler=(0.0, s * math.radians(22), 0.0), bevel=0.004
        )

    # Full-width slim dark aluminum mounting base plate
    add_beveled_box(
        bm_h, center=(0.0, y_bar, z_base + 0.008), size=(1.12, 0.235, 0.020),
        mat_idx=1, bevel=0.006
    )

    # Dark aerodynamic center pod between Left & Right blue domes (matches reference front/rear/side!)
    add_beveled_box(
        bm_h, center=(0.0, y_bar, z_base + 0.056), size=(0.24, 0.240, 0.086),
        mat_idx=2, bevel=0.018, segs=2
    )
    # Chrome accent ribs inside lightbar front/rear center pod
    for dy in (-0.118, +0.118):
        add_box(bm_h, center=(0.0, y_bar + dy, z_base + 0.056), size=(0.18, 0.008, 0.048), mat_idx=3)

    finalize_mesh(bm_h, "Siren_Housing", col, h_mats, smooth=True, split_angle_deg=35.0)

    # --- 2. Siren_Left (+X) and Siren_Right (-X) aerodynamic cobalt-blue LED domes ---
    def build_dome(name, side_sign, mat_dome):
        bm_d = bmesh.new()
        d_mats = [mat_dome, mats["chrome"]]
        # Sculpted rounded-end aerodynamic capsule dome spanning x in [0.125, 0.565]
        add_beveled_box(
            bm_d,
            center=(side_sign * 0.345, y_bar, z_base + 0.056),
            size=(0.440, 0.246, 0.088),
            mat_idx=0,
            bevel=0.032,
            segs=3,
        )
        # Outer rounded aerodynamic endcap
        add_cylinder(
            bm_d,
            center=(side_sign * 0.555, y_bar, z_base + 0.054),
            r1=0.105, r2=0.085, depth=0.072,
            segs=14, mat_idx=0,
            rot_euler=(0.0, 0.0, 0.0)
        )
        # Subtle chrome internal LED module bars visible along front/rear face
        for x_off in (0.22, 0.35, 0.48):
            add_box(bm_d, center=(side_sign * x_off, y_bar, z_base + 0.054), size=(0.045, 0.16, 0.036), mat_idx=1)

        return finalize_mesh(bm_d, name, col, d_mats, smooth=True, split_angle_deg=42.0)

    build_dome("Siren_Left", +1, mats["baliza_l"])
    build_dome("Siren_Right", -1, mats["baliza_r"])


# =============================================================================
# 6. EXTERIOR TRIM (SIDE MIRRORS, DOOR HANDLES, WIPERS, ANTENNA) & INTERIOR CABIN
# =============================================================================
def build_exterior_trim_and_cabin(col, mats):
    """
    Side mirrors (white painted aerodynamic shells on black mounts),
    4 white sculpted exterior door handles, windshield wipers, roof police antenna,
    and dark interior cabin (seats, headrests, dashboard, steering wheel, rear partition).
    """
    bm = bmesh.new()
    # 0=body_white, 1=black_trim, 2=interior, 3=dark_recess, 4=chrome
    mat_list = [
        mats["body"],
        mats["black_trim"],
        mats["interior"],
        mats["dark_recess"],
        mats["chrome"],
    ]
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # --- A. SIDE MIRRORS (LEFT +X & RIGHT -X) ---
    for s in (+1, -1):
        # Black mounting sail triangle at front corner of front window
        add_beveled_box(
            bm, center=(s * 0.805, -0.665, 0.915), size=(0.065, 0.130, 0.095),
            mat_idx=1, rot_euler=(0.0, s * math.radians(-18), s * math.radians(10)), bevel=0.008
        )
        # Black mirror stalk arm (short sleek neck joining sail to cap)
        add_tube_between(bm, (s * 0.80, -0.65, 0.925), (s * 0.885, -0.635, 0.942), radius=0.018, segs=8, mat_idx=1)
        # Sculpted white aerodynamic mirror housing cap (sleek sedan width)
        add_beveled_box(
            bm, center=(s * 0.910, -0.630, 0.955), size=(0.145, 0.100, 0.088),
            mat_idx=0, rot_euler=(0.0, s * math.radians(-6), s * math.radians(-14)),
            bevel=0.028, segs=2, uv_layer=uv_layer, uv_const=(0.5, 0.5)
        )
        # Black lower mirror underside + dark rear-facing mirror glass
        add_beveled_box(
            bm, center=(s * 0.910, -0.625, 0.920), size=(0.135, 0.086, 0.022),
            mat_idx=1, rot_euler=(0.0, s * math.radians(-6), s * math.radians(-14)), bevel=0.008
        )
        add_box(
            bm, center=(s * 0.912, -0.582, 0.955), size=(0.118, 0.008, 0.064),
            mat_idx=4, rot_euler=(0.0, s * math.radians(-6), s * math.radians(-14))
        )

    # --- B. 4 EXTERIOR DOOR HANDLES (BODY WHITE WITH DARK RECESS) ---
    for s in (+1, -1):
        for y_dh, z_dh in ((-0.15, 0.770), (0.64, 0.798)):
            # Dark finger recess pocket
            add_beveled_box(
                bm, center=(s * 0.864, y_dh, z_dh), size=(0.018, 0.125, 0.036),
                mat_idx=3, bevel=0.006
            )
            # Sculpted white pull handle bar
            add_beveled_box(
                bm, center=(s * 0.880, y_dh, z_dh + 0.003), size=(0.022, 0.138, 0.024),
                mat_idx=0, bevel=0.007, uv_layer=uv_layer, uv_const=(0.5, 0.5)
            )

    # --- C. WINDSHIELD WIPERS (BASE OF FRONT GLASS) ---
    add_tube_between(bm, (0.48, -0.895, 0.935), (-0.04, -0.875, 0.948), radius=0.008, segs=6, mat_idx=1)
    add_tube_between(bm, (-0.02, -0.895, 0.935), (-0.54, -0.870, 0.946), radius=0.008, segs=6, mat_idx=1)

    # --- D. ROOF POLICE RADIO ANTENNA (AFT CENTER ROOF) ---
    add_cylinder(bm, center=(0.0, 0.62, 1.430), r1=0.024, r2=0.014, depth=0.030, segs=10, mat_idx=1)
    add_tube_between(bm, (0.0, 0.62, 1.442), (0.0, 0.72, 1.635), radius=0.0045, segs=6, mat_idx=1)

    # --- E. INTERIOR CABIN (VISIBLE THROUGH TRANSLUCENT TINTED GLASS) ---
    # Cabin floor & dark lower tub
    add_box(bm, center=(0.0, 0.15, 0.44), size=(1.32, 1.95, 0.10), mat_idx=3)
    # Dashboard & center console
    add_beveled_box(bm, center=(0.0, -0.68, 0.82), size=(1.36, 0.42, 0.24), mat_idx=2, bevel=0.03)
    add_beveled_box(bm, center=(+0.34, -0.64, 0.94), size=(0.36, 0.26, 0.10), mat_idx=2, bevel=0.025)
    # Steering wheel on LEFT side (+X, Uruguay LHD!)
    add_cylinder(
        bm, center=(+0.34, -0.44, 0.92), r1=0.165, r2=0.165, depth=0.028,
        segs=16, mat_idx=1, rot_euler=(math.radians(66), 0.0, 0.0)
    )
    add_tube_between(bm, (+0.34, -0.62, 0.86), (+0.34, -0.44, 0.92), radius=0.026, segs=8, mat_idx=1)

    # Front driver & passenger seats + headrests (visible through front windshield!)
    for s in (+1, -1):
        # Seat cushion
        add_beveled_box(bm, center=(s * 0.34, -0.08, 0.58), size=(0.46, 0.48, 0.14), mat_idx=2, bevel=0.03)
        # Seat backrest
        add_beveled_box(
            bm, center=(s * 0.34, 0.12, 0.88), size=(0.45, 0.13, 0.56),
            mat_idx=2, rot_euler=(math.radians(-14), 0.0, 0.0), bevel=0.03
        )
        # Headrest
        add_beveled_box(
            bm, center=(s * 0.34, 0.19, 1.24), size=(0.24, 0.11, 0.19),
            mat_idx=2, rot_euler=(math.radians(-10), 0.0, 0.0), bevel=0.03
        )

    # Rear bench seat + headrests + parcel shelf (visible through rear windshield!)
    add_beveled_box(bm, center=(0.0, 0.72, 0.60), size=(1.28, 0.46, 0.16), mat_idx=2, bevel=0.03)
    add_beveled_box(
        bm, center=(0.0, 0.95, 0.90), size=(1.26, 0.14, 0.52),
        mat_idx=2, rot_euler=(math.radians(-18), 0.0, 0.0), bevel=0.03
    )
    for s in (+1, -1):
        add_beveled_box(bm, center=(s * 0.38, 1.02, 1.20), size=(0.24, 0.10, 0.16), mat_idx=2, bevel=0.025)
    # Rear parcel shelf
    add_box(bm, center=(0.0, 1.18, 0.98), size=(1.22, 0.34, 0.05), mat_idx=3)

    # Interior rear-view mirror hanging from top center of windshield
    add_beveled_box(bm, center=(0.0, -0.44, 1.285), size=(0.18, 0.035, 0.052), mat_idx=1, bevel=0.008)
    add_tube_between(bm, (0.0, -0.44, 1.31), (0.0, -0.40, 1.37), radius=0.008, segs=6, mat_idx=1)

    for f in bm.faces:
        if f.material_index == 0:
            for loop in f.loops:
                loop[uv_layer].uv = (0.5, 0.5)

    return finalize_mesh(bm, "Exterior_Trim_And_Cabin", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 7. CHASSIS, BRAKE ROTORS & CALIPERS (STATIC BEHIND WHEELS)
# =============================================================================
def build_chassis_and_brakes(col, mats):
    bm = bmesh.new()
    mat_list = [mats["dark_recess"], mats["steel"], mats["black_trim"]]

    # Dark undercarriage floor pan
    add_box(bm, center=(0.0, 0.0, 0.195), size=(1.28, 3.65, 0.065), mat_idx=0)

    # Axles & static brake rotors/calipers tucked just inside the wheels
    for y_ax in (Y_FRONT_AXLE, Y_REAR_AXLE):
        add_cylinder(
            bm, center=(0.0, y_ax, TIRE_RADIUS), r1=0.028, r2=0.028, depth=TRACK_X * 1.80,
            segs=8, mat_idx=0, rot_euler=(0.0, math.pi * 0.5, 0.0)
        )
        for s in (+1, -1):
            # Steel brake rotor disc
            add_cylinder(
                bm, center=(s * (TRACK_X - 0.035), y_ax, TIRE_RADIUS),
                r1=0.148, r2=0.148, depth=0.020,
                segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0)
            )
            # Brake caliper
            add_beveled_box(
                bm, center=(s * (TRACK_X - 0.032), y_ax + 0.105, TIRE_RADIUS + 0.035),
                size=(0.048, 0.082, 0.105), mat_idx=2, bevel=0.008
            )

    return finalize_mesh(bm, "Chassis_And_Brakes", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 8. RIGGED 7-SPOKE SILVER ALLOY WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
# =============================================================================
def build_sedan_wheel(name, center_xyz, is_left, col, mats):
    """
    Compact sedan street wheel matching the reference Citroen C-Elysee:
      - Smooth curved street tire (OD = 0.620 m, width = 0.205 m) with subtle rain grooves
      - Clean 7-spoke silver alloy rim with center hub & 5 recessed lug sockets
      - Exact rotational origin at center_xyz; min world Z == 0.0000
    """
    bm = bmesh.new()
    # 0=tire, 1=rim_silver, 2=dark_recess, 3=chrome
    mat_list = [mats["tire"], mats["rim_silver"], mats["dark_recess"], mats["chrome"]]

    sign = 1.0 if is_left else -1.0
    hw = TIRE_WIDTH * 0.5
    r_out = TIRE_RADIUS
    r_rim = 0.212
    segs = 28

    # Tire cross-section profile (x along axle, r from center) — smooth rounded shoulders + rain grooves
    tire_prof = [
        (-hw * 0.84, r_rim - 0.006),
        (-hw * 0.96, r_rim + 0.028),
        (-hw * 1.00, r_rim + 0.062),
        (-hw * 0.90, r_out - 0.008),
        (-hw * 0.68, r_out),
        (-hw * 0.34, r_out - 0.002),
        (-hw * 0.28, r_out - 0.007),  # rain groove 1
        (-hw * 0.22, r_out - 0.001),
        ( 0.00,      r_out),
        ( hw * 0.22, r_out - 0.001),
        ( hw * 0.28, r_out - 0.007),  # rain groove 2
        ( hw * 0.34, r_out - 0.002),
        ( hw * 0.68, r_out),
        ( hw * 0.90, r_out - 0.008),
        ( hw * 1.00, r_rim + 0.062),
        ( hw * 0.96, r_rim + 0.028),
        ( hw * 0.84, r_rim - 0.006),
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
        (-hw * 0.80, r_rim - 0.018),
        ( hw * 0.68, r_rim - 0.018),
        ( hw * 0.84, r_rim + 0.002),
        ( hw * 0.87, r_rim - 0.004),
        ( hw * 0.82, r_rim - 0.020),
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

    # Inner dark backing disc behind spokes so wheel never looks hollow
    add_cylinder(
        bm, center=(sign * (hw * 0.10), 0.0, 0.0), r1=r_rim - 0.016, r2=r_rim - 0.016,
        depth=0.016, segs=20, mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )

    # Sculpted silver center hub cap
    x_hub = sign * (hw * 0.72)
    add_cylinder(
        bm, center=(x_hub, 0.0, 0.0), r1=0.068, r2=0.060, depth=0.032,
        segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )
    # Center emblem cap
    add_cylinder(
        bm, center=(x_hub + sign * 0.016, 0.0, 0.0), r1=0.028, r2=0.026, depth=0.012,
        segs=14, mat_idx=3, rot_euler=(0.0, math.pi * 0.5, 0.0)
    )

    # 7 Wide Tapered Silver Spokes (matching Citroen C-Elysee wheels in reference!)
    n_spokes = 7
    for k in range(n_spokes):
        ang = (2.0 * math.pi * k) / n_spokes
        r_mid = 0.125
        cy = math.cos(ang) * r_mid
        cz = math.sin(ang) * r_mid
        # Wide flat-faceted alloy spoke slightly dished toward rim outer lip
        add_beveled_box(
            bm,
            center=(x_hub + sign * 0.008, cy, cz),
            size=(0.022, 0.140, 0.044),
            mat_idx=1,
            rot_euler=(ang, 0.0, 0.0),
            bevel=0.005,
        )

    # 5 Recessed dark lug nut pockets around hub
    for k in range(5):
        ang = (2.0 * math.pi * k) / 5.0 + 0.3
        add_cylinder(
            bm,
            center=(x_hub + sign * 0.016, math.cos(ang) * 0.045, math.sin(ang) * 0.045),
            r1=0.008, r2=0.007, depth=0.014, segs=6,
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
# 9. STUDIO LIGHTING, MULTI-ANGLE CAMERAS & BLENDER 5.3 EEVEE RENDERS
# =============================================================================
def build_studio(studio_col, mats):
    bm = bmesh.new()
    w = 50.0
    v0 = bm.verts.new((-w * 0.5, -20.0, -0.001))
    v1 = bm.verts.new(( w * 0.5, -20.0, -0.001))
    v2 = bm.verts.new(( w * 0.5,  20.0, -0.001))
    v3 = bm.verts.new((-w * 0.5,  20.0, -0.001))
    bm.faces.new((v0, v1, v2, v3)).material_index = 0
    finalize_mesh(bm, "Studio_Floor", studio_col, [mats["studio"]], smooth=True, split_angle_deg=None)

    world = bpy.data.worlds.new("Studio_World")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#F2F4F7", 1.0)
        bg.inputs["Strength"].default_value = 0.90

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

    add_area("Key_Light",  (-5.5, -5.8, 5.2), (0.0, 0.0, 0.75), 1150.0, 6.0, 4.0, "#FFFDF9")
    add_area("Fill_Light", ( 5.8, -4.2, 3.8), (0.0, 0.0, 0.75),  700.0, 6.0, 4.0, "#EFF4FF")
    add_area("Rim_Light",  ( 1.8,  6.2, 4.6), (0.0, 0.2, 0.85),  850.0, 6.5, 3.0, "#FFFFFF")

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
        # (filename, cam_pos, cam_target, lens_mm, ortho)
        ("hero_34.png", (-4.85, -5.40, 1.76), (0.0, 0.0, 0.74), 50.0, False),
        ("front.png",   ( 0.00, -7.20, 0.88), (0.0, 0.0, 0.76), 72.0, False),
        ("side.png",    (-9.40,  0.00, 0.84), (0.0, 0.0, 0.76), 68.0, False),
        ("rear.png",    ( 0.00,  7.20, 0.88), (0.0, 0.0, 0.76), 72.0, False),
    ]
    for fname, pos, tgt, lens, is_ortho in views:
        cdata.type = "ORTHO" if is_ortho else "PERSP"
        cdata.lens = lens
        cobj.location = Vector(pos)
        cobj.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        path = os.path.join(out_dir, fname)
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)


# =============================================================================
# 10. METRICS, BLEND SAVE & GLB EXPORT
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
    # Step 1: Always regenerate crisp 2048x1024 police livery texture
    generate_livery_texture(LIVERY_TEX_PATH)

    # Step 2: Build clean scene
    clear_scene()
    mats = build_materials(LIVERY_TEX_PATH)

    vehicle_col = get_or_create_collection("Citroen_C_Elysee_Policia")
    studio_col = get_or_create_collection("Studio")

    build_body_shell(vehicle_col, mats)
    build_rear_security_holes(vehicle_col, mats)
    build_front_fascia(vehicle_col, mats)
    build_rear_fascia(vehicle_col, mats)
    build_police_lightbar(vehicle_col, mats)
    build_exterior_trim_and_cabin(vehicle_col, mats)
    build_chassis_and_brakes(vehicle_col, mats)

    # 4 separate rigged wheels with exact rotational centers at (x, y, TIRE_RADIUS)
    build_sedan_wheel("Wheel_FL", (+TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), True,  vehicle_col, mats)
    build_sedan_wheel("Wheel_FR", (-TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), False, vehicle_col, mats)
    build_sedan_wheel("Wheel_RL", (+TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), True,  vehicle_col, mats)
    build_sedan_wheel("Wheel_RR", (-TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), False, vehicle_col, mats)

    build_studio(studio_col, mats)
    bpy.context.view_layer.update()

    # Step 3: Print build metrics
    total_tris, per_obj, min_co, max_co = compute_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 72)
    print("CITROEN C-ELYSEE POLICIA (URPM Z11) — BUILD METRICS")
    print("=" * 72)
    for obj_name, tris in per_obj:
        print(f"  {obj_name:<30s}: {tris:>6d} tris")
    print("-" * 72)
    print(f"  TOTAL TRIANGLES               : {total_tris:>6d} tris")
    print(f"  BBOX MIN (X, Y, Z)            : ({min_co.x:+.4f}, {min_co.y:+.4f}, {min_co.z:+.4f}) m")
    print(f"  BBOX MAX (X, Y, Z)            : ({max_co.x:+.4f}, {max_co.y:+.4f}, {max_co.z:+.4f}) m")
    print(f"  DIMENSIONS (W x L x H)        : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 72)

    # Step 4: Save .blend (packed textures) and export .glb
    os.makedirs(os.path.dirname(BLEND_OUT_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT_PATH)
    print(f"  SAVED BLEND                   : {BLEND_OUT_PATH}")

    export_vehicle_glb(vehicle_col, GLB_OUT_PATH)
    glb_kb = os.path.getsize(GLB_OUT_PATH) / 1024.0
    print(f"  EXPORTED GLB                  : {GLB_OUT_PATH} ({glb_kb:.1f} KB)")

    # Step 5: Render multi-angle verification previews
    render_views(studio_col, RENDERS_DIR)
    print(f"  RENDERED VIEWS                : {RENDERS_DIR}")
    print("=" * 72)


if __name__ == "__main__":
    main()
