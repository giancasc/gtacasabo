"""
GTA Casabo — Model 2 of 8: Buggy Baja Tubular (Off-Road Desert Sand Rail / Baja Buggy)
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
GLB_OUT_PATH = os.path.join(REPO_ROOT, "assets", "models", "buggy_baja.glb")
RENDER_OUT_PATH = os.path.join(REPO_ROOT, "assets", "buggy_baja", "renders", "preview.png")
ARTIFACT_COPY_PATH = r"C:\Users\pc\.gemini\antigravity\brain\fd7f26a4-9c30-4c4d-9d69-b29f5727faa3\buggy_baja_preview.png"

# Core Baja proportions (~3.95 m long, ~2.02 m wide, ~1.52 m tall, ~0.34 m clearance)
TIRE_RADIUS = 0.425
TIRE_WIDTH_F = 0.300
TIRE_WIDTH_R = 0.340

Y_FRONT_AXLE = -1.360
Y_REAR_AXLE = 1.340

# Outer edge = TRACK_X + TIRE_WIDTH/2 -> ~1.005 m front, ~1.010 m rear (~2.02 m total width)
TRACK_X_F = 0.855
TRACK_X_R = 0.840

GROUND_CLEARANCE = 0.340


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
    # sRGB to linear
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


def finalize_mesh(bm, name, col, mat_list, smooth=True, split_angle_deg=38.0, location=(0.0, 0.0, 0.0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    if smooth and len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        if split_angle_deg is not None and split_angle_deg > 0.0:
            # Blender 5.x clean sharp edges via EdgeSplit modifier (applied on GLB export)
            pass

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
# BMESH GEOMETRY PRIMITIVES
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


def add_tube_between(bm, p0, p1, radius, segs=8, mat_idx=0, cap_ends=True, extend=0.0):
    v0 = Vector(p0)
    v1 = Vector(p1)
    d = v1 - v0
    length = d.length
    if length < 1e-5:
        return []
    direction = d / length
    if extend > 0.0:
        v0 = v0 - direction * extend
        v1 = v1 + direction * extend
        length = (v1 - v0).length
    mid = (v0 + v1) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(direction)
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
    """Smooth continuous tubular bend along a polyline of 3D points."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    if n < 2:
        return
    rings = []
    prev_up = None
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            tangent = (t1 + t2)
            if tangent.length < 1e-5:
                tangent = t1
            else:
                tangent.normalize()

        if prev_up is None:
            ref = Vector((0.0, 0.0, 1.0)) if abs(tangent.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            side = tangent.cross(ref).normalized()
            up = side.cross(tangent).normalized()
        else:
            side = tangent.cross(prev_up)
            if side.length < 1e-5:
                ref = Vector((1.0, 0.0, 0.0))
                side = tangent.cross(ref).normalized()
            else:
                side.normalize()
            up = side.cross(tangent).normalized()
        prev_up = up

        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * (s / segs)
            offset = (side * math.cos(ang) + up * math.sin(ang)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx

    if cap_ends:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f0.material_index = mat_idx
        f1 = bm.faces.new(rings[-1])
        f1.material_index = mat_idx


def add_quad_plate(bm, p0, p1, p2, p3, thickness=0.012, mat_idx=0):
    """Creates a clean solid beveled-free thin plate from 4 corners (CCW from outside)."""
    v0, v1, v2, v3 = Vector(p0), Vector(p1), Vector(p2), Vector(p3)
    normal = ((v1 - v0).cross(v3 - v0)).normalized()
    if normal.length < 1e-6:
        return
    half = normal * (thickness * 0.5)
    f_verts = [bm.verts.new(v + half) for v in (v0, v1, v2, v3)]
    b_verts = [bm.verts.new(v - half) for v in (v0, v1, v2, v3)]

    faces = [
        bm.faces.new((f_verts[0], f_verts[1], f_verts[2], f_verts[3])),
        bm.faces.new((b_verts[3], b_verts[2], b_verts[1], b_verts[0])),
    ]
    for i in range(4):
        ni = (i + 1) % 4
        faces.append(bm.faces.new((f_verts[i], b_verts[i], b_verts[ni], f_verts[ni])))
    for f in faces:
        f.material_index = mat_idx


def add_lofted_shell(bm, sections, mat_idx=0, thickness=0.014, mirror_x=False):
    """
    Lofts a list of cross-sections (each section = list of (x, y, z) points of equal length)
    into a solid thin shell with thickness along approximate surface normal.
    """
    def build_one(sec_list):
        n_s = len(sec_list)
        n_p = len(sec_list[0])
        outer_grid = [[bm.verts.new(Vector(pt)) for pt in sec] for sec in sec_list]

        # Compute averaged normals per grid point
        inner_grid = []
        for i in range(n_s):
            row = []
            for j in range(n_p):
                p = Vector(sec_list[i][j])
                p_i0 = Vector(sec_list[max(0, i - 1)][j])
                p_i1 = Vector(sec_list[min(n_s - 1, i + 1)][j])
                p_j0 = Vector(sec_list[i][max(0, j - 1)])
                p_j1 = Vector(sec_list[i][min(n_p - 1, j + 1)])
                ti = p_i1 - p_i0
                tj = p_j1 - p_j0
                nrm = ti.cross(tj)
                if nrm.length < 1e-6:
                    nrm = Vector((0.0, 0.0, 1.0))
                else:
                    nrm.normalize()
                # Push inward toward vehicle center (0, p.y, 0.55)
                to_center = Vector((0.0, p.y, 0.55)) - p
                if nrm.dot(to_center) < 0.0:
                    nrm = -nrm
                row.append(bm.verts.new(p + nrm * thickness))
            inner_grid.append(row)

        for i in range(n_s - 1):
            for j in range(n_p - 1):
                f1 = bm.faces.new((outer_grid[i][j], outer_grid[i + 1][j], outer_grid[i + 1][j + 1], outer_grid[i][j + 1]))
                f1.material_index = mat_idx
                f2 = bm.faces.new((inner_grid[i][j + 1], inner_grid[i + 1][j + 1], inner_grid[i + 1][j], inner_grid[i][j]))
                f2.material_index = mat_idx

        # Stitch perimeter borders
        for i in range(n_s - 1):
            for j in (0, n_p - 1):
                f = bm.faces.new((outer_grid[i][j], inner_grid[i][j], inner_grid[i + 1][j], outer_grid[i + 1][j]))
                f.material_index = mat_idx
        for j in range(n_p - 1):
            for i in (0, n_s - 1):
                f = bm.faces.new((outer_grid[i][j], outer_grid[i][j + 1], inner_grid[i][j + 1], inner_grid[i][j]))
                f.material_index = mat_idx

    build_one(sections)
    if mirror_x:
        mirrored = [[(-p[0], p[1], p[2]) for p in sec] for sec in sections]
        build_one(mirrored)


def add_symmetric_tube(bm, p0, p1, radius, segs=8, mat_idx=0, extend=0.0):
    add_tube_between(bm, p0, p1, radius, segs=segs, mat_idx=mat_idx, extend=extend)
    add_tube_between(bm, (-p0[0], p0[1], p0[2]), (-p1[0], p1[1], p1[2]), radius, segs=segs, mat_idx=mat_idx, extend=extend)


def add_symmetric_chain(bm, pts, radius, segs=8, mat_idx=0):
    add_tube_chain(bm, pts, radius, segs=segs, mat_idx=mat_idx)
    add_tube_chain(bm, [(-p[0], p[1], p[2]) for p in pts], radius, segs=segs, mat_idx=mat_idx)


# =============================================================================
# MATERIALS (BLENDER 5.3 PRINCIPLED BSDF — SOLID/MATTE FINISH)
# =============================================================================
def make_principled_mat(
    name,
    base_hex,
    metallic=0.0,
    roughness=0.5,
    specular=0.4,
    coat_weight=0.0,
    coat_roughness=0.2,
    emission_hex=None,
    emission_strength=0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission_hex is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def build_materials():
    return {
        "orange": make_principled_mat("Matte_Baja_Orange", "#D9531E", metallic=0.04, roughness=0.56, specular=0.38, coat_weight=0.0),
        "charcoal": make_principled_mat("Matte_Charcoal_Trim", "#23262A", metallic=0.08, roughness=0.68, specular=0.32),
        "cage": make_principled_mat("Rollcage_Gunmetal", "#1A1D21", metallic=0.36, roughness=0.50, specular=0.42),
        "alu": make_principled_mat("Aluminum_Skid", "#B4BCC4", metallic=0.84, roughness=0.40, specular=0.50),
        "steel": make_principled_mat("Steel_Machined", "#89919A", metallic=0.90, roughness=0.30, specular=0.55),
        "exhaust": make_principled_mat("Titanium_Exhaust", "#9E9588", metallic=0.86, roughness=0.34, specular=0.52),
        "spring": make_principled_mat("Coilover_Spring_RedOrange", "#E83814", metallic=0.12, roughness=0.42, specular=0.45),
        "anodized": make_principled_mat("Shock_Anodized_Blue", "#1D4E89", metallic=0.78, roughness=0.36, specular=0.50),
        "tire": make_principled_mat("Baja_Tire_Rubber", "#151618", metallic=0.0, roughness=0.86, specular=0.22),
        "rim": make_principled_mat("Rim_Matte_Black", "#141619", metallic=0.26, roughness=0.48, specular=0.40),
        "seat": make_principled_mat("Seat_Matte_Fabric", "#1C1E22", metallic=0.0, roughness=0.88, specular=0.16),
        "led_white": make_principled_mat("LED_Lightbar_White", "#F4F8FF", roughness=0.18, emission_hex="#EFF6FF", emission_strength=6.5),
        "led_rally": make_principled_mat("LED_Rally_Warm", "#FFF4DC", roughness=0.18, emission_hex="#FFE7B8", emission_strength=6.0),
        "led_red": make_principled_mat("LED_Tail_Red", "#C81212", roughness=0.22, emission_hex="#FF1E1E", emission_strength=6.5),
        "led_amber": make_principled_mat("LED_Chase_Amber", "#E88800", roughness=0.22, emission_hex="#FF9C12", emission_strength=5.5),
        "dash_screen": make_principled_mat("Dash_Display", "#102834", roughness=0.25, emission_hex="#26C6FF", emission_strength=2.2),
        "studio": make_principled_mat("Studio_Floor", "#D6DCE3", metallic=0.0, roughness=0.78, specular=0.22),
    }


# =============================================================================
# 1. TUBULAR SPACEFRAME CHASSIS, ROLLCAGE & ALUMINUM SKID PLATE
# =============================================================================
def build_chassis_and_rollcage(col, mats):
    bm = bmesh.new()
    # 0: cage, 1: alu, 2: charcoal, 3: steel
    mat_list = [mats["cage"], mats["alu"], mats["charcoal"], mats["steel"]]

    R_MAIN = 0.025
    R_CAGE = 0.024
    R_SUB = 0.018

    # --- Lower Main Frame Rails (Z = 0.365) ---
    lower_rail = [
        (0.32, -1.78, 0.44),
        (0.32, -1.48, 0.365),
        (0.34, -0.92, 0.365),
        (0.55, -0.68, 0.365),
        (0.55,  0.54, 0.365),
        (0.42,  0.88, 0.380),
        (0.40,  1.54, 0.410),
        (0.38,  1.86, 0.500),
    ]
    add_symmetric_chain(bm, lower_rail, R_MAIN, segs=8, mat_idx=0)

    # Lower crossmembers tying left & right rails
    lower_cross = [
        (0.32, -1.78, 0.44),
        (0.32, -1.48, 0.365),
        (0.34, -0.92, 0.365),
        (0.55, -0.58, 0.365),
        (0.55,  0.04, 0.365),
        (0.55,  0.54, 0.365),
        (0.42,  0.96, 0.385),
        (0.40,  1.42, 0.405),
        (0.38,  1.86, 0.500),
    ]
    for x, y, z in lower_cross:
        add_tube_between(bm, (-x, y, z), (x, y, z), R_SUB, segs=8, mat_idx=0)

    # Central longitudinal spine tunnel tubes (under console)
    add_tube_between(bm, (0.09, -0.92, 0.37), (0.09, 0.54, 0.37), R_SUB, segs=6, mat_idx=0)
    add_tube_between(bm, (-0.09, -0.92, 0.37), (-0.09, 0.54, 0.37), R_SUB, segs=6, mat_idx=0)

    # --- Upper Beltline & Side Sill Nerf Bars ---
    belt_rail = [
        (0.30, -1.80, 0.64),
        (0.35, -1.36, 0.66),
        (0.48, -0.82, 0.78),
        (0.60, -0.55, 0.74),
        (0.60,  0.54, 0.76),
        (0.46,  0.92, 0.80),
        (0.44,  1.42, 0.78),
        (0.40,  1.86, 0.72),
    ]
    add_symmetric_chain(bm, belt_rail, R_CAGE, segs=8, mat_idx=0)

    # Side rock-slider / nerf step bars kicking out along cockpit
    nerf_bar = [
        (0.55, -0.60, 0.39),
        (0.67, -0.42, 0.40),
        (0.67,  0.46, 0.40),
        (0.55,  0.60, 0.41),
    ]
    add_symmetric_chain(bm, nerf_bar, 0.021, segs=8, mat_idx=0)
    add_symmetric_tube(bm, (0.55, -0.22, 0.37), (0.67, -0.22, 0.40), 0.017, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.55,  0.22, 0.37), (0.67,  0.22, 0.40), 0.017, segs=6, mat_idx=0)

    # Side cockpit vertical & diagonal truss struts
    add_symmetric_tube(bm, (0.55, -0.62, 0.37), (0.58, -0.55, 0.74), R_SUB, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.55,  0.54, 0.37), (0.60,  0.54, 0.76), R_CAGE, segs=8, mat_idx=0)
    add_symmetric_tube(bm, (0.55, -0.55, 0.37), (0.60,  0.00, 0.75), R_SUB, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.60,  0.00, 0.75), (0.55,  0.54, 0.37), R_SUB, segs=6, mat_idx=0)

    # --- Full Main Rollcage (A-pillars -> Roof Halo -> B-pillar -> Fastback C-pillars) ---
    # Continuous left/right upper canopy rails
    canopy_rail = [
        (0.48, -0.82, 0.78),   # Cowl / A-pillar base
        (0.48, -0.50, 1.14),   # Mid A-pillar
        (0.46, -0.18, 1.44),   # Front roof corner
        (0.47,  0.18, 1.465),  # Mid roof
        (0.48,  0.54, 1.465),  # B-pillar roof peak
        (0.45,  0.96, 1.24),   # Fastback C-pillar mid
        (0.43,  1.38, 0.98),   # Rear shock tower junction
        (0.40,  1.86, 0.72),   # Rear bumper corner
    ]
    add_symmetric_chain(bm, canopy_rail, R_CAGE, segs=8, mat_idx=0)

    # B-pillar uprights connecting beltline up to roof peak
    add_symmetric_tube(bm, (0.60, 0.54, 0.76), (0.48, 0.54, 1.465), R_CAGE, segs=8, mat_idx=0)

    # Roof crossbars & V-gusset
    add_tube_between(bm, (-0.46, -0.18, 1.44), (0.46, -0.18, 1.44), R_CAGE, segs=8, mat_idx=0)
    add_tube_between(bm, (-0.48,  0.54, 1.465), (0.48, 0.54, 1.465), R_CAGE, segs=8, mat_idx=0)
    # Center roof V-brace
    add_tube_between(bm, (0.0, -0.18, 1.445), (0.48, 0.54, 1.465), R_SUB, segs=6, mat_idx=0)
    add_tube_between(bm, (0.0, -0.18, 1.445), (-0.48, 0.54, 1.465), R_SUB, segs=6, mat_idx=0)
    # Cowl crossbar (dash support)
    add_tube_between(bm, (-0.48, -0.82, 0.78), (0.48, -0.82, 0.78), R_CAGE, segs=8, mat_idx=0)
    # Center windshield anti-intrusion V-bar
    add_tube_between(bm, (0.0, -0.82, 0.78), (0.18, -0.18, 1.44), 0.015, segs=6, mat_idx=0)
    add_tube_between(bm, (0.0, -0.82, 0.78), (-0.18, -0.18, 1.44), 0.015, segs=6, mat_idx=0)

    # B-pillar harness bar & rear X-brace behind bucket seats
    add_tube_between(bm, (-0.58, 0.54, 0.88), (0.58, 0.54, 0.88), R_CAGE, segs=8, mat_idx=0)
    add_tube_between(bm, (-0.48, 0.54, 1.45), (0.56, 0.54, 0.88), R_SUB, segs=6, mat_idx=0)
    add_tube_between(bm, ( 0.48, 0.54, 1.45), (-0.56, 0.54, 0.88), R_SUB, segs=6, mat_idx=0)
    add_tube_between(bm, (-0.56, 0.54, 0.88), (0.54, 0.54, 0.37), R_SUB, segs=6, mat_idx=0)
    add_tube_between(bm, ( 0.56, 0.54, 0.88), (-0.54, 0.54, 0.37), R_SUB, segs=6, mat_idx=0)

    # --- Front Shock Tower Hoops & Tubular Bullbar / Stinger Bumper ---
    # Front shock hoops arching over front suspension at Y = -1.36
    shock_hoop = [
        (0.32, -1.62, 0.65),
        (0.35, -1.46, 0.86),
        (0.36, -1.26, 0.88),
        (0.40, -0.96, 0.76),
    ]
    add_symmetric_chain(bm, shock_hoop, 0.021, segs=8, mat_idx=0)
    # Cross-brace between left & right front shock towers
    add_tube_between(bm, (-0.36, -1.36, 0.87), (0.36, -1.36, 0.87), 0.020, segs=8, mat_idx=0)
    # Vertical front frame posts linking lower rail -> beltline -> shock hoop
    add_symmetric_tube(bm, (0.32, -1.46, 0.37), (0.35, -1.46, 0.86), R_SUB, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.34, -1.24, 0.37), (0.36, -1.26, 0.88), R_SUB, segs=6, mat_idx=0)
    # Forward diagonal strut from A-pillar mid down to shock hoop
    add_symmetric_tube(bm, (0.48, -0.64, 0.98), (0.36, -1.26, 0.88), 0.017, segs=6, mat_idx=0)

    # Aggressive Front Baja Tubular Bullbar (extends to Y = -1.975 -> 3.95m length!)
    bullbar_lower = [
        (0.32, -1.78, 0.44),
        (0.38, -1.93, 0.55),
        (0.28, -1.97, 0.57),
        (-0.28, -1.97, 0.57),
        (-0.38, -1.93, 0.55),
        (-0.32, -1.78, 0.44),
    ]
    add_tube_chain(bm, bullbar_lower, 0.022, segs=8, mat_idx=0)

    bullbar_upper = [
        (0.30, -1.80, 0.64),
        (0.35, -1.92, 0.68),
        (0.26, -1.95, 0.72),
        (-0.26, -1.95, 0.72),
        (-0.35, -1.92, 0.68),
        (-0.30, -1.80, 0.64),
    ]
    add_tube_chain(bm, bullbar_upper, 0.020, segs=8, mat_idx=0)
    # Bullbar upright posts (rally light pod mounting points)
    add_symmetric_tube(bm, (0.26, -1.96, 0.57), (0.26, -1.95, 0.72), 0.016, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.36, -1.93, 0.55), (0.35, -1.92, 0.68), 0.016, segs=6, mat_idx=0)

    # --- Rear Engine Cage, Rear Shock Towers & Rear Bumper Guard ---
    # Rear shock tower verticals & crossbeam (Y = +1.36, Z = 0.98)
    add_symmetric_tube(bm, (0.40, 1.38, 0.41), (0.43, 1.38, 0.98), 0.022, segs=8, mat_idx=0)
    add_tube_between(bm, (-0.43, 1.38, 0.98), (0.43, 1.38, 0.98), 0.021, segs=8, mat_idx=0)
    add_tube_between(bm, (-0.45, 0.96, 1.24), (0.45, 0.96, 1.24), 0.020, segs=8, mat_idx=0)
    # Diagonal engine-bay triangulation
    add_symmetric_tube(bm, (0.42, 0.92, 0.39), (0.43, 1.38, 0.98), R_SUB, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.46, 0.92, 0.80), (0.45, 0.96, 1.24), R_SUB, segs=6, mat_idx=0)
    add_symmetric_tube(bm, (0.40, 1.42, 0.41), (0.40, 1.86, 0.72), R_SUB, segs=6, mat_idx=0)

    # Rear tubular bumper hoop (extends to Y = +1.965 -> total vehicle length = 3.94-3.95 m!)
    rear_bumper_top = [
        (0.40, 1.86, 0.72),
        (0.36, 1.95, 0.74),
        (-0.36, 1.95, 0.74),
        (-0.40, 1.86, 0.72),
    ]
    add_tube_chain(bm, rear_bumper_top, 0.022, segs=8, mat_idx=0)
    rear_bumper_bot = [
        (0.38, 1.86, 0.50),
        (0.34, 1.95, 0.52),
        (-0.34, 1.95, 0.52),
        (-0.38, 1.86, 0.50),
    ]
    add_tube_chain(bm, rear_bumper_bot, 0.022, segs=8, mat_idx=0)
    add_symmetric_tube(bm, (0.35, 1.95, 0.52), (0.36, 1.95, 0.74), 0.018, segs=6, mat_idx=0)
    # Rear high chase-light crossbar
    add_tube_between(bm, (-0.41, 1.82, 0.78), (0.41, 1.82, 0.78), 0.016, segs=6, mat_idx=0)

    # --- Belly Skid Pan (Matte Charcoal Steel) & Prominent Aluminum Front Skid Plate ---
    # Cockpit flat belly pan at Z = GROUND_CLEARANCE (0.34 m)
    add_quad_plate(
        bm,
        (-0.54, -0.68, GROUND_CLEARANCE),
        ( 0.54, -0.68, GROUND_CLEARANCE),
        ( 0.54,  0.56, GROUND_CLEARANCE),
        (-0.54,  0.56, GROUND_CLEARANCE),
        thickness=0.018,
        mat_idx=2,
    )
    # Front tapered under-nose belly plate
    add_quad_plate(
        bm,
        (-0.31, -1.48, GROUND_CLEARANCE),
        ( 0.31, -1.48, GROUND_CLEARANCE),
        ( 0.52, -0.68, GROUND_CLEARANCE),
        (-0.52, -0.68, GROUND_CLEARANCE),
        thickness=0.018,
        mat_idx=2,
    )
    # Rear engine belly pan sweeping up to rear bumper
    add_quad_plate(
        bm,
        (-0.50, 0.56, GROUND_CLEARANCE),
        ( 0.50, 0.56, GROUND_CLEARANCE),
        ( 0.38, 1.54, 0.39),
        (-0.38, 1.54, 0.39),
        thickness=0.018,
        mat_idx=2,
    )
    add_quad_plate(
        bm,
        (-0.38, 1.54, 0.39),
        ( 0.38, 1.54, 0.39),
        ( 0.34, 1.91, 0.51),
        (-0.34, 1.91, 0.51),
        thickness=0.016,
        mat_idx=1,
    )

    # Brushed Aluminum Front Skid Plate (angled desert bash guard with ribs & bolts)
    add_quad_plate(
        bm,
        (-0.30, -1.94, 0.555),
        ( 0.30, -1.94, 0.555),
        ( 0.32, -1.48, GROUND_CLEARANCE + 0.004),
        (-0.32, -1.48, GROUND_CLEARANCE + 0.004),
        thickness=0.016,
        mat_idx=1,
    )
    # Skid plate stiffening ribs (3 longitudinal brushed ribs)
    for rx in (-0.17, 0.0, 0.17):
        add_tube_between(
            bm,
            (rx, -1.92, 0.545),
            (rx, -1.50, GROUND_CLEARANCE + 0.005),
            radius=0.011,
            segs=6,
            mat_idx=1,
        )
    # Skid plate tow hooks (front lower frame)
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.22, -1.95, 0.54), (0.022, 0.055, 0.036), mat_idx=3)

    return finalize_mesh(bm, "Chassis_Rollcage", col, mat_list, smooth=True, split_angle_deg=42.0)


# =============================================================================
# 2. SCULPTED MATTE BAJA ORANGE BODY PANELS & CHARCOAL TRIM
# =============================================================================
def build_body_panels(col, mats):
    bm = bmesh.new()
    # 0: orange, 1: charcoal, 2: steel, 3: cage
    mat_list = [mats["orange"], mats["charcoal"], mats["steel"], mats["cage"]]

    # --- A. Sculpted Baja Nosecone / Hood (Matte Baja Orange) ---
    # Multi-section loft over the front upper chassis (Y = -1.84 to -0.76)
    # Leaves front shock hoops & upper A-arms proudly exposed on the sides!
    hood_sections = [
        # y = -1.84 (aggressive narrow snout behind bullbar)
        [(-0.24, -1.84, 0.60), (-0.16, -1.84, 0.67), (0.0, -1.84, 0.69), (0.16, -1.84, 0.67), (0.24, -1.84, 0.60)],
        # y = -1.56 (flares slightly around nose)
        [(-0.29, -1.56, 0.64), (-0.19, -1.56, 0.74), (0.0, -1.56, 0.77), (0.19, -1.56, 0.74), (0.29, -1.56, 0.64)],
        # y = -1.16 (narrowed waist between shock towers, raised central dome)
        [(-0.31, -1.16, 0.68), (-0.21, -1.16, 0.80), (0.0, -1.16, 0.84), (0.21, -1.16, 0.80), (0.31, -1.16, 0.68)],
        # y = -0.76 (wide cowl meeting A-pillars)
        [(-0.47, -0.76, 0.76), (-0.30, -0.76, 0.85), (0.0, -0.76, 0.88), (0.30, -0.76, 0.85), (0.47, -0.76, 0.76)],
    ]
    add_lofted_shell(bm, hood_sections, mat_idx=0, thickness=0.015, mirror_x=False)

    # Matte Charcoal recessed front nose grille & hood louvers
    add_quad_plate(
        bm,
        (-0.22, -1.845, 0.595),
        ( 0.22, -1.845, 0.595),
        ( 0.24, -1.825, 0.500),
        (-0.24, -1.825, 0.500),
        thickness=0.016,
        mat_idx=1,
    )
    # Hood center matte charcoal vent louver slats
    for k in range(4):
        ly = -1.42 + k * 0.12
        lz = lerp(0.77, 0.85, k / 3.0) + 0.012
        add_box(bm, (0.0, ly, lz), (0.22, 0.045, 0.014), mat_idx=1, rot_euler=(0.14, 0.0, 0.0))

    # Front nose side cheek panels (Matte Charcoal inner shields enclosing front bulkhead)
    for sx in (-1.0, 1.0):
        add_quad_plate(
            bm,
            (sx * 0.30, -1.80, 0.45),
            (sx * 0.31, -1.16, 0.42),
            (sx * 0.31, -1.16, 0.67),
            (sx * 0.25, -1.82, 0.60),
            thickness=0.012,
            mat_idx=1,
        )
        # Angled cowl fender flare cheek connecting nose to cockpit side
        add_quad_plate(
            bm,
            (sx * 0.31, -1.14, 0.67),
            (sx * 0.47, -0.76, 0.76),
            (sx * 0.58, -0.58, 0.72),
            (sx * 0.35, -0.94, 0.40),
            thickness=0.014,
            mat_idx=0,
        )

    # --- B. Sculpted Side Body Panels (Matte Baja Orange + Matte Charcoal Rocker & Vent) ---
    # Left & right side body skins bolted outside the cockpit & rear side rails
    side_sections = [
        # y = -0.62 (front edge behind front wheel travel)
        [(0.555, -0.62, 0.39), (0.615, -0.62, 0.56), (0.605, -0.62, 0.73)],
        # y = -0.10 (cockpit door flank)
        [(0.575, -0.10, 0.39), (0.640, -0.10, 0.57), (0.620, -0.10, 0.74)],
        # y = +0.52 (B-pillar haunch flare)
        [(0.565,  0.52, 0.39), (0.635,  0.52, 0.59), (0.615,  0.52, 0.77)],
        # y = +0.92 (tapering rear quarter fin before rear trailing arm travel)
        [(0.450,  0.92, 0.46), (0.520,  0.92, 0.65), (0.480,  0.92, 0.82)],
        # y = +1.18 (aggressive clipped desert tail fin)
        [(0.435,  1.18, 0.62), (0.475,  1.18, 0.74), (0.455,  1.18, 0.85)],
    ]
    add_lofted_shell(bm, side_sections, mat_idx=0, thickness=0.014, mirror_x=True)

    # Matte Charcoal lower rocker trim strip & recessed side accent plates
    for sx in (-1.0, 1.0):
        # Lower charcoal rocker sill panel
        add_box(bm, (sx * 0.595, -0.05, 0.425), (0.024, 1.12, 0.095), mat_idx=1, rot_euler=(0.0, sx * -0.10, 0.0))
        # Contrasting charcoal racing number/accent stripe plate on flank
        add_box(bm, (sx * 0.638, 0.04, 0.585), (0.012, 0.58, 0.145), mat_idx=1, rot_euler=(0.0, sx * 0.06, 0.0))
        # Side intake scoop housing behind B-pillar feeding rear radiator/engine
        add_box(bm, (sx * 0.565, 0.74, 0.74), (0.085, 0.28, 0.16), mat_idx=1, rot_euler=(0.08, sx * -0.18, sx * -0.22))
        # Scoop outer orange lip
        add_box(bm, (sx * 0.605, 0.72, 0.745), (0.018, 0.26, 0.175), mat_idx=0, rot_euler=(0.08, sx * -0.18, sx * -0.22))

        # Stubby aggressive front wheel-well inner mud-guards (keeps open-wheel Baja look clean)
        add_quad_plate(
            bm,
            (sx * 0.34, -0.96, 0.38),
            (sx * 0.55, -0.66, 0.38),
            (sx * 0.58, -0.64, 0.74),
            (sx * 0.45, -0.82, 0.76),
            thickness=0.012,
            mat_idx=1,
        )

    # --- C. Baja Contoured Aluminum Roof Panel & Air Scoop (Matte Baja Orange + Charcoal) ---
    roof_sections = [
        [(-0.46, -0.20, 1.462), (-0.22, -0.20, 1.482), (0.0, -0.20, 1.488), (0.22, -0.20, 1.482), (0.46, -0.20, 1.462)],
        [(-0.47,  0.18, 1.486), (-0.23,  0.18, 1.504), (0.0,  0.18, 1.510), (0.23,  0.18, 1.504), (0.47,  0.18, 1.486)],
        [(-0.48,  0.56, 1.484), (-0.23,  0.56, 1.498), (0.0,  0.56, 1.504), (0.23,  0.56, 1.498), (0.48,  0.56, 1.484)],
    ]
    add_lofted_shell(bm, roof_sections, mat_idx=0, thickness=0.012, mirror_x=False)

    # Low-profile Matte Charcoal roof air-intake scoop (keeps total roof height <= 1.525 m)
    add_box(bm, (0.0, 0.28, 1.508), (0.24, 0.34, 0.032), mat_idx=1, rot_euler=(-0.06, 0.0, 0.0))

    # Rear firewall / bulkhead sheet behind seats separating cockpit from engine & radiator
    add_quad_plate(
        bm,
        (-0.54, 0.56, 0.37),
        ( 0.54, 0.56, 0.37),
        ( 0.56, 0.56, 0.87),
        (-0.56, 0.56, 0.87),
        thickness=0.014,
        mat_idx=1,
    )

    # Subtle steel Dzus fasteners / rivets along nosecone & side panels
    for sx in (-1.0, 1.0):
        for py in (-1.65, -1.30, -0.95):
            add_cylinder(bm, (sx * 0.27, py, lerp(0.65, 0.78, (py + 1.65) / 0.70)), 0.008, 0.008, 0.008, segs=6, mat_idx=2)

    return finalize_mesh(bm, "Body_Panels_And_Trim", col, mat_list, smooth=True, split_angle_deg=35.0)


# =============================================================================
# 3. LONG-TRAVEL FRONT DOUBLE-WISHBONE & REAR TRAILING-ARM SUSPENSION
# =============================================================================
def add_coilover_shock(bm, p_bot, p_top, mat_body, mat_shaft, mat_spring, mat_collar, spring_coils=7, radius_spring=0.044):
    """Builds a detailed Baja long-travel coilover shock + piggyback bypass reservoir."""
    v0 = Vector(p_bot)
    v1 = Vector(p_top)
    axis = v1 - v0
    length = axis.length
    if length < 1e-4:
        return
    u = axis / length
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(u)

    # Lower chrome shock shaft
    p_mid = v0 + u * (length * 0.45)
    add_tube_between(bm, v0, p_mid, radius=0.012, segs=8, mat_idx=mat_shaft)
    # Upper threaded aluminum shock body
    add_tube_between(bm, v0 + u * (length * 0.38), v1, radius=0.024, segs=10, mat_idx=mat_body)

    # Top & bottom anodized collars + eyelets
    for frac in (0.14, 0.86):
        c_pos = v0 + u * (length * frac)
        m = Matrix.Translation(c_pos) @ q.to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=radius_spring + 0.004, radius2=radius_spring + 0.004, depth=0.018, matrix=m)
        set_faces_mat(bm, set(ret["verts"]), mat_collar)

    # Bright orange/red coilover spring rings (crisp visual read at game & hero distance)
    for i in range(spring_coils):
        t = lerp(0.18, 0.82, i / max(1, spring_coils - 1))
        c_pos = v0 + u * (length * t)
        # Tilt each coil slightly like a helix
        m = Matrix.Translation(c_pos) @ q.to_matrix().to_4x4() @ Euler((0.12, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=12,
            radius1=radius_spring,
            radius2=radius_spring,
            depth=0.015,
            matrix=m,
        )
        set_faces_mat(bm, set(ret["verts"]), mat_spring)

    # Secondary piggyback bypass reservoir canister strapped beside upper body
    ref = Vector((0.0, 1.0, 0.0)) if abs(u.y) < 0.8 else Vector((1.0, 0.0, 0.0))
    perp = u.cross(ref).normalized()
    res_bot = v0 + u * (length * 0.48) + perp * 0.056
    res_top = v0 + u * (length * 0.88) + perp * 0.056
    add_tube_between(bm, res_bot, res_top, radius=0.018, segs=8, mat_idx=mat_body)
    add_tube_between(bm, v0 + u * (length * 0.84), res_top - u * 0.02, radius=0.010, segs=6, mat_idx=mat_collar)


def build_suspension_and_brakes(col, mats):
    bm = bmesh.new()
    # 0: cage, 1: steel, 2: alu, 3: spring, 4: anodized, 5: orange
    mat_list = [mats["cage"], mats["steel"], mats["alu"], mats["spring"], mats["anodized"], mats["orange"]]

    # --- A. FRONT LONG-TRAVEL DOUBLE-WISHBONE SUSPENSION ---
    yf = Y_FRONT_AXLE
    for sx in (-1.0, 1.0):
        x_up = sx * (TRACK_X_F - 0.145)   # Wheel upright centerline ~ ±0.71 m
        x_hub = sx * (TRACK_X_F - 0.110)

        # Lower tubular A-arm (wide V from lower chassis frame to lower ball joint)
        lbj = (x_up, yf, TIRE_RADIUS - 0.095)
        add_tube_between(bm, (sx * 0.31, yf - 0.22, 0.37), lbj, radius=0.020, segs=8, mat_idx=0)
        add_tube_between(bm, (sx * 0.33, yf + 0.22, 0.37), lbj, radius=0.020, segs=8, mat_idx=0)
        # Cross gusset plate on lower A-arm (shock mount tab)
        add_tube_between(bm, (sx * 0.54, yf - 0.08, 0.36), (sx * 0.54, yf + 0.08, 0.36), radius=0.016, segs=6, mat_idx=0)

        # Upper tubular A-arm (from mid-chassis mounts to upper ball joint)
        ubj = (x_up - sx * 0.02, yf, TIRE_RADIUS + 0.115)
        add_tube_between(bm, (sx * 0.33, yf - 0.16, 0.56), ubj, radius=0.017, segs=8, mat_idx=0)
        add_tube_between(bm, (sx * 0.34, yf + 0.16, 0.56), ubj, radius=0.017, segs=8, mat_idx=0)

        # Steering tie-rod
        add_tube_between(bm, (sx * 0.28, yf + 0.12, 0.45), (x_up, yf + 0.09, TIRE_RADIUS - 0.01), radius=0.012, segs=6, mat_idx=1)

        # Machined aluminum steering knuckle / upright
        add_box(bm, (x_up, yf, TIRE_RADIUS), (0.068, 0.115, 0.235), mat_idx=2)

        # Brake rotor & matte-orange brake caliper
        add_cylinder(bm, (x_hub, yf, TIRE_RADIUS), 0.165, 0.165, 0.024, segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
        add_box(bm, (x_hub, yf + 0.105, TIRE_RADIUS + 0.045), (0.055, 0.075, 0.120), mat_idx=5, rot_euler=(0.35, 0.0, 0.0))

        # Long-travel Front Coilover Shock + Bypass Reservoir
        add_coilover_shock(
            bm,
            p_bot=(sx * 0.55, yf, 0.38),
            p_top=(sx * 0.36, yf, 0.87),
            mat_body=2,
            mat_shaft=1,
            mat_spring=3,
            mat_collar=4,
            spring_coils=7,
            radius_spring=0.044,
        )

    # Front steering rack housing across chassis
    add_tube_between(bm, (-0.30, yf + 0.12, 0.45), (0.30, yf + 0.12, 0.45), radius=0.026, segs=8, mat_idx=2)

    # --- B. REAR LONG-TRAVEL TRAILING-ARM SUSPENSION ---
    yr = Y_REAR_AXLE
    for sx in (-1.0, 1.0):
        x_hub_r = sx * (TRACK_X_R - 0.125)   # ~ ±0.715 m
        x_arm_mid = sx * 0.62

        # Beefy Baja Boxed-Beam Trailing Arm sweeping from mid-chassis pivot to rear hub!
        pivot_in = (sx * 0.46, 0.62, 0.40)
        pivot_out = (sx * 0.56, 0.64, 0.40)
        hub_pos = (x_hub_r - sx * 0.04, yr, TIRE_RADIUS)

        # Main trailing arm boxed beams (twin upper/lower tubes + boxed core for rugged Baja look)
        add_tube_between(bm, pivot_in, (hub_pos[0], hub_pos[1], hub_pos[2] + 0.055), radius=0.024, segs=8, mat_idx=0)
        add_tube_between(bm, pivot_out, (hub_pos[0], hub_pos[1], hub_pos[2] - 0.055), radius=0.024, segs=8, mat_idx=0)
        add_tube_between(bm, pivot_out, (hub_pos[0], hub_pos[1], hub_pos[2] + 0.055), radius=0.020, segs=6, mat_idx=0)
        add_tube_between(bm, pivot_in, (hub_pos[0], hub_pos[1], hub_pos[2] - 0.055), radius=0.020, segs=6, mat_idx=0)

        # Trailing arm outer boxed flange & rear hub carrier
        add_box(bm, (hub_pos[0], yr, TIRE_RADIUS), (0.085, 0.160, 0.210), mat_idx=2)

        # Lateral camber / toe radius link arms tying rear hub to rear chassis subframe
        add_tube_between(bm, (sx * 0.36, yr + 0.14, 0.42), (hub_pos[0], yr + 0.06, TIRE_RADIUS - 0.05), radius=0.017, segs=6, mat_idx=0)
        add_tube_between(bm, (sx * 0.36, yr + 0.08, 0.62), (hub_pos[0], yr + 0.04, TIRE_RADIUS + 0.08), radius=0.017, segs=6, mat_idx=0)

        # Heavy-duty CV half-shaft drive axle (from transaxle to wheel hub)
        add_tube_between(bm, (sx * 0.18, yr - 0.02, 0.48), (x_hub_r, yr, TIRE_RADIUS), radius=0.024, segs=8, mat_idx=1)
        # Ribbed rubber CV boots at inner & outer ends
        add_cylinder(bm, (sx * 0.24, yr - 0.02, 0.47), 0.040, 0.028, 0.075, segs=10, mat_idx=0, rot_euler=(0.0, sx * math.pi * 0.5, 0.0))
        add_cylinder(bm, (sx * 0.61, yr, 0.435), 0.040, 0.028, 0.075, segs=10, mat_idx=0, rot_euler=(0.0, -sx * math.pi * 0.5, 0.0))

        # Rear brake disc & caliper
        add_cylinder(bm, (x_hub_r + sx * 0.015, yr, TIRE_RADIUS), 0.172, 0.172, 0.024, segs=18, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
        add_box(bm, (x_hub_r + sx * 0.015, yr - 0.11, TIRE_RADIUS + 0.05), (0.055, 0.075, 0.120), mat_idx=5, rot_euler=(-0.35, 0.0, 0.0))

        # Massive Rear Long-Travel Coilover Shock + Bypass Reservoir
        add_coilover_shock(
            bm,
            p_bot=(x_arm_mid, yr - 0.14, 0.46),
            p_top=(sx * 0.43, yr + 0.04, 0.98),
            mat_body=2,
            mat_shaft=1,
            mat_spring=3,
            mat_collar=4,
            spring_coils=8,
            radius_spring=0.048,
        )

    return finalize_mesh(bm, "Suspension_And_Brakes", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 4. EXPOSED REAR ENGINE, TWIN EXHAUSTS, RADIATOR + TWIN FANS & SPARE TIRE
# =============================================================================
def build_rear_engine_radiator_and_spare(col, mats):
    bm = bmesh.new()
    # 0: alu, 1: charcoal, 2: steel, 3: exhaust, 4: orange, 5: tire, 6: rim, 7: cage
    mat_list = [
        mats["alu"],
        mats["charcoal"],
        mats["steel"],
        mats["exhaust"],
        mats["orange"],
        mats["tire"],
        mats["rim"],
        mats["cage"],
    ]

    # --- A. Exposed Mid-Rear V8 Engine & Transaxle ---
    # Engine block & sump
    add_box(bm, (0.0, 1.05, 0.56), (0.36, 0.52, 0.28), mat_idx=0)
    # Angled V8 cylinder banks & Matte Baja Orange valve covers!
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.20, 1.05, 0.67), (0.14, 0.48, 0.14), mat_idx=1, rot_euler=(0.0, sx * 0.52, 0.0))
        add_box(bm, (sx * 0.24, 1.05, 0.72), (0.11, 0.46, 0.055), mat_idx=4, rot_euler=(0.0, sx * 0.52, 0.0))
    # Top intake plenum & twin pod air filters
    add_box(bm, (0.0, 1.04, 0.75), (0.20, 0.44, 0.11), mat_idx=1)
    for sx in (-1.0, 1.0):
        add_cylinder(bm, (sx * 0.11, 0.82, 0.80), 0.055, 0.045, 0.13, segs=12, mat_idx=4, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # Rear transaxle casing (between rear CV shafts)
    add_box(bm, (0.0, 1.44, 0.50), (0.32, 0.34, 0.24), mat_idx=0)
    add_cylinder(bm, (0.0, 1.56, 0.52), 0.11, 0.09, 0.18, segs=12, mat_idx=2, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # --- B. Twin Sweeping Exhaust Headers & Dual Muffler Tips ---
    for sx in (-1.0, 1.0):
        header_pts = [
            (sx * 0.26, 0.96, 0.62),
            (sx * 0.32, 1.24, 0.62),
            (sx * 0.28, 1.54, 0.66),
            (sx * 0.24, 1.82, 0.63),
            (sx * 0.23, 1.94, 0.65),
        ]
        add_tube_chain(bm, header_pts, radius=0.028, segs=8, mat_idx=3)
        # Cylindrical race muffler canister
        add_cylinder(bm, (sx * 0.26, 1.68, 0.645), 0.054, 0.054, 0.26, segs=12, mat_idx=2, rot_euler=(math.pi * 0.5 - 0.06, 0.0, sx * -0.14))
        # Dark exhaust tip inner bore
        add_cylinder(bm, (sx * 0.23, 1.945, 0.652), 0.024, 0.024, 0.02, segs=10, mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # --- C. Angled Rear Cooling Radiator & Twin Electric Fans ---
    # Positioned prominently in the upper rear fastback behind the B-pillar (Y = 0.78..1.04, Z = 0.98..1.28)
    rad_center = Vector((0.0, 0.88, 1.12))
    rad_tilt = -0.62  # tilted back to follow the fastback C-pillar roofline!
    m_rad = Matrix.Translation(rad_center) @ Euler((rad_tilt, 0.0, 0.0), "XYZ").to_matrix().to_4x4()

    def rad_box(local_c, size, mat_idx):
        m = m_rad @ Matrix.Translation(Vector(local_c)) @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        set_faces_mat(bm, set(ret["verts"]), mat_idx)

    # Aluminum radiator frame & dark cooling fin core
    rad_box((0.0, 0.0, 0.0), (0.76, 0.075, 0.36), 0)
    rad_box((0.0, 0.012, 0.0), (0.68, 0.078, 0.30), 1)
    # Coolant hoses running down into engine
    for sx in (-1.0, 1.0):
        p_hose_top = m_rad @ Vector((sx * 0.34, -0.02, -0.14))
        add_tube_between(bm, p_hose_top, (sx * 0.22, 0.90, 0.72), radius=0.022, segs=8, mat_idx=1)

    # Twin Circular Electric Cooling Fans mounted on top face of radiator!
    for sx in (-1.0, 1.0):
        fan_local = Vector((sx * 0.175, 0.055, 0.0))
        m_fan = m_rad @ Matrix.Translation(fan_local) @ Euler((math.pi * 0.5, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
        # Outer fan shroud ring (hollow-feel double cylinder)
        ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.145, radius2=0.145, depth=0.032, matrix=m_fan)
        set_faces_mat(bm, set(ret["verts"]), 1)
        # Center electric motor hub
        ret_h = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.042, radius2=0.042, depth=0.046, matrix=m_fan)
        set_faces_mat(bm, set(ret_h["verts"]), 2)
        # 6 angled fan blades per fan
        for b_i in range(6):
            ang = 2.0 * math.pi * (b_i / 6.0)
            m_blade = (
                m_rad
                @ Matrix.Translation(fan_local + Vector((math.cos(ang) * 0.082, 0.008, math.sin(ang) * 0.082)))
                @ Euler((0.0, ang, 0.0), "XYZ").to_matrix().to_4x4()
                @ Euler((0.42, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((0.088, 0.010, 0.032, 1.0))
            )
            ret_b = bmesh.ops.create_cube(bm, size=1.0, matrix=m_blade)
            set_faces_mat(bm, set(ret_b["verts"]), 7)

    # --- D. Angled Rear Spare Tire Mounted in the Back Cage ---
    # Sits cleanly in the rear fastback cradle between Y = 1.15 and 1.94, Z = 0.78..1.34
    spare_center = Vector((0.0, 1.52, 1.03))
    spare_tilt = -0.58  # ~33 deg rakish Baja angle!
    m_spare = Matrix.Translation(spare_center) @ Euler((spare_tilt, 0.0, 0.0), "XYZ").to_matrix().to_4x4()

    # Tubular spare tire cradle & Y-strap hold-down anchored to rear cage
    add_tube_between(bm, (-0.43, 1.38, 0.98), (0.0, 1.52, 1.03), radius=0.016, segs=6, mat_idx=7)
    add_tube_between(bm, ( 0.43, 1.38, 0.98), (0.0, 1.52, 1.03), radius=0.016, segs=6, mat_idx=7)
    add_tube_between(bm, ( 0.0, 1.82, 0.78), (0.0, 1.52, 1.03), radius=0.016, segs=6, mat_idx=7)

    # Build slightly compact Baja spare wheel directly in local spare coordinates (axis = Z in m_spare)
    r_sp = 0.375
    w_sp = 0.255
    wh = w_sp * 0.5
    n_rad = 20
    sp_prof = [
        (-wh * 0.85, 0.185),
        (-wh * 1.00, 0.265),
        (-wh * 0.88, r_sp - 0.022),
        (-wh * 0.68, r_sp - 0.010),
        ( wh * 0.68, r_sp - 0.010),
        ( wh * 0.88, r_sp - 0.022),
        ( wh * 1.00, 0.265),
        ( wh * 0.85, 0.185),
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
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = 5

    # Spare tire knobby tread lugs (16 staggered pairs)
    n_lugs = 16
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        for s_side, a_off in ((-1.0, 0.0), (1.0, math.pi / n_lugs)):
            a2 = ang + a_off
            lm = (
                m_spare
                @ Matrix.Translation(Vector((math.cos(a2) * (r_sp - 0.004), math.sin(a2) * (r_sp - 0.004), s_side * wh * 0.48)))
                @ Euler((0.0, 0.0, a2), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((0.020, 0.054, wh * 0.78, 1.0))
            )
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=lm)
            set_faces_mat(bm, set(ret["verts"]), 5)

    # Spare wheel rim barrel + orange beadlock ring + 6 spokes + wing-nut hold-down T-bar
    ret_rim = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=18, radius1=0.205, radius2=0.205, depth=w_sp * 0.72, matrix=m_spare)
    set_faces_mat(bm, set(ret_rim["verts"]), 6)
    # Orange beadlock ring on outward (top) face of spare wheel
    m_ring = m_spare @ Matrix.Translation(Vector((0.0, 0.0, wh * 0.74)))
    ring_segs = 18
    r_in, r_out, r_th = 0.175, 0.212, 0.018
    b_rings = []
    for z_off in (-r_th * 0.5, r_th * 0.5):
        b_rings.append([bm.verts.new(m_ring @ Vector((math.cos(2 * math.pi * i / ring_segs) * r_in, math.sin(2 * math.pi * i / ring_segs) * r_in, z_off))) for i in range(ring_segs)])
        b_rings.append([bm.verts.new(m_ring @ Vector((math.cos(2 * math.pi * i / ring_segs) * r_out, math.sin(2 * math.pi * i / ring_segs) * r_out, z_off))) for i in range(ring_segs)])
    # Top, outer, inner faces of beadlock ring
    for i in range(ring_segs):
        ni = (i + 1) % ring_segs
        bm.faces.new((b_rings[2][i], b_rings[3][i], b_rings[3][ni], b_rings[2][ni])).material_index = 4
        bm.faces.new((b_rings[1][i], b_rings[1][ni], b_rings[3][ni], b_rings[3][i])).material_index = 4
        bm.faces.new((b_rings[0][i], b_rings[2][i], b_rings[2][ni], b_rings[0][ni])).material_index = 4

    # Center T-handle spare wheel spinner lock
    p_hub_top = m_spare @ Vector((0.0, 0.0, wh * 0.86))
    add_tube_between(bm, m_spare @ Vector((0.0, 0.0, 0.0)), p_hub_top, radius=0.018, segs=6, mat_idx=2)
    add_tube_between(bm, m_spare @ Vector((-0.09, 0.0, wh * 0.86)), m_spare @ Vector((0.09, 0.0, wh * 0.86)), radius=0.014, segs=6, mat_idx=4)

    return finalize_mesh(bm, "Rear_Engine_Radiator_Spare", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 5. OPEN TWO-SEAT COCKPIT (BUCKET SEATS, STEERING WHEEL +X, DASH, SIDE NETS)
# =============================================================================
def add_bucket_seat(bm, x_center, mat_seat, mat_harness, mat_frame):
    """Sculpted off-road racing bucket seat with high bolsters, headrest & orange 4-point harness."""
    # Seat mounting rail frame tied to belly floor (Z = 0.365)
    add_box(bm, (x_center, 0.12, 0.40), (0.34, 0.42, 0.045), mat_idx=mat_frame)
    # Seat bottom cushion
    add_box(bm, (x_center, 0.04, 0.46), (0.38, 0.46, 0.085), mat_idx=mat_seat, rot_euler=(0.14, 0.0, 0.0))
    # High side thigh bolsters
    for sx in (-1.0, 1.0):
        add_box(bm, (x_center + sx * 0.195, 0.04, 0.53), (0.065, 0.44, 0.15), mat_idx=mat_seat, rot_euler=(0.14, sx * -0.18, 0.0))
    # Contoured reclined backrest
    add_box(bm, (x_center, 0.33, 0.78), (0.37, 0.095, 0.54), mat_idx=mat_seat, rot_euler=(-0.26, 0.0, 0.0))
    # Side torso & shoulder wings
    for sx in (-1.0, 1.0):
        add_box(bm, (x_center + sx * 0.20, 0.31, 0.77), (0.065, 0.16, 0.46), mat_idx=mat_seat, rot_euler=(-0.26, sx * -0.22, sx * 0.25))
    # High racing headrest
    add_box(bm, (x_center, 0.41, 1.09), (0.24, 0.095, 0.20), mat_idx=mat_seat, rot_euler=(-0.18, 0.0, 0.0))
    # Orange 4-point racing harness straps draped over backrest to rear harness bar (Y = 0.54, Z = 0.88)
    for sx in (-1.0, 1.0):
        add_box(bm, (x_center + sx * 0.095, 0.275, 0.77), (0.046, 0.018, 0.42), mat_idx=mat_harness, rot_euler=(-0.26, 0.0, 0.0))
        add_tube_between(bm, (x_center + sx * 0.095, 0.36, 0.96), (x_center + sx * 0.095, 0.54, 0.88), radius=0.012, segs=6, mat_idx=mat_harness)


def build_cockpit_interior(col, mats):
    bm = bmesh.new()
    # 0: seat, 1: charcoal, 2: orange, 3: cage, 4: steel, 5: dash_screen
    mat_list = [mats["seat"], mats["charcoal"], mats["orange"], mats["cage"], mats["steel"], mats["dash_screen"]]

    # Two Racing Bucket Seats (Driver on Left +X, Co-driver on Right -X)
    add_bucket_seat(bm, +0.255, mat_seat=0, mat_harness=2, mat_frame=3)
    add_bucket_seat(bm, -0.255, mat_seat=0, mat_harness=2, mat_frame=3)

    # Dashboard Pod (Y = -0.76 to -0.46, Z = 0.72..0.90)
    add_box(bm, (0.0, -0.60, 0.80), (0.94, 0.28, 0.17), mat_idx=1, rot_euler=(0.18, 0.0, 0.0))
    # Driver instrument binnacle hood (+X side) + glowing digital rally display
    add_box(bm, (+0.255, -0.56, 0.89), (0.30, 0.18, 0.09), mat_idx=1, rot_euler=(0.12, 0.0, 0.0))
    add_box(bm, (+0.255, -0.468, 0.875), (0.22, 0.016, 0.075), mat_idx=5, rot_euler=(-0.20, 0.0, 0.0))
    # Center rally GPS / switch panel screen
    add_box(bm, (0.0, -0.455, 0.80), (0.14, 0.020, 0.10), mat_idx=5, rot_euler=(-0.22, 0.0, 0.0))
    # Co-driver matte-steel grab handle on right (-X) dash
    add_tube_between(bm, (-0.38, -0.46, 0.84), (-0.14, -0.46, 0.84), radius=0.012, segs=6, mat_idx=4)
    add_tube_between(bm, (-0.38, -0.52, 0.84), (-0.38, -0.46, 0.84), radius=0.011, segs=6, mat_idx=4)
    add_tube_between(bm, (-0.14, -0.52, 0.84), (-0.14, -0.46, 0.84), radius=0.011, segs=6, mat_idx=4)

    # Center console tunnel, sequential rally shifter & hydraulic handbrake
    add_box(bm, (0.0, -0.10, 0.47), (0.17, 0.96, 0.20), mat_idx=1)
    add_tube_between(bm, (0.02, -0.22, 0.56), (0.02, -0.16, 0.78), radius=0.009, segs=6, mat_idx=4)
    add_cylinder(bm, (0.02, -0.155, 0.80), 0.020, 0.018, 0.055, segs=8, mat_idx=2, rot_euler=(-0.20, 0.0, 0.0))
    add_tube_between(bm, (-0.04, -0.04, 0.56), (-0.04, 0.04, 0.74), radius=0.009, segs=6, mat_idx=4)

    # Steering Column & 3-Spoke Suede Racing Wheel (LEFT SIDE +X!)
    sw_center = Vector((+0.255, -0.32, 0.865))
    add_tube_between(bm, (+0.255, -0.62, 0.79), sw_center, radius=0.020, segs=8, mat_idx=3)

    sw_tilt = 0.28  # angled toward driver
    m_sw = Matrix.Translation(sw_center) @ Euler((math.pi * 0.5 + sw_tilt, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    # Steering wheel rim (torus-like segmented tube ring, radius = 0.155 m)
    r_sw = 0.155
    n_sw = 18
    sw_pts = []
    for i in range(n_sw + 1):
        ang = 2.0 * math.pi * (i / n_sw)
        # Subtle sporty flat-bottom D-shape
        yy = math.sin(ang) * r_sw
        if yy < -r_sw * 0.78:
            yy = -r_sw * 0.78
        xx = math.cos(ang) * r_sw
        sw_pts.append(m_sw @ Vector((xx, yy, 0.0)))
    add_tube_chain(bm, sw_pts, radius=0.017, segs=7, mat_idx=0, cap_ends=False)
    # Orange top-center alignment stripe on steering wheel
    add_box(bm, m_sw @ Vector((0.0, r_sw, 0.0)), (0.024, 0.038, 0.038), mat_idx=2, rot_euler=(sw_tilt, 0.0, 0.0))
    # Center hub & 3 spokes
    ret_h = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.042, radius2=0.038, depth=0.035, matrix=m_sw)
    set_faces_mat(bm, set(ret_h["verts"]), 1)
    for ang_deg in (180.0, 0.0, -90.0):
        a = math.radians(ang_deg)
        p_end = m_sw @ Vector((math.cos(a) * (r_sw - 0.01), math.sin(a) * (r_sw * 0.78 if ang_deg == -90 else r_sw - 0.01), 0.0))
        add_tube_between(bm, sw_center, p_end, radius=0.011, segs=6, mat_idx=4)

    # Pedal box (driver side +X)
    for px in (0.16, 0.25, 0.34):
        add_box(bm, (px, -0.74, 0.50), (0.048, 0.016, 0.11), mat_idx=4, rot_euler=(-0.35, 0.0, 0.0))

    # --- Side Window Safety Net Frames (Signature Baja Off-Road Feature) ---
    for sx in (-1.0, 1.0):
        # Outer frame rods attached inside A-pillar, roof rail & B-pillar
        net_top_f = (sx * 0.47, -0.14, 1.38)
        net_top_r = (sx * 0.49,  0.48, 1.40)
        net_bot_f = (sx * 0.56, -0.44, 0.80)
        net_bot_r = (sx * 0.58,  0.48, 0.82)
        add_tube_between(bm, net_top_f, net_top_r, radius=0.008, segs=5, mat_idx=3)
        add_tube_between(bm, net_bot_f, net_bot_r, radius=0.008, segs=5, mat_idx=3)
        # 4 horizontal nylon webbing straps
        for h_i in range(4):
            t = (h_i + 0.5) / 4.0
            pf = Vector(net_bot_f).lerp(Vector(net_top_f), t)
            pr = Vector(net_bot_r).lerp(Vector(net_top_r), t)
            add_tube_between(bm, pf, pr, radius=0.007, segs=4, mat_idx=1)
        # 4 vertical nylon webbing straps
        for v_i in range(4):
            t = (v_i + 0.5) / 4.0
            pb = Vector(net_bot_f).lerp(Vector(net_bot_r), t)
            pt = Vector(net_top_f).lerp(Vector(net_top_r), t)
            add_tube_between(bm, pb, pt, radius=0.007, segs=4, mat_idx=1)

    return finalize_mesh(bm, "Cockpit_Interior", col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 6. ROOF LED LIGHTBAR, TWIN RALLY BUMPER PODS & REAR RED LED TAIL STRIP
# =============================================================================
def build_lights_and_rally_pods(col, mats):
    bm = bmesh.new()
    # 0: charcoal, 1: steel, 2: led_white, 3: led_rally, 4: led_red, 5: led_amber
    mat_list = [mats["charcoal"], mats["steel"], mats["led_white"], mats["led_rally"], mats["led_red"], mats["led_amber"]]

    # --- A. Roof-Mounted LED Lightbar (cleanly bracketed to front roof header, top <= 1.525 m) ---
    lb_y = -0.23
    lb_z = 1.486
    # Finned aluminum extrusion housing
    add_box(bm, (0.0, lb_y, lb_z), (0.84, 0.072, 0.064), mat_idx=0)
    # Bright emissive front LED lens bar
    add_box(bm, (0.0, lb_y - 0.036, lb_z), (0.80, 0.012, 0.044), mat_idx=2)
    # Mounting brackets clamping onto roof header tube
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.435, lb_y + 0.02, lb_z - 0.025), (0.024, 0.065, 0.065), mat_idx=1)

    # --- B. Twin Round Rally Bumper Pods (mounted on front tubular bullbar) ---
    for sx in (-1.0, 1.0):
        pod_c = Vector((sx * 0.195, -1.915, 0.785))
        # Steel mounting pedestal stalk into upper bullbar
        add_box(bm, (sx * 0.195, -1.925, 0.725), (0.032, 0.036, 0.075), mat_idx=1)
        # Round bucket housing
        add_cylinder(bm, pod_c + Vector((0.0, 0.02, 0.0)), 0.088, 0.072, 0.095, segs=16, mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        # Outer protective chrome/steel bezel ring
        add_cylinder(bm, pod_c - Vector((0.0, 0.030, 0.0)), 0.090, 0.090, 0.018, segs=16, mat_idx=1, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        # Bright warm-white emissive rally lens
        add_cylinder(bm, pod_c - Vector((0.0, 0.036, 0.0)), 0.078, 0.078, 0.010, segs=16, mat_idx=3, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # --- C. Angular Front Nosecone DRL / Headlight Pods ---
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.20, -1.835, 0.635), (0.11, 0.035, 0.038), mat_idx=0, rot_euler=(0.0, sx * -0.15, sx * 0.18))
        add_box(bm, (sx * 0.20, -1.852, 0.635), (0.095, 0.012, 0.026), mat_idx=2, rot_euler=(0.0, sx * -0.15, sx * 0.18))

    # --- D. Rear Red LED Tail & Center Amber Desert Chase Light Strip ---
    tail_y = 1.845
    tail_z = 0.785
    # Housing bar mounted on rear cage chase crossbar
    add_box(bm, (0.0, tail_y, tail_z), (0.76, 0.042, 0.048), mat_idx=0)
    # Outer left & right bright Red LED tail strips
    for sx in (-1.0, 1.0):
        add_box(bm, (sx * 0.24, tail_y + 0.022, tail_z), (0.24, 0.012, 0.032), mat_idx=4)
    # Center Amber Baja dust/chase LED segment
    add_box(bm, (0.0, tail_y + 0.022, tail_z), (0.20, 0.012, 0.032), mat_idx=5)

    return finalize_mesh(bm, "Lights_And_Rally_Pods", col, mat_list, smooth=True, split_angle_deg=35.0)


# =============================================================================
# 7. FOUR SEPARATE RIGGED OFF-ROAD BAJA WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
# =============================================================================
def build_baja_wheel(name, center_xyz, tire_width, is_left, col, mats):
    """
    Separate rigged mesh object with origin at EXACT rotational center (x, y, TIRE_RADIUS).
    Chunky deep-tread knobby Baja tire + rugged beadlock matte-black/orange-ring wheel + 6 lug nuts.
    Lowest tread vertex strictly touches world Z = 0.000.
    """
    bm = bmesh.new()
    # 0: tire, 1: rim, 2: orange (beadlock ring), 3: steel (bolts & lug nuts), 4: charcoal
    mat_list = [mats["tire"], mats["rim"], mats["orange"], mats["steel"], mats["charcoal"]]

    sign = 1.0 if is_left else -1.0
    w_half = tire_width * 0.5
    r_outer_carcass = TIRE_RADIUS - 0.018
    r_shoulder = TIRE_RADIUS - 0.034
    r_rim = 0.228
    r_rim_inner = 0.200

    # --- 1. Chunky Desert Tire Carcass (bulging off-road sidewalls) ---
    n_rad = 24
    tire_prof = [
        (-w_half * 0.82, r_rim_inner),
        (-w_half * 0.94, r_rim + 0.025),
        (-w_half * 1.03, lerp(r_rim, r_shoulder, 0.52)),
        (-w_half * 0.92, r_shoulder),
        (-w_half * 0.72, r_outer_carcass),
        ( w_half * 0.72, r_outer_carcass),
        ( w_half * 0.92, r_shoulder),
        ( w_half * 1.03, lerp(r_rim, r_shoulder, 0.52)),
        ( w_half * 0.94, r_rim + 0.025),
        ( w_half * 0.82, r_rim_inner),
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

    # --- 2. Deep-Tread Knobby Baja Tread Blocks (staggered shoulder + center chevron blocks) ---
    n_lugs = 18
    r_lug = TIRE_RADIUS - 0.011
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        # Left & right deep shoulder lugs (staggered half-pitch)
        for side_s, ang_off in ((-1.0, 0.0), (1.0, math.pi / n_lugs)):
            a2 = ang + ang_off
            ly = math.cos(a2) * r_lug
            lz = math.sin(a2) * r_lug
            rot_x = a2 - math.pi * 0.5
            add_box(
                bm,
                center=(side_s * w_half * 0.58, ly, lz),
                size=(w_half * 0.66, 0.062, 0.024),
                mat_idx=0,
                rot_euler=(rot_x, 0.0, side_s * 0.16),
            )
        # Center staggered knobby paddle block
        a_c = ang + (0.5 * math.pi / n_lugs)
        add_box(
            bm,
            center=(0.0, math.cos(a_c) * r_lug, math.sin(a_c) * r_lug),
            size=(w_half * 0.52, 0.056, 0.024),
            mat_idx=0,
            rot_euler=(a_c - math.pi * 0.5, 0.0, 0.0),
        )

    # --- 3. Rugged Deep-Dish Beadlock Rim Barrel + Matte Baja Orange Beadlock Ring ---
    rim_prof = [
        (-w_half * 0.80, r_rim_inner),
        (-w_half * 0.80, r_rim_inner - 0.020),
        ( w_half * 0.68, r_rim_inner - 0.020),
        ( w_half * 0.86, r_rim + 0.008),
        ( w_half * 0.96, r_rim + 0.008),
        ( w_half * 0.96, r_rim - 0.028),
        ( w_half * 0.72, r_rim_inner),
    ]
    n_rp = len(rim_prof)
    rim_segs = 20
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
            # Outer beadlock clamp ring faces in Matte Baja Orange (mat_idx = 2)!
            m_id = 2 if j in (3, 4, 5) else 1
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn])).material_index = m_id

    # 12 steel beadlock bolts around the outer orange clamp ring
    x_bead = sign * (w_half * 0.965)
    r_bolt = r_rim - 0.010
    for b_i in range(12):
        ang = 2.0 * math.pi * (b_i / 12.0)
        add_cylinder(
            bm,
            center=(x_bead, math.cos(ang) * r_bolt, math.sin(ang) * r_bolt),
            radius1=0.008,
            radius2=0.007,
            depth=0.014,
            segs=6,
            mat_idx=3,
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )

    # --- 4. 6-Spoke Off-Road Wheel Center + Hub Cap + 6 Steel Lug Nuts ---
    x_hub = sign * (w_half * 0.36)
    x_outer_spoke = sign * (w_half * 0.74)

    # Center hub barrel & dark dust cap
    add_cylinder(bm, (x_hub, 0.0, 0.0), 0.078, 0.074, 0.072, segs=12, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder(bm, (x_hub + sign * 0.042, 0.0, 0.0), 0.036, 0.032, 0.022, segs=10, mat_idx=4, rot_euler=(0.0, math.pi * 0.5, 0.0))

    for k in range(6):
        ang = 2.0 * math.pi * (k / 6.0)
        dy, dz = math.cos(ang), math.sin(ang)
        r_mid = 0.132
        spoke_c = (lerp(x_hub + sign * 0.01, x_outer_spoke, 0.55), dy * r_mid, dz * r_mid)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, dy, dz)))
        m_spoke = (
            Matrix.Translation(spoke_c)
            @ q_rad.to_matrix().to_4x4()
            @ Euler((0.0, 0.0, sign * 0.20), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((0.032, 0.145, 0.046, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_spoke)
        set_faces_mat(bm, set(ret["verts"]), 1)

        # 6 Steel Lug Nuts seated around hub
        lug_ang = ang + math.pi / 6.0
        add_cylinder(
            bm,
            center=(x_hub + sign * 0.038, math.cos(lug_ang) * 0.056, math.sin(lug_ang) * 0.056),
            radius1=0.011,
            radius2=0.010,
            depth=0.020,
            segs=6,
            mat_idx=3,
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
# 8. LIGHTWEIGHT STUDIO, 3 AREA LIGHTS & HERO 3/4 CAMERA (BLENDER 5.3 EEVEE)
# =============================================================================
def build_studio_and_camera(studio_col, mats):
    # Clean wide studio floor plane
    bm = bmesh.new()
    w = 48.0
    v0 = bm.verts.new((-w * 0.5, -18.0, -0.001))
    v1 = bm.verts.new(( w * 0.5, -18.0, -0.001))
    v2 = bm.verts.new(( w * 0.5,  18.0, -0.001))
    v3 = bm.verts.new((-w * 0.5,  18.0, -0.001))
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
        bg.inputs["Strength"].default_value = 0.72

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

    add_area_light("Key_Light",  (4.8, -5.2, 4.6), (0.0, -0.1, 0.75), energy=1050.0, size_x=5.4, size_y=3.6, color_hex="#FFF8EE")
    add_area_light("Fill_Light", (-5.4, -3.6, 3.2), (0.0, 0.0, 0.75), energy=520.0,  size_x=5.6, size_y=3.6, color_hex="#EBF3FF")
    add_area_light("Rim_Light",  (-2.4,  5.5, 4.4), (0.0, 0.2, 0.90), energy=820.0,  size_x=6.0, size_y=2.6, color_hex="#FFFFFF")

    # 3/4 Front-Left Hero Camera — full buggy framed cleanly with balanced margins
    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 48.0
    cdata.clip_start = 0.1
    cdata.clip_end = 100.0
    cobj = bpy.data.objects.new("Hero_Camera", cdata)
    cam_pos = Vector((4.55, -5.20, 1.72))
    cam_tgt = Vector((0.0, 0.02, 0.74))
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
# MAIN ENTRYPOINT
# =============================================================================
def main():
    clear_scene()
    mats = build_materials()

    vehicle_col = get_or_create_collection("Buggy_Baja_Tubular")
    studio_col = get_or_create_collection("Studio")

    build_chassis_and_rollcage(vehicle_col, mats)
    build_body_panels(vehicle_col, mats)
    build_suspension_and_brakes(vehicle_col, mats)
    build_rear_engine_radiator_and_spare(vehicle_col, mats)
    build_cockpit_interior(vehicle_col, mats)
    build_lights_and_rally_pods(vehicle_col, mats)

    # 4 Separate Rigged Wheels with exact rotational centers at (x, y, TIRE_RADIUS)
    build_baja_wheel("Wheel_FL", (+TRACK_X_F, Y_FRONT_AXLE, TIRE_RADIUS), TIRE_WIDTH_F, True,  vehicle_col, mats)
    build_baja_wheel("Wheel_FR", (-TRACK_X_F, Y_FRONT_AXLE, TIRE_RADIUS), TIRE_WIDTH_F, False, vehicle_col, mats)
    build_baja_wheel("Wheel_RL", (+TRACK_X_R, Y_REAR_AXLE,  TIRE_RADIUS), TIRE_WIDTH_R, True,  vehicle_col, mats)
    build_baja_wheel("Wheel_RR", (-TRACK_X_R, Y_REAR_AXLE,  TIRE_RADIUS), TIRE_WIDTH_R, False, vehicle_col, mats)

    build_studio_and_camera(studio_col, mats)

    bpy.context.view_layer.update()
    total_tris, per_obj, min_co, max_co = compute_vehicle_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 66)
    print("BUGGY BAJA TUBULAR — BUILD METRICS")
    print("=" * 66)
    for obj_name, tris in per_obj:
        print(f"  {obj_name:<30s}: {tris:>6d} tris")
    print("-" * 66)
    print(f"  TOTAL TRIANGLES               : {total_tris:>6d} tris  (target: 10,000 - 20,000)")
    print(f"  BBOX MIN (X, Y, Z)            : ({min_co.x:+.4f}, {min_co.y:+.4f}, {min_co.z:+.4f}) m")
    print(f"  BBOX MAX (X, Y, Z)            : ({max_co.x:+.4f}, {max_co.y:+.4f}, {max_co.z:+.4f}) m")
    print(f"  DIMENSIONS (W x L x H)        : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 66)

    # Verify wheel origins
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
    print("=" * 66)


if __name__ == "__main__":
    main()
