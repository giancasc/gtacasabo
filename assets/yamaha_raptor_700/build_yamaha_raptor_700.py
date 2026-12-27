"""
Yamaha Raptor 700R (Sport Off-Road Quad / ATV) — Blender 5.3.1 Build Script
GTA Casabo — Model 5 of 8

Coordinate convention (for Three.js Y-up glTF export):
  - Blender Forward = -Y  (becomes +Z in glTF)
  - Blender Up      = +Z  (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  - Blender Left    = +X  (becomes +X in glTF)

Real Yamaha Raptor 700R target dimensions:
  - Length: ~1.88 m  (Y: -0.945 to +0.935)
  - Width:  ~1.18 m  (X: -0.590 to +0.590)
  - Height: ~1.13 m  (Z: 0.000 to ~1.130 at handlebars)
  - Seat height: ~0.83 m
  - Ground clearance: ~0.24 m

Wheel rigging:
  - Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR as 4 separate mesh objects
    with origins at exact rotational centers (x, y, tire_radius).

Triangle budget: 10,000 to 20,000 triangles total.
"""

import os
import sys
import math
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(ASSETS_DIR, "models")
RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")

GLB_PATH = os.path.join(MODELS_DIR, "yamaha_raptor_700.glb")
PREVIEW_PATH = os.path.join(RENDERS_DIR, "preview.png")
ARTIFACT_PREVIEW_PATH = (
    r"C:\Users\pc\.gemini\antigravity\brain"
    r"\7f9dcf5a-fa7f-4efc-b385-221d0f27d038\yamaha_raptor_700_preview.png"
)

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(RENDERS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(ARTIFACT_PREVIEW_PATH), exist_ok=True)


# ---------------------------------------------------------------------------
# Color & Material Helpers (Blender 5.3.1 Principled BSDF)
# ---------------------------------------------------------------------------
def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_material(
    name,
    color_hex,
    metallic=0.0,
    roughness=0.5,
    specular_ior=0.45,
    coat_weight=0.0,
    coat_roughness=0.3,
    emission_hex=None,
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    inputs = bsdf.inputs
    inputs["Base Color"].default_value = hex_rgba(color_hex, 1.0)
    inputs["Metallic"].default_value = metallic
    inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in inputs:
        inputs["Specular IOR Level"].default_value = specular_ior
    if "Coat Weight" in inputs:
        inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in inputs:
        inputs["Coat Roughness"].default_value = coat_roughness
    if "Alpha" in inputs:
        inputs["Alpha"].default_value = alpha
    if emission_hex and emission_strength > 0.0:
        if "Emission Color" in inputs:
            inputs["Emission Color"].default_value = hex_rgba(emission_hex, 1.0)
        if "Emission Strength" in inputs:
            inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_materials():
    return {
        # Solid / Matte Yamaha Racing Blue & Pearl White plastics
        "blue": make_material(
            "Mat_YamahaBlue", "#0E469C", metallic=0.0, roughness=0.48,
            specular_ior=0.36, coat_weight=0.05, coat_roughness=0.45
        ),
        "blue_dark": make_material(
            "Mat_YamahaBlueDark", "#0A3270", metallic=0.0, roughness=0.52,
            specular_ior=0.34, coat_weight=0.03, coat_roughness=0.48
        ),
        "white": make_material(
            "Mat_PearlWhite", "#DFE3E9", metallic=0.0, roughness=0.48,
            specular_ior=0.36, coat_weight=0.05, coat_roughness=0.44
        ),
        "black_plastic": make_material(
            "Mat_MatteBlackPlastic", "#15171B", metallic=0.0, roughness=0.64,
            specular_ior=0.32
        ),
        "frame": make_material(
            "Mat_ChassisFrame", "#1B1E24", metallic=0.52, roughness=0.48,
            specular_ior=0.50
        ),
        "aluminum": make_material(
            "Mat_CastAluminum", "#A6AEB8", metallic=0.86, roughness=0.36,
            specular_ior=0.55
        ),
        "dark_aluminum": make_material(
            "Mat_DarkAluminum", "#474D56", metallic=0.78, roughness=0.46,
            specular_ior=0.50
        ),
        "exhaust": make_material(
            "Mat_StainlessExhaust", "#B8A997", metallic=0.90, roughness=0.30,
            specular_ior=0.55
        ),
        "chrome": make_material(
            "Mat_Chrome", "#DCE3EB", metallic=0.97, roughness=0.14,
            specular_ior=0.60
        ),
        "tire": make_material(
            "Mat_TireRubber", "#131518", metallic=0.0, roughness=0.86,
            specular_ior=0.20
        ),
        "rim_black": make_material(
            "Mat_RimBlack", "#16181D", metallic=0.48, roughness=0.38,
            specular_ior=0.48
        ),
        "rim_silver": make_material(
            "Mat_RimSilver", "#D0D7DF", metallic=0.92, roughness=0.22,
            specular_ior=0.58
        ),
        "seat": make_material(
            "Mat_SeatGripper", "#111316", metallic=0.0, roughness=0.88,
            specular_ior=0.18
        ),
        "shock_gold": make_material(
            "Mat_ShockGold", "#C8962E", metallic=0.88, roughness=0.28,
            specular_ior=0.55
        ),
        "shock_spring": make_material(
            "Mat_ShockSpringWhite", "#EEF1F5", metallic=0.08, roughness=0.34,
            specular_ior=0.45, coat_weight=0.15, coat_roughness=0.28
        ),
        "brake_rotor": make_material(
            "Mat_BrakeRotor", "#9DA5AE", metallic=0.88, roughness=0.34,
            specular_ior=0.55
        ),
        "caliper": make_material(
            "Mat_BrakeCaliper", "#2B3038", metallic=0.72, roughness=0.42,
            specular_ior=0.50
        ),
        "headlight": make_material(
            "Mat_HeadlightLED", "#EDF6FF", metallic=0.0, roughness=0.12,
            specular_ior=0.60, emission_hex="#DCEEFF", emission_strength=3.2
        ),
        "taillight": make_material(
            "Mat_TaillightLED", "#CC1414", metallic=0.0, roughness=0.18,
            specular_ior=0.55, emission_hex="#FF1E14", emission_strength=3.0
        ),
        "gauge_lcd": make_material(
            "Mat_GaugeLCD", "#1A3248", metallic=0.0, roughness=0.20,
            specular_ior=0.50, emission_hex="#3A88C8", emission_strength=1.2
        ),
        "webbing": make_material(
            "Mat_NerfWebbing", "#144A94", metallic=0.0, roughness=0.82,
            specular_ior=0.22
        ),
        "chain": make_material(
            "Mat_DriveChain", "#2D3035", metallic=0.82, roughness=0.44,
            specular_ior=0.50
        ),
    }


# ---------------------------------------------------------------------------
# BMesh Modeling Primitives
# ---------------------------------------------------------------------------
def get_mat_idx(mat_list, mat):
    if mat in mat_list:
        return mat_list.index(mat)
    mat_list.append(mat)
    return len(mat_list) - 1


def finalize_mesh_obj(name, bm, mat_list, collection, location=(0.0, 0.0, 0.0), sharp_deg=42.0):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Split sharp edges so faceted bodywork & mechanical edges look razor crisp
    if sharp_deg is not None:
        thresh = math.radians(sharp_deg)
        sharp_edges = [
            e for e in bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    for poly in mesh.polygons:
        poly.use_smooth = True

    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    collection.objects.link(obj)
    return obj


def add_box(bm, center, size, mat_idx, rot_euler=(0.0, 0.0, 0.0), mirror_x=False):
    sides = [1, -1] if mirror_x else [1]
    for s in sides:
        c = Vector((center[0] * s, center[1], center[2]))
        rot = Euler((rot_euler[0], rot_euler[1] * s, rot_euler[2] * s), 'XYZ').to_matrix().to_4x4()
        scale = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        mat = Matrix.Translation(c) @ rot @ scale
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
        verts = ret["verts"]
        for f in set(f for v in verts for f in v.link_faces):
            f.material_index = mat_idx


def add_cylinder(bm, p1, p2, r1, r2=None, segs=10, mat_idx=0, cap_ends=True, mirror_x=False):
    if r2 is None:
        r2 = r1
    sides = [1, -1] if mirror_x else [1]
    for s in sides:
        v1 = Vector((p1[0] * s, p1[1], p1[2]))
        v2 = Vector((p2[0] * s, p2[1], p2[2]))
        axis = v2 - v1
        length = axis.length
        if length < 1e-6:
            continue
        mid = (v1 + v2) * 0.5
        quat = Vector((0, 0, 1)).rotation_difference(axis.normalized())
        mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            bm,
            cap_ends=cap_ends,
            cap_tris=False,
            segments=segs,
            radius1=r1,
            radius2=r2,
            depth=length,
            matrix=mat,
        )
        verts = ret["verts"]
        for f in set(f for v in verts for f in v.link_faces):
            f.material_index = mat_idx


def add_tube_path(
    bm,
    points,
    radii,
    segs=10,
    mat_idx=0,
    cap_start=True,
    cap_end=True,
    mirror_x=False,
    aspect_z=1.0,
):
    """Sweep a smooth tube along a 3D polyline with parallel-transport frames."""
    if isinstance(radii, (int, float)):
        radii_list = [float(radii)] * len(points)
    else:
        radii_list = list(radii)

    sides = [1, -1] if mirror_x else [1]
    for s in sides:
        pts = [Vector((p[0] * s, p[1], p[2])) for p in points]
        n = len(pts)
        if n < 2:
            continue

        tangents = []
        for i in range(n):
            if i == 0:
                t = (pts[1] - pts[0]).normalized()
            elif i == n - 1:
                t = (pts[-1] - pts[-2]).normalized()
            else:
                t = (pts[i + 1] - pts[i - 1]).normalized()
                if t.length < 1e-6:
                    t = (pts[i] - pts[i - 1]).normalized()
            tangents.append(t)

        # Initial orthonormal frame
        ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.92 else Vector((1, 0, 0))
        normal = tangents[0].cross(ref).normalized()
        binorm = tangents[0].cross(normal).normalized()

        rings = []
        for i in range(n):
            if i > 0:
                # Parallel transport frame from tangents[i-1] to tangents[i]
                q = tangents[i - 1].rotation_difference(tangents[i])
                normal = (q @ normal).normalized()
                normal = (normal - tangents[i] * normal.dot(tangents[i])).normalized()
                binorm = tangents[i].cross(normal).normalized()

            r = radii_list[i]
            ring = []
            for k in range(segs):
                ang = (2.0 * math.pi * k) / segs
                ca = math.cos(ang)
                sa = math.sin(ang) * aspect_z
                pos = pts[i] + (normal * ca + binorm * sa) * r
                ring.append(bm.verts.new(pos))
            rings.append(ring)

        for i in range(n - 1):
            r0 = rings[i]
            r1 = rings[i + 1]
            for k in range(segs):
                kn = (k + 1) % segs
                try:
                    f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                    f.material_index = mat_idx
                except ValueError:
                    pass

        if cap_start:
            try:
                f = bm.faces.new(list(reversed(rings[0])))
                f.material_index = mat_idx
            except ValueError:
                pass
        if cap_end:
            try:
                f = bm.faces.new(rings[-1])
                f.material_index = mat_idx
            except ValueError:
                pass


def add_helical_spring(
    bm,
    p_start,
    p_end,
    coil_radius,
    wire_radius,
    turns=8,
    pts_per_turn=10,
    wire_segs=6,
    mat_idx=0,
    mirror_x=False,
):
    """Create a true 3D helical coilover spring between p_start and p_end."""
    v1 = Vector(p_start)
    v2 = Vector(p_end)
    axis = v2 - v1
    length = axis.length
    if length < 1e-5:
        return
    u_dir = axis.normalized()
    ref = Vector((1, 0, 0)) if abs(u_dir.x) < 0.85 else Vector((0, 1, 0))
    n1 = u_dir.cross(ref).normalized()
    n2 = u_dir.cross(n1).normalized()

    total_pts = turns * pts_per_turn + 1
    pts = []
    for i in range(total_pts):
        t = i / (total_pts - 1)
        ang = 2.0 * math.pi * turns * t
        pos = v1 + u_dir * (t * length) + (n1 * math.cos(ang) + n2 * math.sin(ang)) * coil_radius
        pts.append((pos.x, pos.y, pos.z))

    add_tube_path(
        bm, pts, wire_radius, segs=wire_segs, mat_idx=mat_idx,
        cap_start=True, cap_end=True, mirror_x=mirror_x
    )


def add_thick_panel(bm, grid, thickness, mat_idx, mirror_x=False, offset_dir=1.0):
    """
    Build a watertight thickened sculpted plastic panel from a 2D grid of (x, y, z) points.
    grid[r][c] has R rows and C columns.
    """
    R = len(grid)
    C = len(grid[0])
    sides = [1, -1] if mirror_x else [1]

    for s in sides:
        pts = [[Vector((p[0] * s, p[1], p[2])) for p in row] for row in grid]

        # Compute approximate vertex normals across the grid
        norms = [[Vector((0, 0, 0)) for _ in range(C)] for _ in range(R)]
        for r in range(R):
            for c in range(C):
                p = pts[r][c]
                dr = (pts[min(r + 1, R - 1)][c] - pts[max(r - 1, 0)][c])
                dc = (pts[r][min(c + 1, C - 1)] - pts[r][max(c - 1, 0)])
                n = dr.cross(dc)
                if n.length < 1e-7:
                    n = Vector((0, 0, 1))
                else:
                    n.normalize()
                # When mirrored, cross product flips orientation
                n *= (s * offset_dir)
                norms[r][c] = n

        top_v = [[bm.verts.new(pts[r][c]) for c in range(C)] for r in range(R)]
        bot_v = [
            [bm.verts.new(pts[r][c] - norms[r][c] * thickness) for c in range(C)]
            for r in range(R)
        ]

        # Top and bottom surfaces
        for r in range(R - 1):
            for c in range(C - 1):
                q_top = (top_v[r][c], top_v[r][c + 1], top_v[r + 1][c + 1], top_v[r + 1][c])
                q_bot = (bot_v[r][c], bot_v[r + 1][c], bot_v[r + 1][c + 1], bot_v[r][c + 1])
                if s < 0:
                    q_top = tuple(reversed(q_top))
                    q_bot = tuple(reversed(q_bot))
                try:
                    f = bm.faces.new(q_top)
                    f.material_index = mat_idx
                except ValueError:
                    pass
                try:
                    f = bm.faces.new(q_bot)
                    f.material_index = mat_idx
                except ValueError:
                    pass

        # Side walls around perimeter
        # Row 0 & Row R-1
        for c in range(C - 1):
            edges = [
                (top_v[0][c], bot_v[0][c], bot_v[0][c + 1], top_v[0][c + 1]),
                (top_v[R - 1][c + 1], bot_v[R - 1][c + 1], bot_v[R - 1][c], top_v[R - 1][c]),
            ]
            for q in edges:
                if s < 0:
                    q = tuple(reversed(q))
                try:
                    f = bm.faces.new(q)
                    f.material_index = mat_idx
                except ValueError:
                    pass

        # Col 0 & Col C-1
        for r in range(R - 1):
            edges = [
                (top_v[r + 1][0], bot_v[r + 1][0], bot_v[r][0], top_v[r][0]),
                (top_v[r][C - 1], bot_v[r][C - 1], bot_v[r + 1][C - 1], top_v[r + 1][C - 1]),
            ]
            for q in edges:
                if s < 0:
                    q = tuple(reversed(q))
                try:
                    f = bm.faces.new(q)
                    f.material_index = mat_idx
                except ValueError:
                    pass


def add_loft_solid(bm, rings_pts, mat_idx, cap_start=True, cap_end=True, mirror_x=False):
    """Loft a closed solid through a sequence of 2D/3D cross-section rings."""
    sides = [1, -1] if mirror_x else [1]
    for s in sides:
        rings = []
        for ring in rings_pts:
            rverts = [bm.verts.new(Vector((p[0] * s, p[1], p[2]))) for p in ring]
            if s < 0:
                rverts = list(reversed(rverts))
            rings.append(rverts)

        n_ring = len(rings[0])
        for i in range(len(rings) - 1):
            r0 = rings[i]
            r1 = rings[i + 1]
            for k in range(n_ring):
                kn = (k + 1) % n_ring
                try:
                    f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                    f.material_index = mat_idx
                except ValueError:
                    pass

        if cap_start:
            try:
                f = bm.faces.new(list(reversed(rings[0])))
                f.material_index = mat_idx
            except ValueError:
                pass
        if cap_end:
            try:
                f = bm.faces.new(rings[-1])
                f.material_index = mat_idx
            except ValueError:
                pass


# ---------------------------------------------------------------------------
# 1. Sport ATV Knobby Wheels (4 Separate Rigged Objects)
# ---------------------------------------------------------------------------
def build_atv_wheel(
    name,
    origin,
    tire_radius,
    tire_width,
    rim_radius,
    side,  # +1 for Left (+X), -1 for Right (-X)
    mats,
    collection,
):
    """
    Build a high-detail sport ATV wheel with:
      - Sculpted knobby off-road tire (carcass + staggered chevron tread lugs)
      - Hollow matte-black sport ATV rim barrel + machined silver beadlock outer lip
      - Open 4-spoke sport center dish + center hub + 4 chrome lug nuts
    Origin is exact rotational center (x, y, tire_radius) so min Z = 0.000.
    """
    bm = bmesh.new()
    mat_list = []
    idx_tire = get_mat_idx(mat_list, mats["tire"])
    idx_rim_blk = get_mat_idx(mat_list, mats["rim_black"])
    idx_rim_sil = get_mat_idx(mat_list, mats["rim_silver"])
    idx_chrome = get_mat_idx(mat_list, mats["chrome"])

    hw = tire_width * 0.5
    rim_hw = hw * 0.80
    lug_h = 0.011
    carcass_r = tire_radius - lug_h

    # --- A. Tire Carcass (Lathe around local X axis) ---
    n_seg = 24
    # Profile points (x_along_axle, radius) from inner bead -> inner sidewall -> crown -> outer sidewall -> outer bead
    # s = side (+1 means outer face is at +x)
    profile = [
        (-side * rim_hw * 0.88, rim_radius * 0.94),
        (-side * hw * 0.94, rim_radius + (carcass_r - rim_radius) * 0.30),
        (-side * hw * 1.00, rim_radius + (carcass_r - rim_radius) * 0.66),
        (-side * hw * 0.90, carcass_r * 0.975),
        (-side * hw * 0.52, carcass_r * 0.998),
        (0.0, carcass_r),
        (side * hw * 0.52, carcass_r * 0.998),
        (side * hw * 0.90, carcass_r * 0.975),
        (side * hw * 1.00, rim_radius + (carcass_r - rim_radius) * 0.66),
        (side * hw * 0.94, rim_radius + (carcass_r - rim_radius) * 0.30),
        (side * rim_hw * 0.88, rim_radius * 0.94),
    ]

    rings = []
    for k in range(n_seg):
        # Start at -pi/2 so index 0 is straight down (0, 0, -R)
        ang = -math.pi * 0.5 + (2.0 * math.pi * k) / n_seg
        cy = math.cos(ang)
        cz = math.sin(ang)
        ring = [bm.verts.new(Vector((px, cy * pr, cz * pr))) for (px, pr) in profile]
        rings.append(ring)

    n_prof = len(profile)
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        for j in range(n_prof - 1):
            q = (rings[k][j], rings[k][j + 1], rings[kn][j + 1], rings[kn][j])
            if side < 0:
                q = tuple(reversed(q))
            try:
                f = bm.faces.new(q)
                f.material_index = idx_tire
            except ValueError:
                pass

    # --- B. Staggered Knobby Sport ATV Tread Lugs ---
    # 16 circumferential stations, 3 lugs per station (left shoulder, center chevron, right shoulder)
    n_lugs = 16
    r_in = carcass_r - 0.004
    r_out = tire_radius  # exact outer radius so min Z == -tire_radius

    def add_tread_lug(ang_center, x_center, x_len, ang_span, skew=0.0):
        # Tapered 5-face (open-bottom) knobby lug prism
        a0 = ang_center - ang_span * 0.5
        a1 = ang_center + ang_span * 0.5
        a0_top = ang_center - ang_span * 0.34
        a1_top = ang_center + ang_span * 0.34
        x0 = x_center - x_len * 0.5
        x1 = x_center + x_len * 0.5
        x0_t = x_center - x_len * 0.36
        x1_t = x_center + x_len * 0.36

        def pt(x, a, r):
            return bm.verts.new(Vector((x, math.cos(a) * r, math.sin(a) * r)))

        b0 = pt(x0, a0 - skew, r_in)
        b1 = pt(x1, a0 + skew, r_in)
        b2 = pt(x1, a1 + skew, r_in)
        b3 = pt(x0, a1 - skew, r_in)

        t0 = pt(x0_t, a0_top - skew * 0.85, r_out)
        t1 = pt(x1_t, a0_top + skew * 0.85, r_out)
        t2 = pt(x1_t, a1_top + skew * 0.85, r_out)
        t3 = pt(x0_t, a1_top - skew * 0.85, r_out)

        faces = [
            (t0, t1, t2, t3),  # top tread face
            (b0, b1, t1, t0),
            (b1, b2, t2, t1),
            (b2, b3, t3, t2),
            (b3, b0, t0, t3),
        ]
        for q in faces:
            try:
                f = bm.faces.new(q)
                f.material_index = idx_tire
            except ValueError:
                pass

    d_ang = (2.0 * math.pi) / n_lugs
    for i in range(n_lugs):
        ang = -math.pi * 0.5 + i * d_ang
        # Shoulder lugs (left & right, slightly staggered)
        add_tread_lug(ang, -hw * 0.64, hw * 0.44, d_ang * 0.44, skew=-0.03)
        add_tread_lug(ang + d_ang * 0.5, hw * 0.64, hw * 0.44, d_ang * 0.44, skew=0.03)
        # Center alternating aggressive chevron block
        cx = (hw * 0.14) if (i % 2 == 0) else (-hw * 0.14)
        sk = 0.04 if (i % 2 == 0) else -0.04
        add_tread_lug(ang + d_ang * 0.25, cx, hw * 0.42, d_ang * 0.42, skew=sk)

    # --- C. Hollow Sport Rim Barrel + Machined Silver Outer Beadlock Lip ---
    rim_profile = [
        # (x, radius, mat_idx_for_segment_starting_here)
        (-side * rim_hw * 0.92, rim_radius * 0.96, idx_rim_blk),
        (-side * rim_hw * 0.96, rim_radius * 1.01, idx_rim_blk),
        (-side * rim_hw * 0.86, rim_radius * 0.85, idx_rim_blk),
        (side * rim_hw * 0.72, rim_radius * 0.84, idx_rim_blk),
        (side * rim_hw * 0.88, rim_radius * 0.90, idx_rim_sil),
        (side * rim_hw * 0.98, rim_radius * 1.03, idx_rim_sil),
        (side * rim_hw * 1.02, rim_radius * 1.00, idx_rim_sil),
        (side * rim_hw * 0.92, rim_radius * 0.94, idx_rim_blk),
        (-side * rim_hw * 0.92, rim_radius * 0.96, idx_rim_blk),
    ]
    n_rp = len(rim_profile) - 1
    rim_rings = []
    for k in range(n_seg):
        ang = (2.0 * math.pi * k) / n_seg
        cy = math.cos(ang)
        cz = math.sin(ang)
        rim_rings.append(
            [bm.verts.new(Vector((px, cy * pr, cz * pr))) for (px, pr, _) in rim_profile[:-1]]
        )

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        for j in range(n_rp):
            jn = (j + 1) % n_rp
            q = (rim_rings[k][j], rim_rings[k][jn], rim_rings[kn][jn], rim_rings[kn][j])
            if side < 0:
                q = tuple(reversed(q))
            try:
                f = bm.faces.new(q)
                f.material_index = rim_profile[j][2]
            except ValueError:
                pass

    # --- D. Open 4-Spoke Recessed Sport Hub + Lug Nuts ---
    hub_x_outer = side * rim_hw * 0.30
    hub_x_inner = -side * rim_hw * 0.20
    hub_r = rim_radius * 0.35

    # Center hub barrel
    add_cylinder(
        bm,
        (hub_x_inner, 0.0, 0.0),
        (hub_x_outer, 0.0, 0.0),
        hub_r,
        hub_r * 0.92,
        segs=12,
        mat_idx=idx_rim_blk,
        cap_ends=True,
    )
    # Machined silver center dust cap
    add_cylinder(
        bm,
        (hub_x_outer, 0.0, 0.0),
        (hub_x_outer + side * 0.016, 0.0, 0.0),
        hub_r * 0.44,
        hub_r * 0.34,
        segs=10,
        mat_idx=idx_rim_sil,
        cap_ends=True,
    )

    # 4 Chrome Lug Nuts on bolt circle
    bolt_r = hub_r * 0.68
    for i in range(4):
        ang = math.radians(45 + i * 90)
        ly = math.cos(ang) * bolt_r
        lz = math.sin(ang) * bolt_r
        add_cylinder(
            bm,
            (hub_x_outer - side * 0.002, ly, lz),
            (hub_x_outer + side * 0.014, ly, lz),
            0.0085,
            0.0070,
            segs=6,
            mat_idx=idx_chrome,
            cap_ends=True,
        )

    # 4 Bold Sculpted Open Spokes (leaving wide hollow gaps to see brake rotor!)
    spoke_x_hub = hub_x_outer - side * 0.014
    spoke_x_rim = side * rim_hw * 0.68
    spoke_thick = 0.018
    for i in range(4):
        ang = math.radians(i * 90)
        cy = math.cos(ang)
        cz = math.sin(ang)
        py = -cz  # perpendicular in YZ plane
        pz = cy

        r_start = hub_r * 0.80
        r_end = rim_radius * 0.88
        w_start = 0.022
        w_end = 0.016

        # Build tapered spoke beam as 2-ring loft
        ring_a = [
            (spoke_x_hub - side * spoke_thick * 0.5, cy * r_start - py * w_start, cz * r_start - pz * w_start),
            (spoke_x_hub + side * spoke_thick * 0.5, cy * r_start - py * w_start, cz * r_start - pz * w_start),
            (spoke_x_hub + side * spoke_thick * 0.5, cy * r_start + py * w_start, cz * r_start + pz * w_start),
            (spoke_x_hub - side * spoke_thick * 0.5, cy * r_start + py * w_start, cz * r_start + pz * w_start),
        ]
        ring_b = [
            (spoke_x_rim - side * spoke_thick * 0.45, cy * r_end - py * w_end, cz * r_end - pz * w_end),
            (spoke_x_rim + side * spoke_thick * 0.45, cy * r_end - py * w_end, cz * r_end - pz * w_end),
            (spoke_x_rim + side * spoke_thick * 0.45, cy * r_end + py * w_end, cz * r_end + pz * w_end),
            (spoke_x_rim - side * spoke_thick * 0.45, cy * r_end + py * w_end, cz * r_end + pz * w_end),
        ]
        add_loft_solid(bm, [ring_a, ring_b], idx_rim_blk, cap_start=True, cap_end=True)

        # Machined silver accent rib along outer face of each spoke
        add_cylinder(
            bm,
            (spoke_x_hub + side * spoke_thick * 0.48, cy * (r_start + 0.008), cz * (r_start + 0.008)),
            (spoke_x_rim + side * spoke_thick * 0.42, cy * (r_end - 0.006), cz * (r_end - 0.006)),
            0.0045,
            0.0038,
            segs=6,
            mat_idx=idx_rim_sil,
            cap_ends=True,
        )

    # Exact radial grounding safeguard: ensure lowest local Z == -tire_radius exactly
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z - (-tire_radius)) > 1e-6:
        scale_yz = tire_radius / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= scale_yz
            v.co.z *= scale_yz

    return finalize_mesh_obj(name, bm, mat_list, collection, location=origin, sharp_deg=44.0)


# ---------------------------------------------------------------------------
# 2. Yamaha Raptor 700R Bodywork (Blue & Pearl White Plastics)
# ---------------------------------------------------------------------------
def build_bodywork_blue(mats, collection):
    """
    Signature Yamaha Racing Blue bodywork:
      - Aggressive pointed Raptor beak / nose cowl
      - Sculpted high-clearance flared front fenders (mirrored L/R)
      - Central fuel tank upper shroud
      - Sculpted high-clearance flared rear fenders & pointed tail fairing
    """
    bm = bmesh.new()
    mat_list = []
    idx_blue = get_mat_idx(mat_list, mats["blue"])
    idx_dark_blue = get_mat_idx(mat_list, mats["blue_dark"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    # --- A. Pointed Raptor Beak / Front Nose Cowl (Half-grid mirrored) ---
    # Sweeps forward from handlebar base (Y=-0.34, Z=0.89) down to sharp beak tip (Y=-0.86, Z=0.71)
    nose_grid = [
        # Row 0 (centerline X=0.0 -> outer edge)
        [(0.00, -0.35, 0.885), (0.065, -0.36, 0.875), (0.135, -0.38, 0.840), (0.185, -0.40, 0.780)],
        [(0.00, -0.48, 0.855), (0.075, -0.49, 0.840), (0.155, -0.50, 0.795), (0.210, -0.52, 0.735)],
        [(0.00, -0.62, 0.812), (0.072, -0.63, 0.796), (0.148, -0.64, 0.758), (0.205, -0.65, 0.715)],
        [(0.00, -0.75, 0.762), (0.055, -0.755, 0.750), (0.115, -0.75, 0.728), (0.155, -0.74, 0.695)],
        [(0.00, -0.855, 0.708), (0.028, -0.845, 0.704), (0.062, -0.820, 0.695), (0.090, -0.795, 0.678)],
    ]
    add_thick_panel(bm, nose_grid, thickness=0.014, mat_idx=idx_blue, mirror_x=True, offset_dir=-1.0)

    # Matte-black recessed center hood air scoop / vent strip down the nose
    scoop_grid = [
        [(0.00, -0.38, 0.894), (0.042, -0.39, 0.888), (0.062, -0.40, 0.874)],
        [(0.00, -0.52, 0.864), (0.046, -0.525, 0.856), (0.068, -0.53, 0.842)],
        [(0.00, -0.66, 0.815), (0.038, -0.66, 0.808), (0.054, -0.66, 0.796)],
        [(0.00, -0.77, 0.764), (0.022, -0.768, 0.758), (0.032, -0.765, 0.750)],
    ]
    add_thick_panel(bm, scoop_grid, thickness=0.010, mat_idx=idx_blk, mirror_x=True, offset_dir=-1.0)

    # --- B. High-Clearance Flared Front Fenders (Iconic sharp Raptor wings) ---
    # Flows out smoothly from nose sides over the front knobby tires up to X=0.48, Y=-0.77..-0.24
    ffender_grid = [
        # Row 0: Front leading wing edge (aggressive sharp Raptor brow)
        [(0.135, -0.75, 0.708), (0.245, -0.785, 0.728), (0.365, -0.775, 0.730), (0.465, -0.735, 0.695)],
        # Row 1: Upper crest over front axle
        [(0.185, -0.64, 0.732), (0.290, -0.64, 0.768), (0.405, -0.635, 0.762), (0.482, -0.610, 0.712)],
        # Row 2: Mid-arch
        [(0.195, -0.50, 0.745), (0.295, -0.50, 0.768), (0.395, -0.495, 0.752), (0.465, -0.480, 0.698)],
        # Row 3: Sweeping back cleanly to meet side tank shrouds
        [(0.185, -0.37, 0.748), (0.260, -0.37, 0.748), (0.340, -0.365, 0.718), (0.390, -0.365, 0.665)],
        # Row 4: Trailing edge tucked flush into white side shroud
        [(0.165, -0.25, 0.725), (0.220, -0.255, 0.712), (0.275, -0.265, 0.680), (0.305, -0.275, 0.635)],
    ]
    add_thick_panel(bm, ffender_grid, thickness=0.013, mat_idx=idx_blue, mirror_x=True, offset_dir=-1.0)

    # --- C. Sculpted Central Fuel Tank Upper Cover ---
    tank_grid = [
        [(0.00, -0.35, 0.888), (0.060, -0.35, 0.880), (0.125, -0.35, 0.852), (0.155, -0.35, 0.805)],
        [(0.00, -0.22, 0.902), (0.068, -0.22, 0.892), (0.135, -0.22, 0.858), (0.165, -0.22, 0.805)],
        [(0.00, -0.10, 0.886), (0.065, -0.10, 0.878), (0.125, -0.10, 0.845), (0.152, -0.10, 0.795)],
        [(0.00, -0.02, 0.858), (0.060, -0.02, 0.852), (0.115, -0.02, 0.825), (0.140, -0.02, 0.780)],
    ]
    add_thick_panel(bm, tank_grid, thickness=0.014, mat_idx=idx_blue, mirror_x=True, offset_dir=1.0)

    # Knurled matte-black fuel cap on tank top
    add_cylinder(bm, (0.0, -0.22, 0.896), (0.0, -0.22, 0.922), 0.036, 0.034, segs=12, mat_idx=idx_blk)
    add_cylinder(bm, (0.0, -0.22, 0.922), (0.0, -0.22, 0.930), 0.016, 0.014, segs=8, mat_idx=idx_blk)
    # Breather hose curving into stem area
    add_tube_path(
        bm,
        [(0.0, -0.22, 0.926), (0.0, -0.26, 0.955), (0.0, -0.31, 0.945), (0.0, -0.35, 0.90)],
        0.0045, segs=6, mat_idx=idx_blk
    )

    # --- D. High-Clearance Flared Rear Fenders (Yamaha Racing Blue) ---
    # Sweeps outward from under seat sides (Y=+0.14..+0.82) arching boldly over wide rear tires
    rfender_grid = [
        # Row 0: Front leading flare near heel guard
        [(0.150, 0.14, 0.755), (0.245, 0.16, 0.742), (0.350, 0.21, 0.705), (0.435, 0.27, 0.640)],
        # Row 1: Forward-upper arch
        [(0.152, 0.32, 0.778), (0.275, 0.33, 0.785), (0.405, 0.36, 0.768), (0.500, 0.40, 0.708)],
        # Row 2: Peak arch over rear axle (Y=+0.64)
        [(0.145, 0.52, 0.805), (0.285, 0.52, 0.812), (0.425, 0.54, 0.790), (0.525, 0.56, 0.728)],
        # Row 3: Rear sweeping wing
        [(0.125, 0.68, 0.818), (0.265, 0.68, 0.812), (0.400, 0.69, 0.782), (0.495, 0.70, 0.715)],
        # Row 4: Rear mud-flap angled tip
        [(0.095, 0.81, 0.815), (0.215, 0.81, 0.795), (0.335, 0.80, 0.752), (0.420, 0.79, 0.682)],
    ]
    add_thick_panel(bm, rfender_grid, thickness=0.013, mat_idx=idx_blue, mirror_x=True, offset_dir=1.0)

    # Central pointed tail fairing behind the seat (Y=+0.56 to +0.83)
    tail_grid = [
        [(0.00, 0.56, 0.835), (0.065, 0.56, 0.828), (0.135, 0.56, 0.808)],
        [(0.00, 0.70, 0.832), (0.058, 0.70, 0.824), (0.120, 0.70, 0.808)],
        [(0.00, 0.825, 0.820), (0.045, 0.820, 0.812), (0.095, 0.810, 0.798)],
    ]
    add_thick_panel(bm, tail_grid, thickness=0.014, mat_idx=idx_blue, mirror_x=True, offset_dir=1.0)

    # Rear tail under-tray / taillight housing pocket (matte black)
    add_box(bm, (0.0, 0.74, 0.775), (0.18, 0.14, 0.065), idx_blk, rot_euler=(math.radians(-10), 0, 0))

    return finalize_mesh_obj("Body_Yamaha_Blue", bm, mat_list, collection, sharp_deg=38.0)


def build_bodywork_white(mats, collection):
    """
    Iconic Raptor 700R Matte Pearl White contrasting shrouds & racing side panels:
      - Angular Matte Pearl White side tank shrouds (flanking engine/tank/radiator)
      - Sculpted rear side number-plate panels bridging seat to rear fenders
      - Crisp front fender / nose white racing accent strips
    """
    bm = bmesh.new()
    mat_list = []
    idx_white = get_mat_idx(mat_list, mats["white"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    # --- A. Sculpted Matte Pearl White Side Tank Shrouds ---
    # Sweeps sleekly from behind the front fender/radiator (Y=-0.42) along the fuel tank to seat front (Y=+0.12)
    shroud_grid = [
        # Top edge tucked cleanly under blue tank cover
        [(0.140, -0.40, 0.790), (0.160, -0.24, 0.815), (0.150, -0.08, 0.810), (0.138, 0.12, 0.778)],
        # Upper crisp sport crease
        [(0.188, -0.42, 0.730), (0.222, -0.25, 0.742), (0.208, -0.07, 0.736), (0.175, 0.12, 0.715)],
        # Mid intake flank
        [(0.182, -0.39, 0.650), (0.210, -0.23, 0.658), (0.195, -0.05, 0.655), (0.165, 0.11, 0.642)],
        # Lower edge tapering cleanly toward frame rails above 686cc cylinder
        [(0.150, -0.35, 0.585), (0.172, -0.20, 0.588), (0.165, -0.04, 0.595), (0.148, 0.10, 0.602)],
    ]
    add_thick_panel(bm, shroud_grid, thickness=0.011, mat_idx=idx_white, mirror_x=True, offset_dir=-1.0)

    # Matte-black recessed intake accent slash on side tank shrouds (zero clipping)
    add_box(bm, (0.212, -0.27, 0.695), (0.014, 0.135, 0.036), idx_blk,
            rot_euler=(math.radians(8), math.radians(-10), math.radians(-5)), mirror_x=True)

    # --- B. Matte Pearl White Rear Side Number-Plate Panels ---
    # Cleanly bridges seat sides back into the rear subframe and fender line
    rear_panel_grid = [
        [(0.138, 0.11, 0.775), (0.148, 0.28, 0.782), (0.140, 0.48, 0.796), (0.122, 0.62, 0.796)],
        [(0.168, 0.12, 0.708), (0.178, 0.29, 0.720), (0.168, 0.47, 0.740), (0.145, 0.60, 0.752)],
        [(0.152, 0.13, 0.628), (0.162, 0.29, 0.652), (0.155, 0.46, 0.688), (0.138, 0.58, 0.715)],
    ]
    add_thick_panel(bm, rear_panel_grid, thickness=0.011, mat_idx=idx_white, mirror_x=True, offset_dir=-1.0)

    # --- C. Tight Matte-Black Radiator Side Shrouds (keeps gold piggyback shocks 100% exposed!) ---
    rad_shroud_grid = [
        [(0.095, -0.74, 0.675), (0.132, -0.68, 0.680), (0.145, -0.55, 0.685)],
        [(0.112, -0.70, 0.615), (0.138, -0.64, 0.620), (0.148, -0.52, 0.625)],
        [(0.110, -0.66, 0.540), (0.132, -0.60, 0.542), (0.142, -0.50, 0.545)],
    ]
    add_thick_panel(bm, rad_shroud_grid, thickness=0.010, mat_idx=idx_blk, mirror_x=True, offset_dir=-1.0)

    return finalize_mesh_obj("Body_Pearl_White", bm, mat_list, collection, sharp_deg=38.0)


# ---------------------------------------------------------------------------
# 3. Exposed Hybrid Tubular Frame, Skid Plate & Front Radiator Grille
# ---------------------------------------------------------------------------
def build_chassis_frame(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_frame = get_mat_idx(mat_list, mats["frame"])
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    # --- Lower Twin Cradle Frame Rails (Bottom at Z=0.255, Skid plate at Z=0.240) ---
    add_tube_path(
        bm,
        [
            (0.135, -0.76, 0.32),
            (0.145, -0.66, 0.275),
            (0.145, -0.35, 0.270),
            (0.145, 0.16, 0.275),
            (0.140, 0.24, 0.340),
        ],
        0.017, segs=8, mat_idx=idx_frame, mirror_x=True
    )

    # Upper Main Frame Rails (Steering head -> down around engine -> swingarm pivot)
    add_tube_path(
        bm,
        [
            (0.035, -0.45, 0.74),
            (0.130, -0.36, 0.70),
            (0.150, -0.10, 0.65),
            (0.145, 0.15, 0.54),
            (0.140, 0.18, 0.35),
        ],
        0.016, segs=8, mat_idx=idx_frame, mirror_x=True
    )

    # Front Shock Tower & A-Arm Mounting Sub-Cage
    add_tube_path(
        bm,
        [
            (0.135, -0.75, 0.32),
            (0.155, -0.64, 0.61),
            (0.135, -0.46, 0.69),
        ],
        0.015, segs=8, mat_idx=idx_frame, mirror_x=True
    )
    # Upper A-arm inner longitudinal mount bar
    add_cylinder(bm, (0.145, -0.72, 0.44), (0.145, -0.50, 0.44), 0.014, 0.014, segs=8, mat_idx=idx_frame, mirror_x=True)
    # Crossbars tying left & right frame halves
    for y_pos, z_pos, r in [
        (-0.74, 0.32, 0.014),
        (-0.63, 0.61, 0.015),
        (-0.52, 0.44, 0.014),
        (-0.35, 0.275, 0.014),
        (0.16, 0.34, 0.018),
        (0.15, 0.56, 0.014),
    ]:
        add_cylinder(bm, (-0.15, y_pos, z_pos), (0.15, y_pos, z_pos), r, r, segs=8, mat_idx=idx_frame)

    # Diagonal front radiator/engine downtubes
    add_cylinder(bm, (0.06, -0.47, 0.72), (0.14, -0.60, 0.28), 0.014, 0.014, segs=8, mat_idx=idx_frame, mirror_x=True)

    # Cast Aluminum Rear Subframe (Iconic Raptor hybrid aluminum rear subframe!)
    add_tube_path(
        bm,
        [
            (0.140, 0.15, 0.56),
            (0.140, 0.42, 0.68),
            (0.135, 0.78, 0.74),
        ],
        0.015, segs=8, mat_idx=idx_alu, mirror_x=True
    )
    # Lower triangulation strut of rear aluminum subframe
    add_cylinder(bm, (0.140, 0.19, 0.35), (0.138, 0.64, 0.71), 0.013, 0.013, segs=8, mat_idx=idx_alu, mirror_x=True)
    add_cylinder(bm, (-0.14, 0.74, 0.73), (0.14, 0.74, 0.73), 0.013, 0.013, segs=8, mat_idx=idx_alu)

    # --- Aluminum Belly Skid Plate (Exact 0.24 m Ground Clearance!) ---
    add_box(bm, (0.0, -0.24, 0.247), (0.27, 0.84, 0.014), idx_alu)
    # Angled front skid bash plate tucked neatly behind front bumper lower tubes
    add_box(bm, (0.0, -0.71, 0.300), (0.24, 0.15, 0.012), idx_alu, rot_euler=(math.radians(-38), 0, 0))

    # --- Central Black Radiator Intake Grille & Aluminum Core ---
    # Radiator core behind grille
    add_box(bm, (0.0, -0.58, 0.545), (0.23, 0.045, 0.20), idx_alu, rot_euler=(math.radians(-14), 0, 0))
    # Matte-black outer radiator grille bezel
    add_box(bm, (0.0, -0.65, 0.555), (0.22, 0.04, 0.19), idx_blk, rot_euler=(math.radians(-18), 0, 0))
    # Horizontal angular grille slats (6 crisp fins)
    for i in range(6):
        z_slat = 0.475 + i * 0.030
        y_slat = -0.645 - i * 0.010
        w_slat = 0.20 - abs(i - 2.5) * 0.012
        add_box(bm, (0.0, y_slat, z_slat), (w_slat, 0.025, 0.009), idx_blk, rot_euler=(math.radians(15), 0, 0))

    return finalize_mesh_obj("Chassis_Frame", bm, mat_list, collection, sharp_deg=42.0)


# ---------------------------------------------------------------------------
# 4. Wide Double-A-Arm Front Suspension & Piggyback Coilover Shocks
# ---------------------------------------------------------------------------
def build_front_suspension(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_frame = get_mat_idx(mat_list, mats["frame"])
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_chrome = get_mat_idx(mat_list, mats["chrome"])
    idx_gold = get_mat_idx(mat_list, mats["shock_gold"])
    idx_spring = get_mat_idx(mat_list, mats["shock_spring"])
    idx_rotor = get_mat_idx(mat_list, mats["brake_rotor"])
    idx_caliper = get_mat_idx(mat_list, mats["caliper"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    y_axle = -0.64
    z_axle = 0.275

    # --- Lower A-Arms (Wide sport stance, matte charcoal tubular steel) ---
    # Front leg & Rear leg converging to lower ball joint at X=0.415, Y=-0.64, Z=0.220
    add_tube_path(
        bm,
        [(0.145, -0.72, 0.285), (0.28, -0.68, 0.245), (0.415, y_axle, 0.220)],
        0.0135, segs=8, mat_idx=idx_frame, mirror_x=True
    )
    add_tube_path(
        bm,
        [(0.145, -0.52, 0.285), (0.28, -0.57, 0.245), (0.415, y_axle, 0.220)],
        0.0135, segs=8, mat_idx=idx_frame, mirror_x=True
    )
    # Cross brace for shock clevis mount on lower A-arm
    add_cylinder(bm, (0.32, -0.665, 0.238), (0.32, -0.605, 0.238), 0.012, 0.012, segs=8, mat_idx=idx_frame, mirror_x=True)

    # --- Upper A-Arms ---
    add_tube_path(
        bm,
        [(0.145, -0.70, 0.440), (0.28, -0.67, 0.405), (0.398, y_axle, 0.350)],
        0.0115, segs=8, mat_idx=idx_frame, mirror_x=True
    )
    add_tube_path(
        bm,
        [(0.145, -0.54, 0.440), (0.28, -0.59, 0.405), (0.398, y_axle, 0.350)],
        0.0115, segs=8, mat_idx=idx_frame, mirror_x=True
    )

    # --- Cast Aluminum Steering Knuckles / Uprights & Tie Rods ---
    add_cylinder(bm, (0.415, y_axle, 0.215), (0.398, y_axle, 0.355), 0.022, 0.019, segs=8, mat_idx=idx_alu, mirror_x=True)
    # Wheel spindle stub entering wheel hub
    add_cylinder(bm, (0.405, y_axle, z_axle), (0.490, y_axle, z_axle), 0.024, 0.018, segs=10, mat_idx=idx_alu, mirror_x=True)
    # Steering tie rod (chrome rod from steering stem pitman arm to knuckle)
    add_cylinder(bm, (0.055, -0.50, 0.345), (0.395, -0.585, 0.290), 0.008, 0.008, segs=6, mat_idx=idx_chrome, mirror_x=True)

    # --- Front Brake Discs & Calipers (Clearly visible through hollow sport rims!) ---
    add_cylinder(bm, (0.425, y_axle, z_axle), (0.435, y_axle, z_axle), 0.095, 0.095, segs=18, mat_idx=idx_rotor, mirror_x=True)
    add_box(bm, (0.428, y_axle + 0.068, z_axle + 0.045), (0.036, 0.052, 0.058), idx_caliper,
            rot_euler=(math.radians(-30), 0, 0), mirror_x=True)

    # --- Long-Travel Piggyback Coilover Shocks (Hero mechanical focal point!) ---
    sh_top = Vector((0.168, -0.635, 0.610))
    sh_bot = Vector((0.325, -0.635, 0.242))
    sh_axis = (sh_bot - sh_top)
    sh_u = sh_axis.normalized()
    sh_len = sh_axis.length

    # Upper shock body (anodized gold/black cylinder)
    p_body_end = sh_top + sh_u * (sh_len * 0.56)
    add_cylinder(bm, sh_top, p_body_end, 0.022, 0.022, segs=10, mat_idx=idx_blk, mirror_x=True)
    # Gold preload adjuster collar rings
    add_cylinder(bm, sh_top + sh_u * 0.035, sh_top + sh_u * 0.065, 0.030, 0.030, segs=10, mat_idx=idx_gold, mirror_x=True)
    # Chrome damper shaft running down to lower clevis
    add_cylinder(bm, p_body_end - sh_u * 0.02, sh_bot, 0.009, 0.009, segs=8, mat_idx=idx_chrome, mirror_x=True)
    # Lower spring perch collar
    add_cylinder(bm, sh_bot - sh_u * 0.045, sh_bot - sh_u * 0.030, 0.029, 0.024, segs=10, mat_idx=idx_gold, mirror_x=True)
    # True 3D Helical White Coil Spring!
    add_helical_spring(
        bm,
        sh_top + sh_u * 0.060,
        sh_bot - sh_u * 0.040,
        coil_radius=0.032,
        wire_radius=0.0062,
        turns=8,
        pts_per_turn=9,
        wire_segs=5,
        mat_idx=idx_spring,
        mirror_x=True,
    )

    # Iconic Gold Piggyback Reservoir Cylinder mounted parallel to upper front of each shock
    res_offset = Vector((0.025, -0.048, 0.010))
    res_top = sh_top + res_offset + sh_u * 0.015
    res_bot = sh_top + res_offset + sh_u * 0.145
    add_cylinder(bm, res_top, res_bot, 0.019, 0.019, segs=10, mat_idx=idx_gold, mirror_x=True)
    # Reservoir top bridge connecting to shock eye
    add_cylinder(bm, sh_top + sh_u * 0.02, res_top + sh_u * 0.01, 0.013, 0.013, segs=8, mat_idx=idx_blk, mirror_x=True)
    # Reservoir end cap (black)
    add_cylinder(bm, res_bot, res_bot + sh_u * 0.012, 0.018, 0.014, segs=8, mat_idx=idx_blk, mirror_x=True)

    return finalize_mesh_obj("Suspension_Front", bm, mat_list, collection, sharp_deg=44.0)


# ---------------------------------------------------------------------------
# 5. Rear Cast Aluminum Swingarm, Solid Axle, Drive Chain & Mono-Shock
# ---------------------------------------------------------------------------
def build_rear_suspension(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_dalu = get_mat_idx(mat_list, mats["dark_aluminum"])
    idx_chrome = get_mat_idx(mat_list, mats["chrome"])
    idx_gold = get_mat_idx(mat_list, mats["shock_gold"])
    idx_spring = get_mat_idx(mat_list, mats["shock_spring"])
    idx_rotor = get_mat_idx(mat_list, mats["brake_rotor"])
    idx_caliper = get_mat_idx(mat_list, mats["caliper"])
    idx_chain = get_mat_idx(mat_list, mats["chain"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    y_rear = 0.64
    z_rear = 0.265

    # --- Cast Aluminum Twin-Spar Swingarm ---
    # Pivot housing at Y=+0.17, Z=0.335
    add_cylinder(bm, (-0.15, 0.17, 0.335), (0.15, 0.17, 0.335), 0.032, 0.032, segs=10, mat_idx=idx_alu)
    # Left & Right tapered cast aluminum swingarm beams
    add_tube_path(
        bm,
        [(0.125, 0.17, 0.335), (0.125, 0.40, 0.300), (0.115, 0.62, 0.270)],
        [0.028, 0.024, 0.022], segs=8, mat_idx=idx_alu, mirror_x=True, aspect_z=1.35
    )
    # Eccentric rear axle bearing carrier housing
    add_cylinder(bm, (-0.135, y_rear, z_rear), (0.135, y_rear, z_rear), 0.044, 0.044, segs=14, mat_idx=idx_dalu)

    # --- Rear Solid Chrome/Steel Live Axle (spans hub-to-hub) ---
    add_cylinder(bm, (-0.47, y_rear, z_rear), (0.47, y_rear, z_rear), 0.020, 0.020, segs=12, mat_idx=idx_chrome)
    # Rear splined wheel hubs
    add_cylinder(bm, (0.36, y_rear, z_rear), (0.44, y_rear, z_rear), 0.034, 0.038, segs=10, mat_idx=idx_dalu, mirror_x=True)

    # --- Rear Sprocket (Left +X) & Brake Disc (Right -X) ---
    # Rear sprocket at X=+0.155
    add_cylinder(bm, (0.150, y_rear, z_rear), (0.162, y_rear, z_rear), 0.098, 0.098, segs=18, mat_idx=idx_alu)
    # Drive chain upper & lower runs from countershaft (Y=0.14, Z=0.35) to rear sprocket
    add_box(bm, (0.156, 0.39, 0.388), (0.016, 0.51, 0.016), idx_chain, rot_euler=(math.radians(-6), 0, 0))
    add_box(bm, (0.156, 0.39, 0.242), (0.016, 0.51, 0.016), idx_chain, rot_euler=(math.radians(-13), 0, 0))

    # Rear brake disc at X=-0.155 + caliper
    add_cylinder(bm, (-0.160, y_rear, z_rear), (-0.150, y_rear, z_rear), 0.095, 0.095, segs=18, mat_idx=idx_rotor)
    add_box(bm, (-0.155, y_rear - 0.065, z_rear + 0.055), (0.038, 0.056, 0.052), idx_caliper,
            rot_euler=(math.radians(32), 0, 0))

    # Rear swingarm skid plate (bottom at Z=0.242 so clearance >= 0.24m!)
    add_box(bm, (0.0, 0.50, 0.246), (0.28, 0.26, 0.010), idx_alu)

    # --- Rear Mono-Shock (White Coil Spring + Gold Piggyback Reservoir) ---
    rm_top = Vector((0.0, 0.24, 0.625))
    rm_bot = Vector((0.0, 0.35, 0.295))
    rm_u = (rm_bot - rm_top).normalized()
    rm_len = (rm_bot - rm_top).length

    add_cylinder(bm, rm_top, rm_top + rm_u * (rm_len * 0.55), 0.025, 0.025, segs=10, mat_idx=idx_blk)
    add_cylinder(bm, rm_top + rm_u * (rm_len * 0.50), rm_bot, 0.011, 0.011, segs=8, mat_idx=idx_chrome)
    add_cylinder(bm, rm_top + rm_u * 0.04, rm_top + rm_u * 0.07, 0.035, 0.035, segs=10, mat_idx=idx_gold)
    add_helical_spring(
        bm,
        rm_top + rm_u * 0.065,
        rm_bot - rm_u * 0.045,
        coil_radius=0.036,
        wire_radius=0.0072,
        turns=7,
        pts_per_turn=9,
        wire_segs=5,
        mat_idx=idx_spring,
    )
    # Rear shock piggyback reservoir tucked neatly on left-rear of shock
    add_cylinder(bm, (0.048, 0.28, 0.60), (0.058, 0.37, 0.54), 0.020, 0.020, segs=10, mat_idx=idx_gold)

    return finalize_mesh_obj("Suspension_Rear", bm, mat_list, collection, sharp_deg=44.0)


# ---------------------------------------------------------------------------
# 6. 686cc Single-Cylinder Engine & Swept Stainless Exhaust
# ---------------------------------------------------------------------------
def build_engine_and_exhaust(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_dalu = get_mat_idx(mat_list, mats["dark_aluminum"])
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_exh = get_mat_idx(mat_list, mats["exhaust"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])

    # --- 686cc Crankcase & Side Clutch / Stator Covers ---
    add_box(bm, (0.0, -0.04, 0.385), (0.22, 0.36, 0.21), idx_dalu)
    # Right-side round clutch cover (-X) & Left-side stator cover (+X)
    add_cylinder(bm, (-0.11, -0.05, 0.38), (-0.152, -0.05, 0.38), 0.095, 0.082, segs=14, mat_idx=idx_alu)
    add_cylinder(bm, (-0.11, 0.07, 0.36), (-0.145, 0.07, 0.36), 0.062, 0.055, segs=12, mat_idx=idx_dalu)
    add_cylinder(bm, (0.11, -0.03, 0.38), (0.152, -0.03, 0.38), 0.092, 0.080, segs=14, mat_idx=idx_alu)
    # Countershaft sprocket cover (left +X)
    add_cylinder(bm, (0.11, 0.12, 0.36), (0.155, 0.12, 0.36), 0.052, 0.048, segs=10, mat_idx=idx_dalu)

    # --- Upright 686cc Cylinder Barrel with Cooling Fins & SOHC Head ---
    add_cylinder(bm, (0.0, -0.10, 0.46), (0.0, -0.13, 0.62), 0.075, 0.072, segs=12, mat_idx=idx_dalu)
    # 6 Crisp Horizontal Cooling Fins
    for i in range(6):
        t = i / 5.0
        zf = 0.485 + t * 0.115
        yf = -0.105 - t * 0.022
        add_box(bm, (0.0, yf, zf), (0.185, 0.165, 0.008), idx_alu, rot_euler=(math.radians(8), 0, 0))
    # Cylinder head & valve cover
    add_box(bm, (0.0, -0.135, 0.655), (0.175, 0.175, 0.075), idx_alu, rot_euler=(math.radians(8), 0, 0))
    add_box(bm, (0.0, -0.142, 0.702), (0.145, 0.145, 0.032), idx_dalu, rot_euler=(math.radians(8), 0, 0))

    # Throttle body & under-seat intake airbox
    add_cylinder(bm, (0.0, -0.05, 0.625), (0.0, 0.08, 0.635), 0.034, 0.038, segs=10, mat_idx=idx_blk)
    add_box(bm, (0.0, 0.24, 0.665), (0.21, 0.26, 0.16), idx_blk)

    # --- Swept Brushed Stainless Exhaust Header & Right-Side Sport Muffler (-X) ---
    # Exits front-right of cylinder head, curves around frame, runs back along right side, sweeps up to muffler!
    header_pts = [
        (-0.035, -0.21, 0.635),
        (-0.105, -0.29, 0.600),
        (-0.178, -0.28, 0.525),
        (-0.205, -0.18, 0.480),
        (-0.208, -0.02, 0.485),
        (-0.210, 0.14, 0.525),
        (-0.222, 0.28, 0.578),
        (-0.232, 0.38, 0.625),
    ]
    add_tube_path(bm, header_pts, 0.022, segs=10, mat_idx=idx_exh, cap_start=True, cap_end=True)

    # Matte-black exhaust heat shield along rider leg area
    add_tube_path(
        bm,
        [(-0.214, -0.14, 0.495), (-0.216, 0.02, 0.502), (-0.218, 0.16, 0.540)],
        0.028, segs=8, mat_idx=idx_blk, cap_start=True, cap_end=True
    )

    # Sport Oval/Hexagonal Brushed Stainless Muffler Canister (Clearly visible under right rear fender!)
    muf_pts = [
        (-0.232, 0.37, 0.625),
        (-0.235, 0.42, 0.638),
        (-0.238, 0.72, 0.702),
        (-0.238, 0.75, 0.708),
    ]
    add_tube_path(
        bm, muf_pts, [0.028, 0.054, 0.054, 0.046], segs=10,
        mat_idx=idx_exh, cap_start=True, cap_end=True, aspect_z=1.22
    )
    # Matte-black sport tapered end cap + dark exhaust outlet tip
    add_tube_path(
        bm,
        [(-0.238, 0.745, 0.707), (-0.238, 0.808, 0.720)],
        [0.047, 0.025], segs=10, mat_idx=idx_blk, cap_start=True, cap_end=True, aspect_z=1.18
    )
    add_cylinder(bm, (-0.238, 0.798, 0.718), (-0.238, 0.828, 0.724), 0.017, 0.016, segs=10, mat_idx=idx_dalu)
    # Muffler mounting strap bracket to rear subframe
    add_box(bm, (-0.190, 0.58, 0.708), (0.095, 0.024, 0.014), idx_alu, rot_euler=(0, math.radians(-16), 0))

    return finalize_mesh_obj("Engine_Exhaust", bm, mat_list, collection, sharp_deg=42.0)


# ---------------------------------------------------------------------------
# 7. Cockpit: Ribbed Motocross Saddle, Tapered Handlebars, Gauge & LED Lights
# ---------------------------------------------------------------------------
def build_cockpit_seat_lights(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_seat = get_mat_idx(mat_list, mats["seat"])
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])
    idx_chrome = get_mat_idx(mat_list, mats["chrome"])
    idx_blue = get_mat_idx(mat_list, mats["blue"])
    idx_hl = get_mat_idx(mat_list, mats["headlight"])
    idx_tl = get_mat_idx(mat_list, mats["taillight"])
    idx_lcd = get_mat_idx(mat_list, mats["gauge_lcd"])

    # --- A. Sculpted Matte-Black Gripper Motocross Saddle (Seat height ~0.83 m) ---
    # 7 cross-section stations from front tank junction (Y=-0.06) to rear tail (Y=+0.59)
    seat_stations = [
        # (y, half_width_top, half_width_bot, z_top, z_side, z_bot)
        (-0.06, 0.055, 0.090, 0.858, 0.820, 0.775),
        (0.05,  0.078, 0.115, 0.832, 0.795, 0.755),
        (0.18,  0.098, 0.132, 0.828, 0.792, 0.755),
        (0.32,  0.115, 0.142, 0.832, 0.798, 0.762),
        (0.45,  0.112, 0.138, 0.838, 0.806, 0.775),
        (0.55,  0.095, 0.120, 0.840, 0.812, 0.785),
        (0.60,  0.065, 0.088, 0.832, 0.810, 0.792),
    ]
    seat_rings = []
    for (y, wt, wb, zt, zs, zb) in seat_stations:
        ring = [
            (0.0, y, zt + 0.008),
            (wt * 0.65, y, zt + 0.004),
            (wt, y, zt - 0.012),
            (wb, y, zs),
            (wb * 0.92, y, zb),
            (-wb * 0.92, y, zb),
            (-wb, y, zs),
            (-wt, y, zt - 0.012),
            (-wt * 0.65, y, zt + 0.004),
        ]
        seat_rings.append(ring)
    add_loft_solid(bm, seat_rings, idx_seat, cap_start=True, cap_end=True)

    # 7 Transverse Motocross Gripper Ribs across saddle top
    for i in range(7):
        yr = 0.04 + i * 0.076
        wr = 0.155 + min(i, 4) * 0.015 - max(0, i - 4) * 0.015
        zr = 0.834 + (0.006 if i >= 4 else 0.0)
        add_box(bm, (0.0, yr, zr), (wr, 0.012, 0.008), idx_seat)

    # --- B. Steering Stem, Risers & Tapered Aluminum Motocross Handlebars ---
    # Overall height target: ~1.13 m at handlebar grip/lever tops
    add_cylinder(bm, (0.0, -0.49, 0.34), (0.0, -0.365, 0.915), 0.016, 0.016, segs=10, mat_idx=idx_chrome)
    # Upper clamp & dual aluminum handlebar risers
    add_box(bm, (0.0, -0.365, 0.925), (0.095, 0.045, 0.022), idx_alu)
    add_box(bm, (0.032, -0.360, 0.955), (0.022, 0.034, 0.046), idx_alu, mirror_x=True)

    # Tapered Aluminum Motocross Handlebar (sweeps up and out to X=+-0.39, Z=1.105)
    bar_pts = [
        (0.00, -0.360, 0.968),
        (0.085, -0.360, 0.968),
        (0.165, -0.345, 1.072),
        (0.275, -0.300, 1.095),
        (0.395, -0.245, 1.105),
    ]
    add_tube_path(bm, bar_pts, [0.014, 0.014, 0.013, 0.0115, 0.011], segs=10, mat_idx=idx_alu, mirror_x=True)

    # Handlebar Crossbar + Yamaha Blue/Black Crossbar Pad
    add_cylinder(bm, (-0.165, -0.345, 1.068), (0.165, -0.345, 1.068), 0.008, 0.008, segs=8, mat_idx=idx_alu)
    add_cylinder(bm, (-0.105, -0.345, 1.068), (0.105, -0.345, 1.068), 0.024, 0.024, segs=10, mat_idx=idx_blk)
    add_cylinder(bm, (-0.075, -0.345, 1.068), (0.075, -0.345, 1.068), 0.025, 0.025, segs=10, mat_idx=idx_blue)

    # Ribbed Black Rubber Hand Grips (top surface reaches ~1.125-1.130 m!)
    add_tube_path(
        bm,
        [(0.278, -0.298, 1.095), (0.398, -0.244, 1.106)],
        0.0175, segs=10, mat_idx=idx_blk, mirror_x=True
    )
    # Grip inner flange rings
    add_cylinder(bm, (0.275, -0.300, 1.095), (0.285, -0.295, 1.096), 0.025, 0.025, segs=10, mat_idx=idx_blk, mirror_x=True)

    # Hand Controls: Brake & Clutch Perches, Master Cylinder, Levers, Switch Cube, Thumb Throttle
    # Brake master cylinder (Right -X)
    add_box(bm, (-0.245, -0.312, 1.116), (0.044, 0.036, 0.030), idx_blk, rot_euler=(0, 0, math.radians(-22)))
    # Switch cube (Left +X)
    add_box(bm, (0.252, -0.310, 1.102), (0.038, 0.042, 0.044), idx_blk, rot_euler=(0, 0, math.radians(22)))
    # Aluminum Brake & Clutch Levers (sweeping forward of grips)
    add_tube_path(
        bm,
        [(0.245, -0.335, 1.095), (0.310, -0.330, 1.096), (0.365, -0.295, 1.098)],
        0.006, segs=6, mat_idx=idx_alu, mirror_x=True
    )
    # Thumb throttle paddle (Right -X, rear of grip)
    add_box(bm, (-0.268, -0.270, 1.088), (0.045, 0.016, 0.022), idx_blk, rot_euler=(0, 0, math.radians(15)))

    # Compact Digital Gauge Pod forward of risers
    add_box(bm, (0.0, -0.415, 0.942), (0.110, 0.068, 0.032), idx_blk, rot_euler=(math.radians(34), 0, 0))
    add_box(bm, (0.0, -0.410, 0.955), (0.086, 0.048, 0.008), idx_lcd, rot_euler=(math.radians(34), 0, 0))

    # --- C. Iconic Raptor 700R Twin Angular Recessed "Angry-Eye" LED Headlights ---
    # Prominently tucked under the sharp pointed nose beak so both angry LED eyes read cleanly!
    for s in [1, -1]:
        # Outer matte-black angular housing bezel
        bez_rings = [
            [
                (s * 0.082, -0.715, 0.650),
                (s * 0.222, -0.680, 0.682),
                (s * 0.216, -0.680, 0.726),
                (s * 0.078, -0.715, 0.698),
            ],
            [
                (s * 0.090, -0.808, 0.650),
                (s * 0.228, -0.768, 0.682),
                (s * 0.218, -0.765, 0.722),
                (s * 0.086, -0.805, 0.695),
            ],
        ]
        if s < 0:
            bez_rings = [list(reversed(r)) for r in bez_rings]
        add_loft_solid(bm, bez_rings, idx_blk, cap_start=True, cap_end=True)

        # Bright recessed slanted LED lens inset inside bezel
        led_rings = [
            [
                (s * 0.098, -0.795, 0.658),
                (s * 0.214, -0.758, 0.688),
                (s * 0.206, -0.756, 0.715),
                (s * 0.094, -0.792, 0.689),
            ],
            [
                (s * 0.098, -0.814, 0.658),
                (s * 0.216, -0.774, 0.688),
                (s * 0.208, -0.772, 0.714),
                (s * 0.094, -0.811, 0.689),
            ],
        ]
        if s < 0:
            led_rings = [list(reversed(r)) for r in led_rings]
        add_loft_solid(bm, led_rings, idx_hl, cap_start=True, cap_end=True)

    # --- D. Rear Red LED Taillight ---
    add_box(bm, (0.0, 0.815, 0.782), (0.115, 0.032, 0.034), idx_blk, rot_euler=(math.radians(-12), 0, 0))
    add_box(bm, (0.0, 0.828, 0.782), (0.098, 0.016, 0.024), idx_tl, rot_euler=(math.radians(-12), 0, 0))

    return finalize_mesh_obj("Cockpit_Seat_Lights", bm, mat_list, collection, sharp_deg=40.0)


# ---------------------------------------------------------------------------
# 8. Front Bumper, Rear Grab Bar, Aluminum Nerf Bars, Footpegs & Heel Guards
# ---------------------------------------------------------------------------
def build_bumpers_and_nerf_bars(mats, collection):
    bm = bmesh.new()
    mat_list = []
    idx_blk = get_mat_idx(mat_list, mats["black_plastic"])
    idx_frame = get_mat_idx(mat_list, mats["frame"])
    idx_alu = get_mat_idx(mat_list, mats["aluminum"])
    idx_web = get_mat_idx(mat_list, mats["webbing"])

    # --- A. Aggressive Matte-Black Tubular Aluminum Front Sport Bumper ---
    # Reaches Y = -0.945 (matching ~1.88 m overall length)
    bumper_outer = [
        (0.140, -0.76, 0.32),
        (0.195, -0.87, 0.42),
        (0.240, -0.935, 0.52),
        (0.180, -0.935, 0.635),
        (0.000, -0.930, 0.648),
    ]
    add_tube_path(bm, bumper_outer, 0.016, segs=8, mat_idx=idx_frame, mirror_x=True)
    # Upper mounting struts tying bumper back to front frame
    add_cylinder(bm, (0.165, -0.90, 0.61), (0.145, -0.71, 0.57), 0.013, 0.013, segs=8, mat_idx=idx_frame, mirror_x=True)
    # Horizontal mud-screen grille bars across front bumper
    add_cylinder(bm, (-0.21, -0.932, 0.525), (0.21, -0.932, 0.525), 0.010, 0.010, segs=8, mat_idx=idx_frame)
    add_cylinder(bm, (-0.19, -0.915, 0.465), (0.19, -0.915, 0.465), 0.010, 0.010, segs=8, mat_idx=idx_frame)
    add_cylinder(bm, (-0.17, -0.930, 0.585), (0.17, -0.930, 0.585), 0.010, 0.010, segs=8, mat_idx=idx_frame)
    # Center vertical accent gusset plate
    add_box(bm, (0.0, -0.925, 0.525), (0.045, 0.016, 0.14), idx_alu, rot_euler=(math.radians(-8), 0, 0))

    # --- B. Rear Aluminum Grab Bar (Reaches Y = +0.935) ---
    grab_pts = [
        (0.135, 0.74, 0.735),
        (0.175, 0.85, 0.748),
        (0.145, 0.922, 0.768),
        (0.000, 0.925, 0.772),
    ]
    add_tube_path(bm, grab_pts, 0.014, segs=8, mat_idx=idx_frame, mirror_x=True)

    # --- C. Side Motocross Footpegs, Matte-Black Aluminum Nerf Bars & Heel Guards ---
    # Serrated aluminum footpegs
    add_box(bm, (0.315, 0.08, 0.305), (0.145, 0.052, 0.022), idx_alu, mirror_x=True)
    # Footpeg mounting bracket to lower frame
    add_cylinder(bm, (0.145, 0.08, 0.285), (0.255, 0.08, 0.302), 0.015, 0.014, segs=8, mat_idx=idx_frame, mirror_x=True)

    # Wide Pro-Peg Matte-Black Tubular Nerf Bars (sweeping out to X=+-0.465)
    nerf_pts = [
        (0.145, -0.22, 0.290),
        (0.375, -0.21, 0.305),
        (0.455, -0.14, 0.315),
        (0.465, 0.08, 0.315),
        (0.425, 0.14, 0.315),
        (0.355, 0.08, 0.305),
    ]
    add_tube_path(bm, nerf_pts, 0.016, segs=8, mat_idx=idx_frame, mirror_x=True)

    # Tensioned Yamaha Blue Nerf Bar Net Webbing Straps (separated in Z so zero z-fighting!)
    for y_str in [-0.15, -0.07, 0.01]:
        add_box(bm, (0.315, y_str, 0.305), (0.255, 0.026, 0.004), idx_web, mirror_x=True)
    for x_str in [0.24, 0.33, 0.41]:
        add_box(bm, (x_str, -0.07, 0.311), (0.026, 0.270, 0.004), idx_web, mirror_x=True)

    # Sculpted Matte-Black / Aluminum Heel Guards behind footpegs
    heel_grid = [
        [(0.185, 0.12, 0.310), (0.320, 0.12, 0.312), (0.425, 0.13, 0.318)],
        [(0.190, 0.22, 0.390), (0.315, 0.23, 0.405), (0.415, 0.24, 0.415)],
        [(0.180, 0.31, 0.505), (0.295, 0.32, 0.530), (0.390, 0.32, 0.555)],
    ]
    add_thick_panel(bm, heel_grid, thickness=0.010, mat_idx=idx_blk, mirror_x=True, offset_dir=1.0)
    # Outer aluminum heel guard perimeter hoop
    add_tube_path(
        bm,
        [(0.425, 0.13, 0.318), (0.418, 0.24, 0.420), (0.390, 0.32, 0.560), (0.260, 0.31, 0.565)],
        0.011, segs=6, mat_idx=idx_alu, mirror_x=True
    )

    # Foot Controls: Rear Brake Pedal (Right -X) & Gear Shifter (Left +X)
    add_tube_path(
        bm,
        [(-0.20, 0.05, 0.31), (-0.28, -0.06, 0.325), (-0.33, -0.06, 0.328)],
        0.008, segs=6, mat_idx=idx_alu
    )
    add_tube_path(
        bm,
        [(0.16, 0.02, 0.33), (0.25, -0.08, 0.335), (0.31, -0.08, 0.335)],
        0.007, segs=6, mat_idx=idx_alu
    )

    return finalize_mesh_obj("Bumpers_NerfBars", bm, mat_list, collection, sharp_deg=44.0)


# ---------------------------------------------------------------------------
# Studio Lighting, Backdrop & Fast Lightweight EEVEE Preview Render
# ---------------------------------------------------------------------------
def setup_studio_and_render(scene):
    studio_col = bpy.data.collections.new("Studio")
    scene.collection.children.link(studio_col)

    # World: Crisp balanced light-gray studio ambiance
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_rgba("#D2D8E0")
        bg.inputs["Strength"].default_value = 0.55

    # Seamless Studio Cyclorama Backdrop (Floor + gentle curved sweep behind quad)
    bm = bmesh.new()
    mat_floor = make_material(
        "Mat_StudioFloor", "#CFD5DE", metallic=0.0, roughness=0.78, specular_ior=0.25
    )
    # Build clean circular-ish / wide curved floor sweeping upward in +X/+Y behind hero angle
    # Camera is in (-X, -Y), looking toward (+X, +Y). Put cyclorama wall behind in (+X, +Y).
    w_half = 9.0
    prof_pts = [
        (-5.5, -0.0005),
        (1.8, -0.0005),
        (2.8, 0.14),
        (3.7, 0.55),
        (4.4, 1.35),
        (4.9, 2.55),
        (5.1, 5.20),
    ]
    # Rotate cyclorama by -42 degrees around Z so backdrop sits directly behind the 3/4 camera!
    rot_m = Matrix.Rotation(math.radians(-42), 4, 'Z')
    rows = []
    for (u, z) in prof_pts:
        v_left = bm.verts.new(rot_m @ Vector((-w_half, u, z)))
        v_right = bm.verts.new(rot_m @ Vector((w_half, u, z)))
        rows.append((v_left, v_right))
    for i in range(len(rows) - 1):
        bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))

    finalize_mesh_obj("Studio_Backdrop", bm, [mat_floor], studio_col, sharp_deg=None)

    # Helper to add aimed area lights
    def add_area_light(name, loc, target, energy, size, color_hex="#FFFFFF"):
        ldata = bpy.data.lights.new(name=name, type='AREA')
        ldata.energy = energy
        ldata.size = size
        ldata.color = hex_rgba(color_hex)[:3]
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        studio_col.objects.link(lobj)
        return lobj

    # 3-Point Crisp Studio Area Lighting (balanced for rich Matte Yamaha Racing Blue)
    # Key Light: front-right-high (illuminates Raptor face, blue fenders, white shrouds, gold shocks & exhaust)
    add_area_light("Light_Key", (-3.2, -3.4, 3.3), (0.0, 0.0, 0.55), energy=360.0, size=2.6, color_hex="#FFFBF5")
    # Fill Light: front-left-mid (soft cool fill to keep shadow side clean & readable)
    add_area_light("Light_Fill", (3.6, -2.5, 2.0), (0.0, 0.0, 0.50), energy=190.0, size=3.2, color_hex="#EBF3FF")
    # Rim / Back Light: top-rear (crisp rim separating fenders, handlebars, exhaust & knobby treads)
    add_area_light("Light_Rim", (1.2, 3.4, 2.8), (0.0, 0.0, 0.65), energy=290.0, size=2.4, color_hex="#FFFFFF")

    # 3/4 Front-Right Hero Camera (frames full quad cleanly with margin on all 4 sides!)
    cam_data = bpy.data.cameras.new("HeroCamera")
    cam_data.lens = 50.0
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("HeroCamera", cam_data)
    cam_pos = Vector((-2.58, -2.74, 1.14))
    cam_target = Vector((0.02, -0.02, 0.50))
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat('-Z', 'Y').to_euler()
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    # FAST LIGHTWEIGHT RENDER SETTINGS (Blender 5.3.1 EEVEE)
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.filepath = PREVIEW_PATH

    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 6
    if hasattr(eevee, "use_raytracing"):
        eevee.use_raytracing = False
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True
    if hasattr(eevee, "use_gtao"):
        eevee.use_gtao = False

    # Filmic View Transform
    try:
        scene.view_settings.view_transform = 'Filmic'
    except Exception:
        pass
    try:
        scene.view_settings.look = 'Medium High Contrast'
    except Exception:
        try:
            scene.view_settings.look = 'None'
        except Exception:
            pass
    scene.view_settings.exposure = 0.0

    bpy.ops.render.render(write_still=True)
    if os.path.exists(PREVIEW_PATH):
        shutil.copy2(PREVIEW_PATH, ARTIFACT_PREVIEW_PATH)


# ---------------------------------------------------------------------------
# Diagnostics & Export
# ---------------------------------------------------------------------------
def report_stats(vehicle_col):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))

    print("\n================ YAMAHA RAPTOR 700R MESH STATS ================")
    for obj in vehicle_col.objects:
        if obj.type != 'MESH':
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        total_tris += tris

        mat_w = obj.matrix_world
        obj_min_z = 1e9
        for v in mesh.vertices:
            w = mat_w @ v.co
            min_co.x = min(min_co.x, w.x)
            min_co.y = min(min_co.y, w.y)
            min_co.z = min(min_co.z, w.z)
            max_co.x = max(max_co.x, w.x)
            max_co.y = max(max_co.y, w.y)
            max_co.z = max(max_co.z, w.z)
            obj_min_z = min(obj_min_z, w.z)
        eval_obj.to_mesh_clear()

        loc = obj.location
        print(
            f"  {obj.name:<22s} | tris: {tris:6d} | "
            f"origin: ({loc.x:+.3f}, {loc.y:+.3f}, {loc.z:+.3f}) | minZ: {obj_min_z:+.4f}"
        )

    dims = max_co - min_co
    print("---------------------------------------------------------------")
    print(f"  TOTAL TRIANGLES : {total_tris}")
    print(f"  BOUNDING BOX X  : [{min_co.x:+.4f}, {max_co.x:+.4f}]  Width  = {dims.x:.4f} m")
    print(f"  BOUNDING BOX Y  : [{min_co.y:+.4f}, {max_co.y:+.4f}]  Length = {dims.y:.4f} m")
    print(f"  BOUNDING BOX Z  : [{min_co.z:+.4f}, {max_co.z:+.4f}]  Height = {dims.z:.4f} m")
    print("===============================================================\n")
    return total_tris, min_co, max_co


def export_glb(vehicle_col):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in vehicle_col.objects:
        if obj.type == 'MESH':
            obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
    )
    size_kb = os.path.getsize(GLB_PATH) / 1024.0
    print(f"Exported GLB: {GLB_PATH} ({size_kb:.1f} KB)")


# ---------------------------------------------------------------------------
# Main Entry Point
# ---------------------------------------------------------------------------
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    vehicle_col = bpy.data.collections.new("Yamaha_Raptor_700R")
    scene.collection.children.link(vehicle_col)

    mats = create_materials()

    # 1. Build 4 Separate Rigged Sport ATV Wheels (origins at exact rotational center)
    # Front: narrower ~0.165 m wide, 0.275 m radius
    # Rear:  wider    ~0.240 m wide, 0.265 m radius
    build_atv_wheel("Wheel_FL", (+0.500, -0.640, 0.275), 0.275, 0.165, 0.145, +1, mats, vehicle_col)
    build_atv_wheel("Wheel_FR", (-0.500, -0.640, 0.275), 0.275, 0.165, 0.145, -1, mats, vehicle_col)
    build_atv_wheel("Wheel_RL", (+0.470, +0.640, 0.265), 0.265, 0.240, 0.132, +1, mats, vehicle_col)
    build_atv_wheel("Wheel_RR", (-0.470, +0.640, 0.265), 0.265, 0.240, 0.132, -1, mats, vehicle_col)

    # 2. Build Bodywork, Chassis, Suspension, Engine, Exhaust, Cockpit & Nerf Bars
    build_bodywork_blue(mats, vehicle_col)
    build_bodywork_white(mats, vehicle_col)
    build_chassis_frame(mats, vehicle_col)
    build_front_suspension(mats, vehicle_col)
    build_rear_suspension(mats, vehicle_col)
    build_engine_and_exhaust(mats, vehicle_col)
    build_cockpit_seat_lights(mats, vehicle_col)
    build_bumpers_and_nerf_bars(mats, vehicle_col)

    # 3. Report exact mesh stats & bounding box
    total_tris, min_co, max_co = report_stats(vehicle_col)

    # 4. Export ONLY vehicle meshes to GLB
    export_glb(vehicle_col)

    # 5. Render fast lightweight 720x405 EEVEE hero preview
    setup_studio_and_render(scene)
    print(f"Rendered preview: {PREVIEW_PATH}")
    print(f"Copied artifact : {ARTIFACT_PREVIEW_PATH}")


if __name__ == "__main__":
    main()
