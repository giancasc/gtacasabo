"""
Honda CRF450 Rally (HRC Factory Dakar Rally Raid Motorcycle)
Blender 5.3.1 procedural builder for GTA Casabo.

Coordinate convention:
- Blender Forward = -Y (glTF +Z)
- Blender Up      = +Z (glTF +Y, lowest tire tread at Z = 0.000)
- Blender Left    = +X (glTF +X)

Wheel rigging convention:
- Separate mesh objects named EXACTLY `Wheel_F` and `Wheel_R`
- Each wheel origin placed at its exact rotational center (0.0, y_axle, tire_radius)
"""

import bpy
import bmesh
import math
import os
import shutil
from mathutils import Vector, Matrix, Euler


# ==============================================================================
# PATHS & CONSTANTS
# ==============================================================================
ROOT_DIR = r"c:\Users\pc\Downloads\gtacasabo-main"
ASSET_DIR = os.path.join(ROOT_DIR, "assets", "honda_crf450_rally")
RENDER_DIR = os.path.join(ASSET_DIR, "renders")
GLB_PATH = os.path.join(ROOT_DIR, "assets", "models", "honda_crf450_rally.glb")
PREVIEW_PATH = os.path.join(RENDER_DIR, "preview.png")
ARTIFACT_PREVIEW_PATH = (
    r"C:\Users\pc\.gemini\antigravity\brain\b17bd188-c615-48b3-858b-88640ca80741"
    r"\honda_crf450_rally_preview.png"
)

# Real Honda CRF450 Rally Dakar dimensions (meters)
R_WHEEL_F = 0.355       # 21" front wheel outer knobby radius
R_WHEEL_R = 0.345       # 18" rear wheel outer knobby radius
Y_AXLE_F = -0.755       # Front axle Y (wheelbase = 1.510 m)
Y_AXLE_R = 0.755        # Rear axle Y
Z_AXLE_F = R_WHEEL_F
Z_AXLE_R = R_WHEEL_R

# Fork geometry (27 deg rake)
FORK_X = 0.105
FORK_BOT = Vector((0.0, Y_AXLE_F, Z_AXLE_F))
FORK_TOP = Vector((0.0, -0.395, 1.062))
FORK_DIR = (FORK_TOP - FORK_BOT).normalized()
FORK_LEN = (FORK_TOP - FORK_BOT).length


# ==============================================================================
# SCENE CLEANUP & MATERIALS (Blender 5.3 Principled BSDF)
# ==============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(
    name,
    base_color,
    metallic=0.0,
    roughness=0.5,
    specular=0.5,
    coat_weight=0.0,
    coat_roughness=0.1,
    alpha=1.0,
    emission_color=None,
    emission_strength=0.0,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (300, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = specular
    bsdf.inputs["Coat Weight"].default_value = coat_weight
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    bsdf.inputs["Alpha"].default_value = alpha

    if emission_color is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if alpha < 0.999:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        if hasattr(mat, "use_backface_culling"):
            mat.use_backface_culling = False

    return mat


def create_materials():
    """Create the signature Honda HRC Factory Dakar Rally matte/solid palette."""
    mats = {}
    # Matte Honda Racing Red (#C81D25 -> linear approx)
    mats["hrc_red"] = make_pbr_mat(
        "HRC_Matte_Red", (0.58, 0.018, 0.025), metallic=0.02, roughness=0.42, specular=0.45, coat_weight=0.08, coat_roughness=0.35
    )
    # Matte Crisp White (#EAECEF -> linear approx)
    mats["hrc_white"] = make_pbr_mat(
        "HRC_Matte_White", (0.80, 0.82, 0.85), metallic=0.0, roughness=0.44, specular=0.42, coat_weight=0.06, coat_roughness=0.35
    )
    # Matte HRC Royal Blue (#154296 -> linear approx)
    mats["hrc_blue"] = make_pbr_mat(
        "HRC_Matte_Blue", (0.012, 0.058, 0.30), metallic=0.04, roughness=0.42, specular=0.45, coat_weight=0.08, coat_roughness=0.35
    )
    # Matte Carbon / Rally Tower & Skid Plate
    mats["carbon"] = make_pbr_mat(
        "Matte_Carbon", (0.032, 0.035, 0.038), metallic=0.10, roughness=0.52, specular=0.45
    )
    # Dark Matte Plastic / Rubber Controls / Seat Sides
    mats["dark_plastic"] = make_pbr_mat(
        "Dark_Matte_Plastic", (0.022, 0.023, 0.025), metallic=0.0, roughness=0.68, specular=0.30
    )
    # Aggressive Knobby Rubber Tire
    mats["tire"] = make_pbr_mat(
        "Rally_Tire_Rubber", (0.018, 0.019, 0.020), metallic=0.0, roughness=0.84, specular=0.22
    )
    # Matte-Black Anodized Rims & Clamps
    mats["black_anodized"] = make_pbr_mat(
        "Black_Anodized_Alu", (0.028, 0.030, 0.033), metallic=0.82, roughness=0.34, specular=0.55
    )
    # Showa Factory Gold Anodized Forks & Shock Reservoir
    mats["showa_gold"] = make_pbr_mat(
        "Showa_Gold_Anodized", (0.72, 0.48, 0.11), metallic=0.88, roughness=0.26, specular=0.60
    )
    # Brushed Factory Bronze/Gold Hubs & Engine Covers
    mats["magnesium_bronze"] = make_pbr_mat(
        "Magnesium_Bronze", (0.36, 0.27, 0.18), metallic=0.78, roughness=0.38, specular=0.50
    )
    # Cast Brushed Aluminum Frame / Swingarm / Engine Cylinder
    mats["aluminum"] = make_pbr_mat(
        "Brushed_Aluminum", (0.58, 0.60, 0.63), metallic=0.88, roughness=0.32, specular=0.55
    )
    # Dark Cast Engine Block / Calipers
    mats["engine_dark"] = make_pbr_mat(
        "Engine_Cast_Dark", (0.14, 0.145, 0.155), metallic=0.72, roughness=0.46, specular=0.45
    )
    # Chrome / Polished Steel Fork Sliders & Spokes & Rotors
    mats["chrome"] = make_pbr_mat(
        "Polished_Steel", (0.76, 0.78, 0.80), metallic=0.95, roughness=0.16, specular=0.65
    )
    # Heat-Tinted Titanium / Stainless Exhaust Header & Silencer
    mats["titanium_exhaust"] = make_pbr_mat(
        "Titanium_Exhaust", (0.54, 0.47, 0.39), metallic=0.90, roughness=0.28, specular=0.55
    )
    # Gold Drive Chain & Hardware
    mats["chain_gold"] = make_pbr_mat(
        "Rally_Chain_Gold", (0.64, 0.46, 0.14), metallic=0.85, roughness=0.34, specular=0.55
    )
    # Red Anodized Sprocket / Billet Accents / Shock Spring
    mats["red_anodized"] = make_pbr_mat(
        "Red_Anodized", (0.62, 0.025, 0.028), metallic=0.80, roughness=0.28, specular=0.55
    )
    # Rally Saddle Red Textured Grip
    mats["seat_red"] = make_pbr_mat(
        "Rally_Seat_Red", (0.48, 0.018, 0.022), metallic=0.0, roughness=0.78, specular=0.25
    )
    # Tall Dakar Rally Windscreen (Clear/Lightly-Tinted Polycarbonate)
    mats["windscreen"] = make_pbr_mat(
        "Rally_Windscreen_Glass",
        (0.86, 0.91, 0.96),
        metallic=0.02,
        roughness=0.06,
        specular=0.65,
        coat_weight=0.20,
        coat_roughness=0.05,
        alpha=0.18,
    )
    # Bright White LED Rally Projector Headlights
    mats["led_white"] = make_pbr_mat(
        "LED_Headlight_White",
        (0.96, 0.98, 1.0),
        metallic=0.0,
        roughness=0.10,
        specular=0.6,
        emission_color=(0.95, 0.98, 1.0),
        emission_strength=5.5,
    )
    # Bright Red LED Taillight
    mats["led_red"] = make_pbr_mat(
        "LED_Taillight_Red",
        (0.85, 0.03, 0.02),
        metallic=0.0,
        roughness=0.15,
        specular=0.5,
        emission_color=(1.0, 0.06, 0.03),
        emission_strength=4.0,
    )
    # Roadbook Paper Scroll
    mats["roadbook_paper"] = make_pbr_mat(
        "Roadbook_Paper", (0.86, 0.84, 0.78), metallic=0.0, roughness=0.72, specular=0.20
    )
    # Rally ICO/GPS Digital Display Glow
    mats["gps_screen"] = make_pbr_mat(
        "GPS_Display_LCD",
        (0.06, 0.24, 0.28),
        metallic=0.0,
        roughness=0.18,
        specular=0.5,
        emission_color=(0.20, 0.75, 0.85),
        emission_strength=1.8,
    )
    mats["ico_amber"] = make_pbr_mat(
        "ICO_Display_Amber",
        (0.32, 0.16, 0.02),
        metallic=0.0,
        roughness=0.18,
        specular=0.5,
        emission_color=(1.0, 0.55, 0.10),
        emission_strength=1.6,
    )
    return mats


# ==============================================================================
# BMESH GEOMETRY HELPERS
# ==============================================================================
def ensure_mat_index(mat_list, mat):
    if mat not in mat_list:
        mat_list.append(mat)
    return mat_list.index(mat)


def finalize_bmesh_object(name, bm, mat_list, collection, location=(0.0, 0.0, 0.0), sharp_deg=44.0):
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    # Mark all faces smooth, then split sharp edges so shading is crisp in EEVEE & glTF
    for f in bm.faces:
        f.smooth = True

    sharp_rad = math.radians(sharp_deg)
    sharp_edges = [
        e for e in bm.edges
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > sharp_rad
    ]
    if sharp_edges:
        bmesh.ops.split_edges(bm, edges=sharp_edges)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    collection.objects.link(obj)
    return obj


def assign_mat_to_faces(faces, mat_idx):
    for f in faces:
        if f.is_valid:
            f.material_index = mat_idx


def add_box(bm, center, size, mat_idx, rot_euler=(0.0, 0.0, 0.0), bevel_width=0.0):
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    assign_mat_to_faces(faces, mat_idx)
    if bevel_width > 0.0:
        edges = list({e for f in faces if f.is_valid for e in f.edges})
        bev = bmesh.ops.bevel(
            bm, geom=edges, offset=bevel_width, segments=1, affect="EDGES", clamp_overlap=True
        )
        assign_mat_to_faces(bev.get("faces", []), mat_idx)
    return verts


def add_cylinder_between(bm, p1, p2, r1, r2=None, segs=12, mat_idx=0, cap_ends=True):
    p1 = Vector(p1)
    p2 = Vector(p2)
    if r2 is None:
        r2 = r1
    vec = p2 - p1
    length = vec.length
    if length < 1e-6:
        return []
    mid = (p1 + p2) * 0.5
    rot = Vector((0.0, 0.0, 1.0)).rotation_difference(vec.normalized()).to_matrix().to_4x4()
    mat = Matrix.Translation(mid) @ rot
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
    faces = list({f for v in verts for f in v.link_faces})
    assign_mat_to_faces(faces, mat_idx)
    return verts


def add_revolved_x(bm, profile_rz, segs, mat_idx, x_offset=0.0, closed_profile=True):
    """Revolve a 2D profile [(x_local, radius), ...] around the X axis."""
    rings = []
    n_p = len(profile_rz)
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        ca = math.cos(ang)
        sa = math.sin(ang)
        ring = []
        for x_val, r_val in profile_rz:
            v = bm.verts.new((x_val + x_offset, r_val * ca, r_val * sa))
            ring.append(v)
        rings.append(ring)

    new_faces = []
    j_max = n_p if closed_profile else n_p - 1
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs]
        for j in range(j_max):
            jn = (j + 1) % n_p
            try:
                f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
                new_faces.append(f)
            except ValueError:
                pass
    assign_mat_to_faces(new_faces, mat_idx)
    return new_faces


def add_tube_along_points(bm, points, radii, segs=10, mat_idx=0, cap_start=True, cap_end=True):
    """Sweep a circular cross-section along a polyline of 3D points."""
    pts = [Vector(p) for p in points]
    if isinstance(radii, (int, float)):
        rads = [float(radii)] * len(pts)
    else:
        rads = list(radii)

    n = len(pts)
    if n < 2:
        return []

    rings = []
    prev_up = Vector((0.0, 0.0, 1.0))
    for idx, p in enumerate(pts):
        if idx == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif idx == n - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            t1 = (pts[idx] - pts[idx - 1]).normalized()
            t2 = (pts[idx + 1] - pts[idx]).normalized()
            tang = (t1 + t2)
            tang = tang.normalized() if tang.length > 1e-5 else t1

        if abs(tang.dot(prev_up)) > 0.96:
            prev_up = Vector((1.0, 0.0, 0.0))
        side = tang.cross(prev_up).normalized()
        up = side.cross(tang).normalized()
        prev_up = up

        rad = rads[idx]
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            offset = (side * math.cos(a) + up * math.sin(a)) * rad
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    faces = []
    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                faces.append(bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
            except ValueError:
                pass

    if cap_start:
        try:
            faces.append(bm.faces.new(list(reversed(rings[0]))))
        except ValueError:
            pass
    if cap_end:
        try:
            faces.append(bm.faces.new(rings[-1]))
        except ValueError:
            pass

    assign_mat_to_faces(faces, mat_idx)
    return faces


def add_loft(bm, sections, mat_idx, closed_ring=False, cap_start=True, cap_end=True, mirror_x=False):
    """Loft between a list of 3D point rings. Optionally mirror across X=0."""
    def _build_one(sec_list):
        v_rings = [[bm.verts.new(Vector(p)) for p in ring] for ring in sec_list]
        faces = []
        n_sec = len(v_rings)
        n_pts = len(v_rings[0])
        j_lim = n_pts if closed_ring else n_pts - 1
        for i in range(n_sec - 1):
            r0 = v_rings[i]
            r1 = v_rings[i + 1]
            for j in range(j_lim):
                jn = (j + 1) % n_pts
                try:
                    faces.append(bm.faces.new((r0[j], r0[jn], r1[jn], r1[j])))
                except ValueError:
                    pass
        if closed_ring:
            if cap_start and n_pts >= 3:
                try:
                    faces.append(bm.faces.new(list(reversed(v_rings[0]))))
                except ValueError:
                    pass
            if cap_end and n_pts >= 3:
                try:
                    faces.append(bm.faces.new(v_rings[-1]))
                except ValueError:
                    pass
        assign_mat_to_faces(faces, mat_idx)
        return faces

    all_faces = _build_one(sections)
    if mirror_x:
        mirrored = [[(-p[0], p[1], p[2]) for p in reversed(ring)] for ring in sections]
        all_faces.extend(_build_one(mirrored))
    return all_faces


def add_solid_shell_strip(bm, grid, thickness, mat_idx, mirror_x=False, outward_dir=None):
    """
    Build a thin solid panel from a 2D grid [row][col] of 3D points, extruded inward by thickness.
    outward_dir: optional Vector hint for thickness direction.
    """
    def _build(g):
        rows = len(g)
        cols = len(g[0])
        front = [[bm.verts.new(Vector(p)) for p in row] for row in g]

        # Compute approximate vertex normals
        back = []
        for r in range(rows):
            brow = []
            for c in range(cols):
                p = Vector(g[r][c])
                r_prev = max(0, r - 1)
                r_next = min(rows - 1, r + 1)
                c_prev = max(0, c - 1)
                c_next = min(cols - 1, c + 1)
                dr = Vector(g[r_next][c]) - Vector(g[r_prev][c])
                dc = Vector(g[r][c_next]) - Vector(g[r][c_prev])
                n = dr.cross(dc)
                if n.length < 1e-6:
                    n = Vector((0.0, 1.0, 0.0))
                else:
                    n.normalize()
                if outward_dir is not None and n.dot(outward_dir) < 0:
                    n = -n
                brow.append(bm.verts.new(p - n * thickness))
            back.append(brow)

        faces = []
        # Front & back surfaces
        for r in range(rows - 1):
            for c in range(cols - 1):
                try:
                    faces.append(bm.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c])))
                except ValueError:
                    pass
                try:
                    faces.append(bm.faces.new((back[r][c], back[r + 1][c], back[r + 1][c + 1], back[r][c + 1])))
                except ValueError:
                    pass
        # Perimeter walls
        for c in range(cols - 1):
            try:
                faces.append(bm.faces.new((front[0][c], back[0][c], back[0][c + 1], front[0][c + 1])))
            except ValueError:
                pass
            try:
                faces.append(bm.faces.new((front[-1][c], front[-1][c + 1], back[-1][c + 1], back[-1][c])))
            except ValueError:
                pass
        for r in range(rows - 1):
            try:
                faces.append(bm.faces.new((front[r][0], front[r + 1][0], back[r + 1][0], back[r][0])))
            except ValueError:
                pass
            try:
                faces.append(bm.faces.new((front[r][-1], back[r][-1], back[r + 1][-1], front[r + 1][-1])))
            except ValueError:
                pass

        assign_mat_to_faces(faces, mat_idx)
        return faces

    res = _build(grid)
    if mirror_x:
        m_grid = [[(-p[0], p[1], p[2]) for p in row] for row in grid]
        m_out = Vector((-outward_dir.x, outward_dir.y, outward_dir.z)) if outward_dir is not None else None
        res.extend(_build(m_grid))
    return res


def add_coil_spring(bm, p_bot, p_top, coil_radius, wire_radius, turns=10, segs_per_turn=10, wire_segs=6, mat_idx=0):
    p_bot = Vector(p_bot)
    p_top = Vector(p_top)
    axis = p_top - p_bot
    length = axis.length
    z_dir = axis.normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(z_dir.x) < 0.9 else Vector((0.0, 1.0, 0.0))
    x_dir = ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    total_steps = turns * segs_per_turn
    pts = []
    for i in range(total_steps + 1):
        t = i / total_steps
        ang = 2.0 * math.pi * turns * t
        pt = p_bot + z_dir * (length * t) + (x_dir * math.cos(ang) + y_dir * math.sin(ang)) * coil_radius
        pts.append(pt)
    return add_tube_along_points(bm, pts, wire_radius, segs=wire_segs, mat_idx=mat_idx)


def add_wave_disc(bm, x_pos, r_outer, r_inner, thickness, teeth, mat_idx, wave_amp=0.006, inner_carrier_mat=None):
    """Create a wave-edge brake rotor or toothed sprocket oriented perpendicular to X."""
    n = teeth * 2
    hw = thickness * 0.5
    front_out = []
    front_in = []
    back_out = []
    back_in = []

    for i in range(n):
        ang = 2.0 * math.pi * i / n
        ro = r_outer + (wave_amp if (i % 2 == 0) else -wave_amp)
        ri = r_inner
        ca, sa = math.cos(ang), math.sin(ang)
        front_out.append(bm.verts.new((x_pos + hw, ro * ca, ro * sa)))
        front_in.append(bm.verts.new((x_pos + hw, ri * ca, ri * sa)))
        back_out.append(bm.verts.new((x_pos - hw, ro * ca, ro * sa)))
        back_in.append(bm.verts.new((x_pos - hw, ri * ca, ri * sa)))

    faces = []
    for i in range(n):
        inext = (i + 1) % n
        faces.append(bm.faces.new((front_in[i], front_out[i], front_out[inext], front_in[inext])))
        faces.append(bm.faces.new((back_in[inext], back_out[inext], back_out[i], back_in[i])))
        faces.append(bm.faces.new((front_out[i], back_out[i], back_out[inext], front_out[inext])))
        faces.append(bm.faces.new((front_in[inext], back_in[inext], back_in[i], front_in[i])))
    assign_mat_to_faces(faces, mat_idx)

    # Add 6 mounting carrier spokes connecting disc inner ring to hub
    if inner_carrier_mat is not None:
        n_sp = 6
        r_hub_mount = r_inner * 0.44
        for k in range(n_sp):
            a = 2.0 * math.pi * k / n_sp
            p1 = Vector((x_pos, r_hub_mount * math.cos(a), r_hub_mount * math.sin(a)))
            p2 = Vector((x_pos, (r_inner + 0.006) * math.cos(a), (r_inner + 0.006) * math.sin(a)))
            add_cylinder_between(bm, p1, p2, 0.008, 0.006, segs=6, mat_idx=inner_carrier_mat)


# ==============================================================================
# 1. WHEELS (Wheel_F & Wheel_R — EXACT RIGGING CONVENTION)
# ==============================================================================
def build_rally_wheel(
    name,
    mats,
    collection,
    y_axle,
    outer_radius,
    rim_radius,
    tire_width,
    hub_width,
    rotor_side,
    rotor_radius,
    sprocket_side=None,
    sprocket_radius=0.118,
    spoke_count=24,
):
    """
    Build a spoked Dakar rally wheel centered at local (0,0,0), placed at (0, y_axle, outer_radius).
    Ensures exact outer knobby lug radius == outer_radius so lowest tread touches Z = 0.000!
    """
    bm = bmesh.new()
    mat_list = []

    m_tire = ensure_mat_index(mat_list, mats["tire"])
    m_rim = ensure_mat_index(mat_list, mats["black_anodized"])
    m_hub = ensure_mat_index(mat_list, mats["magnesium_bronze"])
    m_spoke = ensure_mat_index(mat_list, mats["chrome"])
    m_rotor = ensure_mat_index(mat_list, mats["chrome"])
    m_carrier = ensure_mat_index(mat_list, mats["black_anodized"])
    m_sprocket = ensure_mat_index(mat_list, mats["red_anodized"])

    lug_height = 0.015
    carcass_r = outer_radius - lug_height
    hw = tire_width * 0.5
    rim_hw = tire_width * 0.34

    # 1) Tire carcass (revolved profile, 32 radial segs)
    tire_profile = [
        (-rim_hw, rim_radius - 0.006),
        (-hw * 0.88, rim_radius + (carcass_r - rim_radius) * 0.35),
        (-hw, rim_radius + (carcass_r - rim_radius) * 0.68),
        (-hw * 0.82, carcass_r - 0.012),
        (-hw * 0.42, carcass_r - 0.002),
        (0.0, carcass_r),
        (hw * 0.42, carcass_r - 0.002),
        (hw * 0.82, carcass_r - 0.012),
        (hw, rim_radius + (carcass_r - rim_radius) * 0.68),
        (hw * 0.88, rim_radius + (carcass_r - rim_radius) * 0.35),
        (rim_hw, rim_radius - 0.006),
    ]
    add_revolved_x(bm, tire_profile, segs=32, mat_idx=m_tire, closed_profile=True)

    # 2) Aggressive Dakar Desert Knobby Treads (staggered center + side paddles)
    # 32 angular stations; angle = -pi/2 (index 24) guarantees exact lug touch at Z = -outer_radius!
    n_lugs = 32
    for i in range(n_lugs):
        ang = 2.0 * math.pi * i / n_lugs
        ca, sa = math.cos(ang), math.sin(ang)
        radial = Vector((0.0, ca, sa))
        tang = Vector((0.0, -sa, ca))

        if i % 2 == 0:
            # Wide center paddle knob (touches exact outer_radius)
            c_r = carcass_r - 0.003 + (lug_height + 0.003) * 0.5
            # Exact box height so outer face sits right at outer_radius
            knob_h = lug_height + 0.003
            center = radial * (outer_radius - knob_h * 0.5)
            rot_x = ang - math.pi * 0.5
            # Orientation: local Z along radial, local X along wheel X
            mat_rot = Matrix.Rotation(ang, 4, "X")
            # Local Y = radial (ca, sa) when rot around X? Let's build basis explicitly!
            basis = Matrix((
                (1.0, 0.0, 0.0, center.x),
                (0.0, tang.y, radial.y, center.y),
                (0.0, tang.z, radial.z, center.z),
                (0.0, 0.0, 0.0, 1.0),
            ))
            scale = Matrix.Diagonal((tire_width * 0.48, 0.024, knob_h, 1.0))
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=basis @ scale)
            faces = list({f for v in ret["verts"] for f in v.link_faces})
            assign_mat_to_faces(faces, m_tire)
        else:
            # Staggered left & right shoulder aggressive knobs
            for sgn in (-1.0, 1.0):
                shoulder_r = carcass_r - 0.007
                knob_h = lug_height + 0.002
                center = Vector((sgn * hw * 0.64, 0.0, 0.0)) + radial * (shoulder_r + knob_h * 0.5 - 0.003)
                # Slightly canted outward along shoulder
                s_rad = (radial + Vector((sgn * 0.28, 0.0, 0.0))).normalized()
                s_x = tang.cross(s_rad).normalized()
                basis = Matrix((
                    (s_x.x, tang.x, s_rad.x, center.x),
                    (s_x.y, tang.y, s_rad.y, center.y),
                    (s_x.z, tang.z, s_rad.z, center.z),
                    (0.0, 0.0, 0.0, 1.0),
                ))
                scale = Matrix.Diagonal((tire_width * 0.28, 0.026, knob_h, 1.0))
                ret = bmesh.ops.create_cube(bm, size=1.0, matrix=basis @ scale)
                faces = list({f for v in ret["verts"] for f in v.link_faces})
                assign_mat_to_faces(faces, m_tire)

    # 3) Matte-Black Anodized Rim (stepped rally profile)
    rim_profile = [
        (-rim_hw - 0.004, rim_radius + 0.005),
        (-rim_hw - 0.004, rim_radius - 0.012),
        (-rim_hw * 0.55, rim_radius - 0.026),
        (rim_hw * 0.55, rim_radius - 0.026),
        (rim_hw + 0.004, rim_radius - 0.012),
        (rim_hw + 0.004, rim_radius + 0.005),
        (rim_hw * 0.85, rim_radius + 0.005),
        (rim_hw * 0.50, rim_radius - 0.016),
        (-rim_hw * 0.50, rim_radius - 0.016),
        (-rim_hw * 0.85, rim_radius + 0.005),
    ]
    add_revolved_x(bm, rim_profile, segs=32, mat_idx=m_rim, closed_profile=True)

    # 4) Brushed Magnesium/Gold Hub with Spoke Flanges
    hhw = hub_width * 0.5
    hub_profile = [
        (-hhw, 0.018),
        (-hhw, 0.038),
        (-hhw * 0.72, 0.056),
        (-hhw * 0.54, 0.056),
        (-hhw * 0.42, 0.036),
        (hhw * 0.42, 0.036),
        (hhw * 0.54, 0.056),
        (hhw * 0.72, 0.056),
        (hhw, 0.038),
        (hhw, 0.018),
    ]
    add_revolved_x(bm, hub_profile, segs=16, mat_idx=m_hub, closed_profile=True)

    # 5) Laced Wire Spokes (cross-laced alternating left & right flanges)
    flange_x = hhw * 0.63
    flange_r = 0.050
    rim_inner_r = rim_radius - 0.023
    for i in range(spoke_count):
        side = 1.0 if (i % 2 == 0) else -1.0
        a_hub = 2.0 * math.pi * i / spoke_count
        # Cross lacing offset (alternating forward/backward tangency)
        cross_dir = 1.0 if ((i // 2) % 2 == 0) else -1.0
        a_rim = a_hub + cross_dir * 0.34
        p_hub = Vector((side * flange_x, flange_r * math.cos(a_hub), flange_r * math.sin(a_hub)))
        p_rim = Vector((side * 0.006, rim_inner_r * math.cos(a_rim), rim_inner_r * math.sin(a_rim)))
        add_cylinder_between(bm, p_hub, p_rim, 0.0024, 0.0020, segs=4, mat_idx=m_spoke, cap_ends=False)

    # 6) Large Wave Brake Rotor
    rotor_x = rotor_side * (hhw + 0.010)
    add_wave_disc(
        bm,
        x_pos=rotor_x,
        r_outer=rotor_radius,
        r_inner=rotor_radius * 0.68,
        thickness=0.005,
        teeth=12,
        mat_idx=m_rotor,
        wave_amp=0.005,
        inner_carrier_mat=m_carrier,
    )

    # 7) Rear Anodized Sprocket (rear wheel only, left side +X)
    if sprocket_side is not None:
        spr_x = sprocket_side * (hhw + 0.012)
        add_wave_disc(
            bm,
            x_pos=spr_x,
            r_outer=sprocket_radius,
            r_inner=sprocket_radius * 0.66,
            thickness=0.006,
            teeth=22,
            mat_idx=m_sprocket,
            wave_amp=0.006,
            inner_carrier_mat=m_sprocket,
        )

    # Exact bottom normalization so lowest tread vertex is at local Z = -outer_radius
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z + outer_radius) > 1e-6:
        # Uniform radial-YZ shift isn't needed; check if lugs overshot slightly and clamp/scale slightly
        scale_yz = outer_radius / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= scale_yz
            v.co.z *= scale_yz

    obj = finalize_bmesh_object(
        name, bm, mat_list, collection, location=(0.0, y_axle, outer_radius), sharp_deg=42.0
    )
    return obj


# ==============================================================================
# 2. FRONT FORKS, TRIPLE CLAMPS, HANDLEBARS, HANDGUARDS & HIGH FRONT FENDER
# ==============================================================================
def fork_point(x_side, t, forward_offset=0.0):
    """Point along left/right fork tube axis. t=0 at front axle, t=1 at top cap."""
    p = FORK_BOT.lerp(FORK_TOP, t)
    # Normal perpendicular to fork axis pointing forward (-Y, +Z)
    fwd_perp = Vector((0.0, -FORK_DIR.z, FORK_DIR.y)).normalized()
    return Vector((x_side, p.y, p.z)) + fwd_perp * forward_offset


def build_front_forks_steering(mats, collection):
    bm = bmesh.new()
    mat_list = []

    m_gold = ensure_mat_index(mat_list, mats["showa_gold"])
    m_chrome = ensure_mat_index(mat_list, mats["chrome"])
    m_alu = ensure_mat_index(mat_list, mats["aluminum"])
    m_black = ensure_mat_index(mat_list, mats["black_anodized"])
    m_dark = ensure_mat_index(mat_list, mats["dark_plastic"])
    m_white = ensure_mat_index(mat_list, mats["hrc_white"])
    m_red = ensure_mat_index(mat_list, mats["hrc_red"])
    m_red_ano = ensure_mat_index(mat_list, mats["red_anodized"])
    m_caliper = ensure_mat_index(mat_list, mats["engine_dark"])

    # 1) Inverted Showa Factory Forks (Left +X and Right -X)
    for sgn in (-1.0, 1.0):
        x = sgn * FORK_X
        # Lower billet axle lug
        p_lug_b = fork_point(x, -0.025)
        p_lug_t = fork_point(x, 0.085)
        add_cylinder_between(bm, p_lug_b, p_lug_t, 0.028, 0.026, segs=10, mat_idx=m_black)
        # Axle pinch clamp nose
        add_box(bm, (x, Y_AXLE_F - 0.018, Z_AXLE_F), (0.036, 0.048, 0.058), m_black)

        # Chrome inner fork slider
        add_cylinder_between(bm, fork_point(x, 0.07), fork_point(x, 0.44), 0.0235, 0.0235, segs=12, mat_idx=m_chrome)
        # Dust seal ring
        add_cylinder_between(bm, fork_point(x, 0.42), fork_point(x, 0.45), 0.029, 0.029, segs=12, mat_idx=m_dark)
        # Gold anodized Showa outer upper fork tube
        add_cylinder_between(bm, fork_point(x, 0.44), fork_point(x, 0.99), 0.029, 0.028, segs=14, mat_idx=m_gold)
        # Red anodized factory fork adjuster cap
        add_cylinder_between(bm, fork_point(x, 0.99), fork_point(x, 1.02), 0.027, 0.024, segs=12, mat_idx=m_red_ano)

        # Sculpted White Lower Fork Guards (wrapping front & outer face of sliders)
        guard_grid = []
        for idx, t in enumerate((0.04, 0.14, 0.28, 0.41, 0.45)):
            base_p = fork_point(x, t)
            fwd = Vector((0.0, -FORK_DIR.z, FORK_DIR.y)).normalized()
            row = [
                base_p + Vector((-sgn * 0.018, 0.0, 0.0)) + fwd * 0.026,
                base_p + Vector((0.0, 0.0, 0.0)) + fwd * 0.037,
                base_p + Vector((sgn * 0.028, 0.0, 0.0)) + fwd * 0.024,
                base_p + Vector((sgn * 0.033, 0.0, 0.0)) - fwd * 0.008,
            ]
            guard_grid.append(row)
        add_solid_shell_strip(
            bm, guard_grid, thickness=0.007, mat_idx=m_white,
            outward_dir=Vector((sgn * 0.4, -0.8, 0.3)).normalized()
        )

    # Front axle shaft connecting both fork lugs through Wheel_F
    add_cylinder_between(
        bm, (-FORK_X - 0.015, Y_AXLE_F, Z_AXLE_F), (FORK_X + 0.015, Y_AXLE_F, Z_AXLE_F),
        0.013, 0.013, segs=10, mat_idx=m_chrome
    )

    # Front Brake Caliper (Left side +X, mounted behind left fork leg clamping rotor)
    add_box(bm, (0.072, Y_AXLE_F + 0.11, Z_AXLE_F + 0.085), (0.048, 0.085, 0.068), m_caliper, rot_euler=(0.45, 0.0, 0.0))
    add_cylinder_between(
        bm, (FORK_X, Y_AXLE_F + 0.02, Z_AXLE_F + 0.03), (0.082, Y_AXLE_F + 0.09, Z_AXLE_F + 0.075),
        0.012, 0.010, segs=8, mat_idx=m_black
    )

    # 2) Upper & Lower CNC Billet Triple Clamps + Steering Stem
    for t_clamp, h_clamp, m_clamp in ((0.67, 0.044, m_alu), (0.93, 0.028, m_alu)):
        pc = fork_point(0.0, t_clamp)
        p_stem = fork_point(0.0, t_clamp, forward_offset=-0.035)
        # Main bridge bar
        add_box(bm, (0.0, (pc.y + p_stem.y) * 0.5, (pc.z + p_stem.z) * 0.5),
                (FORK_X * 2.0 + 0.064, 0.078, h_clamp), m_clamp, rot_euler=(-0.47, 0.0, 0.0))
        # Clamp collars around forks
        for sgn in (-1.0, 1.0):
            add_cylinder_between(
                bm, fork_point(sgn * FORK_X, t_clamp - 0.025), fork_point(sgn * FORK_X, t_clamp + 0.025),
                0.036, 0.036, segs=12, mat_idx=m_clamp
            )

    # Steering stem shaft (passes inside frame headstock)
    stem_bot = fork_point(0.0, 0.65, forward_offset=-0.036)
    stem_top = fork_point(0.0, 0.96, forward_offset=-0.036)
    add_cylinder_between(bm, stem_bot, stem_top, 0.020, 0.020, segs=10, mat_idx=m_red_ano)

    # 3) Handlebar Risers, Wide Tapered Rally Handlebars, Grips, Levers & Handguards
    p_uc = fork_point(0.0, 0.94, forward_offset=-0.015)
    for sgn in (-1.0, 1.0):
        add_cylinder_between(
            bm, (sgn * 0.052, p_uc.y, p_uc.z), (sgn * 0.058, p_uc.y + 0.025, p_uc.z + 0.088),
            0.015, 0.016, segs=8, mat_idx=m_black
        )

    # Tapered Renthal-style rally handlebar (width ~0.79m, handguards bring total to ~0.85m)
    bar_pts = [
        (-0.390, -0.295, 1.135),
        (-0.260, -0.335, 1.130),
        (-0.145, -0.365, 1.118),
        (-0.065, -0.378, 1.102),
        (0.065, -0.378, 1.102),
        (0.145, -0.365, 1.118),
        (0.260, -0.335, 1.130),
        (0.390, -0.295, 1.135),
    ]
    bar_rads = [0.011, 0.0115, 0.013, 0.0145, 0.0145, 0.013, 0.0115, 0.011]
    add_tube_along_points(bm, bar_pts, bar_rads, segs=10, mat_idx=m_black)

    # Crossbar & foam bar pad
    add_cylinder_between(bm, (-0.135, -0.365, 1.135), (0.135, -0.365, 1.135), 0.008, 0.008, segs=8, mat_idx=m_alu)
    add_cylinder_between(bm, (-0.095, -0.365, 1.135), (0.095, -0.365, 1.135), 0.021, 0.021, segs=10, mat_idx=m_red)

    # Grips, Switch Cubes (Roadbook switches!), Levers, Master Cylinders & Wrap-Around Dakar Handguards
    for sgn in (-1.0, 1.0):
        # Black textured waffle grip
        add_cylinder_between(
            bm, (sgn * 0.265, -0.333, 1.131), (sgn * 0.392, -0.294, 1.135),
            0.0165, 0.0165, segs=10, mat_idx=m_dark
        )
        # Rally switch pod (roadbook thumb controls)
        add_box(bm, (sgn * 0.240, -0.342, 1.134), (0.036, 0.044, 0.046), m_dark)
        # Brake/Clutch master cylinder & lever
        add_box(bm, (sgn * 0.215, -0.368, 1.148), (0.032, 0.040, 0.028), m_black)
        lever_pts = [
            (sgn * 0.215, -0.382, 1.132),
            (sgn * 0.275, -0.395, 1.130),
            (sgn * 0.350, -0.372, 1.126),
        ]
        add_tube_along_points(bm, lever_pts, [0.006, 0.0055, 0.007], segs=6, mat_idx=m_alu)

        # Wrap-around Dakar Handguard aluminum spine bar (reaches X = +-0.425 -> total width = 0.85m!)
        hg_spine = [
            (sgn * 0.175, -0.362, 1.124),
            (sgn * 0.215, -0.435, 1.132),
            (sgn * 0.340, -0.440, 1.136),
            (sgn * 0.422, -0.392, 1.138),
            (sgn * 0.422, -0.320, 1.136),
            (sgn * 0.392, -0.294, 1.135),
        ]
        add_tube_along_points(bm, hg_spine, 0.0085, segs=6, mat_idx=m_alu)

        # Sculpted White/Red Dakar Handguard wind deflector shield
        hg_grid = [
            [
                (sgn * 0.220, -0.442, 1.090),
                (sgn * 0.310, -0.452, 1.084),
                (sgn * 0.395, -0.428, 1.095),
                (sgn * 0.426, -0.355, 1.106),
            ],
            [
                (sgn * 0.220, -0.448, 1.134),
                (sgn * 0.310, -0.460, 1.136),
                (sgn * 0.398, -0.435, 1.138),
                (sgn * 0.426, -0.355, 1.136),
            ],
            [
                (sgn * 0.225, -0.432, 1.176),
                (sgn * 0.312, -0.442, 1.186),
                (sgn * 0.392, -0.415, 1.178),
                (sgn * 0.418, -0.348, 1.164),
            ],
        ]
        add_solid_shell_strip(
            bm, hg_grid, thickness=0.007, mat_idx=m_white,
            outward_dir=Vector((sgn * 0.3, -1.0, 0.0)).normalized()
        )
        # Red rally accent trim on upper handguard lip
        add_box(bm, (sgn * 0.315, -0.452, 1.165), (0.125, 0.014, 0.022), m_red, rot_euler=(0.0, 0.0, -sgn * 0.14))

    # 4) High-Mount Sculpted Red Dakar Front Mudguard (bolted under lower triple clamp)
    # Clears front tire top (Z = 0.710) cleanly and stays below rally nose chin (Z = 0.84)
    fender_stations = [
        # (y, z_center, half_w, drop_edge)
        (-0.43, 0.755, 0.068, 0.028),
        (-0.52, 0.795, 0.080, 0.026),
        (-0.66, 0.808, 0.082, 0.024),
        (-0.80, 0.800, 0.074, 0.022),
        (-0.92, 0.782, 0.060, 0.018),
        (-1.00, 0.764, 0.036, 0.012),
    ]
    fender_grid = []
    for y, zc, hw, de in fender_stations:
        fender_grid.append([
            (-hw, y, zc - de),
            (-hw * 0.58, y, zc - de * 0.22),
            (0.0, y, zc),
            (hw * 0.58, y, zc - de * 0.22),
            (hw, y, zc - de),
        ])
    add_solid_shell_strip(bm, fender_grid, thickness=0.010, mat_idx=m_red, outward_dir=Vector((0.0, 0.0, 1.0)))

    # Small mounting collar under lower triple clamp attaching fender solidly
    add_box(bm, (0.0, -0.525, 0.808), (0.115, 0.065, 0.028), m_black)

    obj = finalize_bmesh_object("FrontForks_Steering", bm, mat_list, collection, sharp_deg=42.0)
    return obj


# ==============================================================================
# 3. DAKAR RALLY NAVIGATION TOWER, FAIRING, TWIN LED HEADLIGHTS & WINDSCREEN
# ==============================================================================
def build_rally_tower_fairing(mats, collection):
    bm = bmesh.new()
    mat_list = []

    m_red = ensure_mat_index(mat_list, mats["hrc_red"])
    m_white = ensure_mat_index(mat_list, mats["hrc_white"])
    m_blue = ensure_mat_index(mat_list, mats["hrc_blue"])
    m_carbon = ensure_mat_index(mat_list, mats["carbon"])
    m_dark = ensure_mat_index(mat_list, mats["dark_plastic"])
    m_alu = ensure_mat_index(mat_list, mats["aluminum"])
    m_glass = ensure_mat_index(mat_list, mats["windscreen"])
    m_led = ensure_mat_index(mat_list, mats["led_white"])
    m_chrome = ensure_mat_index(mat_list, mats["chrome"])
    m_paper = ensure_mat_index(mat_list, mats["roadbook_paper"])
    m_gps = ensure_mat_index(mat_list, mats["gps_screen"])
    m_ico = ensure_mat_index(mat_list, mats["ico_amber"])

    # 1) Sculpted Tall Upright Dakar Front Fairing Shell
    # Built as 3 color-blocked continuous zones:
    # - Central White Dakar Front Mask (houses twin stacked LED headlights)
    # - Left & Right Matte Red Sculpted Side Fairing Cheeks sweeping seamlessly to the fuel tank
    # - Left & Right HRC Royal Blue diagonal side trim panels
    # Central White Front Mask (Z = 0.835 to 1.185)
    mask_grid = [
        [(-0.088, -0.715, 0.835), (-0.045, -0.742, 0.832), (0.0, -0.752, 0.830), (0.045, -0.742, 0.832), (0.088, -0.715, 0.835)],
        [(-0.118, -0.732, 0.925), (-0.062, -0.775, 0.925), (0.0, -0.790, 0.925), (0.062, -0.775, 0.925), (0.118, -0.732, 0.925)],
        [(-0.128, -0.722, 1.025), (-0.068, -0.768, 1.028), (0.0, -0.782, 1.030), (0.068, -0.768, 1.028), (0.128, -0.722, 1.025)],
        [(-0.126, -0.695, 1.115), (-0.068, -0.738, 1.122), (0.0, -0.750, 1.125), (0.068, -0.738, 1.122), (0.126, -0.695, 1.115)],
        [(-0.120, -0.662, 1.178), (-0.062, -0.702, 1.186), (0.0, -0.714, 1.190), (0.062, -0.702, 1.186), (0.120, -0.662, 1.178)],
    ]
    add_solid_shell_strip(bm, mask_grid, thickness=0.018, mat_idx=m_white, outward_dir=Vector((0.0, -1.0, 0.1)).normalized())

    # Upper & Mid Red Side Fairing Cheeks (mirrored +X and -X), sweeping seamlessly into front tanks!
    cheek_red_grid = [
        [(0.088, -0.715, 0.835), (0.145, -0.640, 0.835), (0.188, -0.545, 0.842), (0.214, -0.440, 0.850)],
        [(0.118, -0.732, 0.925), (0.168, -0.650, 0.925), (0.198, -0.550, 0.922), (0.212, -0.445, 0.918)],
        [(0.128, -0.722, 1.025), (0.166, -0.640, 1.018), (0.184, -0.545, 0.998), (0.186, -0.450, 0.968)],
        [(0.126, -0.695, 1.115), (0.152, -0.625, 1.092), (0.156, -0.545, 1.055), (0.142, -0.470, 1.005)],
        [(0.120, -0.662, 1.178), (0.136, -0.605, 1.150), (0.136, -0.545, 1.108), (0.118, -0.495, 1.055)],
    ]
    add_solid_shell_strip(bm, cheek_red_grid, thickness=0.016, mat_idx=m_red, mirror_x=True, outward_dir=Vector((0.8, -0.5, 0.1)).normalized())

    # Lower Side HRC Royal Blue Accent Panel (flows directly into tank blue lower stripe)
    cheek_blue_grid = [
        [(0.086, -0.700, 0.775), (0.142, -0.620, 0.755), (0.186, -0.525, 0.745), (0.212, -0.435, 0.745)],
        [(0.088, -0.715, 0.835), (0.145, -0.640, 0.835), (0.188, -0.545, 0.842), (0.214, -0.440, 0.850)],
    ]
    add_solid_shell_strip(bm, cheek_blue_grid, thickness=0.016, mat_idx=m_blue, mirror_x=True, outward_dir=Vector((0.8, -0.4, -0.1)).normalized())

    # Lower matte-carbon chin fairing baffle underneath headlight nose
    add_box(bm, (0.0, -0.675, 0.822), (0.175, 0.125, 0.022), m_carbon, rot_euler=(0.12, 0.0, 0.0))

    # 2) Twin Vertically-Stacked Bright White LED Rally Projector Headlights
    # Recessed black matte headlight bezel housing
    add_box(bm, (0.0, -0.758, 0.992), (0.124, 0.056, 0.215), m_carbon, rot_euler=(-0.09, 0.0, 0.0), bevel_width=0.010)
    for z_light, y_light in ((0.935, -0.788), (1.045, -0.778)):
        # Chrome/dark projector barrel
        add_cylinder_between(
            bm, (0.0, y_light + 0.028, z_light - 0.003), (0.0, y_light - 0.008, z_light + 0.002),
            0.044, 0.042, segs=16, mat_idx=m_dark
        )
        # Chrome inner reflector ring
        add_cylinder_between(
            bm, (0.0, y_light + 0.010, z_light - 0.001), (0.0, y_light - 0.009, z_light + 0.002),
            0.038, 0.036, segs=16, mat_idx=m_chrome
        )
        # Bright emissive white LED projector core lens
        add_cylinder_between(
            bm, (0.0, y_light + 0.002, z_light), (0.0, y_light - 0.012, z_light + 0.002),
            0.030, 0.026, segs=16, mat_idx=m_led
        )

    # 3) Tall Upright Clear/Lightly-Tinted Dakar Rally Windscreen (reaches overall height ~1.44m!)
    ws_rows = [
        # (y_center, z, half_w, curve_back)
        (-0.710, 1.155, 0.142, 0.068),
        (-0.690, 1.225, 0.138, 0.064),
        (-0.658, 1.300, 0.126, 0.056),
        (-0.618, 1.375, 0.106, 0.044),
        (-0.578, 1.440, 0.072, 0.026),
    ]
    ws_grid = []
    for yc, z, hw, cb in ws_rows:
        ws_grid.append([
            (-hw, yc + cb, z - 0.012),
            (-hw * 0.56, yc + cb * 0.30, z - 0.004),
            (0.0, yc, z),
            (hw * 0.56, yc + cb * 0.30, z - 0.004),
            (hw, yc + cb, z - 0.012),
        ])
    add_solid_shell_strip(bm, ws_grid, thickness=0.006, mat_idx=m_glass, outward_dir=Vector((0.0, -1.0, 0.3)).normalized())

    # Matte-black windscreen lower trim strip & mounting bolts
    for sgn in (-1.0, 1.0):
        for bx, by, bz in ((sgn * 0.115, -0.668, 1.175), (sgn * 0.118, -0.650, 1.235)):
            add_box(bm, (bx, by, bz), (0.012, 0.012, 0.012), m_dark)

    # 4) Matte-Carbon Dakar Navigation Tower (mounted solidly to headstock & visible behind windscreen!)
    for sgn in (-1.0, 1.0):
        # Main carbon structural side tower plate
        tower_pts = [
            (sgn * 0.065, -0.445, 0.875),
            (sgn * 0.078, -0.615, 0.905),
            (sgn * 0.088, -0.635, 1.185),
            (sgn * 0.080, -0.575, 1.325),
            (sgn * 0.072, -0.515, 1.300),
            (sgn * 0.068, -0.535, 1.060),
            (sgn * 0.056, -0.425, 0.975),
        ]
        # Build extruded carbon tower truss via box struts for authentic lightweight rally look
        add_cylinder_between(bm, (sgn * 0.048, -0.425, 0.880), (sgn * 0.082, -0.625, 0.920), 0.012, 0.012, segs=6, mat_idx=m_carbon)
        add_cylinder_between(bm, (sgn * 0.048, -0.395, 0.975), (sgn * 0.082, -0.610, 1.160), 0.012, 0.011, segs=6, mat_idx=m_carbon)
        add_cylinder_between(bm, (sgn * 0.082, -0.625, 0.920), (sgn * 0.082, -0.615, 1.210), 0.013, 0.012, segs=6, mat_idx=m_carbon)
        add_cylinder_between(bm, (sgn * 0.082, -0.615, 1.210), (sgn * 0.076, -0.565, 1.335), 0.011, 0.010, segs=6, mat_idx=m_carbon)
        add_cylinder_between(bm, (sgn * 0.082, -0.615, 1.060), (sgn * 0.135, -0.625, 1.055), 0.008, 0.008, segs=6, mat_idx=m_carbon)

    # Crossbars of navigation tower
    add_cylinder_between(bm, (-0.084, -0.615, 1.150), (0.084, -0.615, 1.150), 0.010, 0.010, segs=8, mat_idx=m_alu)
    add_cylinder_between(bm, (-0.080, -0.585, 1.265), (0.080, -0.585, 1.265), 0.009, 0.009, segs=8, mat_idx=m_alu)
    add_cylinder_between(bm, (-0.082, -0.625, 0.935), (0.082, -0.625, 0.935), 0.011, 0.011, segs=8, mat_idx=m_carbon)

    # Authentic Rally Roadbook Holder (angled toward rider, clearly visible behind windscreen!)
    rb_center = (0.0, -0.602, 1.215)
    rb_tilt = (0.52, 0.0, 0.0)
    # Main matte-aluminum/carbon roadbook box
    add_box(bm, rb_center, (0.168, 0.058, 0.116), m_carbon, rot_euler=rb_tilt, bevel_width=0.006)
    # White rolled paper map visible on rider-facing face
    add_box(bm, (0.0, -0.575, 1.226), (0.142, 0.010, 0.094), m_paper, rot_euler=rb_tilt)
    # Subtle dark printed route lines on the paper
    for dz in (-0.022, 0.0, 0.022):
        add_box(bm, (0.0, -0.568, 1.226 + dz), (0.120, 0.004, 0.005), m_dark, rot_euler=rb_tilt)
    # Side manual scroll knobs (left & right)
    for sgn in (-1.0, 1.0):
        add_cylinder_between(
            bm, (sgn * 0.084, -0.602, 1.238), (sgn * 0.108, -0.602, 1.238),
            0.012, 0.013, segs=8, mat_idx=m_dark
        )
        add_cylinder_between(
            bm, (sgn * 0.084, -0.612, 1.188), (sgn * 0.108, -0.612, 1.188),
            0.012, 0.013, segs=8, mat_idx=m_dark
        )

    # Dual Digital Rally ICO / GPS Tripmaster Instruments above roadbook
    add_box(bm, (0.044, -0.578, 1.335), (0.072, 0.032, 0.054), m_dark, rot_euler=(0.45, 0.0, 0.0))
    add_box(bm, (0.044, -0.562, 1.340), (0.058, 0.006, 0.038), m_gps, rot_euler=(0.45, 0.0, 0.0))
    add_box(bm, (-0.044, -0.578, 1.335), (0.072, 0.032, 0.054), m_dark, rot_euler=(0.45, 0.0, 0.0))
    add_box(bm, (-0.044, -0.562, 1.340), (0.058, 0.006, 0.038), m_ico, rot_euler=(0.45, 0.0, 0.0))

    # Compact Rally Sentinel Antenna / GPS puck on top of tower
    add_cylinder_between(bm, (0.0, -0.592, 1.370), (0.0, -0.592, 1.402), 0.022, 0.020, segs=10, mat_idx=m_dark)

    obj = finalize_bmesh_object("RallyTower_Fairing", bm, mat_list, collection, sharp_deg=42.0)
    return obj


# ==============================================================================
# 4. DUAL LONG-RANGE DAKAR FUEL TANKS, RALLY SADDLE & REAR TAIL/RACK
# ==============================================================================
def build_bodywork_tanks_seat(mats, collection):
    bm = bmesh.new()
    mat_list = []

    m_red = ensure_mat_index(mat_list, mats["hrc_red"])
    m_white = ensure_mat_index(mat_list, mats["hrc_white"])
    m_blue = ensure_mat_index(mat_list, mats["hrc_blue"])
    m_carbon = ensure_mat_index(mat_list, mats["carbon"])
    m_dark = ensure_mat_index(mat_list, mats["dark_plastic"])
    m_alu = ensure_mat_index(mat_list, mats["aluminum"])
    m_black = ensure_mat_index(mat_list, mats["black_anodized"])
    m_seat = ensure_mat_index(mat_list, mats["seat_red"])
    m_led_r = ensure_mat_index(mat_list, mats["led_red"])

    # 1) DUAL FRONT LONG-RANGE DAKAR FUEL TANKS (Smoothly sculpted with crisp HRC tri-color stripes!)
    # 9 smooth stations along Y with 9-point cross-sections so HRC Red / White / Royal Blue bands flow cleanly!
    tank_specs = [
        # (y, x_in, x_out_bot, z_bot, z_blue_top, z_white_top, x_out_max, z_top, x_in_top)
        (-0.46, 0.105, 0.178, 0.640, 0.745, 0.850, 0.214, 0.915, 0.068),
        (-0.39, 0.108, 0.196, 0.595, 0.720, 0.855, 0.232, 0.968, 0.064),
        (-0.31, 0.110, 0.205, 0.572, 0.695, 0.855, 0.240, 0.996, 0.062),
        (-0.22, 0.110, 0.205, 0.568, 0.680, 0.850, 0.238, 1.006, 0.060),
        (-0.12, 0.106, 0.192, 0.580, 0.675, 0.848, 0.220, 0.994, 0.058),
        (-0.02, 0.100, 0.170, 0.605, 0.685, 0.852, 0.194, 0.976, 0.060),
        (0.07,  0.095, 0.146, 0.642, 0.705, 0.860, 0.162, 0.958, 0.064),
        (0.16,  0.092, 0.124, 0.692, 0.742, 0.872, 0.132, 0.938, 0.068),
    ]

    for sgn in (1.0, -1.0):
        v_rings = []
        for y, xi, xob, zb, zbt, zwt, xom, zt, xit in tank_specs:
            # 8 points around cross-section in consistent order:
            # 0: inner-bot, 1: outer-bot, 2: outer-blue-top, 3: outer-mid-white,
            # 4: outer-white-top, 5: outer-red-shoulder, 6: inner-top, 7: inner-mid
            pts = [
                (sgn * xi, y, zb + 0.025),
                (sgn * xob, y, zb),
                (sgn * (xob * 0.4 + xom * 0.6), y, zbt),
                (sgn * xom, y, (zbt + zwt) * 0.5),
                (sgn * (xom * 0.92), y, zwt),
                (sgn * (xom * 0.74), y, zt - 0.024),
                (sgn * xit, y, zt),
                (sgn * xi, y, (zb + zt) * 0.52),
            ]
            v_rings.append([bm.verts.new(Vector(p)) for p in pts])

        n_sec = len(v_rings)
        n_p = len(v_rings[0])
        for i in range(n_sec - 1):
            r0, r1 = v_rings[i], v_rings[i + 1]
            for j in range(n_p):
                jn = (j + 1) % n_p
                quad = (r0[j], r0[jn], r1[jn], r1[j]) if sgn > 0 else (r0[jn], r0[j], r1[j], r1[jn])
                f = bm.faces.new(quad)
                # Crisp strip-based HRC tri-color livery (no checkerboard!):
                # j=1 -> Lower HRC Royal Blue stripe
                # j=2,3 -> Mid Crisp White Dakar flank
                # j=4,5,6 -> Upper Honda Racing Red tank shoulder & top
                if j == 1:
                    f.material_index = m_blue
                elif j in (2, 3):
                    f.material_index = m_white
                elif j == 0:
                    f.material_index = m_carbon
                else:
                    f.material_index = m_red
        # End caps
        c0 = bm.faces.new(list(reversed(v_rings[0])) if sgn > 0 else v_rings[0])
        c0.material_index = m_red
        c1 = bm.faces.new(v_rings[-1] if sgn > 0 else list(reversed(v_rings[-1])))
        c1.material_index = m_white

    # Central Matte-Carbon Airbox / Tank Spine Bridge connecting left & right front tanks
    spine_sections = [
        [(-0.070, -0.40, 0.940), (0.070, -0.40, 0.940), (0.064, -0.40, 0.995), (0.0, -0.40, 1.005), (-0.064, -0.40, 0.995)],
        [(-0.068, -0.24, 0.945), (0.068, -0.24, 0.945), (0.064, -0.24, 1.012), (0.0, -0.24, 1.022), (-0.064, -0.24, 1.012)],
        [(-0.065, -0.08, 0.925), (0.065, -0.08, 0.925), (0.062, -0.08, 0.985), (0.0, -0.08, 0.995), (-0.062, -0.08, 0.985)],
    ]
    add_loft(bm, spine_sections, mat_idx=m_carbon, closed_ring=True, cap_start=True, cap_end=True)

    # Dual Black Billet Dakar Fuel Filler Caps on top of left & right front tanks
    for sgn in (-1.0, 1.0):
        add_cylinder_between(
            bm, (sgn * 0.125, -0.27, 0.995), (sgn * 0.130, -0.27, 1.022),
            0.028, 0.026, segs=12, mat_idx=m_black
        )
        # Fuel vent breather stub
        add_cylinder_between(
            bm, (sgn * 0.130, -0.27, 1.022), (sgn * 0.125, -0.29, 1.045),
            0.005, 0.005, segs=6, mat_idx=m_dark
        )

    # Radiator air intake grilles recessed at front inner faces of front tanks
    for sgn in (-1.0, 1.0):
        for z_vane in (0.68, 0.72, 0.76, 0.80):
            add_box(bm, (sgn * 0.138, -0.462, z_vane), (0.068, 0.018, 0.012), m_dark, rot_euler=(0.35, 0.0, sgn * 0.25))

    # 2) TWIN REAR AUXILIARY DAKAR SIDE FUEL TANK PODS (Smoothly sculpted with crisp HRC trim!)
    rear_pod_specs = [
        # (y, x_in, x_out_bot, z_bot, x_out_mid, z_mid, x_out_top, z_top)
        (0.15, 0.088, 0.124, 0.700, 0.134, 0.815, 0.112, 0.936),
        (0.26, 0.090, 0.156, 0.715, 0.178, 0.830, 0.138, 0.942),
        (0.40, 0.092, 0.180, 0.732, 0.200, 0.845, 0.152, 0.948),
        (0.56, 0.092, 0.182, 0.752, 0.198, 0.858, 0.148, 0.948),
        (0.70, 0.086, 0.156, 0.785, 0.170, 0.872, 0.128, 0.942),
        (0.84, 0.072, 0.105, 0.830, 0.116, 0.886, 0.095, 0.930),
    ]
    for sgn in (1.0, -1.0):
        v_rings = []
        for y, xi, xob, zb, xom, zm, xot, zt in rear_pod_specs:
            pts = [
                (sgn * xi, y, zb + 0.015),
                (sgn * xob, y, zb),
                (sgn * (xob * 0.3 + xom * 0.7), y, zb + (zm - zb) * 0.42),
                (sgn * xom, y, zm),
                (sgn * xot, y, zt - 0.032),
                (sgn * (xi * 0.4 + xot * 0.6), y, zt),
                (sgn * xi, y, zt - 0.005),
                (sgn * xi, y, zm),
            ]
            v_rings.append([bm.verts.new(Vector(p)) for p in pts])

        n_sec = len(v_rings)
        n_p = len(v_rings[0])
        for i in range(n_sec - 1):
            r0, r1 = v_rings[i], v_rings[i + 1]
            for j in range(n_p):
                jn = (j + 1) % n_p
                quad = (r0[j], r0[jn], r1[jn], r1[j]) if sgn > 0 else (r0[jn], r0[j], r1[j], r1[jn])
                f = bm.faces.new(quad)
                if j == 1:
                    f.material_index = m_blue
                elif j in (2, 3):
                    f.material_index = m_white
                elif j in (4, 5):
                    f.material_index = m_red
                else:
                    f.material_index = m_carbon
        c0 = bm.faces.new(list(reversed(v_rings[0])) if sgn > 0 else v_rings[0])
        c0.material_index = m_white
        c1 = bm.faces.new(v_rings[-1] if sgn > 0 else list(reversed(v_rings[-1])))
        c1.material_index = m_white

    # Rear auxiliary tank filler cap on left pod (+X)
    add_cylinder_between(bm, (0.125, 0.56, 0.945), (0.128, 0.56, 0.968), 0.022, 0.020, segs=10, mat_idx=m_black)

    # 3) SLIM RALLY SADDLE (Seat height = 0.960 m at rider dip!)
    seat_specs = [
        # (y, half_w_top, half_w_bot, z_bot, z_top)
        (-0.10, 0.056, 0.064, 0.965, 1.008),
        (0.04,  0.072, 0.082, 0.935, 0.976),
        (0.20,  0.086, 0.096, 0.920, 0.960),  # Rider dip: exact 0.960 m seat height!
        (0.38,  0.088, 0.096, 0.925, 0.968),
        (0.54,  0.082, 0.090, 0.932, 0.976),
        (0.65,  0.068, 0.076, 0.938, 0.972),
    ]
    seat_sections = []
    for y, hwt, hwb, zb, zt in seat_specs:
        seat_sections.append([
            (-hwb, y, zb),
            (-hwt, y, zt - 0.012),
            (0.0, y, zt),
            (hwt, y, zt - 0.012),
            (hwb, y, zb),
        ])
    seat_faces = add_loft(bm, seat_sections, mat_idx=m_seat, closed_ring=True, cap_start=True, cap_end=True)
    for f in seat_faces:
        # Dark grip side panels on lower seat flanks
        if abs(f.normal.x) > 0.72:
            f.material_index = m_dark

    # Subtle traction grip ribs across rally seat
    for y_rib in (0.10, 0.18, 0.26, 0.34, 0.42, 0.50):
        add_box(bm, (0.0, y_rib, 0.965 if y_rib < 0.30 else 0.972), (0.125, 0.012, 0.008), m_dark)

    # 4) REAR RALLY MUDGUARD, ALUMINUM TAIL RACK, TOOL PACK & RED LED TAILLIGHT
    # Rear red fender sweeping cleanly to Y = +1.10 (matching rear tire trailing edge!)
    rf_stations = [
        (0.62, 0.938, 0.095, 0.022),
        (0.76, 0.932, 0.092, 0.020),
        (0.90, 0.916, 0.082, 0.018),
        (1.02, 0.892, 0.064, 0.015),
        (1.10, 0.870, 0.042, 0.010),
    ]
    rf_grid = []
    for y, zc, hw, de in rf_stations:
        rf_grid.append([
            (-hw, y, zc - de),
            (-hw * 0.55, y, zc - de * 0.2),
            (0.0, y, zc),
            (hw * 0.55, y, zc - de * 0.2),
            (hw, y, zc - de),
        ])
    add_solid_shell_strip(bm, rf_grid, thickness=0.010, mat_idx=m_red, outward_dir=Vector((0.0, 0.0, 1.0)))

    # Under-fender black mud inner splash guard (prevents any see-through gap above rear wheel!)
    add_box(bm, (0.0, 0.42, 0.77), (0.155, 0.38, 0.018), m_dark, rot_euler=(0.35, 0.0, 0.0))

    # Compact Rally Aluminum Tail Luggage Rack & Strapped Emergency Tool Pack
    add_box(bm, (0.0, 0.79, 0.958), (0.195, 0.26, 0.012), m_black, bevel_width=0.004)
    for sgn in (-1.0, 1.0):
        add_cylinder_between(bm, (sgn * 0.082, 0.69, 0.925), (sgn * 0.085, 0.69, 0.958), 0.008, 0.008, segs=6, mat_idx=m_alu)
        add_cylinder_between(bm, (sgn * 0.075, 0.88, 0.915), (sgn * 0.085, 0.88, 0.958), 0.008, 0.008, segs=6, mat_idx=m_alu)

    # Strapped matte-black rally tool bag on tail rack
    add_box(bm, (0.0, 0.79, 1.002), (0.165, 0.195, 0.076), m_dark, bevel_width=0.016)
    for y_st in (0.74, 0.84):
        add_box(bm, (0.0, y_st, 1.003), (0.172, 0.016, 0.080), m_red)

    # Compact Rear Rally Taillight & Plate Bracket
    add_box(bm, (0.0, 1.03, 0.858), (0.082, 0.048, 0.030), m_dark, rot_euler=(0.35, 0.0, 0.0))
    add_box(bm, (0.0, 1.055, 0.864), (0.068, 0.014, 0.020), m_led_r, rot_euler=(0.25, 0.0, 0.0))
    # Angled compact rally tail plate/reflector flap
    add_box(bm, (0.0, 1.052, 0.805), (0.095, 0.008, 0.082), m_dark, rot_euler=(-0.55, 0.0, 0.0))

    obj = finalize_bmesh_object("Bodywork_Tanks_Seat", bm, mat_list, collection, sharp_deg=42.0)
    return obj


# ==============================================================================
# 5. CHASSIS, ENGINE, WRAP-AROUND SKID PLATE, SWINGARM, EXHAUST & DRIVE
# ==============================================================================
def build_chassis_engine_drivetrain(mats, collection):
    bm = bmesh.new()
    mat_list = []

    m_alu = ensure_mat_index(mat_list, mats["aluminum"])
    m_carbon = ensure_mat_index(mat_list, mats["carbon"])
    m_dark = ensure_mat_index(mat_list, mats["dark_plastic"])
    m_eng = ensure_mat_index(mat_list, mats["engine_dark"])
    m_bronze = ensure_mat_index(mat_list, mats["magnesium_bronze"])
    m_gold = ensure_mat_index(mat_list, mats["showa_gold"])
    m_red_ano = ensure_mat_index(mat_list, mats["red_anodized"])
    m_chrome = ensure_mat_index(mat_list, mats["chrome"])
    m_ti = ensure_mat_index(mat_list, mats["titanium_exhaust"])
    m_chain = ensure_mat_index(mat_list, mats["chain_gold"])
    m_black = ensure_mat_index(mat_list, mats["black_anodized"])

    # 1) Twin-Spar Aluminum Perimeter Frame
    # Steering headstock tube
    hs_bot = fork_point(0.0, 0.68, forward_offset=-0.036)
    hs_top = fork_point(0.0, 0.91, forward_offset=-0.036)
    add_cylinder_between(bm, hs_bot, hs_top, 0.030, 0.030, segs=12, mat_idx=m_alu)

    # Front downtube splitting into dual lower cradle rails
    add_cylinder_between(bm, hs_bot, (0.0, -0.35, 0.62), 0.022, 0.020, segs=8, mat_idx=m_alu)
    for sgn in (-1.0, 1.0):
        # Main extruded aluminum perimeter spar (headstock -> around cylinder -> swingarm pivot)
        spar_pts = [
            (sgn * 0.036, hs_top.y + 0.02, hs_top.z - 0.03),
            (sgn * 0.115, -0.22, 0.84),
            (sgn * 0.132, -0.02, 0.72),
            (sgn * 0.128, 0.15, 0.56),
            (sgn * 0.126, 0.16, 0.43),
        ]
        add_tube_along_points(bm, spar_pts, [0.020, 0.024, 0.025, 0.024, 0.022], segs=8, mat_idx=m_alu)

        # Lower engine cradle rail (sits inside skid plate at Z >= 0.365)
        cradle_pts = [
            (sgn * 0.012, -0.35, 0.62),
            (sgn * 0.082, -0.28, 0.385),
            (sgn * 0.095, 0.08, 0.380),
            (sgn * 0.122, 0.16, 0.43),
        ]
        add_tube_along_points(bm, cradle_pts, 0.015, segs=6, mat_idx=m_alu)

        # Cast aluminum swingarm pivot plate
        add_box(bm, (sgn * 0.124, 0.16, 0.49), (0.024, 0.085, 0.185), m_alu, bevel_width=0.005)

        # Bolted Aluminum Rear Subframe (upper & lower stays supporting seat & rear tanks)
        add_cylinder_between(bm, (sgn * 0.115, 0.14, 0.67), (sgn * 0.082, 0.84, 0.91), 0.013, 0.011, segs=6, mat_idx=m_alu)
        add_cylinder_between(bm, (sgn * 0.115, 0.16, 0.50), (sgn * 0.088, 0.56, 0.81), 0.012, 0.010, segs=6, mat_idx=m_alu)

    # Frame cross-bridges
    add_cylinder_between(bm, (-0.125, 0.16, 0.45), (0.125, 0.16, 0.45), 0.018, 0.018, segs=10, mat_idx=m_chrome)
    add_cylinder_between(bm, (-0.115, 0.15, 0.77), (0.115, 0.15, 0.77), 0.018, 0.018, segs=8, mat_idx=m_alu)

    # 2) HEAVY-DUTY CARBON/ALUMINUM WRAP-AROUND DAKAR BASH / SKID PLATE
    # Ground clearance = EXACTLY 0.340 m!
    skid_stations = [
        # (y, half_w_bot, half_w_side, z_bot, z_side_top)
        (-0.45, 0.068, 0.115, 0.595, 0.635),  # Front nose guard curving up in front of engine
        (-0.37, 0.095, 0.150, 0.425, 0.555),
        (-0.27, 0.118, 0.168, 0.345, 0.525),
        (-0.10, 0.124, 0.168, 0.345, 0.515),  # Flat belly pan -> bottom shell face at Z = 0.340!
        (0.08,  0.118, 0.160, 0.348, 0.495),
        (0.20,  0.092, 0.128, 0.370, 0.450),
    ]
    skid_grid = []
    for y, hwb, hws, zb, zst in skid_stations:
        skid_grid.append([
            (-hws, y, zst),
            (-hws * 0.94, y, (zb + zst) * 0.48),
            (-hwb, y, zb + 0.008),
            (0.0, y, zb),
            (hwb, y, zb + 0.008),
            (hws * 0.94, y, (zb + zst) * 0.48),
            (hws, y, zst),
        ])
    add_solid_shell_strip(bm, skid_grid, thickness=0.010, mat_idx=m_carbon, outward_dir=Vector((0.0, -0.2, -1.0)).normalized())

    # Brushed aluminum reinforcement ribs & front rally water-tank cap detail on skid plate
    for sgn in (-1.0, 1.0):
        add_box(bm, (sgn * 0.072, -0.35, 0.455), (0.016, 0.022, 0.18), m_alu, rot_euler=(0.68, 0.0, 0.0))
    # Integrated lower rally emergency water-tank filler cap on left front skid wing
    add_cylinder_between(bm, (0.148, -0.26, 0.465), (0.172, -0.26, 0.478), 0.016, 0.014, segs=8, mat_idx=m_red_ano)

    # 3) 450cc LIQUID-COOLED SINGLE-CYLINDER DOHC ENGINE & TWIN RADIATORS
    # Main crankcase block
    add_box(bm, (0.0, -0.02, 0.495), (0.195, 0.255, 0.185), m_eng, bevel_width=0.018)
    # Right-side (-X) Bronze/Magnesium Clutch Cover & Outer Ring
    add_cylinder_between(bm, (-0.095, -0.04, 0.475), (-0.136, -0.04, 0.475), 0.088, 0.078, segs=16, mat_idx=m_bronze)
    add_cylinder_between(bm, (-0.134, -0.04, 0.475), (-0.148, -0.04, 0.475), 0.062, 0.058, segs=14, mat_idx=m_black)
    # Left-side (+X) Stator / Ignition Cover & Sprocket Cover
    add_cylinder_between(bm, (0.095, -0.06, 0.475), (0.134, -0.06, 0.475), 0.082, 0.074, segs=16, mat_idx=m_bronze)
    add_box(bm, (0.115, 0.055, 0.475), (0.045, 0.095, 0.105), m_eng, bevel_width=0.010)
    # Silver Aluminum Cylinder Barrel (tilted slightly forward)
    add_cylinder_between(bm, (0.0, -0.06, 0.56), (0.0, -0.10, 0.71), 0.078, 0.074, segs=12, mat_idx=m_alu)
    # Cylinder Head & Magnesium/Dark DOHC Valve Cover
    add_box(bm, (0.0, -0.11, 0.745), (0.148, 0.145, 0.085), m_alu, rot_euler=(-0.18, 0.0, 0.0), bevel_width=0.012)
    add_box(bm, (0.0, -0.12, 0.798), (0.132, 0.125, 0.036), m_bronze, rot_euler=(-0.18, 0.0, 0.0), bevel_width=0.008)
    # Throttle body & airbox intake boot
    add_cylinder_between(bm, (0.0, -0.04, 0.74), (0.0, 0.14, 0.81), 0.036, 0.044, segs=10, mat_idx=m_dark)
    # Twin side aluminum radiators tucked neatly behind front tank shrouds
    for sgn in (-1.0, 1.0):
        add_box(bm, (sgn * 0.118, -0.32, 0.735), (0.038, 0.115, 0.195), m_alu, rot_euler=(-0.22, 0.0, sgn * 0.20))
        # Black silicone coolant hose to cylinder
        hose_pts = [(sgn * 0.110, -0.28, 0.64), (sgn * 0.115, -0.18, 0.59), (sgn * 0.075, -0.12, 0.58)]
        add_tube_along_points(bm, hose_pts, 0.012, segs=6, mat_idx=m_dark)

    # 4) CAST ALUMINUM SWINGARM & SHOWA PRO-LINK REAR MONO-SHOCK
    for sgn in (-1.0, 1.0):
        # Sculpted tapered hollow-cast swingarm beam
        sw_sections = [
            [(sgn * 0.085, 0.16, 0.410), (sgn * 0.125, 0.16, 0.410), (sgn * 0.125, 0.16, 0.490), (sgn * 0.085, 0.16, 0.490)],
            [(sgn * 0.095, 0.34, 0.382), (sgn * 0.132, 0.34, 0.382), (sgn * 0.132, 0.34, 0.468), (sgn * 0.095, 0.34, 0.468)],
            [(sgn * 0.098, 0.56, 0.348), (sgn * 0.128, 0.56, 0.348), (sgn * 0.128, 0.56, 0.422), (sgn * 0.098, 0.56, 0.422)],
            [(sgn * 0.098, 0.755, 0.318), (sgn * 0.124, 0.755, 0.318), (sgn * 0.124, 0.755, 0.376), (sgn * 0.098, 0.755, 0.376)],
        ]
        if sgn < 0:
            sw_sections = [list(reversed(r)) for r in sw_sections]
        add_loft(bm, sw_sections, mat_idx=m_alu, closed_ring=True, cap_start=True, cap_end=True)

        # Red anodized chain adjuster axle block
        add_box(bm, (sgn * 0.114, Y_AXLE_R + 0.015, Z_AXLE_R), (0.028, 0.042, 0.044), m_red_ano)

    # Swingarm cross-bridge & rear axle shaft
    add_box(bm, (0.0, 0.255, 0.435), (0.195, 0.095, 0.068), m_alu)
    add_cylinder_between(bm, (-0.132, Y_AXLE_R, Z_AXLE_R), (0.132, Y_AXLE_R, Z_AXLE_R), 0.014, 0.014, segs=10, mat_idx=m_chrome)

    # Rear brake caliper on right side (-X) above rear rotor
    add_box(bm, (-0.088, Y_AXLE_R - 0.055, Z_AXLE_R + 0.110), (0.046, 0.075, 0.055), m_eng)

    # Pro-Link lower suspension linkage
    add_cylinder_between(bm, (0.0, 0.14, 0.365), (0.0, 0.30, 0.360), 0.016, 0.016, segs=6, mat_idx=m_alu)
    add_cylinder_between(bm, (0.0, 0.29, 0.360), (0.0, 0.31, 0.425), 0.016, 0.014, segs=6, mat_idx=m_alu)

    # Showa Factory Rear Mono-Shock (Gold body + Red helical coil spring!)
    sh_top = Vector((0.0, 0.155, 0.785))
    sh_bot = Vector((0.0, 0.275, 0.395))
    # Gold upper shock body & piggyback nitrogen reservoir
    add_cylinder_between(bm, sh_top, sh_top.lerp(sh_bot, 0.48), 0.024, 0.024, segs=12, mat_idx=m_gold)
    add_cylinder_between(bm, (0.045, 0.18, 0.76), (0.055, 0.22, 0.66), 0.020, 0.020, segs=10, mat_idx=m_gold)
    # Chrome damper shaft
    add_cylinder_between(bm, sh_top.lerp(sh_bot, 0.45), sh_bot, 0.011, 0.011, segs=8, mat_idx=m_chrome)
    # Red anodized preload collar rings
    add_cylinder_between(bm, sh_top.lerp(sh_bot, 0.20), sh_top.lerp(sh_bot, 0.25), 0.036, 0.036, segs=12, mat_idx=m_red_ano)
    # Bright Red Helical Coil Spring
    add_coil_spring(
        bm, sh_top.lerp(sh_bot, 0.86), sh_top.lerp(sh_bot, 0.24),
        coil_radius=0.037, wire_radius=0.0068, turns=9, segs_per_turn=10, wire_segs=6, mat_idx=m_red_ano
    )

    # 5) RIGHT-SIDE (-X) TITANIUM EXHAUST HEADER & BIG HRC RALLY SILENCER CANISTER
    header_pts = [
        (-0.015, -0.175, 0.695),
        (-0.075, -0.265, 0.670),
        (-0.145, -0.275, 0.615),
        (-0.172, -0.180, 0.535),
        (-0.175, -0.020, 0.470),
        (-0.175, 0.150, 0.475),
        (-0.185, 0.320, 0.535),
        (-0.195, 0.410, 0.585),
    ]
    add_tube_along_points(bm, header_pts, 0.022, segs=10, mat_idx=m_ti)
    # Matte-carbon exhaust header heat shield
    add_box(bm, (-0.188, -0.05, 0.485), (0.014, 0.18, 0.055), m_carbon, rot_euler=(0.22, 0.0, 0.0))

    # Big Sculpted Hexagonal/Oval HRC Rally Silencer Canister (right side -X, upswept along tail!)
    sil_p0 = Vector((-0.198, 0.395, 0.575))
    sil_p1 = Vector((-0.208, 0.835, 0.748))
    sil_dir = (sil_p1 - sil_p0).normalized()
    sil_up = Vector((0.0, -sil_dir.z, sil_dir.y)).normalized()
    sil_side = sil_dir.cross(sil_up).normalized()

    # Cross-section profile of chunky rally muffler (hex-oval)
    sil_profile = [
        (-0.044, -0.032), (0.0, -0.056), (0.044, -0.032),
        (0.048, 0.034), (0.0, 0.058), (-0.048, 0.034),
    ]
    sil_secs = []
    for t, scale in ((0.0, 0.65), (0.09, 1.0), (0.86, 1.04), (0.94, 0.96)):
        c = sil_p0.lerp(sil_p1, t)
        ring = [c + sil_side * (sx * scale) + sil_up * (sy * scale) for sx, sy in sil_profile]
        sil_secs.append(ring)
    add_loft(bm, sil_secs, mat_idx=m_ti, closed_ring=True, cap_start=True, cap_end=True)

    # Matte-carbon angled rally silencer end-cap & dark recessed exhaust outlet
    cap_secs = []
    for t, scale in ((0.92, 0.98), (1.03, 0.72)):
        c = sil_p0.lerp(sil_p1, t)
        ring = [c + sil_side * (sx * scale) + sil_up * (sy * scale) for sx, sy in sil_profile]
        cap_secs.append(ring)
    add_loft(bm, cap_secs, mat_idx=m_carbon, closed_ring=True, cap_start=True, cap_end=True)
    add_cylinder_between(bm, sil_p1 - sil_dir * 0.01, sil_p1 + sil_dir * 0.035, 0.024, 0.022, segs=10, mat_idx=m_dark)
    # Silencer mounting strap to subframe
    add_cylinder_between(bm, (-0.195, 0.66, 0.73), (-0.105, 0.66, 0.85), 0.010, 0.010, segs=6, mat_idx=m_carbon)

    # 6) LEFT-SIDE (+X) DRIVE CHAIN, CHAIN GUIDE, FOOTPEGS, PEDALS & FOLDED SIDE STAND
    chain_x = 0.088
    # Countershaft front sprocket
    add_cylinder_between(bm, (chain_x - 0.006, 0.06, 0.465), (chain_x + 0.006, 0.06, 0.465), 0.042, 0.042, segs=12, mat_idx=m_eng)
    # Exact upper & lower tangent runs of gold roller drive chain to rear sprocket (0.088, 0.755, 0.345, R=0.118)
    add_tube_along_points(bm, [(chain_x, 0.06, 0.507), (chain_x, 0.755, 0.463)], 0.010, segs=6, mat_idx=m_chain)
    add_tube_along_points(bm, [(chain_x, 0.06, 0.423), (chain_x, 0.755, 0.227)], 0.010, segs=6, mat_idx=m_chain)
    # Black upper swingarm chain slider & lower rear chain guide block
    add_box(bm, (chain_x, 0.29, 0.486), (0.024, 0.16, 0.016), m_dark, rot_euler=(-0.07, 0.0, 0.0))
    add_box(bm, (chain_x, 0.58, 0.275), (0.034, 0.092, 0.060), m_dark, rot_euler=(-0.25, 0.0, 0.0))

    # Wide Rally Footpegs (Left +X and Right -X), Rear Brake Pedal (-X) & Gear Shifter (+X)
    for sgn in (-1.0, 1.0):
        # Bracket bolted to frame lower pivot
        add_box(bm, (sgn * 0.148, 0.145, 0.410), (0.045, 0.036, 0.044), m_alu)
        # Wide serrated steel rally footpeg
        add_box(bm, (sgn * 0.215, 0.145, 0.410), (0.096, 0.052, 0.022), m_chrome)
    # Rear brake pedal (-X)
    add_cylinder_between(bm, (-0.145, 0.14, 0.41), (-0.175, -0.02, 0.415), 0.008, 0.007, segs=6, mat_idx=m_alu)
    add_box(bm, (-0.195, -0.03, 0.420), (0.042, 0.024, 0.016), m_red_ano)
    # Gear shift lever (+X)
    add_cylinder_between(bm, (0.135, 0.04, 0.43), (0.165, -0.09, 0.42), 0.007, 0.007, segs=6, mat_idx=m_alu)
    add_cylinder_between(bm, (0.165, -0.09, 0.42), (0.205, -0.09, 0.42), 0.009, 0.009, segs=6, mat_idx=m_red_ano)

    # Compact Tucked Rally Side Stand (folded cleanly along left side +X so bike stands upright!)
    add_cylinder_between(bm, (0.142, 0.17, 0.41), (0.168, 0.54, 0.47), 0.012, 0.009, segs=6, mat_idx=m_black)
    add_box(bm, (0.170, 0.555, 0.472), (0.032, 0.042, 0.012), m_black, rot_euler=(0.15, 0.0, 0.0))

    obj = finalize_bmesh_object("Chassis_Engine_Drivetrain", bm, mat_list, collection, sharp_deg=44.0)
    return obj


# ==============================================================================
# STUDIO RENDER SETUP (FAST LIGHTWEIGHT BLENDER 5.3 EEVEE)
# ==============================================================================
def setup_studio_and_render(vehicle_objs):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"

    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 6
    if hasattr(eevee, "use_raytracing"):
        eevee.use_raytracing = False
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True

    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    # Filmic color management
    scene.view_settings.view_transform = "Filmic"
    if hasattr(scene.view_settings, "look"):
        try:
            scene.view_settings.look = "Medium High Contrast"
        except Exception:
            scene.view_settings.look = "None"
    scene.view_settings.exposure = -0.10

    # Clean light-gray studio world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.72, 0.74, 0.78, 1.0)
        bg.inputs["Strength"].default_value = 0.48

    studio_col = bpy.data.collections.new("Studio_RenderOnly")
    scene.collection.children.link(studio_col)

    # Wide seamless curved light-gray studio cyclorama (Z = -0.0005)
    bm = bmesh.new()
    cyc_yz = [(-6.0, -0.0005), (2.4, -0.0005), (3.4, 0.26), (4.2, 0.85), (4.8, 1.85), (5.0, 5.20)]
    rows = [[bm.verts.new((x, y, z)) for x in (-14.0, 14.0)] for y, z in cyc_yz]
    for i in range(len(rows) - 1):
        f = bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    floor_mesh = bpy.data.meshes.new("StudioFloor")
    bm.to_mesh(floor_mesh)
    bm.free()
    floor_mat = make_pbr_mat("Studio_Floor_Mat", (0.64, 0.67, 0.71), metallic=0.0, roughness=0.84, specular=0.22)
    floor_mesh.materials.append(floor_mat)
    floor_obj = bpy.data.objects.new("StudioFloor", floor_mesh)
    studio_col.objects.link(floor_obj)

    # 3-Point Studio Area Lights (Key, Fill, Rim)
    def add_area_light(name, loc, target, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        studio_col.objects.link(lobj)
        return lobj

    target_center = (0.0, -0.02, 0.72)
    # Key light (front-right 3/4, warm crisp)
    add_area_light("KeyLight", (-2.9, -2.7, 2.7), target_center, energy=240.0, size=2.4, color=(1.0, 0.98, 0.95))
    # Fill light (front-left, cool soft)
    add_area_light("FillLight", (3.2, -1.9, 1.9), target_center, energy=125.0, size=3.0, color=(0.92, 0.96, 1.0))
    # Rim light (rear-top, crisp edge separation on tall windscreen & tanks)
    add_area_light("RimLight", (1.8, 3.0, 2.5), target_center, energy=170.0, size=2.2, color=(1.0, 0.99, 0.97))

    # Hero 3/4 Front-Right Camera framing the whole Dakar motorcycle cleanly (tires to tall windscreen!)
    cam_data = bpy.data.cameras.new("HeroCamera")
    cam_data.lens = 48.0
    cam_data.clip_start = 0.05
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new("HeroCamera", cam_data)
    cam_loc = Vector((-3.25, -2.62, 1.22))
    cam_target = Vector((0.0, -0.02, 0.70))
    cam_obj.location = cam_loc
    cam_obj.rotation_euler = (cam_target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    os.makedirs(RENDER_DIR, exist_ok=True)
    scene.render.filepath = PREVIEW_PATH
    bpy.ops.render.render(write_still=True)

    # Copy preview PNG to artifact directory
    os.makedirs(os.path.dirname(ARTIFACT_PREVIEW_PATH), exist_ok=True)
    shutil.copy2(PREVIEW_PATH, ARTIFACT_PREVIEW_PATH)


# ==============================================================================
# STATS & GLB EXPORT
# ==============================================================================
def print_stats_and_export(vehicle_objs):
    bpy.context.view_layer.update()

    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))

    print("\n================ HONDA CRF450 RALLY STATS ================")
    for obj in vehicle_objs:
        mesh = obj.data
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        total_tris += tris

        # World-space bounding box from actual vertices
        mw = obj.matrix_world
        omin = Vector((1e9, 1e9, 1e9))
        omax = Vector((-1e9, -1e9, -1e9))
        for v in mesh.vertices:
            wco = mw @ v.co
            omin.x = min(omin.x, wco.x)
            omin.y = min(omin.y, wco.y)
            omin.z = min(omin.z, wco.z)
            omax.x = max(omax.x, wco.x)
            omax.y = max(omax.y, wco.y)
            omax.z = max(omax.z, wco.z)

        min_co.x = min(min_co.x, omin.x)
        min_co.y = min(min_co.y, omin.y)
        min_co.z = min(min_co.z, omin.z)
        max_co.x = max(max_co.x, omax.x)
        max_co.y = max(max_co.y, omax.y)
        max_co.z = max(max_co.z, omax.z)

        print(
            f"  {obj.name:28s} | tris: {tris:5d} | "
            f"origin: ({obj.location.x:+.3f}, {obj.location.y:+.3f}, {obj.location.z:+.3f}) | "
            f"Z: [{omin.z:.4f}, {omax.z:.4f}]"
        )

    dims = max_co - min_co
    print("----------------------------------------------------------")
    print(f"  TOTAL TRIANGLES : {total_tris}")
    print(f"  BBOX MIN (X,Y,Z): ({min_co.x:.4f}, {min_co.y:.4f}, {min_co.z:.4f})")
    print(f"  BBOX MAX (X,Y,Z): ({max_co.x:.4f}, {max_co.y:.4f}, {max_co.z:.4f})")
    print(f"  DIMENSIONS (m)  : Width(X)={dims.x:.3f}, Length(Y)={dims.y:.3f}, Height(Z)={dims.z:.3f}")
    print("==========================================================\n")

    # Select ONLY vehicle collection meshes for clean GLB export
    bpy.ops.object.select_all(action="DESELECT")
    for obj in vehicle_objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = vehicle_objs[0]

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    glb_size = os.path.getsize(GLB_PATH)
    print(f"Exported GLB: {GLB_PATH} ({glb_size / 1024.0:.1f} KB)")


# ==============================================================================
# MAIN
# ==============================================================================
def main():
    clear_scene()
    mats = create_materials()

    veh_col = bpy.data.collections.new("Honda_CRF450_Rally")
    bpy.context.scene.collection.children.link(veh_col)

    wheel_f = build_rally_wheel(
        name="Wheel_F",
        mats=mats,
        collection=veh_col,
        y_axle=Y_AXLE_F,
        outer_radius=R_WHEEL_F,
        rim_radius=0.267,
        tire_width=0.095,
        hub_width=0.112,
        rotor_side=1.0,       # Left (+X) large front wave brake rotor
        rotor_radius=0.148,
        sprocket_side=None,
        spoke_count=24,
    )

    wheel_r = build_rally_wheel(
        name="Wheel_R",
        mats=mats,
        collection=veh_col,
        y_axle=Y_AXLE_R,
        outer_radius=R_WHEEL_R,
        rim_radius=0.229,
        tire_width=0.135,
        hub_width=0.148,
        rotor_side=-1.0,      # Right (-X) rear brake rotor
        rotor_radius=0.118,
        sprocket_side=1.0,    # Left (+X) red anodized rear sprocket
        sprocket_radius=0.118,
        spoke_count=24,
    )

    front_forks = build_front_forks_steering(mats, veh_col)
    rally_tower = build_rally_tower_fairing(mats, veh_col)
    bodywork = build_bodywork_tanks_seat(mats, veh_col)
    chassis = build_chassis_engine_drivetrain(mats, veh_col)

    vehicle_objs = [wheel_f, wheel_r, front_forks, rally_tower, bodywork, chassis]

    # Export GLB first (clean vehicle meshes only), then build studio and render preview
    print_stats_and_export(vehicle_objs)
    setup_studio_and_render(vehicle_objs)
    print(f"Rendered preview: {PREVIEW_PATH}")
    print(f"Copied artifact : {ARTIFACT_PREVIEW_PATH}")


if __name__ == "__main__":
    main()
