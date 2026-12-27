"""
GTA Casabo — Model 3 of 8: Ford F-150 Raptor (Off-Road Performance 4x4 Pickup Truck)
Blender 5.3.1 headless procedural generator, GLB exporter, and lightweight EEVEE preview renderer.

Coordinate convention (for Three.js Y-up glTF export):
  Blender Forward = -Y  (becomes +Z in glTF)
  Blender Up      = +Z  (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  Blender Left    = +X  (becomes +X in glTF)
"""

import math
import os
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# =============================================================================
# PATHS & GLOBAL DIMENSIONS
# =============================================================================
REPO_ROOT = r"c:\Users\pc\Downloads\gtacasabo-main"
GLB_OUT_PATH = os.path.join(REPO_ROOT, "assets", "models", "ford_f150_raptor.glb")
RENDER_OUT_PATH = os.path.join(REPO_ROOT, "assets", "ford_f150_raptor", "renders", "preview.png")
ARTIFACT_COPY_PATH = r"C:\Users\pc\.gemini\antigravity\brain\aaca11bd-08ce-41c0-b8e9-32bceeefd9ce\ford_f150_raptor_preview.png"

# Core Gen-3 Ford F-150 Raptor proportions:
# ~5.55 m long (-2.775 to +2.775), ~2.18 m wide (±1.090 widebody fenders),
# ~2.00 m roof height (~2.12 m with tubular chase rack + LED lightbar), ~0.32 m clearance.
TIRE_RADIUS = 0.465
TIRE_WIDTH = 0.325

Y_FRONT_AXLE = -1.780
Y_REAR_AXLE = 1.680

# Outer tire face = 0.905 + 0.1625 = 1.0675 m (tucked cleanly under ±1.090 widebody cladding)
TRACK_X = 0.905

GROUND_CLEARANCE = 0.320

# Wheel arch centers & inner clearance radius (lifted Raptor arch gap reveals Fox shocks!)
ARCH_Z = 0.515
ARCH_R_IN = 0.575
ARCH_R_CLAD = 0.650


# =============================================================================
# UTILITY HELPERS
# =============================================================================
def lerp(a, b, t):
    return a + (b - a) * t


def hex_to_rgba(hex_str, alpha=1.0):
    s = hex_str.lstrip("#")
    r = int(s[0:2], 16) / 255.0
    g = int(s[2:4], 16) / 255.0
    b = int(s[4:6], 16) / 255.0

    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (s2l(r), s2l(g), s2l(b), alpha)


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


def finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=36.0, location=(0.0, 0.0, 0.0)):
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
        mod.split_angle = math.radians(split_angle_deg)
        mod.use_edge_angle = True
        mod.use_edge_sharp = False

    return obj


# =============================================================================
# BMESH PRIMITIVES
# =============================================================================
def set_faces_mat(bm, verts_set, mat_idx):
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            f.material_index = mat_idx


def add_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    m = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    set_faces_mat(bm, set(ret["verts"]), mat_idx)
    return ret["verts"]


def add_beveled_box(bm, center, size, bevel=0.018, mat_idx=0, rot_euler=(0.0, 0.0, 0.0)):
    """Simple chamfered box (8->24 verts) for crisp automotive edges without subsurf bloat."""
    sx, sy, sz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    b_off = min(bevel, sx * 0.35, sy * 0.35, sz * 0.35)
    m = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()

    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    verts = ret["verts"]
    edges = list({e for v in verts for e in v.link_edges})
    bev = bmesh.ops.bevel(bm, geom=edges, offset=b_off, segments=1, affect="EDGES", clamp_overlap=True)
    valid_v = {v for v in list(verts) + list(bev.get("verts", [])) if v.is_valid}
    for v in valid_v:
        v.co = m @ v.co
    set_faces_mat(bm, valid_v, mat_idx)
    return list(valid_v)


def add_cylinder(bm, center, radius1, radius2, depth, segs=12, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), cap_ends=True):
    m = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segs,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
        matrix=m,
    )
    set_faces_mat(bm, set(ret["verts"]), mat_idx)
    return ret["verts"]


def add_tube_between(bm, p0, p1, radius, segs=8, mat_idx=0, cap_ends=True):
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-6:
        return []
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
    set_faces_mat(bm, set(ret["verts"]), mat_idx)
    return ret["verts"]


def add_tube_chain(bm, points, radius, segs=8, mat_idx=0, cap_ends=True):
    """Smooth continuous tubular sweep along a polyline."""
    pts = [Vector(p) for p in points]
    if len(pts) < 2:
        return
    rings = []
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            t0 = (pts[i] - pts[i - 1]).normalized()
            t1 = (pts[i + 1] - pts[i]).normalized()
            tangent = t0 + t1
            if tangent.length < 1e-6:
                tangent = t0
            else:
                tangent.normalize()
        up = Vector((0.0, 0.0, 1.0)) if abs(tangent.z) < 0.92 else Vector((1.0, 0.0, 0.0))
        side1 = tangent.cross(up).normalized()
        side2 = tangent.cross(side1).normalized()
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * (k / segs)
            offset = (side1 * math.cos(ang) + side2 * math.sin(ang)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = mat_idx

    if cap_ends:
        f0 = bm.faces.new(tuple(reversed(rings[0])))
        f0.material_index = mat_idx
        f1 = bm.faces.new(tuple(rings[-1]))
        f1.material_index = mat_idx


def add_quad_prism(bm, front_pts, back_pts, mat_idx=0):
    """Connect two matching closed polygons (4+ verts) into a solid prism."""
    vf = [bm.verts.new(Vector(p)) for p in front_pts]
    vb = [bm.verts.new(Vector(p)) for p in back_pts]
    n = len(vf)
    bm.faces.new(tuple(reversed(vf))).material_index = mat_idx
    bm.faces.new(tuple(vb)).material_index = mat_idx
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((vf[i], vf[ni], vb[ni], vb[i])).material_index = mat_idx


def add_lofted_solid(bm, sections, mat_idx=0, cap_start=True, cap_end=True):
    """Loft a list of closed 2D/3D vertex rings (all same length) into a closed solid."""
    rings = [[bm.verts.new(Vector(p)) for p in sec] for sec in sections]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            bm.faces.new((r0[k], r0[kn], r1[kn], r1[k])).material_index = mat_idx
    if cap_start:
        bm.faces.new(tuple(reversed(rings[0]))).material_index = mat_idx
    if cap_end:
        bm.faces.new(tuple(rings[-1])).material_index = mat_idx


def add_coil_spring(bm, p_bottom, p_top, coil_radius, wire_radius, turns=6.5, steps_per_turn=7, wire_segs=5, mat_idx=0):
    """Compact low-poly helical coilover spring between p_bottom and p_top."""
    v0 = Vector(p_bottom)
    v1 = Vector(p_top)
    axis = v1 - v0
    length = axis.length
    if length < 1e-5:
        return
    u_dir = axis.normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(u_dir.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    b1 = u_dir.cross(ref).normalized()
    b2 = u_dir.cross(b1).normalized()

    total_steps = int(turns * steps_per_turn)
    pts = []
    for i in range(total_steps + 1):
        t = i / total_steps
        ang = 2.0 * math.pi * turns * t
        c = v0 + u_dir * (t * length)
        pts.append(c + (b1 * math.cos(ang) + b2 * math.sin(ang)) * coil_radius)
    add_tube_chain(bm, pts, radius=wire_radius, segs=wire_segs, mat_idx=mat_idx, cap_ends=True)


# =============================================================================
# MATERIALS (BLENDER 5.3.1 PRINCIPLED BSDF — SOLID / MATTE PALETTE)
# =============================================================================
def make_principled_mat(
    name,
    hex_color,
    metallic=0.0,
    roughness=0.55,
    specular_ior=0.40,
    coat_weight=0.0,
    coat_roughness=0.1,
    emission_hex=None,
    emission_strength=0.0,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = 1.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular_ior
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission_hex is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_materials():
    return {
        # Matte Dark Slate Blue-Gray body (#3B4C5E) — crisp solid/matte Raptor finish
        "body_slate": make_principled_mat(
            "Mat_Body_Slate_Matte", "#3B4C5E", metallic=0.10, roughness=0.48, specular_ior=0.42, coat_weight=0.0
        ),
        # Matte Black trim (grille, fender cladding, bumpers, chase rack, bedliner, tailgate applique)
        "matte_black": make_principled_mat(
            "Mat_Trim_Black_Matte", "#16191E", metallic=0.05, roughness=0.65, specular_ior=0.28
        ),
        # Slightly darker textured plastic/bedliner
        "bedliner": make_principled_mat(
            "Mat_Bedliner_Black", "#121418", metallic=0.02, roughness=0.80, specular_ior=0.20
        ),
        # Matte Code Orange accents (tow hooks, Fox springs, beadlock rings)
        "accent_orange": make_principled_mat(
            "Mat_Accent_CodeOrange", "#E64E17", metallic=0.08, roughness=0.44, specular_ior=0.44
        ),
        # Brushed Aluminum (front skid plate, Fox shock bodies, exhaust tips, brake rotors)
        "brushed_alu": make_principled_mat(
            "Mat_Brushed_Aluminum", "#C8D0D8", metallic=0.84, roughness=0.30, specular_ior=0.58
        ),
        # Dark Chassis Steel (ladder frame, axles, control arms, lug nuts)
        "dark_steel": make_principled_mat(
            "Mat_Chassis_Steel", "#2A3038", metallic=0.60, roughness=0.44, specular_ior=0.45
        ),
        # Off-Road Tire Rubber
        "tire_rubber": make_principled_mat(
            "Mat_Tire_Rubber", "#181A1D", metallic=0.0, roughness=0.86, specular_ior=0.22
        ),
        # Satin-Matte Black Beadlock Wheel Rim (slight charcoal sheen so 6 spokes read clearly!)
        "rim_black": make_principled_mat(
            "Mat_Rim_Black", "#1D2128", metallic=0.35, roughness=0.38, specular_ior=0.48
        ),
        # Dark Tinted Glass (sleek dark automotive glass, solid in lightweight EEVEE + Three.js)
        "glass_tinted": make_principled_mat(
            "Mat_Glass_Tinted", "#0C1219", metallic=0.08, roughness=0.10, specular_ior=0.68, coat_weight=0.55, coat_roughness=0.06
        ),
        # Emissive Headlight / Lightbar White LED
        "led_white": make_principled_mat(
            "Mat_LED_White", "#F4FAFF", metallic=0.0, roughness=0.15, emission_hex="#F4FAFF", emission_strength=6.8
        ),
        # Emissive Signature Raptor Amber LED (rich fiery orange-amber under Filmic!)
        "led_amber": make_principled_mat(
            "Mat_LED_Amber", "#FF5400", metallic=0.0, roughness=0.18, emission_hex="#FF5400", emission_strength=4.6
        ),
        # Emissive Vertical Red LED Taillights
        "led_red": make_principled_mat(
            "Mat_LED_Red", "#E81414", metallic=0.0, roughness=0.18, emission_hex="#FF1E14", emission_strength=5.8
        ),
        # Studio Floor
        "studio": make_principled_mat(
            "Mat_Studio_Floor", "#D3DBE3", metallic=0.0, roughness=0.78, specular_ior=0.25
        ),
    }


# =============================================================================
# WHEEL ARCH CONTOUR HELPER (SIGNATURE RAPTOR TRAPEZOIDAL WIDEBODY ARCH)
# =============================================================================
def arch_point(y_center, angle_rad, radius):
    """
    Returns (y, z) on a slightly squared/trapezoidal Raptor wheel arch contour.
    angle_rad goes from 0 (front horizontal) to pi (rear horizontal).
    """
    cy = math.cos(angle_rad)
    sz = math.sin(angle_rad)
    # Mild superellipse / Raptor flat-top shoulder shaping
    flat_top = min(sz * radius, radius * 0.955)
    y = y_center - cy * radius
    z = ARCH_Z + flat_top
    return y, z


def add_widebody_fender_arch(bm, y_center, sx, y_front_bound, y_rear_bound, z_top_front, z_top_rear, mat_body, mat_black, mat_amber):
    """
    Builds one widebody flared fender section + matte-black wheel arch cladding + inner wheel-well liner
    around a wheel axle (y_center) on side sx (+1 left, -1 right), with ZERO tire intersection.
    """
    n_seg = 12
    angles = [math.pi * (i / n_seg) for i in range(n_seg + 1)]

    # 1. Painted widebody fender outer arch skin bridging from inner arch edge up to beltline & front/rear bounds
    # Inner lip (just behind cladding) & outer shoulder curve
    x_body_waist = 0.945
    x_fender_flare = 1.042
    x_clad_outer = 1.090
    x_liner_inner = 0.640

    inner_arch_ring = []
    outer_shoulder_ring = []

    for i, ang in enumerate(angles):
        t = i / n_seg  # 0 at front, 1 at rear
        ay, az = arch_point(y_center, ang, ARCH_R_IN + 0.015)

        # Corresponding top/outer perimeter point along fender envelope
        if t < 0.22:
            # Front vertical edge of fender
            u = t / 0.22
            oy = y_front_bound
            oz = lerp(ARCH_Z + 0.06, z_top_front, u)
        elif t > 0.78:
            # Rear vertical edge of fender
            u = (t - 0.78) / 0.22
            oy = y_rear_bound
            oz = lerp(z_top_rear, ARCH_Z + 0.06, u)
        else:
            # Top fender beltline ridge
            u = (t - 0.22) / 0.56
            oy = lerp(y_front_bound, y_rear_bound, u)
            oz = lerp(z_top_front, z_top_rear, u)

        # Bulge outward smoothly across fender flare
        x_in = sx * x_fender_flare
        # Upper fender beltline tucks gently inward toward hood/bed rail
        x_out = sx * (x_body_waist + 0.075 * math.sin(t * math.pi))
        if t < 0.12 or t > 0.88:
            x_out = sx * (x_body_waist + 0.04)

        inner_arch_ring.append(bm.verts.new((x_in, ay, az)))
        outer_shoulder_ring.append(bm.verts.new((x_out, oy, oz)))

    # Connect painted widebody fender skin + give it thickness via inner backing lip
    for i in range(n_seg):
        v0, v1 = inner_arch_ring[i], inner_arch_ring[i + 1]
        v2, v3 = outer_shoulder_ring[i + 1], outer_shoulder_ring[i]
        verts = (v0, v1, v2, v3) if sx > 0 else (v3, v2, v1, v0)
        bm.faces.new(verts).material_index = mat_body

    # 2. Inner dark wheel-well liner arch (hides interior cavity while keeping suspension fully visible!)
    liner_outer = []
    liner_inner = []
    for ang in angles:
        ay, az = arch_point(y_center, ang, ARCH_R_IN + 0.015)
        liner_outer.append(bm.verts.new((sx * (x_fender_flare - 0.01), ay, az)))
        liner_inner.append(bm.verts.new((sx * x_liner_inner, ay, az + 0.02)))
    for i in range(n_seg):
        v0, v1 = liner_outer[i], liner_outer[i + 1]
        v2, v3 = liner_inner[i + 1], liner_inner[i]
        verts = (v3, v2, v1, v0) if sx > 0 else (v0, v1, v2, v3)
        bm.faces.new(verts).material_index = mat_black

    # 3. Thick Matte-Black Raptor Wheel Arch Cladding Flare (protrudes cleanly to ±1.090 m = 2.18 m wide!)
    c_in_back = []
    c_in_front = []
    c_out_front = []
    c_out_back = []
    for i, ang in enumerate(angles):
        # Extend slightly below arch horizontal for clean lower termination
        a_cl = lerp(-0.08, math.pi + 0.08, i / n_seg)
        y_in, z_in = arch_point(y_center, max(0.0, min(math.pi, a_cl)), ARCH_R_IN)
        y_out, z_out = arch_point(y_center, max(0.0, min(math.pi, a_cl)), ARCH_R_CLAD)
        if i == 0:
            z_in -= 0.03
            z_out -= 0.02
        elif i == n_seg:
            z_in -= 0.03
            z_out -= 0.02

        c_in_back.append(bm.verts.new((sx * (x_fender_flare - 0.055), y_in, z_in)))
        c_in_front.append(bm.verts.new((sx * x_clad_outer, y_in, z_in)))
        c_out_front.append(bm.verts.new((sx * (x_clad_outer - 0.012), y_out, z_out)))
        c_out_back.append(bm.verts.new((sx * (x_fender_flare - 0.015), y_out, z_out)))

    for i in range(n_seg):
        # Inner wheel-facing lip
        bm.faces.new((c_in_back[i], c_in_back[i + 1], c_in_front[i + 1], c_in_front[i]) if sx > 0 else (c_in_front[i], c_in_front[i + 1], c_in_back[i + 1], c_in_back[i])).material_index = mat_black
        # Outer flat flare face
        bm.faces.new((c_in_front[i], c_in_front[i + 1], c_out_front[i + 1], c_out_front[i]) if sx > 0 else (c_out_front[i], c_out_front[i + 1], c_in_front[i + 1], c_in_front[i])).material_index = mat_black
        # Top beveled return into painted fender
        bm.faces.new((c_out_front[i], c_out_front[i + 1], c_out_back[i + 1], c_out_back[i]) if sx > 0 else (c_out_back[i], c_out_back[i + 1], c_out_front[i + 1], c_out_front[i])).material_index = mat_black

    # Cap both lower ends of the wheel arch cladding
    bm.faces.new((c_in_back[0], c_in_front[0], c_out_front[0], c_out_back[0])).material_index = mat_black
    bm.faces.new((c_in_back[-1], c_out_back[-1], c_out_front[-1], c_in_front[-1])).material_index = mat_black

    # 4. Signature Raptor Fender Arch Marker LED (amber on front arch, red/amber on rear arch)
    # Placed on the upper-outer edge of the matte-black flare!
    is_front = y_center < 0.0
    m_ang = 0.42 if is_front else (math.pi - 0.42)
    my, mz = arch_point(y_center, m_ang, (ARCH_R_IN + ARCH_R_CLAD) * 0.5)
    add_box(bm, (sx * (x_clad_outer + 0.002), my, mz), (0.012, 0.062, 0.022), mat_idx=mat_amber)


# =============================================================================
# 1. MAIN BODY SHELL: SCULPTED HOOD, 4-DOOR CREW CAB, WIDEBODY FENDERS & OPEN BED
# =============================================================================
def build_body_and_cab(col, mats):
    bm = bmesh.new()
    # 0: body_slate, 1: matte_black, 2: bedliner, 3: glass_tinted, 4: led_amber, 5: led_red
    mat_list = [
        mats["body_slate"],
        mats["matte_black"],
        mats["bedliner"],
        mats["glass_tinted"],
        mats["led_amber"],
        mats["led_red"],
    ]

    # --- A. Sculpted Muscular Power-Dome Hood (Y = -2.56 to -1.06) ---
    # Flush outer shoulders blending seamlessly into the widebody front fenders (no boxy corner steps!)
    hood_specs = [
        # (y, half_w_outer, half_w_shoulder, half_w_dome, z_side, z_shoulder, z_dome, z_center)
        (-2.56, 0.955, 0.78, 0.37, 1.295, 1.335, 1.358, 1.364),
        (-2.42, 0.990, 0.81, 0.40, 1.315, 1.358, 1.392, 1.398),
        (-2.10, 1.005, 0.82, 0.43, 1.330, 1.375, 1.430, 1.438),
        (-1.60, 0.995, 0.81, 0.43, 1.345, 1.392, 1.452, 1.460),
        (-1.12, 0.955, 0.78, 0.40, 1.360, 1.408, 1.445, 1.452),
    ]
    hood_sections = []
    for y, wo, ws, wd, zs, zsh, zd, zc in hood_specs:
        sec = [
            ( wo, y, zs - 0.06),
            ( wo, y, zs),
            ( ws, y, zsh),
            ( wd, y, zd),
            ( 0.0, y, zc),
            (-wd, y, zd),
            (-ws, y, zsh),
            (-wo, y, zs),
            (-wo, y, zs - 0.06),
        ]
        hood_sections.append(sec)
    add_lofted_solid(bm, hood_sections, mat_idx=0, cap_start=True, cap_end=True)

    # Matte-Black Hood Heat Extractor Vent (Signature Raptor Power-Dome Louvered Vent)
    add_beveled_box(bm, (0.0, -1.78, 1.452), (0.56, 0.50, 0.036), bevel=0.012, mat_idx=1, rot_euler=(-0.035, 0.0, 0.0))
    # Inner angled matte-black louver slats inside hood vent
    for i in range(4):
        vy = -1.94 + i * 0.105
        add_box(bm, (0.0, vy, 1.468), (0.48, 0.040, 0.018), mat_idx=2, rot_euler=(-0.34, 0.0, 0.0))

    # Matte-black windshield cowl panel + wiper arms
    add_box(bm, (0.0, -1.07, 1.425), (1.72, 0.13, 0.045), mat_idx=1)
    for sx_w in (-0.35, 0.28):
        add_box(bm, (sx_w, -1.03, 1.452), (0.56, 0.020, 0.014), mat_idx=1, rot_euler=(0.0, 0.0, 0.08))

    # --- B. Front Engine Bay Core & Seamless Flush Nose Corners ---
    # Solid dark inner engine bay core (kept tucked above Z = 0.62 so skid plate & suspension show clean!)
    add_box(bm, (0.0, -1.86, 0.98), (1.18, 1.24, 0.66), mat_idx=2)
    # Flush painted front nose fender cheeks outboard of headlights (smoothly meeting hood at Z = 1.295!)
    for sx in (-1.0, 1.0):
        add_beveled_box(bm, (sx * 0.955, -2.415, 1.075), (0.115, 0.27, 0.42), bevel=0.022, mat_idx=0)

    # --- C. 4-Door SuperCrew Cab Lower Body (Y = -1.22 to +0.92, Z = 0.56 to 1.36) ---
    # Sculpted cab side profile with slight inward lower tumblehome & crisp door character crease
    cab_y_stations = [-1.20, -0.96, -0.10, +0.92]
    cab_sections = []
    for y in cab_y_stations:
        # Lower sill at Z=0.56 (half-w 0.91), lower shoulder Z=0.80 (half-w 0.965),
        # mid body crease Z=1.18 (half-w 0.960), beltline Z=1.36 (half-w 0.935)
        sec = [
            ( 0.88, y, 0.54),
            ( 0.955, y, 0.64),
            ( 0.965, y, 0.96),
            ( 0.955, y, 1.22),
            ( 0.935, y, 1.365),
            (-0.935, y, 1.365),
            (-0.955, y, 1.22),
            (-0.965, y, 0.96),
            (-0.955, y, 0.64),
            (-0.88, y, 0.54),
        ]
        cab_sections.append(sec)
    add_lofted_solid(bm, cab_sections, mat_idx=0, cap_start=True, cap_end=True)

    # Subtle matte-black lower rocker panel stone guard along cab sill
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.942, -0.12, 0.605), (0.045, 2.04, 0.11), mat_idx=1)

    # Door seam lines & 4 Chunky Matte-Black Pull Door Handles
    for sx in (-1.0, 1.0):
        # Vertical door shutlines (front fender/front door, B-pillar split, rear door edge)
        for dy in (-1.02, -0.06, +0.88):
            add_box(bm, (sx * 0.964, dy, 0.98), (0.008, 0.012, 0.72), mat_idx=1)
        # Horizontal lower door accent crease strip (matte black subtle Raptor rock-guard graphic)
        add_box(bm, (sx * 0.966, -0.08, 0.78), (0.010, 1.88, 0.025), mat_idx=1)
        # 4 Door Handles (front door & rear door)
        for hy in (-0.24, +0.68):
            add_beveled_box(bm, (sx * 0.978, hy, 1.225), (0.045, 0.19, 0.042), bevel=0.008, mat_idx=1)

    # Functional Matte-Black Front Fender Side Extractor Vents (behind front wheel arch!)
    for sx in (-1.0, 1.0):
        add_beveled_box(bm, (sx * 0.985, -1.11, 1.15), (0.048, 0.16, 0.25), bevel=0.010, mat_idx=1)
        # 3 small vent ribs inside the side extractor
        for vi in range(3):
            add_box(bm, (sx * 1.008, -1.11, 1.08 + vi * 0.065), (0.012, 0.11, 0.018), mat_idx=2)

    # --- D. Crew Cab Greenhouse, Pillars, Roof (Z = 1.36 to 2.00) & Dark Tinted Glass ---
    # Lofted cabin greenhouse core (painted pillars + roof outer shell)
    # Front windshield slopes from Y=-1.04, Z=1.38 to Y=-0.54, Z=1.975
    # Roof runs flat/gently crowned from Y=-0.54 to Y=+0.80 (peak Z=2.00)
    # Rear cab wall drops almost vertically from Y=+0.80, Z=1.98 to Y=+0.90, Z=1.36
    # Build greenhouse as crisp pillars + sculpted roof + recessed glass panes so windows look super sharp!

    # 1. Sculpted Roof Panel (Y = -0.56 to +0.84, peak Z = 2.000)
    roof_specs = [
        (-0.56, 0.785, 0.56, 1.945, 1.975, 1.982),
        (-0.32, 0.800, 0.58, 1.965, 1.995, 2.000),
        (+0.30, 0.800, 0.58, 1.965, 1.995, 2.000),
        (+0.84, 0.785, 0.56, 1.945, 1.972, 1.978),
    ]
    roof_sections = []
    for y, wo, wm, zs, zm, zc in roof_specs:
        sec = [
            ( wo, y, zs - 0.055),
            ( wo, y, zs),
            ( wm, y, zm),
            ( 0.0, y, zc),
            (-wm, y, zm),
            (-wo, y, zs),
            (-wo, y, zs - 0.055),
        ]
        roof_sections.append(sec)
    add_lofted_solid(bm, roof_sections, mat_idx=0, cap_start=True, cap_end=True)

    # Matte-black roof rain-gutter moldings & rear shark-fin antenna
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.65, +0.14, 1.992), (0.032, 1.32, 0.016), mat_idx=1)
    # Shark-fin roof antenna at rear center (does not exceed 2.05 m)
    add_beveled_box(bm, (0.0, +0.62, 2.025), (0.052, 0.16, 0.058), bevel=0.010, mat_idx=1, rot_euler=(0.18, 0.0, 0.0))

    # 2. Inner dark cabin greenhouse block (inset by 0.025m behind glass -> dark tinted glass panes sit flush!)
    # Lofted glass greenhouse shell (dark tinted glass!)
    glass_sections = [
        # Bottom at beltline Z=1.355
        [
            ( 0.895, -1.03, 1.355),
            (-0.895, -1.03, 1.355),
            (-0.895, +0.88, 1.355),
            ( 0.895, +0.88, 1.355),
        ],
        # Top at roof rail Z=1.945
        [
            ( 0.768, -0.53, 1.945),
            (-0.768, -0.53, 1.945),
            (-0.768, +0.82, 1.945),
            ( 0.768, +0.82, 1.945),
        ],
    ]
    add_lofted_solid(bm, glass_sections, mat_idx=3, cap_start=True, cap_end=True)

    # 3. Painted Structural Pillars (A-pillars, Matte-Black B-pillars, Thick Painted C-pillars & Rear Cab Corners)
    for sx in (-1.0, 1.0):
        # Swept A-pillar (painted body_slate)
        p_a_bot = Vector((sx * 0.895, -1.01, 1.37))
        p_a_top = Vector((sx * 0.772, -0.54, 1.945))
        add_tube_between(bm, p_a_bot, p_a_top, radius=0.044, segs=6, mat_idx=0)
        # Windshield matte-black outer trim gasket
        add_tube_between(bm, p_a_bot + Vector((-sx * 0.032, -0.01, 0.0)), p_a_top + Vector((-sx * 0.032, -0.01, 0.0)), radius=0.016, segs=5, mat_idx=1)

        # Signature F-150 Front Window Beltline Dip! (matte-black lower window trim)
        add_box(bm, (sx * 0.915, -0.82, 1.375), (0.048, 0.34, 0.035), mat_idx=1)
        add_box(bm, (sx * 0.912, +0.16, 1.385), (0.045, 1.48, 0.042), mat_idx=1)

        # Matte-Black Flush B-Pillar (modern Ford SuperCrew blackout B-pillar look)
        b_bot = Vector((sx * 0.888, -0.05, 1.37))
        b_top = Vector((sx * 0.776, -0.05, 1.945))
        q_b = Vector((0.0, 0.0, 1.0)).rotation_difference((b_top - b_bot).normalized())
        m_b = Matrix.Translation((b_bot + b_top) * 0.5) @ q_b.to_matrix().to_4x4() @ Matrix.Diagonal((0.042, 0.135, (b_top - b_bot).length, 1.0))
        ret_b = bmesh.ops.create_cube(bm, size=1.0, matrix=m_b)
        set_faces_mat(bm, set(ret_b["verts"]), 1)

        # Thick Muscular Painted C-Pillar / Rear Cab Corner
        c_bot = Vector((sx * 0.890, +0.835, 1.37))
        c_top = Vector((sx * 0.775, +0.785, 1.945))
        q_c = Vector((0.0, 0.0, 1.0)).rotation_difference((c_top - c_bot).normalized())
        m_c = Matrix.Translation((c_bot + c_top) * 0.5) @ q_c.to_matrix().to_4x4() @ Matrix.Diagonal((0.075, 0.175, (c_top - c_bot).length, 1.0))
        ret_c = bmesh.ops.create_cube(bm, size=1.0, matrix=m_c)
        set_faces_mat(bm, set(ret_c["verts"]), 0)

        # Upper painted side roof rail header
        add_tube_between(bm, (sx * 0.775, -0.54, 1.945), (sx * 0.775, +0.82, 1.945), radius=0.036, segs=6, mat_idx=0)

    # Rear cab upper header & 3rd high-mount LED brake light (signature Raptor triple-dot CHMSL!)
    add_box(bm, (0.0, +0.835, 1.935), (1.50, 0.075, 0.085), mat_idx=0)
    add_box(bm, (0.0, +0.875, 1.935), (0.30, 0.022, 0.040), mat_idx=1)
    add_box(bm, (0.0, +0.888, 1.935), (0.24, 0.012, 0.024), mat_idx=5)

    # --- E. Chunky Off-Road Side Mirrors (at A-pillar beltline dip) ---
    for sx in (-1.0, 1.0):
        # Triangular matte-black door mounting gusset
        add_box(bm, (sx * 0.915, -0.89, 1.41), (0.06, 0.14, 0.10), mat_idx=1)
        # Sturdy dual-arm mirror stalk
        add_tube_between(bm, (sx * 0.92, -0.88, 1.42), (sx * 1.02, -0.86, 1.44), radius=0.024, segs=6, mat_idx=1)
        # Chunky rectangular F-150 mirror head (outer tip stays at ±1.095 m, matching widebody!)
        add_beveled_box(bm, (sx * 1.035, -0.84, 1.465), (0.125, 0.14, 0.175), bevel=0.018, mat_idx=1)
        # Painted slate-blue upper mirror skull cap
        add_beveled_box(bm, (sx * 1.035, -0.855, 1.505), (0.128, 0.12, 0.095), bevel=0.015, mat_idx=0)
        # Forward-facing amber LED mirror turn signal strip
        add_box(bm, (sx * 1.055, -0.912, 1.465), (0.085, 0.012, 0.020), mat_idx=4)

    # --- F. Open Pickup Bed (Y = +0.94 to +2.68) with Ribbed Matte-Black Bedliner ---
    # Bed floor (open pickup bed!) at Z = 0.86, with structural underside down to Z = 0.68
    add_box(bm, (0.0, +1.80, 0.77), (1.56, 1.72, 0.18), mat_idx=2)
    # 7 Longitudinal ribbed bedliner floor ridges
    for ri in range(-3, 4):
        add_box(bm, (ri * 0.18, +1.80, 0.870), (0.048, 1.62, 0.020), mat_idx=2)

    # Front bed bulkhead wall (just behind cab, Y = +0.96..+1.02)
    add_box(bm, (0.0, +0.985, 1.12), (1.84, 0.08, 0.52), mat_idx=0)
    add_box(bm, (0.0, +1.028, 1.12), (1.54, 0.022, 0.50), mat_idx=2)

    # Inner bed side walls (bedliner) + inner wheelhouse humps
    for sx in (-1.0, 1.0):
        # Inner bedliner side wall
        add_box(bm, (sx * 0.78, +1.81, 1.12), (0.045, 1.66, 0.52), mat_idx=2)
        # Inner bed wheelhouse hump over rear axle (Y = +1.68)
        add_beveled_box(bm, (sx * 0.67, Y_REAR_AXLE, 0.99), (0.20, 0.82, 0.25), bevel=0.035, mat_idx=2)

        # Outer painted bed front side panel (between cab and rear wheel arch: Y = +0.94 to +1.13)
        add_box(bm, (sx * 0.885, +1.035, 1.02), (0.16, 0.20, 0.72), mat_idx=0)
        # Outer painted bed rear quarter panel (behind rear wheel arch: Y = +2.22 to +2.68)
        add_box(bm, (sx * 0.905, +2.45, 1.02), (0.18, 0.46, 0.72), mat_idx=0)
        # Matte-black lower rear quarter stone guard
        add_box(bm, (sx * 0.955, +2.45, 0.70), (0.09, 0.45, 0.12), mat_idx=1)

        # Top bed side rail cap (matte-black textured Raptor bed-rail protector, Z = 1.38)
        add_beveled_box(bm, (sx * 0.875, +1.81, 1.385), (0.185, 1.74, 0.042), bevel=0.010, mat_idx=1)

    # --- G. Widebody Sculpted Front & Rear Fender Arches + Matte-Black Cladding ---
    for sx in (-1.0, 1.0):
        # Front widebody flared fenders (centered on Y_FRONT_AXLE = -1.78, flush with hood!)
        add_widebody_fender_arch(
            bm,
            y_center=Y_FRONT_AXLE,
            sx=sx,
            y_front_bound=-2.48,
            y_rear_bound=-1.06,
            z_top_front=1.310,
            z_top_rear=1.360,
            mat_body=0,
            mat_black=1,
            mat_amber=4,
        )
        # Rear widebody flared fenders (centered on Y_REAR_AXLE = +1.68)
        add_widebody_fender_arch(
            bm,
            y_center=Y_REAR_AXLE,
            sx=sx,
            y_front_bound=+0.95,
            y_rear_bound=+2.64,
            z_top_front=1.375,
            z_top_rear=1.375,
            mat_body=0,
            mat_black=1,
            mat_amber=5,  # Rear fender flare marker LED glows red!
        )

    # --- H. Tailgate + Signature Matte-Black Raptor Tailgate Applique ---
    # Solid sculpted tailgate (Y = +2.64..+2.71, Z = 0.78..1.38)
    add_beveled_box(bm, (0.0, +2.665, 1.08), (1.56, 0.085, 0.59), bevel=0.014, mat_idx=0)
    # Matte-black top tailgate spoiler lip
    add_beveled_box(bm, (0.0, +2.670, 1.385), (1.58, 0.105, 0.042), bevel=0.010, mat_idx=1)
    # Wide matte-black textured Raptor tailgate applique panel across the middle
    add_beveled_box(bm, (0.0, +2.710, 1.115), (1.48, 0.026, 0.30), bevel=0.008, mat_idx=1)
    # Crisp geometric raised F-O-R-D style horizontal applique bar detail
    add_box(bm, (0.0, +2.724, 1.115), (1.28, 0.010, 0.036), mat_idx=2)
    # Tailgate handle & backup camera bezel above applique
    add_beveled_box(bm, (0.0, +2.712, 1.305), (0.20, 0.028, 0.068), bevel=0.006, mat_idx=1)

    return finalize_mesh(bm, "Body_And_Cab", col, mat_list, smooth=True, split_angle_deg=34.0)


# =============================================================================
# 2. SIGNATURE RAPTOR GRILLE, 3 AMBER MARKER LEDs, C-CLAMP HEADLIGHTS & TAILLIGHTS
# =============================================================================
def add_block_letter_f(bm, x_c, y_f, z_c, w, h, d, mat_idx):
    t = w * 0.24
    # Vertical bar (on +X side since front faces -Y, looking at truck from front: left-to-right is +X to -X!)
    # Wait: looking from front (-Y looking toward +Y), viewer's LEFT is -X and viewer's RIGHT is +X!
    # Let's verify: Blender +X is truck's LEFT (driver side), -X is truck's RIGHT (passenger side).
    # When standing in front of the truck looking at the grille, passenger side (-X) is on viewer's LEFT, driver side (+X) is on viewer's RIGHT.
    # So text reads left-to-right along increasing X (-X -> +X)!
    add_box(bm, (x_c - w * 0.38, y_f, z_c), (t, d, h), mat_idx=mat_idx)
    add_box(bm, (x_c + w * 0.05, y_f, z_c + h * 0.37), (w * 0.85, d, t), mat_idx=mat_idx)
    add_box(bm, (x_c - w * 0.02, y_f, z_c + h * 0.02), (w * 0.68, d, t), mat_idx=mat_idx)


def add_block_letter_o(bm, x_c, y_f, z_c, w, h, d, mat_idx):
    t = w * 0.24
    add_box(bm, (x_c - w * 0.38, y_f, z_c), (t, d, h), mat_idx=mat_idx)
    add_box(bm, (x_c + w * 0.38, y_f, z_c), (t, d, h), mat_idx=mat_idx)
    add_box(bm, (x_c, y_f, z_c + h * 0.37), (w, d, t), mat_idx=mat_idx)
    add_box(bm, (x_c, y_f, z_c - h * 0.37), (w, d, t), mat_idx=mat_idx)


def add_block_letter_r(bm, x_c, y_f, z_c, w, h, d, mat_idx):
    t = w * 0.24
    add_box(bm, (x_c - w * 0.38, y_f, z_c), (t, d, h), mat_idx=mat_idx)
    add_box(bm, (x_c, y_f, z_c + h * 0.37), (w, d, t), mat_idx=mat_idx)
    add_box(bm, (x_c, y_f, z_c + h * 0.02), (w, d, t), mat_idx=mat_idx)
    add_box(bm, (x_c + w * 0.38, y_f, z_c + h * 0.20), (t, d, h * 0.45), mat_idx=mat_idx)
    # Diagonal leg
    add_box(bm, (x_c + w * 0.22, y_f, z_c - h * 0.22), (t * 1.05, d, h * 0.48), mat_idx=mat_idx, rot_euler=(0.0, -0.45, 0.0))


def add_block_letter_d(bm, x_c, y_f, z_c, w, h, d, mat_idx):
    t = w * 0.24
    add_box(bm, (x_c - w * 0.38, y_f, z_c), (t, d, h), mat_idx=mat_idx)
    add_box(bm, (x_c + w * 0.36, y_f, z_c), (t, d, h * 0.84), mat_idx=mat_idx)
    add_box(bm, (x_c - w * 0.04, y_f, z_c + h * 0.37), (w * 0.86, d, t), mat_idx=mat_idx)
    add_box(bm, (x_c - w * 0.04, y_f, z_c - h * 0.37), (w * 0.86, d, t), mat_idx=mat_idx)


def build_grille_and_lights(col, mats):
    bm = bmesh.new()
    # 0: matte_black, 1: bedliner (dark mesh backing), 2: dark_steel, 3: led_white, 4: led_amber, 5: led_red, 6: glass_tinted
    mat_list = [
        mats["matte_black"],
        mats["bedliner"],
        mats["dark_steel"],
        mats["led_white"],
        mats["led_amber"],
        mats["led_red"],
        mats["glass_tinted"],
    ]

    # --- A. Wide Matte-Black Raptor Grille (Y = -2.59 to -2.51, X = ±0.69, Z = 0.89..1.31) ---
    # Deep recessed grille backing plate
    add_box(bm, (0.0, -2.525, 1.10), (1.38, 0.055, 0.42), mat_idx=1)

    # Bold outer matte-black grille surround frame
    add_beveled_box(bm, (0.0, -2.575, 1.300), (1.42, 0.095, 0.052), bevel=0.010, mat_idx=0)  # Top brow
    add_beveled_box(bm, (0.0, -2.565, 0.895), (1.40, 0.085, 0.042), bevel=0.008, mat_idx=0)  # Bottom lip
    for sx in (-1.0, 1.0):
        add_beveled_box(bm, (sx * 0.685, -2.565, 1.10), (0.058, 0.085, 0.42), bevel=0.008, mat_idx=0)

    # Honeycomb/slat mesh texture bars inside grille cavity
    for zi in range(5):
        gz = 0.955 + zi * 0.072
        add_box(bm, (0.0, -2.555, gz), (1.30, 0.025, 0.016), mat_idx=0)
    for xi in range(-6, 7):
        add_box(bm, (xi * 0.10, -2.555, 1.10), (0.016, 0.022, 0.35), mat_idx=0)

    # Bold 3D Matte-Black/Charcoal "F O R D" Raptor Block Letters spanning the grille center!
    # Placed in slightly lighter dark_steel / matte charcoal so they catch crisp highlights!
    letter_y = -2.582
    letter_z = 1.105
    lw, lh, ld = 0.21, 0.185, 0.036
    add_block_letter_f(bm, -0.405, letter_y, letter_z, lw, lh, ld, mat_idx=2)
    add_block_letter_o(bm, -0.135, letter_y, letter_z, lw, lh, ld, mat_idx=2)
    add_block_letter_r(bm, +0.135, letter_y, letter_z, lw, lh, ld, mat_idx=2)
    add_block_letter_d(bm, +0.405, letter_y, letter_z, lw, lh, ld, mat_idx=2)

    # --- B. Signature 3 Amber Raptor Marker LED Lights Across Upper Grille Brow! ---
    for mx in (-0.155, 0.0, +0.155):
        # Small matte-black bezel + glowing amber LED bar
        add_box(bm, (mx, -2.615, 1.298), (0.082, 0.024, 0.030), mat_idx=0)
        add_box(bm, (mx, -2.626, 1.298), (0.066, 0.014, 0.019), mat_idx=4)

    # --- C. Aggressive Gen-3 Raptor Amber/White C-Clamp Headlights ---
    for sx in (-1.0, 1.0):
        hx = sx * 0.818
        # Dark smoked recessed headlight housing (X = ±0.70 to ±0.94, Z = 0.89..1.29)
        add_beveled_box(bm, (hx, -2.535, 1.092), (0.238, 0.11, 0.382), bevel=0.014, mat_idx=1)
        # Smoked outer protective lens face
        add_box(bm, (hx, -2.582, 1.092), (0.224, 0.018, 0.362), mat_idx=6)

        # Crisp glowing FIERY AMBER C-Clamp DRL signature wrapping top, outer side, and bottom!
        add_box(bm, (hx - sx * 0.004, -2.594, 1.258), (0.214, 0.016, 0.022), mat_idx=4)
        add_box(bm, (hx - sx * 0.004, -2.594, 0.926), (0.214, 0.016, 0.022), mat_idx=4)
        add_box(bm, (sx * 0.924, -2.580, 1.092), (0.026, 0.044, 0.354), mat_idx=4)

        # Dual Stacked Bright White LED Projector Beams inside the C-clamp!
        for pz in (1.158, 1.026):
            add_beveled_box(bm, (sx * 0.798, -2.588, pz), (0.118, 0.020, 0.084), bevel=0.010, mat_idx=3)
        add_box(bm, (sx * 0.798, -2.592, 1.092), (0.140, 0.020, 0.022), mat_idx=0)

    # --- D. Vertical Red LED Taillights (Rear Corners, Y = +2.65, X = ±0.88, Z = 0.90..1.35) ---
    for sx in (-1.0, 1.0):
        tx = sx * 0.875
        # Smoked vertical taillight housing
        add_beveled_box(bm, (tx, +2.655, 1.125), (0.155, 0.12, 0.44), bevel=0.016, mat_idx=1)
        # Glowing vertical C-shaped red LED light signature!
        # Outer vertical bar (wraps around side quarter too)
        add_box(bm, (sx * 0.942, +2.670, 1.125), (0.032, 0.095, 0.40), mat_idx=5)
        # Top & bottom red horizontal bars
        add_box(bm, (tx, +2.712, 1.310), (0.145, 0.020, 0.038), mat_idx=5)
        add_box(bm, (tx, +2.712, 0.940), (0.145, 0.020, 0.038), mat_idx=5)
        # Inner red brake LED blocks (upper & lower)
        add_box(bm, (tx - sx * 0.012, +2.710, 1.205), (0.088, 0.018, 0.115), mat_idx=5)
        add_box(bm, (tx - sx * 0.012, +2.710, 1.045), (0.088, 0.018, 0.115), mat_idx=5)
        # Small white LED reverse lamp slit
        add_box(bm, (tx - sx * 0.012, +2.714, 1.125), (0.072, 0.014, 0.022), mat_idx=3)

    return finalize_mesh(bm, "Grille_And_Lights", col, mat_list, smooth=True, split_angle_deg=34.0)


# =============================================================================
# 3. OFF-ROAD STEEL BUMPERS, BRUSHED SKID PLATE, RECOVERY HOOKS, ROCK SLIDERS & EXHAUST
# =============================================================================
def build_bumpers_skid_and_armor(col, mats):
    bm = bmesh.new()
    # 0: matte_black, 1: brushed_alu, 2: accent_orange, 3: dark_steel, 4: led_white, 5: led_amber
    mat_list = [
        mats["matte_black"],
        mats["brushed_alu"],
        mats["accent_orange"],
        mats["dark_steel"],
        mats["led_white"],
        mats["led_amber"],
    ]

    # --- A. Heavy-Duty Modular Steel Front Off-Road Bumper (Y = -2.775 to -2.50, Z = 0.54..0.87) ---
    # Center main steel bumper beam (protruding aggressively to Y = -2.775)
    add_beveled_box(bm, (0.0, -2.675, 0.725), (1.36, 0.20, 0.27), bevel=0.022, mat_idx=0)
    # Upper bumper step/grille valence ledge
    add_box(bm, (0.0, -2.615, 0.855), (1.58, 0.16, 0.055), mat_idx=0)
    # Recessed lower center intercooler intake vent in bumper
    add_box(bm, (0.0, -2.755, 0.695), (0.72, 0.05, 0.12), mat_idx=3)

    # Swept high-clearance outer bumper end-wings tapering toward the front widebody flares
    for sx in (-1.0, 1.0):
        wing_f = [
            (sx * 0.66, -2.765, 0.60),
            (sx * 0.66, -2.765, 0.855),
            (sx * 1.01, -2.565, 0.865),
            (sx * 1.03, -2.545, 0.66),
        ]
        wing_b = [
            (sx * 0.64, -2.52, 0.59),
            (sx * 0.64, -2.52, 0.855),
            (sx * 0.96, -2.42, 0.865),
            (sx * 0.97, -2.42, 0.66),
        ]
        add_quad_prism(bm, wing_f if sx > 0 else list(reversed(wing_f)), wing_b if sx > 0 else list(reversed(wing_b)), mat_idx=0)

        # Dual Rigid-style LED off-road fog light pods recessed into each front bumper wing!
        add_box(bm, (sx * 0.80, -2.678, 0.755), (0.14, 0.042, 0.075), mat_idx=3, rot_euler=(0.0, 0.0, sx * 0.45))
        add_box(bm, (sx * 0.77, -2.695, 0.755), (0.055, 0.016, 0.048), mat_idx=4, rot_euler=(0.0, 0.0, sx * 0.45))
        add_box(bm, (sx * 0.84, -2.662, 0.755), (0.048, 0.016, 0.048), mat_idx=5, rot_euler=(0.0, 0.0, sx * 0.45))

    # --- B. Prominent Brushed Aluminum Front Off-Road Skid / Bash Plate ---
    # Iconic thick silver Raptor bash plate sweeping boldly from front bumper down to front crossmember!
    skid_pts_top = [
        ( 0.62, -2.748, 0.610),
        (-0.62, -2.748, 0.610),
        (-0.56, -2.180, 0.365),
        ( 0.56, -2.180, 0.365),
    ]
    skid_pts_bot = [
        ( 0.62, -2.718, 0.565),
        (-0.62, -2.718, 0.565),
        (-0.56, -2.165, 0.330),
        ( 0.56, -2.165, 0.330),
    ]
    add_quad_prism(bm, skid_pts_top, skid_pts_bot, mat_idx=1)

    # Rear flat belly skid continuation protecting front differential (clean Z = 0.330 m clearance)
    add_box(bm, (0.0, -1.88, 0.352), (1.02, 0.66, 0.036), mat_idx=1, rot_euler=(-0.05, 0.0, 0.0))

    # Crisp stamped aluminum bash-plate ribs + brushed steel skid bolts
    for rx in (-0.36, -0.12, +0.12, +0.36):
        add_tube_between(bm, (rx, -2.732, 0.590), (rx * 0.90, -2.210, 0.362), radius=0.018, segs=6, mat_idx=1)

    # --- C. Heavy Forged Matte Code Orange Front Recovery Tow Hooks ---
    for sx in (-1.0, 1.0):
        hx = sx * 0.46
        # Forged D-loop recovery hook jutting cleanly from upper skid/bumper opening
        hook_pts = [
            (hx - 0.036, -2.62, 0.595),
            (hx - 0.036, -2.772, 0.585),
            (hx + 0.036, -2.772, 0.585),
            (hx + 0.036, -2.62, 0.595),
        ]
        add_tube_chain(bm, hook_pts, radius=0.023, segs=8, mat_idx=2, cap_ends=True)

    # --- D. Heavy-Duty Side Rock-Slider Steps (Y = -1.10 to +0.96, Z = 0.46) ---
    for sx in (-1.0, 1.0):
        # Wide cast-aluminum / matte-black textured running board step deck
        add_beveled_box(bm, (sx * 0.995, -0.07, 0.485), (0.17, 2.02, 0.058), bevel=0.014, mat_idx=0)
        # Outer tubular steel rock-slider rub rail
        add_tube_between(bm, (sx * 1.065, -1.04, 0.472), (sx * 1.065, +0.90, 0.472), radius=0.024, segs=8, mat_idx=0)
        # Tapered front & rear end returns into frame
        add_tube_between(bm, (sx * 1.065, -1.04, 0.472), (sx * 0.90, -1.14, 0.50), radius=0.022, segs=7, mat_idx=0)
        add_tube_between(bm, (sx * 1.065, +0.90, 0.472), (sx * 0.90, +1.00, 0.50), radius=0.022, segs=7, mat_idx=0)
        # 3 heavy underside mounting brackets tied back to chassis frame rail (X = ±0.45)
        for by in (-0.82, -0.07, +0.68):
            add_box(bm, (sx * 0.72, by, 0.470), (0.50, 0.065, 0.048), mat_idx=3)

    # --- E. Heavy-Duty Steel Rear Bumper, Tow Hooks & Dual Exhaust Tips (Y = +2.68..+2.775) ---
    # Left & right rear bumper corner pods with central license plate / trailer hitch step
    for sx in (-1.0, 1.0):
        add_beveled_box(bm, (sx * 0.65, +2.710, 0.695), (0.64, 0.13, 0.21), bevel=0.018, mat_idx=0)
        # Side bumper wrap-around wings meeting rear wheel arches
        add_box(bm, (sx * 0.945, +2.61, 0.70), (0.08, 0.22, 0.19), mat_idx=0)
        # Matte Code Orange rear recovery tow hooks tucked under rear bumper!
        rx = sx * 0.36
        rhook_pts = [
            (rx - 0.028, +2.62, 0.545),
            (rx - 0.028, +2.750, 0.535),
            (rx + 0.028, +2.750, 0.535),
            (rx + 0.028, +2.62, 0.545),
        ]
        add_tube_chain(bm, rhook_pts, radius=0.019, segs=7, mat_idx=2, cap_ends=True)

        # Large Raptor Dual Rear Exhaust Tips (Brushed steel outer barrel + matte-black inner bore)
        add_cylinder(bm, (sx * 0.54, +2.725, 0.565), 0.062, 0.062, 0.14, segs=12, mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        add_cylinder(bm, (sx * 0.54, +2.768, 0.565), 0.048, 0.048, 0.06, segs=10, mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        # Exhaust tailpipe curving back into underbody
        add_tube_between(bm, (sx * 0.54, +2.66, 0.565), (sx * 0.42, +2.20, 0.52), radius=0.036, segs=8, mat_idx=3)

    # Center rear bumper step bridge & receiver hitch
    add_box(bm, (0.0, +2.685, 0.665), (0.72, 0.10, 0.14), mat_idx=0)
    add_box(bm, (0.0, +2.715, 0.555), (0.11, 0.12, 0.095), mat_idx=3)

    return finalize_mesh(bm, "Bumpers_Skid_And_Armor", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 4. TUBULAR CHASE RACK, ROOF/RACK LED LIGHTBAR & ANGLED BED SPARE TIRE
# =============================================================================
def build_chase_rack_and_spare(col, mats):
    bm = bmesh.new()
    # 0: matte_black, 1: dark_steel, 2: led_white, 3: led_red, 4: tire_rubber, 5: rim_black, 6: accent_orange
    mat_list = [
        mats["matte_black"],
        mats["dark_steel"],
        mats["led_white"],
        mats["led_red"],
        mats["tire_rubber"],
        mats["rim_black"],
        mats["accent_orange"],
    ]

    # --- A. Black Tubular Sport Chase Rack (Bolted to Bed Rails, Y = +0.98 to +2.06) ---
    # Top crossbar at Z = 2.025, lightbar sits cleanly on top reaching Z = 2.120 m!
    r_main = 0.036
    r_sub = 0.024

    # Main front overhead sport hoop rising behind the cab
    hoop_pts = [
        (+0.86, +1.01, 1.40),
        (+0.82, +1.00, 1.72),
        (+0.74, +1.02, 2.00),
        (+0.62, +1.02, 2.028),
        (-0.62, +1.02, 2.028),
        (-0.74, +1.02, 2.00),
        (-0.82, +1.00, 1.72),
        (-0.86, +1.01, 1.40),
    ]
    add_tube_chain(bm, hoop_pts, radius=r_main, segs=10, mat_idx=0, cap_ends=True)

    # Swept rearward tubular side rails & cross-braces on both bed rails
    for sx in (-1.0, 1.0):
        # Bed-rail base mounting plate
        add_box(bm, (sx * 0.86, +1.52, 1.412), (0.095, 1.08, 0.026), mat_idx=0)
        # Main diagonal rear leg sweeping from upper hoop back to Y = +2.04
        add_tube_chain(
            bm,
            [
                (sx * 0.74, +1.03, 1.98),
                (sx * 0.80, +1.46, 1.74),
                (sx * 0.86, +2.02, 1.41),
            ],
            radius=r_main * 0.92,
            segs=9,
            mat_idx=0,
            cap_ends=True,
        )
        # Lower parallel accent tube + vertical mid-strut (classic Raptor chase rack triangulation)
        add_tube_between(bm, (sx * 0.82, +1.02, 1.66), (sx * 0.86, +1.72, 1.41), radius=r_sub, segs=8, mat_idx=0)
        add_tube_between(bm, (sx * 0.83, +1.36, 1.41), (sx * 0.79, +1.38, 1.78), radius=r_sub, segs=8, mat_idx=0)
        # Side steel gusset plate between tubes
        add_box(bm, (sx * 0.815, +1.22, 1.66), (0.016, 0.34, 0.24), mat_idx=1, rot_euler=(-0.55, sx * -0.10, 0.0))

    # --- B. Forward-Facing Wide LED Lightbar on Top of Chase Rack (Top Z = 2.120 m!) ---
    lb_y = +0.975
    lb_z = 2.084
    # Finned matte-black aluminum lightbar housing
    add_beveled_box(bm, (0.0, lb_y, lb_z), (1.16, 0.088, 0.072), bevel=0.012, mat_idx=0)
    # Bright emissive white LED lens strip facing forward (-Y)
    add_box(bm, (0.0, lb_y - 0.044, lb_z), (1.10, 0.014, 0.048), mat_idx=2)
    # Lightbar end mounting brackets clamping to chase rack crossbar
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.60, +1.00, 2.055), (0.032, 0.065, 0.070), mat_idx=1)
        # Rearward-facing red LED chase pods on the back of the chase rack
        add_box(bm, (sx * 0.42, +1.075, 2.035), (0.14, 0.042, 0.048), mat_idx=0)
        add_box(bm, (sx * 0.42, +1.098, 2.035), (0.115, 0.012, 0.030), mat_idx=3)

    # --- C. Angled Full-Size Off-Road Spare Tire Mounted in the Open Pickup Bed ---
    # Sits heroically in a tubular bed tire-carrier at Y = +1.76, Z = 1.25, tilted back ~38 deg so tread & orange beadlock show cleanly!
    spare_center = Vector((0.0, +1.76, 1.25))
    spare_tilt = -0.66
    m_spare = Matrix.Translation(spare_center) @ Euler((spare_tilt, 0.0, 0.0), "XYZ").to_matrix().to_4x4()

    # Tubular bed spare-tire mount frame bolted to bed floor (Z = 0.87)
    for sx in (-1.0, 1.0):
        add_tube_between(bm, (sx * 0.44, +1.34, 0.87), (sx * 0.28, +1.62, 1.15), radius=0.022, segs=7, mat_idx=0)
        add_tube_between(bm, (sx * 0.44, +2.14, 0.87), (sx * 0.28, +1.92, 1.06), radius=0.022, segs=7, mat_idx=0)
    add_tube_between(bm, (-0.30, +1.64, 1.14), (+0.30, +1.64, 1.14), radius=0.022, segs=7, mat_idx=0)
    add_tube_between(bm, (0.0, +1.78, 0.88), spare_center, radius=0.024, segs=7, mat_idx=1)

    # Compact 37"-style spare wheel (slightly scaled to R=0.425, W=0.285 to nestle cleanly inside the bed)
    r_sp = 0.425
    w_sp = 0.285
    wh = w_sp * 0.5
    n_rad = 20
    sp_prof = [
        (-wh * 0.84, 0.220),
        (-wh * 1.00, 0.310),
        (-wh * 0.86, r_sp - 0.020),
        (-wh * 0.66, r_sp - 0.008),
        ( wh * 0.66, r_sp - 0.008),
        ( wh * 0.86, r_sp - 0.020),
        ( wh * 1.00, 0.310),
        ( wh * 0.84, 0.220),
    ]
    n_p = len(sp_prof)
    t_rings = []
    for i in range(n_rad):
        ang = 2.0 * math.pi * (i / n_rad)
        cx, cy = math.cos(ang), math.sin(ang)
        t_rings.append([bm.verts.new(m_spare @ Vector((cx * rr, cy * rr, lz))) for lz, rr in sp_prof])
    for i in range(n_rad):
        ni = (i + 1) % n_rad
        r0, r1 = t_rings[i], t_rings[ni]
        for j in range(n_p):
            jn = (j + 1) % n_p
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 4

    # Staggered chunky knobby tread blocks on spare tire (16 pairs)
    n_lugs = 16
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        for s_side, a_off in ((-1.0, 0.0), (1.0, math.pi / n_lugs)):
            a2 = ang + a_off
            lm = (
                m_spare
                @ Matrix.Translation(Vector((math.cos(a2) * (r_sp - 0.004), math.sin(a2) * (r_sp - 0.004), s_side * wh * 0.48)))
                @ Euler((0.0, 0.0, a2), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((0.022, 0.062, wh * 0.78, 1.0))
            )
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=lm)
            set_faces_mat(bm, set(ret["verts"]), 4)

    # Spare wheel matte-black rim barrel + Code Orange beadlock ring + 6 spokes + Y-strap hold-down
    ret_rim = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=18, radius1=0.232, radius2=0.232, depth=w_sp * 0.72, matrix=m_spare)
    set_faces_mat(bm, set(ret_rim["verts"]), 5)

    # Code Orange beadlock ring on outward (+Z in m_spare) face
    m_ring = m_spare @ Matrix.Translation(Vector((0.0, 0.0, wh * 0.74)))
    ring_segs = 18
    r_in, r_out, r_th = 0.200, 0.238, 0.020
    b_rings = []
    for z_off in (-r_th * 0.5, r_th * 0.5):
        b_rings.append([bm.verts.new(m_ring @ Vector((math.cos(2 * math.pi * i / ring_segs) * r_in, math.sin(2 * math.pi * i / ring_segs) * r_in, z_off))) for i in range(ring_segs)])
        b_rings.append([bm.verts.new(m_ring @ Vector((math.cos(2 * math.pi * i / ring_segs) * r_out, math.sin(2 * math.pi * i / ring_segs) * r_out, z_off))) for i in range(ring_segs)])
    for i in range(ring_segs):
        ni = (i + 1) % ring_segs
        bm.faces.new((b_rings[2][i], b_rings[3][i], b_rings[3][ni], b_rings[2][ni])).material_index = 6
        bm.faces.new((b_rings[1][i], b_rings[1][ni], b_rings[3][ni], b_rings[3][i])).material_index = 6
        bm.faces.new((b_rings[0][i], b_rings[2][i], b_rings[2][ni], b_rings[0][ni])).material_index = 6

    # Center spare wheel lock T-handle + 3 Code Orange tie-down straps
    p_hub_top = m_spare @ Vector((0.0, 0.0, wh * 0.88))
    add_tube_between(bm, m_spare @ Vector((0.0, 0.0, 0.0)), p_hub_top, radius=0.020, segs=6, mat_idx=1)
    add_tube_between(bm, m_spare @ Vector((-0.10, 0.0, wh * 0.88)), m_spare @ Vector((0.10, 0.0, wh * 0.88)), radius=0.015, segs=6, mat_idx=6)

    return finalize_mesh(bm, "Chase_Rack_And_Spare", col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 5. LIFTED CHASSIS FRAME, AXLES, FOX COILOVER SUSPENSION & BRAKE ROTORS
# =============================================================================
def build_chassis_and_suspension(col, mats):
    bm = bmesh.new()
    # 0: dark_steel, 1: brushed_alu, 2: accent_orange, 3: matte_black
    mat_list = [
        mats["dark_steel"],
        mats["brushed_alu"],
        mats["accent_orange"],
        mats["matte_black"],
    ]

    # --- A. Heavy-Duty Boxed Ladder Frame Rails (Z = 0.41..0.55, cleanly tucked above skid plate) ---
    for sx in (-1.0, 1.0):
        # Main longitudinal frame rail (stops cleanly behind front skid plate at Y = -2.32)
        add_box(bm, (sx * 0.44, +0.08, 0.475), (0.11, 4.86, 0.13), mat_idx=0)
        # Raised front & rear shock towers inside wheel arches
        add_box(bm, (sx * 0.58, Y_FRONT_AXLE, 0.80), (0.14, 0.22, 0.38), mat_idx=0)
        add_box(bm, (sx * 0.56, Y_REAR_AXLE, 0.80), (0.14, 0.22, 0.38), mat_idx=0)

    # Frame crossmembers & center transfer case / driveshaft
    for cy in (-1.78, -0.90, 0.0, +0.92, +1.68, +2.48):
        add_box(bm, (0.0, cy, 0.465), (0.88, 0.10, 0.11), mat_idx=0)
    # Central driveshaft from transfer case to rear differential
    add_tube_between(bm, (0.0, -0.50, 0.47), (0.0, Y_REAR_AXLE - 0.18, 0.470), radius=0.042, segs=8, mat_idx=1)
    # Underbody dark floorpan belly shield (cleanly encloses underside of cab)
    add_box(bm, (0.0, -0.10, 0.535), (1.66, 2.24, 0.055), mat_idx=3)

    # --- B. Front Long-Travel IFS Suspension + Visible Fox Coilover Shocks ---
    # Front differential housing tucked cleanly behind the brushed aluminum belly skid (min Z >= 0.36)
    add_beveled_box(bm, (0.06, Y_FRONT_AXLE, 0.480), (0.30, 0.26, 0.20), bevel=0.03, mat_idx=0)

    for sx in (-1.0, 1.0):
        # Upper A-arm (tubular off-road billet control arm)
        p_hub_top = (sx * 0.76, Y_FRONT_AXLE, 0.62)
        add_tube_between(bm, (sx * 0.48, Y_FRONT_AXLE - 0.16, 0.63), p_hub_top, radius=0.020, segs=6, mat_idx=1)
        add_tube_between(bm, (sx * 0.48, Y_FRONT_AXLE + 0.16, 0.62), p_hub_top, radius=0.020, segs=6, mat_idx=1)

        # Lower heavy-duty aluminum Raptor control arm
        p_hub_bot = (sx * 0.76, Y_FRONT_AXLE, 0.39)
        add_tube_between(bm, (sx * 0.42, Y_FRONT_AXLE - 0.18, 0.405), p_hub_bot, radius=0.028, segs=6, mat_idx=1)
        add_tube_between(bm, (sx * 0.42, Y_FRONT_AXLE + 0.18, 0.405), p_hub_bot, radius=0.028, segs=6, mat_idx=1)

        # Front CV half-shaft axle & steering upright knuckle
        add_tube_between(bm, (sx * 0.20, Y_FRONT_AXLE, 0.470), (sx * 0.78, Y_FRONT_AXLE, TIRE_RADIUS), radius=0.024, segs=7, mat_idx=0)
        add_box(bm, (sx * 0.76, Y_FRONT_AXLE, 0.50), (0.075, 0.13, 0.26), mat_idx=0)

        # Prominent FOX Live Valve Coilover Shock (pushed slightly outboard so orange spring peeks cleanly under lifted arch!)
        p_sh_bot = (sx * 0.71, Y_FRONT_AXLE - 0.02, 0.48)
        p_sh_top = (sx * 0.63, Y_FRONT_AXLE - 0.02, 1.00)
        add_tube_between(bm, p_sh_bot, p_sh_top, radius=0.034, segs=8, mat_idx=1)
        # Remote Fox piggyback bypass reservoir cylinder (anodized alu + orange cap)
        add_tube_between(bm, (sx * 0.69, Y_FRONT_AXLE + 0.09, 0.64), (sx * 0.65, Y_FRONT_AXLE + 0.09, 0.96), radius=0.025, segs=8, mat_idx=1)
        add_cylinder(bm, (sx * 0.65, Y_FRONT_AXLE + 0.09, 0.97), 0.027, 0.027, 0.032, segs=8, mat_idx=2)
        # Bright Matte Code Orange helical coilover spring!
        add_coil_spring(bm, (sx * 0.695, Y_FRONT_AXLE - 0.02, 0.56), (sx * 0.640, Y_FRONT_AXLE - 0.02, 0.96), coil_radius=0.062, wire_radius=0.014, turns=6.0, steps_per_turn=7, wire_segs=5, mat_idx=2)

    # --- C. Rear 5-Link Live Axle + Coil Springs & Fox Bypass Shocks (Gen-3 Raptor Signature!) ---
    # Heavy solid rear axle tube spanning wheel-to-wheel
    add_tube_between(bm, (-0.78, Y_REAR_AXLE, TIRE_RADIUS), (+0.78, Y_REAR_AXLE, TIRE_RADIUS), radius=0.052, segs=10, mat_idx=0)
    # Rear differential pumpkin (lowest rear center at Z = 0.340 m)
    add_beveled_box(bm, (0.0, Y_REAR_AXLE, TIRE_RADIUS), (0.28, 0.28, 0.25), bevel=0.04, mat_idx=0)

    for sx in (-1.0, 1.0):
        # Long trailing link arms connecting rear axle forward to frame rails
        add_tube_between(bm, (sx * 0.50, Y_REAR_AXLE - 0.86, 0.43), (sx * 0.62, Y_REAR_AXLE, 0.42), radius=0.026, segs=6, mat_idx=0)
        add_tube_between(bm, (sx * 0.46, Y_REAR_AXLE - 0.72, 0.53), (sx * 0.58, Y_REAR_AXLE, 0.55), radius=0.020, segs=6, mat_idx=0)

        # Gen-3 Raptor Rear Tall Matte Code Orange Coil Springs (visibly framed inside lifted rear arches!)
        add_coil_spring(bm, (sx * 0.66, Y_REAR_AXLE, 0.54), (sx * 0.63, Y_REAR_AXLE, 0.97), coil_radius=0.070, wire_radius=0.015, turns=6.0, steps_per_turn=7, wire_segs=5, mat_idx=2)

        # Angled Fox Live Valve Rear Shock Absorber + piggyback reservoir
        add_tube_between(bm, (sx * 0.71, Y_REAR_AXLE + 0.11, 0.48), (sx * 0.61, Y_REAR_AXLE - 0.09, 0.98), radius=0.032, segs=8, mat_idx=1)
        add_tube_between(bm, (sx * 0.69, Y_REAR_AXLE + 0.17, 0.62), (sx * 0.63, Y_REAR_AXLE + 0.05, 0.90), radius=0.024, segs=7, mat_idx=2)

    # --- D. Ventilated Brake Rotors & Calipers Inside All 4 Wheel Hubs ---
    for y_ax in (Y_FRONT_AXLE, Y_REAR_AXLE):
        for sx in (-1.0, 1.0):
            # Brake rotor disc
            add_cylinder(bm, (sx * (TRACK_X - 0.06), y_ax, TIRE_RADIUS), 0.195, 0.195, 0.028, segs=16, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
            # Matte Code Orange performance brake caliper
            add_beveled_box(bm, (sx * (TRACK_X - 0.055), y_ax + (0.14 if y_ax < 0 else -0.14), TIRE_RADIUS + 0.05), (0.068, 0.095, 0.14), bevel=0.012, mat_idx=2)

    return finalize_mesh(bm, "Chassis_And_Suspension", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 6. FOUR SEPARATE RIGGED 37-INCH OFF-ROAD WHEELS (Wheel_FL, FR, RL, RR)
# =============================================================================
def build_raptor_wheel(name, center_xyz, is_left, col, mats):
    """
    Creates one 37-inch off-road wheel mesh object with exact origin at center_xyz = (x, y, TIRE_RADIUS).
    Local coordinates: X = axle axis (+X outward on left wheels, -X outward on right wheels),
    Y = fore-aft, Z = vertical (min local Z guaranteed == -TIRE_RADIUS -> world Z == 0.000).
    """
    bm = bmesh.new()
    # 0: tire_rubber, 1: rim_black, 2: accent_orange (beadlock ring), 3: dark_steel (bolts/lugs), 4: brushed_alu
    mat_list = [
        mats["tire_rubber"],
        mats["rim_black"],
        mats["accent_orange"],
        mats["dark_steel"],
        mats["brushed_alu"],
    ]

    sign = 1.0 if is_left else -1.0
    w_half = TIRE_WIDTH * 0.5
    r_rim = 0.242
    r_carcass = TIRE_RADIUS - 0.016  # Tread lugs extend out to exact TIRE_RADIUS!

    # --- 1. Sculpted 37" All-Terrain Tire Carcass (24 radial x 8 profile ring) ---
    n_rad = 24
    # Profile: (x_offset, radius) around tire cross-section
    prof = [
        (-w_half * 0.80, r_rim - 0.005),
        (-w_half * 1.00, lerp(r_rim, r_carcass, 0.42)),
        (-w_half * 0.95, r_carcass - 0.025),
        (-w_half * 0.72, r_carcass),
        ( w_half * 0.72, r_carcass),
        ( w_half * 0.95, r_carcass - 0.025),
        ( w_half * 1.00, lerp(r_rim, r_carcass, 0.42)),
        ( w_half * 0.80, r_rim - 0.005),
    ]
    n_p = len(prof)
    rings = []
    for i in range(n_rad):
        ang = 2.0 * math.pi * (i / n_rad)
        cy, cz = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new((lx, cy * rr, cz * rr)) for lx, rr in prof])

    for i in range(n_rad):
        ni = (i + 1) % n_rad
        r0, r1 = rings[i], rings[ni]
        for j in range(n_p):
            jn = (j + 1) % n_p
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 0

    # --- 2. Chunky Knobby All-Terrain Tread Blocks & Sidewall Shoulder Lugs ---
    # 20 radial pitches with staggered outer tread lugs & biting sidewall armor lugs
    n_lugs = 20
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        # Two staggered chunky tread blocks across the tread face
        for s_side, a_off in ((-1.0, 0.0), (1.0, math.pi / n_lugs)):
            a2 = ang + a_off
            cy, cz = math.cos(a2), math.sin(a2)
            r_mid = TIRE_RADIUS - 0.011
            m_lug = (
                Matrix.Translation((s_side * w_half * 0.46, cy * r_mid, cz * r_mid))
                @ Euler((a2, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((w_half * 0.78, 0.022, 0.072, 1.0))
            )
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_lug)
            set_faces_mat(bm, set(ret["verts"]), 0)

        # Aggressive outward sidewall shoulder lugs (every other pitch for crisp KO2 look + low tris)
        if i % 2 == 0:
            cy, cz = math.cos(ang), math.sin(ang)
            r_sh = r_carcass - 0.032
            m_sh = (
                Matrix.Translation((sign * (w_half * 0.94), cy * r_sh, cz * r_sh))
                @ Euler((ang, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((0.026, 0.068, 0.058, 1.0))
            )
            ret_s = bmesh.ops.create_cube(bm, size=1.0, matrix=m_sh)
            set_faces_mat(bm, set(ret_s["verts"]), 0)

    # --- 3. Deep-Dish 17" Matte-Black Beadlock Wheel Rim Barrel & Code Orange Beadlock Ring ---
    # Open hollow barrel shell (no front cap blocking the spokes!) + recessed inner backplate showing depth!
    add_cylinder(bm, (0.0, 0.0, 0.0), r_rim, r_rim, TIRE_WIDTH * 0.76, segs=20, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0), cap_ends=False)
    add_cylinder(bm, (-sign * (w_half * 0.34), 0.0, 0.0), r_rim - 0.008, r_rim - 0.008, 0.024, segs=20, mat_idx=3, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # Recessed outer dish lip (dark rim face)
    x_bead = sign * (w_half * 0.78)
    b_segs = 20
    r_b_in = r_rim - 0.034
    r_b_out = r_rim + 0.010
    b_th = 0.024
    b_rings = []
    for x_off in (-b_th * 0.5, b_th * 0.5):
        b_rings.append([bm.verts.new((x_bead + x_off, math.cos(2 * math.pi * k / b_segs) * r_b_in, math.sin(2 * math.pi * k / b_segs) * r_b_in)) for k in range(b_segs)])
        b_rings.append([bm.verts.new((x_bead + x_off, math.cos(2 * math.pi * k / b_segs) * r_b_out, math.sin(2 * math.pi * k / b_segs) * r_b_out)) for k in range(b_segs)])

    # Code Orange beadlock accent ring faces!
    for k in range(b_segs):
        kn = (k + 1) % b_segs
        if sign > 0:
            bm.faces.new((b_rings[2][k], b_rings[3][k], b_rings[3][kn], b_rings[2][kn])).material_index = 2
            bm.faces.new((b_rings[1][k], b_rings[1][kn], b_rings[3][kn], b_rings[3][k])).material_index = 2
            bm.faces.new((b_rings[0][k], b_rings[2][k], b_rings[2][kn], b_rings[0][kn])).material_index = 2
        else:
            bm.faces.new((b_rings[0][k], b_rings[0][kn], b_rings[1][kn], b_rings[1][k])).material_index = 2
            bm.faces.new((b_rings[1][k], b_rings[3][k], b_rings[3][kn], b_rings[1][kn])).material_index = 2
            bm.faces.new((b_rings[0][k], b_rings[0][kn], b_rings[2][kn], b_rings[2][k])).material_index = 2

    # 10 Small Brushed Steel Beadlock Bolts around the Code Orange ring
    r_bolt = (r_b_in + r_b_out) * 0.5
    for k in range(10):
        ang = 2.0 * math.pi * (k / 10.0)
        add_cylinder(
            bm,
            (x_bead + sign * 0.013, math.cos(ang) * r_bolt, math.sin(ang) * r_bolt),
            0.008,
            0.008,
            0.014,
            segs=6,
            mat_idx=4,
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )

    # --- 4. Sculpted Deep-Dish 6-Spoke Off-Road Wheel Center + Center Hub Cap + 6 Lug Nuts ---
    x_hub = sign * (w_half * 0.34)
    x_spoke_out = sign * (w_half * 0.68)

    # Center hub barrel & dark dust cap with silver Raptor center medallion
    add_cylinder(bm, (x_hub, 0.0, 0.0), 0.094, 0.088, 0.082, segs=12, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder(bm, (x_hub + sign * 0.048, 0.0, 0.0), 0.044, 0.038, 0.026, segs=10, mat_idx=4, rot_euler=(0.0, math.pi * 0.5, 0.0))

    for k in range(6):
        ang = 2.0 * math.pi * (k / 6.0)
        dy, dz = math.cos(ang), math.sin(ang)
        r_mid = 0.148
        spoke_c = (lerp(x_hub + sign * 0.012, x_spoke_out, 0.52), dy * r_mid, dz * r_mid)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, dy, dz)))
        m_spoke = (
            Matrix.Translation(spoke_c)
            @ q_rad.to_matrix().to_4x4()
            @ Euler((0.0, 0.0, sign * 0.22), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((0.038, 0.162, 0.056, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_spoke)
        set_faces_mat(bm, set(ret["verts"]), 1)

        # 6 Brushed Steel Lug Nuts seated visibly around the deep-dish hub!
        lug_ang = ang + math.pi / 6.0
        add_cylinder(
            bm,
            (x_hub + sign * 0.048, math.cos(lug_ang) * 0.066, math.sin(lug_ang) * 0.066),
            0.013,
            0.012,
            0.028,
            segs=6,
            mat_idx=4,
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )

    # Guarantee EXACT grounding: min local Z == -TIRE_RADIUS -> world Z == 0.000
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z + TIRE_RADIUS) > 1e-5:
        scale_r = TIRE_RADIUS / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= scale_r
            v.co.z *= scale_r

    return finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=38.0, location=center_xyz)


# =============================================================================
# 7. LIGHTWEIGHT STUDIO, 3 AREA LIGHTS & 3/4 HERO CAMERA (BLENDER 5.3.1 EEVEE)
# =============================================================================
def build_studio_and_camera(studio_col, mats):
    # Clean wide light-gray studio floor plane
    bm = bmesh.new()
    w = 60.0
    v0 = bm.verts.new((-w * 0.5, -24.0, -0.001))
    v1 = bm.verts.new(( w * 0.5, -24.0, -0.001))
    v2 = bm.verts.new(( w * 0.5,  24.0, -0.001))
    v3 = bm.verts.new((-w * 0.5,  24.0, -0.001))
    bm.faces.new((v0, v1, v2, v3)).material_index = 0
    finalize_mesh(bm, "Studio_Floor", studio_col, [mats["studio"]], smooth=True, split_angle_deg=None)

    # Crisp light-gray studio world
    world = bpy.data.worlds.new("Studio_World")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#DDE3EA", 1.0)
        bg.inputs["Strength"].default_value = 0.78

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

    add_area_light("Key_Light",  (6.2, -6.8, 5.6), (0.0, -0.2, 1.05), energy=1550.0, size_x=6.8, size_y=4.4, color_hex="#FFF9F0")
    add_area_light("Fill_Light", (-6.8, -4.4, 3.8), (0.0, 0.0, 1.00), energy=720.0,  size_x=6.8, size_y=4.2, color_hex="#EBF3FF")
    add_area_light("Rim_Light",  (-2.8,  7.4, 5.2), (0.0, 0.4, 1.15), energy=1150.0, size_x=7.2, size_y=3.2, color_hex="#FFFFFF")

    # 3/4 Front-Left Hero Camera — frames full 5.55m F-150 Raptor cleanly with crisp margins
    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 48.0
    cdata.clip_start = 0.1
    cdata.clip_end = 150.0
    cobj = bpy.data.objects.new("Hero_Camera", cdata)
    cam_pos = Vector((5.85, -6.95, 2.22))
    cam_tgt = Vector((0.0, 0.05, 1.00))
    cobj.location = cam_pos
    cobj.rotation_euler = (cam_tgt - cam_pos).to_track_quat("-Z", "Y").to_euler()
    link_object(cobj, studio_col)
    bpy.context.scene.camera = cobj

    # FAST LIGHTWEIGHT BLENDER 5.3.1 EEVEE SETTINGS (Intel HD 500 friendly!)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 6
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
    scene.view_settings.exposure = 0.05


# =============================================================================
# 8. METRICS, GLB EXPORT & RENDER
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
# MAIN ENTRYPOINT
# =============================================================================
def main():
    clear_scene()
    mats = build_materials()

    vehicle_col = get_or_create_collection("Ford_F150_Raptor")
    studio_col = get_or_create_collection("Studio")

    build_body_and_cab(vehicle_col, mats)
    build_grille_and_lights(vehicle_col, mats)
    build_bumpers_skid_and_armor(vehicle_col, mats)
    build_chase_rack_and_spare(vehicle_col, mats)
    build_chassis_and_suspension(vehicle_col, mats)

    # 4 Separate Rigged Wheels with exact rotational centers at (x, y, TIRE_RADIUS)
    build_raptor_wheel("Wheel_FL", (+TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), True,  vehicle_col, mats)
    build_raptor_wheel("Wheel_FR", (-TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), False, vehicle_col, mats)
    build_raptor_wheel("Wheel_RL", (+TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), True,  vehicle_col, mats)
    build_raptor_wheel("Wheel_RR", (-TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), False, vehicle_col, mats)

    build_studio_and_camera(studio_col, mats)

    bpy.context.view_layer.update()
    total_tris, per_obj, min_co, max_co = compute_vehicle_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 68)
    print("FORD F-150 RAPTOR — BUILD METRICS")
    print("=" * 68)
    for obj_name, tris in per_obj:
        print(f"  {obj_name:<30s}: {tris:>6d} tris")
    print("-" * 68)
    print(f"  TOTAL TRIANGLES               : {total_tris:>6d} tris  (target: 10,000 - 20,000)")
    print(f"  BBOX MIN (X, Y, Z)            : ({min_co.x:+.4f}, {min_co.y:+.4f}, {min_co.z:+.4f}) m")
    print(f"  BBOX MAX (X, Y, Z)            : ({max_co.x:+.4f}, {max_co.y:+.4f}, {max_co.z:+.4f}) m")
    print(f"  DIMENSIONS (W x L x H)        : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 68)

    for wname in ("Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"):
        wobj = bpy.data.objects.get(wname)
        if wobj:
            print(f"  RIG {wname}: origin = ({wobj.location.x:+.3f}, {wobj.location.y:+.3f}, {wobj.location.z:+.3f})")

    export_vehicle_glb(vehicle_col, GLB_OUT_PATH)
    glb_size = os.path.getsize(GLB_OUT_PATH)
    print(f"  EXPORTED GLB                  : {GLB_OUT_PATH} ({glb_size:,} bytes)")

    render_preview(RENDER_OUT_PATH, ARTIFACT_COPY_PATH)
    print(f"  RENDERED PREVIEW              : {RENDER_OUT_PATH}")
    print(f"  COPIED ARTIFACT PREVIEW       : {ARTIFACT_COPY_PATH}")
    print("=" * 68)


if __name__ == "__main__":
    main()
