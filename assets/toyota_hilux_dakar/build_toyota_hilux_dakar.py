"""
GTA Casabo — Model 4 of 8: Toyota Hilux 4x4 Dakar (Gazoo Racing / Raid Rally Pickup Truck)
Blender 5.3.1 headless procedural generator, GLB exporter, and lightweight EEVEE preview renderer.

Coordinate convention (for Three.js Y-up glTF export):
  Blender Forward = -Y  (becomes +Z in glTF)
  Blender Up      = +Z  (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  Blender Left    = +X  (becomes +X in glTF)
  Blender Right   = -X  (becomes -X in glTF; A-pillar air snorkel mounted on right side -X)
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
GLB_OUT_PATH = os.path.join(REPO_ROOT, "assets", "models", "toyota_hilux_dakar.glb")
RENDER_OUT_PATH = os.path.join(REPO_ROOT, "assets", "toyota_hilux_dakar", "renders", "preview.png")
ARTIFACT_COPY_PATH = r"C:\Users\pc\.gemini\antigravity\brain\e85a7998-6c48-485c-abe4-52cbfd8bfa4d\toyota_hilux_dakar_preview.png"

# Core Toyota Hilux 4x4 Dakar Raid proportions:
# ~5.25 m long (-2.625 bullbar to +2.625 rear bumper/mudflaps),
# ~2.08 m wide (±1.040 flared Dakar widebody fenders),
# ~1.92 m roof height (~2.02 m with roof scoop/lightbar), ~0.32 m raid ground clearance.
TIRE_RADIUS = 0.440
TIRE_WIDTH = 0.315

Y_FRONT_AXLE = -1.640
Y_REAR_AXLE = 1.560

# Outer tire face = 0.865 + 0.1575 = 1.0225 m (tucked cleanly under ±1.040 widebody flares)
TRACK_X = 0.865

GROUND_CLEARANCE = 0.320

# Wheel arch centers & inner clearance radius (lifted Dakar gap reveals red coilover shocks)
ARCH_Z = 0.485
ARCH_R_IN = 0.545
ARCH_R_OUT = 0.625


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


def add_beveled_box(bm, center, size, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), bevel=0.012):
    """Box with a gentle 1-segment chamfer on its edges for cleaner matte highlights."""
    bm_tmp = bmesh.new()
    m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.create_cube(bm_tmp, size=1.0, matrix=m)
    bmesh.ops.bevel(
        bm_tmp,
        geom=list(bm_tmp.edges),
        offset=bevel,
        segments=1,
        affect="EDGES",
        clamp_overlap=True,
    )
    xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm_tmp, matrix=xform, verts=bm_tmp.verts)
    for f in bm_tmp.faces:
        f.material_index = mat_idx
    # Merge into target bm
    vmap = {}
    for v in bm_tmp.verts:
        vmap[v] = bm.verts.new(v.co)
    for f in bm_tmp.faces:
        try:
            nf = bm.faces.new([vmap[v] for v in f.verts])
            nf.material_index = mat_idx
        except ValueError:
            pass
    bm_tmp.free()


def add_cylinder(bm, center, r1, r2, depth, segs=12, mat_idx=0, rot_euler=(0.0, 0.0, 0.0), cap=True):
    m = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
        matrix=m,
    )
    set_faces_mat(bm, set(ret["verts"]), mat_idx)
    return ret["verts"]


def add_tube_segment(bm, p0, p1, radius, segs=8, mat_idx=0, cap=True):
    v0 = Vector(p0)
    v1 = Vector(p1)
    dv = v1 - v0
    length = dv.length
    if length < 1e-5:
        return
    mid = (v0 + v1) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(dv.normalized())
    m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=m,
    )
    set_faces_mat(bm, set(ret["verts"]), mat_idx)


def add_polyline_tube(bm, points, radius, segs=8, mat_idx=0, cap_ends=True):
    """Sweep a smooth connected cylindrical tube along a 3D polyline."""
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
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            tangent = (t1 + t2)
            if tangent.length < 1e-5:
                tangent = t2
            else:
                tangent.normalize()

        ref = Vector((0.0, 0.0, 1.0)) if abs(tangent.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u = tangent.cross(ref).normalized()
        v = tangent.cross(u).normalized()

        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * (s / segs)
            co = p + (u * math.cos(ang) + v * math.sin(ang)) * radius
            ring.append(bm.verts.new(co))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx

    if cap_ends:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f0.material_index = mat_idx
        f1 = bm.faces.new(rings[-1])
        f1.material_index = mat_idx


def add_quad(bm, p0, p1, p2, p3, mat_idx=0):
    vs = [bm.verts.new(Vector(p)) for p in (p0, p1, p2, p3)]
    f = bm.faces.new(vs)
    f.material_index = mat_idx
    return f


def add_thick_panel(bm, p0, p1, p2, p3, thickness_vec, mat_idx=0):
    """Create a closed 6-face extruded quad panel with given extrusion vector."""
    tv = Vector(thickness_vec)
    a = [bm.verts.new(Vector(p)) for p in (p0, p1, p2, p3)]
    b = [bm.verts.new(Vector(p) + tv) for p in (p0, p1, p2, p3)]
    faces = [
        bm.faces.new((a[0], a[1], a[2], a[3])),
        bm.faces.new((b[3], b[2], b[1], b[0])),
        bm.faces.new((a[0], b[0], b[1], a[1])),
        bm.faces.new((a[1], b[1], b[2], a[2])),
        bm.faces.new((a[2], b[2], b[3], a[3])),
        bm.faces.new((a[3], b[3], b[0], a[0])),
    ]
    for f in faces:
        f.material_index = mat_idx


def add_lofted_rings(bm, rings_pts, mat_idx=0, cap_start=True, cap_end=True):
    """Loft a list of equal-length 3D point loops into a solid manifold mesh."""
    v_rings = [[bm.verts.new(Vector(p)) for p in ring] for ring in rings_pts]
    n = len(v_rings[0])
    for i in range(len(v_rings) - 1):
        r0 = v_rings[i]
        r1 = v_rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = mat_idx
    if cap_start:
        f = bm.faces.new(list(reversed(v_rings[0])))
        f.material_index = mat_idx
    if cap_end:
        f = bm.faces.new(v_rings[-1])
        f.material_index = mat_idx
    return v_rings


# =============================================================================
# MATERIALS (BLENDER 5.3.1 PRINCIPLED BSDF — SOLID/MATTE DAKAR FINISH)
# =============================================================================
def make_mat(
    name,
    color_hex,
    roughness=0.55,
    metallic=0.05,
    specular=0.40,
    coat=0.0,
    coat_rough=0.25,
    emission_hex=None,
    emission_strength=0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(color_hex, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = specular
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    else:
        bsdf.inputs["Emission Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def build_materials():
    return {
        "red": make_mat("Matte_Gazoo_Red", "#B81D24", roughness=0.54, metallic=0.06, specular=0.38, coat=0.06, coat_rough=0.35),
        "black": make_mat("Matte_Carbon_Black", "#1B1E22", roughness=0.64, metallic=0.08, specular=0.34, coat=0.02, coat_rough=0.45),
        "white": make_mat("Matte_Rally_White", "#ECEFF2", roughness=0.52, metallic=0.02, specular=0.36, coat=0.04, coat_rough=0.38),
        "silver": make_mat("Matte_Silver_Trim", "#B8C0C8", roughness=0.40, metallic=0.68, specular=0.50),
        "alu": make_mat("Brushed_Aluminum", "#ABB4BE", roughness=0.34, metallic=0.86, specular=0.55),
        "steel": make_mat("Dark_Steel_Chassis", "#23272D", roughness=0.52, metallic=0.62, specular=0.45),
        "rim": make_mat("Wheel_Rim_MatteGray", "#3C434D", roughness=0.40, metallic=0.75, specular=0.55),
        "hub_red": make_mat("Hub_Red_Anodized", "#CC1922", roughness=0.34, metallic=0.52, specular=0.52),
        "tire": make_mat("Tire_Rubber_Dakar", "#15171A", roughness=0.86, metallic=0.0, specular=0.22),
        "glass": make_mat("Glass_Tinted_Dark", "#111720", roughness=0.10, metallic=0.08, specular=0.72, coat=0.55, coat_rough=0.06),
        "led_white": make_mat("LED_White", "#F8FBFF", roughness=0.15, metallic=0.0, specular=0.60, emission_hex="#FFFFFF", emission_strength=6.0),
        "led_amber": make_mat("LED_Amber", "#FF9000", roughness=0.18, metallic=0.0, specular=0.55, emission_hex="#FF8C00", emission_strength=3.8),
        "led_red": make_mat("LED_Red", "#DC161A", roughness=0.20, metallic=0.0, specular=0.55, emission_hex="#FF1C22", emission_strength=4.5),
        "sand_board": make_mat("Sand_Board_Orange", "#DF5D14", roughness=0.68, metallic=0.0, specular=0.28),
        "mudflap": make_mat("Mudflap_Red", "#A21920", roughness=0.76, metallic=0.0, specular=0.20),
        "grille_mesh": make_mat("Grille_Mesh_Dark", "#111316", roughness=0.72, metallic=0.18, specular=0.30),
        "studio": make_mat("Studio_Floor_Mat", "#D4DCE4", roughness=0.82, metallic=0.0, specular=0.22),
    }


# =============================================================================
# HELPER: ARCH PROFILE EVALUATION
# =============================================================================
def arch_height_at_y(y, y_axle, r_arch=ARCH_R_IN, z_center=ARCH_Z):
    """Returns Z height of circular wheel-well arch at coordinate y, or None if outside."""
    dy = abs(y - y_axle)
    if dy >= r_arch:
        return None
    return z_center + math.sqrt(max(0.0, r_arch * r_arch - dy * dy))


def body_lower_z(y):
    """Lower side sill height with crisp semicircular/trapezoidal wheel-well cutouts."""
    base_z = 0.49
    # Front approach angle taper
    if y < -2.18:
        t = (-2.18 - y) / 0.32
        base_z = lerp(0.49, 0.67, min(1.0, t))
    # Rear departure angle taper
    if y > 2.12:
        t = (y - 2.12) / 0.40
        base_z = lerp(0.49, 0.66, min(1.0, t))

    zf = arch_height_at_y(y, Y_FRONT_AXLE, ARCH_R_IN, ARCH_Z)
    zr = arch_height_at_y(y, Y_REAR_AXLE, ARCH_R_IN, ARCH_Z)
    z = base_z
    if zf is not None:
        z = max(z, zf)
    if zr is not None:
        z = max(z, zr)
    return z


# =============================================================================
# 1. SCULPTED DOUBLE-CAB PICKUP BODY, HOOD, CAB, OPEN BED & GAZOO LIVERY
# =============================================================================
def build_body_and_cab(vehicle_col, mats):
    mat_list = [
        mats["red"],         # 0: Matte Gazoo Red
        mats["black"],       # 1: Matte Carbon Black
        mats["white"],       # 2: Matte Rally White
        mats["silver"],      # 3: Matte Silver Accent
        mats["glass"],       # 4: Tinted Cab Glass
        mats["grille_mesh"], # 5: Dark Recess / Bedliner
    ]
    bm = bmesh.new()

    # -------------------------------------------------------------------------
    # A. MAIN LOWER BODY SHELL (Nose Y=-2.48 to Bed Tail Y=+2.50)
    # Constructed with clean cross-sections incorporating exact front/rear
    # wheel-well arch cutouts so fenders wrap seamlessly over the wheels!
    # -------------------------------------------------------------------------
    y_stations = [
        -2.48, -2.38, -2.22,
        -2.18, -2.12, -2.02, -1.88, -1.76, -1.64, -1.52, -1.40, -1.26, -1.16, -1.10,
        -1.00, -0.60, 0.00, 0.55, 0.92,
        1.02, 1.08, 1.18, 1.32, 1.44, 1.56, 1.68, 1.80, 1.94, 2.04, 2.10,
        2.28, 2.46, 2.50,
    ]

    # Build left and right outer body flanks + hood + rear deck cleanly.
    # For each station, define an 8-point cross-section around the hull:
    # (0: bottom-right, 1: mid-lower-right, 2: shoulder-right, 3: top-outer-right,
    #  4: top-outer-left, 5: shoulder-left, 6: mid-lower-left, 7: bottom-left)
    def station_params(y):
        # Half-width at shoulder/beltline (Hilux has sculpted muscular fenders)
        if y < -2.30:
            t = (-2.30 - y) / 0.18
            w_sh = lerp(0.925, 0.835, t)
            w_top = lerp(0.840, 0.745, t)
        elif y < -1.05:
            # Front Dakar widebody fender swell
            w_sh = 0.955
            w_top = 0.855
        elif y < 0.95:
            # Double cab waist (slightly narrower than widebody fenders for Dakar stance!)
            w_sh = 0.920
            w_top = 0.845
        elif y < 2.28:
            # Rear Dakar widebody bedside swell
            w_sh = 0.960
            w_top = 0.870
        else:
            t = (y - 2.28) / 0.22
            w_sh = lerp(0.960, 0.895, t)
            w_top = lerp(0.870, 0.825, t)

        # Beltline / hood height
        if y < -1.00:
            # Aggressive Hilux hood slope from cowl (-1.00, 1.29) down to nose (-2.48, 1.12)
            t = (y - (-2.48)) / 1.48
            z_top = lerp(1.10, 1.29, t ** 0.82)
            z_sh = z_top - 0.105
        elif y < 0.96:
            # Cab beltline
            z_top = 1.29
            z_sh = 1.175
        else:
            # Bed top rail (slightly stepped crisp horizontal line)
            z_top = 1.285
            z_sh = 1.170

        z_bot = body_lower_z(y)
        # Keep lower edge below shoulder even at arch peak
        z_bot = min(z_bot, z_sh - 0.045)
        w_bot = w_sh - 0.055 if z_bot < 0.65 else w_sh - 0.020
        z_mid = lerp(z_bot, z_sh, 0.48)
        w_mid = w_sh + 0.015  # subtle muscular door/fender tumblehome bulge

        return w_bot, w_mid, w_sh, w_top, z_bot, z_mid, z_sh, z_top

    # Build the front/cab closed hull from Y = -2.48 to Y = +0.96
    front_ys = [y for y in y_stations if y <= 0.96]
    front_rings = []
    for y in front_ys:
        w_bot, w_mid, w_sh, w_top, z_bot, z_mid, z_sh, z_top = station_params(y)
        # Slight crown on hood center
        z_crown = z_top + (0.045 if y < -1.00 else 0.012)
        ring = [
            (-w_bot, y, z_bot),
            (-w_mid, y, z_mid),
            (-w_sh,  y, z_sh),
            (-w_top, y, z_top),
            (0.0,    y, z_crown),
            (w_top,  y, z_top),
            (w_sh,   y, z_sh),
            (w_mid,  y, z_mid),
            (w_bot,  y, z_bot),
            (0.0,    y, min(z_bot, 0.49)),
        ]
        front_rings.append(ring)

    v_front = add_lofted_rings(bm, front_rings, mat_idx=0, cap_start=True, cap_end=True)

    # Darken the lower rocker / underbody faces cleanly
    for f in bm.faces:
        c = f.calc_center_median()
        if c.z < 0.56 and abs(c.x) < 0.82:
            f.material_index = 1

    # -------------------------------------------------------------------------
    # B. OPEN PICKUP BED SIDEWALLS (Left & Right separate hollow walls so the
    # bed is genuinely open with a recessed floor, carrying spare wheels!)
    # -------------------------------------------------------------------------
    bed_ys = [y for y in y_stations if y >= 0.92]
    for side in (-1.0, 1.0):
        side_rings = []
        for y in bed_ys:
            w_bot, w_mid, w_sh, w_top, z_bot, z_mid, z_sh, z_top = station_params(y)
            w_in = 0.725  # inner bed wall half-width (wide enough for 2 spare wheels!)
            z_floor = 0.785
            if side > 0:
                ring = [
                    (w_in,  y, z_floor),
                    (w_bot, y, z_bot),
                    (w_mid, y, z_mid),
                    (w_sh,  y, z_sh),
                    (w_top, y, z_top),
                    (w_in,  y, z_top),
                ]
            else:
                ring = [
                    (-w_in,  y, z_top),
                    (-w_top, y, z_top),
                    (-w_sh,  y, z_sh),
                    (-w_mid, y, z_mid),
                    (-w_bot, y, z_bot),
                    (-w_in,  y, z_floor),
                ]
            side_rings.append(ring)
        add_lofted_rings(bm, side_rings, mat_idx=0, cap_start=True, cap_end=True)

    # Recessed matte-black bed floor + bed front bulkhead + ribbed bedliner strips
    add_box(bm, (0.0, 1.72, 0.755), (1.48, 1.56, 0.08), mat_idx=5)
    add_box(bm, (0.0, 0.96, 1.04), (1.48, 0.07, 0.50), mat_idx=5)
    for rx in (-0.56, -0.34, -0.11, 0.11, 0.34, 0.56):
        add_box(bm, (rx, 1.72, 0.802), (0.045, 1.46, 0.018), mat_idx=1)

    # Bed top rail matte-black protective caps
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.795, 1.72, 1.296), (0.145, 1.54, 0.026), mat_idx=1)

    # Tailgate (compact Dakar raid rear gate / fascia panel)
    add_box(bm, (0.0, 2.485, 1.035), (1.48, 0.085, 0.50), mat_idx=0)
    # Matte Carbon Black center tailgate applique + crisp white Dakar rally stripe
    add_box(bm, (0.0, 2.528, 1.055), (1.18, 0.022, 0.34), mat_idx=1)
    add_box(bm, (0.0, 2.540, 1.135), (0.98, 0.014, 0.042), mat_idx=2)
    # Tailgate handle & silver trim bar
    add_box(bm, (0.0, 2.542, 1.205), (0.24, 0.026, 0.045), mat_idx=3)

    # -------------------------------------------------------------------------
    # C. SCULPTED MATTE CARBON-BLACK HOOD CENTER & HEAT EXTRACTOR VENTS
    # -------------------------------------------------------------------------
    # Raised matte-carbon-black center power dome on the Hilux hood (signature GR Dakar look!)
    hood_y = [-2.42, -2.12, -1.65, -1.04]
    hood_w = [0.36, 0.44, 0.48, 0.52]
    hood_z = [1.145, 1.205, 1.275, 1.330]
    hood_rings = []
    for y, w, z in zip(hood_y, hood_w, hood_z):
        hood_rings.append([
            (-w - 0.04, y, z - 0.032),
            (-w,        y, z),
            (0.0,       y, z + 0.022),
            (w,         y, z),
            (w + 0.04,  y, z - 0.032),
        ])
    add_lofted_rings(bm, hood_rings, mat_idx=1, cap_start=True, cap_end=True)

    # Crisp white rally accent pinstripes flanking the carbon hood bulge
    for side in (-1.0, 1.0):
        add_thick_panel(
            bm,
            (side * 0.41, -2.36, 1.152),
            (side * 0.46, -2.36, 1.148),
            (side * 0.58, -1.08, 1.304),
            (side * 0.53, -1.08, 1.308),
            (0.0, 0.0, 0.008),
            mat_idx=2,
        )

    # Dual louvered hood heat-extractor vents
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.28, -1.55, 1.288), (0.20, 0.34, 0.022), mat_idx=5, rot_euler=(0.11, 0.0, 0.0))
        for vy in (-1.66, -1.59, -1.52, -1.45):
            add_box(bm, (side * 0.28, vy, 1.298), (0.17, 0.022, 0.016), mat_idx=3, rot_euler=(0.35, 0.0, 0.0))

    # Cowl grille below windshield
    add_box(bm, (0.0, -0.99, 1.305), (1.62, 0.14, 0.045), mat_idx=1)

    # -------------------------------------------------------------------------
    # D. DOUBLE-CAB GREENHOUSE (Windshield, Roof, A/B/C Pillars & Tinted Glass)
    # Roof peaks cleanly at Z = 1.92 m!
    # -------------------------------------------------------------------------
    # Outer cab roof/pillar shell lofted from beltline to roof
    # Station 0: windshield base / cab beltline
    # Station 1: roof perimeter (Z = 1.91, crown 1.92)
    cab_outer = [
        # Beltline loop (CCW viewed from above): front-right -> front-left -> rear-left -> rear-right
        (-0.835, -0.980, 1.285),
        (-0.675, -0.995, 1.292),
        ( 0.675, -0.995, 1.292),
        ( 0.835, -0.980, 1.285),
        ( 0.840,  0.900, 1.285),
        ( 0.680,  0.925, 1.285),
        (-0.680,  0.925, 1.285),
        (-0.840,  0.900, 1.285),
    ]
    cab_mid = [
        (-0.775, -0.648, 1.615),
        (-0.630, -0.655, 1.620),
        ( 0.630, -0.655, 1.620),
        ( 0.775, -0.648, 1.615),
        ( 0.785,  0.860, 1.615),
        ( 0.640,  0.880, 1.615),
        (-0.640,  0.880, 1.615),
        (-0.785,  0.860, 1.615),
    ]
    cab_roof = [
        (-0.705, -0.340, 1.895),
        (-0.575, -0.350, 1.905),
        ( 0.575, -0.350, 1.905),
        ( 0.705, -0.340, 1.895),
        ( 0.715,  0.810, 1.895),
        ( 0.580,  0.830, 1.908),
        (-0.580,  0.830, 1.908),
        (-0.715,  0.810, 1.895),
    ]
    cab_top_crown = [
        (-0.540, -0.26, 1.918),
        (-0.340, -0.27, 1.922),
        ( 0.340, -0.27, 1.922),
        ( 0.540, -0.26, 1.918),
        ( 0.550,  0.74, 1.918),
        ( 0.340,  0.75, 1.922),
        (-0.340,  0.75, 1.922),
        (-0.550,  0.74, 1.918),
    ]
    add_lofted_rings(bm, [cab_outer, cab_mid, cab_roof, cab_top_crown], mat_idx=0, cap_start=False, cap_end=True)

    # Dark matte-black roof center panel (Dakar heat/contrast roof panel)
    add_box(bm, (0.0, 0.24, 1.920), (1.06, 1.02, 0.016), mat_idx=1)

    # Flush-proud 2-segment dark tinted Windshield Glass matching the exact cab front curvature
    # (framed cleanly by the red A-pillars on both sides and thin black rubber gasket)
    ws_n = Vector((0.0, -0.689, 0.725))  # outward unit normal of front windshield
    ws_rows = [
        # (half_width, y_on_cab, z_on_cab)
        (0.662, lerp(-0.995, -0.655, 0.085), lerp(1.292, 1.620, 0.085)),
        (0.615, -0.655, 1.620),
        (0.560, lerp(-0.655, -0.350, 0.865), lerp(1.620, 1.905, 0.865)),
    ]
    ws_back = []
    ws_front = []
    for hw_g, yg, zg in ws_rows:
        p_r = Vector((-hw_g, yg, zg))
        p_l = Vector(( hw_g, yg, zg))
        ws_back.append((p_r - ws_n * 0.010, p_l - ws_n * 0.010))
        ws_front.append((p_r + ws_n * 0.016, p_l + ws_n * 0.016))

    # Build closed solid 2-segment glass slab (front face sits +16 mm outside red cab shell)
    for i in range(2):
        fr0, fl0 = ws_front[i]
        fr1, fl1 = ws_front[i + 1]
        br0, bl0 = ws_back[i]
        br1, bl1 = ws_back[i + 1]
        add_quad(bm, fr0, fl0, fl1, fr1, mat_idx=4)  # outer glass face
        add_quad(bm, bl0, br0, br1, bl1, mat_idx=4)  # inner backing face
        add_quad(bm, br0, fr0, fr1, br1, mat_idx=1)  # right edge seal
        add_quad(bm, fl0, bl0, bl1, fl1, mat_idx=1)  # left edge seal
    # Top and bottom edge caps of windshield slab
    add_quad(bm, ws_back[0][0], ws_back[0][1], ws_front[0][1], ws_front[0][0], mat_idx=1)
    add_quad(bm, ws_front[2][0], ws_front[2][1], ws_back[2][1], ws_back[2][0], mat_idx=1)

    # Crisp thin matte-black windshield rubber gasket framing the glass (leaving red A-pillars clearly exposed!)
    for side in (-1.0, 1.0):
        idx = 0 if side < 0 else 1
        g_pts = [
            ws_front[0][idx] + Vector((side * 0.008, 0.0, 0.0)) - ws_n * 0.004,
            ws_front[1][idx] + Vector((side * 0.008, 0.0, 0.0)) - ws_n * 0.004,
            ws_front[2][idx] + Vector((side * 0.008, 0.0, 0.0)) - ws_n * 0.004,
        ]
        add_polyline_tube(bm, g_pts, radius=0.014, segs=6, mat_idx=1)
    # Top & bottom rubber gasket strips
    add_tube_segment(bm, ws_front[2][0] - ws_n * 0.004, ws_front[2][1] - ws_n * 0.004, 0.013, segs=6, mat_idx=1)
    add_tube_segment(bm, ws_front[0][0] - ws_n * 0.004, ws_front[0][1] - ws_n * 0.004, 0.013, segs=6, mat_idx=1)

    # Twin wiper blades seated cleanly on the exterior of the dark tinted windshield
    add_tube_segment(bm, (-0.56, -0.988, 1.338), (-0.06, -0.946, 1.380), 0.011, segs=5, mat_idx=1)
    add_tube_segment(bm, ( 0.08, -0.988, 1.338), ( 0.56, -0.946, 1.380), 0.011, segs=5, mat_idx=1)

    # Flush-proud 2-segment Rear Cab Window Glass (matching rear cab profile)
    rw_n = Vector((0.0, 0.989, 0.148))
    rw_rows = [
        (0.585, lerp(0.925, 0.880, 0.18), lerp(1.285, 1.615, 0.18)),
        (0.555, 0.880, 1.615),
        (0.515, lerp(0.880, 0.830, 0.72), lerp(1.615, 1.908, 0.72)),
    ]
    for i in range(2):
        hw0, y0, z0 = rw_rows[i]
        hw1, y1, z1 = rw_rows[i + 1]
        add_thick_panel(
            bm,
            ( hw0, y0 + 0.004, z0),
            (-hw0, y0 + 0.004, z0),
            (-hw1, y1 + 0.004, z1),
            ( hw1, y1 + 0.004, z1),
            rw_n * 0.016,
            mat_idx=4,
        )

    # Side Windows (Double Cab: Front Door + Rear Door windows) + Matte-Black B/C Pillar trims
    for side in (-1.0, 1.0):
        # Front door window
        p0 = (side * 0.832, -0.82, 1.32)
        p1 = (side * 0.836, -0.02, 1.32)
        p2 = (side * 0.728, -0.02, 1.84)
        p3 = (side * 0.722, -0.33, 1.84)
        if side < 0:
            p0, p1, p2, p3 = p1, p0, p3, p2
        add_thick_panel(bm, p0, p1, p2, p3, (side * 0.016, 0.0, 0.0), mat_idx=4)

        # Rear door window (Hilux upswept rear window corner!)
        q0 = (side * 0.836, 0.08, 1.32)
        q1 = (side * 0.836, 0.74, 1.35)
        q2 = (side * 0.730, 0.68, 1.84)
        q3 = (side * 0.728, 0.08, 1.84)
        if side < 0:
            q0, q1, q2, q3 = q1, q0, q3, q2
        add_thick_panel(bm, q0, q1, q2, q3, (side * 0.016, 0.0, 0.0), mat_idx=4)

        # Matte-black B-pillar divider & lower window sill weatherstrip
        add_tube_segment(bm, (side * 0.840, 0.03, 1.31), (side * 0.730, 0.03, 1.86), 0.036, segs=6, mat_idx=1)
        add_tube_segment(bm, (side * 0.845, -0.86, 1.305), (side * 0.848, 0.78, 1.305), 0.018, segs=6, mat_idx=1)

        # Recessed Matte-Black Door Handles (Front & Rear double-cab doors)
        add_box(bm, (side * 0.925, -0.14, 1.155), (0.036, 0.165, 0.042), mat_idx=1)
        add_box(bm, (side * 0.925,  0.64, 1.155), (0.036, 0.165, 0.042), mat_idx=1)

        # Subtle vertical door shut-line accent strips
        add_box(bm, (side * 0.922, -0.96, 0.89), (0.012, 0.012, 0.64), mat_idx=1)
        add_box(bm, (side * 0.922,  0.03, 0.89), (0.012, 0.012, 0.66), mat_idx=1)
        add_box(bm, (side * 0.922,  0.92, 0.89), (0.012, 0.012, 0.66), mat_idx=1)

    # -------------------------------------------------------------------------
    # E. GAZOO RACING DAKAR LIVERY STRIPES & GRAPHIC BLOCKS (Flush 10mm relief)
    # Matte Carbon Black + Crisp Matte White diagonal racing geometry on sides!
    # -------------------------------------------------------------------------
    for side in (-1.0, 1.0):
        x_side = side * 0.934
        # Lower door matte-black rock-guard cladding strip
        add_box(bm, (side * 0.935, -0.06, 0.59), (0.032, 1.88, 0.16), mat_idx=1)

        # Iconic Gazoo Racing diagonal matte-black rear-door / bed graphic slash
        p0 = (x_side,  0.34, 0.66)
        p1 = (x_side,  0.90, 0.66)
        p2 = (x_side,  0.66, 1.18)
        p3 = (x_side,  0.16, 1.18)
        if side < 0:
            p0, p1, p2, p3 = p1, p0, p3, p2
        add_thick_panel(bm, p0, p1, p2, p3, (side * 0.014, 0.0, 0.0), mat_idx=1)

        # Crisp white Gazoo chevron stripe alongside the black slash
        w0 = (x_side,  0.18, 0.66)
        w1 = (x_side,  0.33, 0.66)
        w2 = (x_side,  0.15, 1.18)
        w3 = (x_side,  0.00, 1.18)
        if side < 0:
            w0, w1, w2, w3 = w1, w0, w3, w2
        add_thick_panel(bm, w0, w1, w2, w3, (side * 0.015, 0.0, 0.0), mat_idx=2)

        # White race number plate square on front door (authentic Dakar rally detail!)
        add_box(bm, (side * 0.938, -0.52, 0.94), (0.014, 0.42, 0.30), mat_idx=2)
        # Matte-black rally number bar motif inside plate (bold "301" stylized bars)
        add_box(bm, (side * 0.947, -0.61, 0.94), (0.008, 0.06, 0.18), mat_idx=1)
        add_box(bm, (side * 0.947, -0.52, 0.94), (0.008, 0.08, 0.18), mat_idx=1)
        add_box(bm, (side * 0.947, -0.43, 0.94), (0.008, 0.04, 0.18), mat_idx=1)
        add_box(bm, (side * 0.947, -0.52, 1.055), (0.008, 0.38, 0.035), mat_idx=0)

        # Crisp silver/white horizontal Dakar accent stripe along rear bedside
        add_box(bm, (side * 0.968, 2.24, 1.08), (0.016, 0.46, 0.045), mat_idx=2)
        add_box(bm, (side * 0.968, 2.24, 1.01), (0.016, 0.40, 0.032), mat_idx=1)

    return finalize_mesh(bm, "Body_Main", vehicle_col, mat_list, smooth=True, split_angle_deg=34.0)


# =============================================================================
# 2. WIDEBODY FLARED MATTE-BLACK WHEEL ARCHES & INNER WELL LINERS
# =============================================================================
def build_widebody_fenders(vehicle_col, mats):
    mat_list = [
        mats["black"],       # 0: Matte Carbon Black arches
        mats["grille_mesh"], # 1: Inner wheel well liner
        mats["silver"],      # 2: Arch bolt rivets / fender vent trim
        mats["red"],         # 3: Red fender vent accent
    ]
    bm = bmesh.new()

    # Sweeping Dakar flared matte-black wheel arches around all 4 wheels
    # Outer edge reaches X = ±1.040 m (~2.08 m total truck width!)
    segs = 14
    ang_start = math.radians(-10.0)
    ang_end = math.radians(190.0)

    for y_axle in (Y_FRONT_AXLE, Y_REAR_AXLE):
        for side in (-1.0, 1.0):
            flare_rings = []
            liner_rings = []
            for i in range(segs + 1):
                t = i / segs
                ang = lerp(ang_start, ang_end, t)
                cy = math.cos(ang)
                sz = math.sin(ang)

                # Slight Dakar squared-off trapezoidal top arch flattening
                r_in = ARCH_R_IN
                r_out = ARCH_R_OUT
                z_in = ARCH_Z + sz * r_in
                y_in = y_axle + cy * r_in
                z_out = ARCH_Z + sz * r_out
                y_out = y_axle + cy * r_out

                # Clamp bottom ends gracefully into rocker height
                z_in = max(z_in, 0.45)
                z_out = max(z_out, 0.45)

                # Arch protrusion: fullest over top/upper half, tapering cleanly at bottom tips
                protrude = 0.088 * (0.45 + 0.55 * max(0.0, sz))
                x_body = side * 0.952
                x_flare = side * (0.952 + protrude)  # peaks at ±1.040 m!
                x_lip = side * (0.952 + protrude - 0.025)
                x_inner_well = side * 0.65

                if side > 0:
                    flare_rings.append([
                        (x_body - 0.02, y_out, z_out),
                        (x_flare,       y_out, z_out),
                        (x_flare,       y_in,  z_in + 0.015),
                        (x_lip,         y_in,  z_in),
                        (x_body - 0.02, y_in,  z_in),
                    ])
                    liner_rings.append([
                        (x_inner_well, y_in, z_in),
                        (x_body,       y_in, z_in),
                    ])
                else:
                    flare_rings.append([
                        (x_body + 0.02, y_in,  z_in),
                        (x_lip,         y_in,  z_in),
                        (x_flare,       y_in,  z_in + 0.015),
                        (x_flare,       y_out, z_out),
                        (x_body + 0.02, y_out, z_out),
                    ])
                    liner_rings.append([
                        (x_body,       y_in, z_in),
                        (x_inner_well, y_in, z_in),
                    ])

            add_lofted_rings(bm, flare_rings, mat_idx=0, cap_start=True, cap_end=True)

            # Inner curved wheel-well splash liner (single-sided strip with thickness)
            for i in range(len(liner_rings) - 1):
                p0, p1 = liner_rings[i]
                p3, p2 = liner_rings[i + 1]
                add_quad(bm, p0, p1, p2, p3, mat_idx=1)

            # Exposed pocket-style matte-silver arch bolts along the widebody flare
            for bi in (2, 5, 7, 9, 12):
                ang = lerp(ang_start, ang_end, bi / segs)
                by = y_axle + math.cos(ang) * (ARCH_R_OUT - 0.028)
                bz = max(0.52, ARCH_Z + math.sin(ang) * (ARCH_R_OUT - 0.028))
                bx = side * (0.952 + 0.088 * (0.45 + 0.55 * max(0.0, math.sin(ang))) + 0.004)
                add_cylinder(bm, (bx, by, bz), 0.011, 0.011, 0.012, segs=6, mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # Front fender side air-extractor vents behind front widebody arches (authentic GR Dakar!)
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.955, -1.04, 0.90), (0.040, 0.13, 0.34), mat_idx=0)
        for vz in (0.78, 0.86, 0.94, 1.02):
            add_box(bm, (side * 0.976, -1.04, vz), (0.016, 0.095, 0.020), mat_idx=2)

    return finalize_mesh(bm, "Fenders_Widebody", vehicle_col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 3. FRONT GRILLE, LED HEADLIGHTS, BULLBAR, SPOTLIGHTS, SKID PLATE & SHACKLES
# =============================================================================
def build_front_end_and_bullbar(vehicle_col, mats):
    mat_list = [
        mats["black"],       # 0: Matte Carbon Black surround & bullbar
        mats["grille_mesh"], # 1: Dark hexagonal grille mesh
        mats["white"],       # 2: Crisp White TOYOTA emblem / accent
        mats["silver"],      # 3: Silver headlight bezel & trim
        mats["alu"],         # 4: Brushed-aluminum front skid plate
        mats["hub_red"],     # 5: Red recovery shackles & Dakar tow hooks
        mats["led_white"],   # 6: Bright white LED headlights & spotlights
        mats["led_amber"],   # 7: Amber turn signals / markers
        mats["steel"],       # 8: Heavy tubular steel bullbar
    ]
    bm = bmesh.new()

    # -------------------------------------------------------------------------
    # A. TRAPEZOIDAL / HEXAGONAL MATTE-BLACK HILUX GRILLE (Y = -2.47 to -2.51)
    # -------------------------------------------------------------------------
    # Recessed dark grille backing box
    add_box(bm, (0.0, -2.455, 0.945), (0.94, 0.08, 0.32), mat_idx=1)

    # Outer bold trapezoidal-hexagonal Hilux matte-black grille surround
    # 6 vertices around the iconic Hilux trapezoid/hexagon
    g_outer = [
        (-0.50, -2.485, 1.095),  # top-right
        ( 0.50, -2.485, 1.095),  # top-left
        ( 0.54, -2.485, 0.960),  # mid-left
        ( 0.42, -2.485, 0.780),  # bot-left
        (-0.42, -2.485, 0.780),  # bot-right
        (-0.54, -2.485, 0.960),  # mid-right
    ]
    for i in range(len(g_outer)):
        p0 = g_outer[i]
        p1 = g_outer[(i + 1) % len(g_outer)]
        add_tube_segment(bm, p0, p1, 0.030, segs=8, mat_idx=0)

    # Horizontal mesh grille slats + vertical hex ribs
    for gz in (0.835, 0.890, 0.945, 1.000, 1.050):
        w_row = 0.86 if gz > 0.90 else 0.78
        add_box(bm, (0.0, -2.488, gz), (w_row, 0.025, 0.016), mat_idx=0)
    for gx in (-0.34, -0.22, -0.11, 0.0, 0.11, 0.22, 0.34):
        add_box(bm, (gx, -2.482, 0.945), (0.014, 0.022, 0.26), mat_idx=0)

    # Bold center Hilux crossbar + crisp block-letter TOYOTA heritage badge motif
    add_box(bm, (0.0, -2.502, 0.955), (0.76, 0.032, 0.068), mat_idx=0)
    # 6 stylized crisp white/silver letter blocks spelling the TOYOTA grille badge rhythm
    for lx in (-0.23, -0.14, -0.05, 0.04, 0.13, 0.22):
        add_box(bm, (lx, -2.520, 0.955), (0.062, 0.012, 0.044), mat_idx=2)
    # Small red Gazoo Racing grille badge on right side of grille
    add_box(bm, (-0.35, -2.518, 0.955), (0.065, 0.014, 0.036), mat_idx=5)

    # -------------------------------------------------------------------------
    # B. SHARP SWEPT-BACK LED HEADLIGHTS (Hilux aggressive angular DRL eyes)
    # -------------------------------------------------------------------------
    for side in (-1.0, 1.0):
        # Black angular headlight housing sweeping back around front corners
        add_box(
            bm,
            (side * 0.67, -2.435, 1.010),
            (0.32, 0.13, 0.145),
            mat_idx=0,
            rot_euler=(0.0, side * -0.06, side * -0.26),
        )
        # Side wrap-around corner amber indicator housing
        add_box(
            bm,
            (side * 0.845, -2.350, 1.022),
            (0.08, 0.18, 0.125),
            mat_idx=7,
            rot_euler=(0.0, 0.0, side * -0.18),
        )
        # Sharp white LED DRL boomerang strip (top + inner angle)
        add_box(
            bm,
            (side * 0.665, -2.490, 1.062),
            (0.28, 0.028, 0.024),
            mat_idx=6,
            rot_euler=(0.0, side * -0.08, side * -0.26),
        )
        add_box(
            bm,
            (side * 0.665, -2.495, 0.962),
            (0.26, 0.026, 0.022),
            mat_idx=6,
            rot_euler=(0.0, side * -0.04, side * -0.26),
        )
        # Dual circular LED projector lenses with silver shrouds
        for px, py in ((0.60, -2.498), (0.72, -2.465)):
            add_cylinder(
                bm,
                (side * px, py, 1.012),
                0.040,
                0.036,
                0.035,
                segs=10,
                mat_idx=3,
                rot_euler=(math.pi * 0.5, 0.0, side * -0.25),
            )
            add_cylinder(
                bm,
                (side * px, py - 0.012, 1.012),
                0.028,
                0.028,
                0.020,
                segs=10,
                mat_idx=6,
                rot_euler=(math.pi * 0.5, 0.0, side * -0.25),
            )

    # -------------------------------------------------------------------------
    # C. OFF-ROAD STEEL FRONT BUMPER, HEAVY TUBULAR BULLBAR & 2 RALLY SPOTLIGHTS
    # Bullbar frontmost face at Y = -2.625 m -> total length ~5.25 m!
    # -------------------------------------------------------------------------
    # Central steel winch-bumper core
    add_beveled_box(bm, (0.0, -2.515, 0.685), (1.06, 0.16, 0.165), mat_idx=8, bevel=0.016)
    # Angled side bumper wings sweeping cleanly toward front wheel arches
    for side in (-1.0, 1.0):
        add_beveled_box(
            bm,
            (side * 0.72, -2.425, 0.710),
            (0.46, 0.15, 0.155),
            mat_idx=8,
            rot_euler=(0.0, side * 0.08, side * -0.34),
            bevel=0.014,
        )
        # Small recessed bumper fog/chase LED pod
        add_box(bm, (side * 0.68, -2.498, 0.715), (0.10, 0.035, 0.065), mat_idx=6, rot_euler=(0.0, 0.0, side * -0.32))

    # Heavy Tubular Steel Bullbar / Push-Bar (anchored firmly into bumper)
    # Central A-frame hoop rising in front of grille
    hoop_pts = [
        (-0.44, -2.53, 0.72),
        (-0.42, -2.60, 0.80),
        (-0.34, -2.61, 1.12),
        ( 0.34, -2.61, 1.12),
        ( 0.42, -2.60, 0.80),
        ( 0.44, -2.53, 0.72),
    ]
    add_polyline_tube(bm, hoop_pts, radius=0.030, segs=8, mat_idx=8)

    # Mid horizontal spotlight mounting crossbar
    add_tube_segment(bm, (-0.42, -2.605, 0.845), (0.42, -2.605, 0.845), 0.025, segs=8, mat_idx=8)
    # Lower horizontal bullbar guard bar (Y = -2.605, radius 0.024 -> tip -2.629)
    add_tube_segment(bm, (-0.54, -2.600, 0.690), (0.54, -2.600, 0.690), 0.024, segs=8, mat_idx=8)

    # Outer headlight-guard tubular wings sweeping from central hoop to outer bumper corners
    for side in (-1.0, 1.0):
        wing_pts = [
            (side * 0.38, -2.605, 0.96),
            (side * 0.82, -2.525, 0.95),
            (side * 0.91, -2.415, 0.86),
            (side * 0.86, -2.355, 0.72),
        ]
        add_polyline_tube(bm, wing_pts, radius=0.022, segs=8, mat_idx=8)
        # Gusset braces anchoring hoop back into bumper
        add_tube_segment(bm, (side * 0.36, -2.605, 0.90), (side * 0.36, -2.49, 0.74), 0.018, segs=6, mat_idx=8)

    # 2 Auxiliary Round Rally Spotlights mounted solidly on the bullbar crossbar!
    for side in (-1.0, 1.0):
        sx = side * 0.21
        sy = -2.565
        sz = 0.955
        # Mounting stalk
        add_box(bm, (sx, -2.595, 0.865), (0.035, 0.045, 0.055), mat_idx=8)
        # Deep black round rally light bucket
        add_cylinder(bm, (sx, sy, sz), 0.095, 0.068, 0.11, segs=14, mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        # Matte-silver protective bezel ring
        add_cylinder(bm, (sx, sy - 0.052, sz), 0.098, 0.098, 0.018, segs=14, mat_idx=3, rot_euler=(math.pi * 0.5, 0.0, 0.0))
        # Glowing white LED rally spotlight lens
        add_cylinder(bm, (sx, sy - 0.058, sz), 0.084, 0.084, 0.012, segs=14, mat_idx=6, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # -------------------------------------------------------------------------
    # D. ANGLED BRUSHED-ALUMINUM FRONT SKID PLATE & RED RECOVERY SHACKLES
    # Ground clearance at bottom rear edge = 0.325 m (matches ~0.32 m spec!)
    # -------------------------------------------------------------------------
    # Thick angled aluminum skid plate sloping from bumper down to front crossmember
    add_thick_panel(
        bm,
        (-0.48, -2.555, 0.635),
        ( 0.48, -2.555, 0.635),
        ( 0.44, -1.920, 0.335),
        (-0.44, -1.920, 0.335),
        (0.0, 0.0, -0.022),
        mat_idx=4,
    )
    # Horizontal belly skid extension under front differential
    add_box(bm, (0.0, -1.68, 0.335), (0.84, 0.52, 0.024), mat_idx=4)

    # Raised structural reinforcement ribs on the angled skid plate
    for rx in (-0.30, -0.10, 0.10, 0.30):
        add_tube_segment(bm, (rx, -2.52, 0.618), (rx * 0.92, -1.96, 0.352), 0.014, segs=6, mat_idx=4)
    # Dark cooling slots recessed on the skid plate
    for sx in (-0.20, 0.0, 0.20):
        add_box(bm, (sx, -2.32, 0.525), (0.10, 0.08, 0.018), mat_idx=1, rot_euler=(-0.44, 0.0, 0.0))

    # Twin Red Recovery Shackles (D-rings) mounted to front bumper recovery tabs
    for side in (-1.0, 1.0):
        rx = side * 0.38
        # Steel recovery mounting tab
        add_box(bm, (rx, -2.565, 0.615), (0.032, 0.09, 0.075), mat_idx=8)
        # Red anodized D-ring shackle loop
        shackle_pts = [
            (rx - 0.028, -2.585, 0.610),
            (rx - 0.036, -2.625, 0.575),
            (rx,         -2.630, 0.538),
            (rx + 0.036, -2.625, 0.575),
            (rx + 0.028, -2.585, 0.610),
        ]
        add_polyline_tube(bm, shackle_pts, radius=0.015, segs=6, mat_idx=5)
        # Silver shackle clevis pin
        add_cylinder(bm, (rx, -2.585, 0.610), 0.014, 0.014, 0.082, segs=6, mat_idx=3, rot_euler=(0.0, math.pi * 0.5, 0.0))

    return finalize_mesh(bm, "Front_End_Bullbar", vehicle_col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 4. AUTHENTIC RAID EQUIPMENT: SNORKEL, ROOF SCOOP & LIGHTBAR, ROCK SLIDERS,
#    MIRRORS, BED ROLLBAR CRADLE, 2 SPARE WHEELS, SAND BOARDS, MUDFLAPS,
#    REAR BUMPER, TAILLIGHTS & DUAL EXHAUST
# =============================================================================
def add_spare_wheel_to_bm(bm, center_xyz, rot_euler, mat_tire, mat_rim, mat_hub):
    """Add an optimized matching Dakar spare wheel (knobby tire + 6-spoke rim + red hub)."""
    xform = Matrix.Translation(Vector(center_xyz)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    r_out = 0.415  # slightly compact visual fit in bed cradle
    r_rim = 0.235
    hw = 0.142

    # 18-segment tire carcass
    segs = 18
    profile = [
        (-hw * 0.84, r_rim),
        (-hw,        r_rim + 0.055),
        (-hw * 0.94, r_out - 0.022),
        (-hw * 0.72, r_out),
        ( hw * 0.72, r_out),
        ( hw * 0.94, r_out - 0.022),
        ( hw,        r_rim + 0.055),
        ( hw * 0.84, r_rim),
    ]
    rings = []
    for i in range(segs):
        ang = 2.0 * math.pi * (i / segs)
        ca, sa = math.cos(ang), math.sin(ang)
        ring = [bm.verts.new(xform @ Vector((px, ca * pr, sa * pr))) for px, pr in profile]
        rings.append(ring)

    n_p = len(profile)
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs]
        for j in range(n_p):
            jn = (j + 1) % n_p
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = mat_tire

    # 16 chunky tread lugs around spare tire circumference
    for i in range(16):
        ang = 2.0 * math.pi * (i / 16.0)
        ca, sa = math.cos(ang), math.sin(ang)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, ca, sa)))
        for sx in (-0.075, 0.075):
            off_ang = ang + (0.10 if sx > 0 else 0.0)
            ca2, sa2 = math.cos(off_ang), math.sin(off_ang)
            q2 = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, ca2, sa2)))
            local_m = (
                Matrix.Translation((sx, ca2 * (r_out + 0.004), sa2 * (r_out + 0.004)))
                @ q2.to_matrix().to_4x4()
                @ Matrix.Diagonal((0.105, 0.026, 0.068, 1.0))
            )
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=xform @ local_m)
            set_faces_mat(bm, set(ret["verts"]), mat_tire)

    # Open-face dark matte-gray rim barrel + recessed backing + 6 visible spokes + red center hub
    m_rim_wall = xform @ Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(bm, cap_ends=False, cap_tris=False, segments=14, radius1=r_rim, radius2=r_rim, depth=hw * 1.45, matrix=m_rim_wall)
    set_faces_mat(bm, set(ret["verts"]), mat_rim)

    # Recessed dark backing disc deep inside the rim so spokes & hub pop clearly
    m_back = xform @ Matrix.Translation((-0.035, 0.0, 0.0)) @ Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=14, radius1=r_rim - 0.008, radius2=r_rim - 0.008, depth=0.04, matrix=m_back)
    set_faces_mat(bm, set(ret["verts"]), mat_tire)

    m_hub = xform @ Matrix.Translation((0.065, 0.0, 0.0)) @ Euler((0.0, math.pi * 0.5, 0.0), "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.064, radius2=0.052, depth=0.10, matrix=m_hub)
    set_faces_mat(bm, set(ret["verts"]), mat_hub)

    for k in range(6):
        ang = 2.0 * math.pi * (k / 6.0)
        dy, dz = math.cos(ang), math.sin(ang)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, dy, dz)))
        m_sp = (
            xform
            @ Matrix.Translation((0.072, dy * 0.145, dz * 0.145))
            @ q_rad.to_matrix().to_4x4()
            @ Matrix.Diagonal((0.036, 0.165, 0.050, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_sp)
        set_faces_mat(bm, set(ret["verts"]), mat_rim)


def build_raid_equipment(vehicle_col, mats):
    mat_list = [
        mats["black"],       # 0: Matte Carbon Black (snorkel, scoop, lightbar, mirrors)
        mats["steel"],       # 1: Dark Steel (rock sliders, rollbar/cradle, rear bumper)
        mats["led_white"],   # 2: Roof lightbar LEDs
        mats["led_red"],     # 3: Vertical rear LED taillights & high brake light
        mats["led_amber"],   # 4: Rear amber indicators
        mats["sand_board"],  # 5: Orange sand recovery boards
        mats["mudflap"],     # 6: Red Dakar rally mudflaps
        mats["alu"],         # 7: Brushed aluminum exhaust tips & bash trim
        mats["tire"],        # 8: Spare tire rubber
        mats["rim"],         # 9: Spare rim dark matte-gray
        mats["hub_red"],     # 10: Spare wheel red center hub / rear recovery shackles
        mats["red"],         # 11: Red accent stripe on roof scoop
        mats["grille_mesh"], # 12: Intake grille mesh
    ]
    bm = bmesh.new()

    # -------------------------------------------------------------------------
    # A. RAISED BLACK RIGHT-SIDE (-X) A-PILLAR AIR SNORKEL
    # Exits right front fender cleanly, sweeps up along right A-pillar, ends
    # in an authentic forward-facing ram-air intake head!
    # -------------------------------------------------------------------------
    snorkel_pts = [
        (-0.910, -1.26, 1.155),
        (-0.968, -1.22, 1.175),
        (-0.955, -1.04, 1.255),
        (-0.875, -0.92, 1.350),
        (-0.815, -0.64, 1.630),
        (-0.760, -0.37, 1.885),
        (-0.755, -0.33, 1.945),
    ]
    add_polyline_tube(bm, snorkel_pts, radius=0.046, segs=10, mat_idx=0)
    # A-pillar mounting clamp brackets
    add_box(bm, (-0.805, -0.66, 1.615), (0.09, 0.045, 0.045), mat_idx=1)
    add_box(bm, (-0.750, -0.40, 1.855), (0.09, 0.045, 0.045), mat_idx=1)
    # Forward-facing Dakar ram-air snorkel head
    add_beveled_box(bm, (-0.765, -0.375, 1.955), (0.115, 0.175, 0.115), mat_idx=0, bevel=0.014)
    # Recessed intake mesh face on front of ram head
    add_box(bm, (-0.765, -0.462, 1.955), (0.092, 0.015, 0.088), mat_idx=12)

    # -------------------------------------------------------------------------
    # B. ROOF AIR INTAKE SCOOP + SLIM LED ROOF LIGHTBAR (Peak Z = 2.020 m!)
    # -------------------------------------------------------------------------
    # Aerodynamic Dakar cabin ventilation roof scoop (peaking at Z = 2.020 m)
    scoop_rings = [
        [(-0.21, -0.06, 1.915), (-0.18, -0.06, 2.005), (0.0, -0.06, 2.018), (0.18, -0.06, 2.005), (0.21, -0.06, 1.915)],
        [(-0.24,  0.14, 1.915), (-0.20,  0.14, 2.010), (0.0,  0.14, 2.020), (0.20,  0.14, 2.010), (0.24,  0.14, 1.915)],
        [(-0.20,  0.42, 1.915), (-0.15,  0.42, 1.975), (0.0,  0.42, 1.985), (0.15,  0.42, 1.975), (0.20,  0.42, 1.915)],
        [(-0.12,  0.60, 1.915), (-0.08,  0.60, 1.930), (0.0,  0.60, 1.934), (0.08,  0.60, 1.930), (0.12,  0.60, 1.915)],
    ]
    add_lofted_rings(bm, scoop_rings, mat_idx=0, cap_start=True, cap_end=True)
    # Dark front intake opening & subtle red Gazoo accent stripe on scoop
    add_box(bm, (0.0, -0.065, 1.965), (0.31, 0.016, 0.068), mat_idx=12)
    add_box(bm, (0.0,  0.18,  2.012), (0.055, 0.44, 0.014), mat_idx=11, rot_euler=(-0.10, 0.0, 0.0))

    # Slim LED Roof Lightbar mounted right above windshield header (Z = 1.975 m)
    add_beveled_box(bm, (0.0, -0.34, 1.972), (1.08, 0.072, 0.052), mat_idx=0, bevel=0.008)
    add_box(bm, (0.0, -0.378, 1.972), (1.02, 0.014, 0.032), mat_idx=2)
    # Lightbar side mounting brackets anchored cleanly to roof edges
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.565, -0.33, 1.940), (0.036, 0.085, 0.078), mat_idx=1)

    # -------------------------------------------------------------------------
    # C. SIDE ROCK SLIDERS (Heavy tubular steel steps bolted to chassis rails)
    # -------------------------------------------------------------------------
    for side in (-1.0, 1.0):
        # Main outer kick-out rock-slider tube (X = ±0.965, Z = 0.415)
        slider_pts = [
            (side * 0.87, -1.03, 0.415),
            (side * 0.965, -0.92, 0.415),
            (side * 0.965,  0.86, 0.415),
            (side * 0.87,  0.97, 0.415),
        ]
        add_polyline_tube(bm, slider_pts, radius=0.034, segs=8, mat_idx=1)
        # Inner parallel rub-rail + tread plate
        add_tube_segment(bm, (side * 0.85, -0.98, 0.425), (side * 0.85, 0.92, 0.425), 0.026, segs=6, mat_idx=1)
        add_box(bm, (side * 0.905, -0.03, 0.442), (0.11, 1.72, 0.016), mat_idx=0)
        # 3 Chassis outrigger struts per side visibly connecting slider to ladder frame
        for sy in (-0.75, -0.02, 0.70):
            add_tube_segment(bm, (side * 0.44, sy, 0.455), (side * 0.88, sy, 0.418), 0.024, segs=6, mat_idx=1)

    # -------------------------------------------------------------------------
    # D. CHUNKY OFF-ROAD SIDE MIRRORS (kept within ±1.045 m overall width!)
    # -------------------------------------------------------------------------
    for side in (-1.0, 1.0):
        # Mirror mount triangle at front window corner
        add_box(bm, (side * 0.845, -0.78, 1.335), (0.055, 0.13, 0.095), mat_idx=0)
        # Sturdy horizontal stalk arm
        add_tube_segment(bm, (side * 0.845, -0.76, 1.350), (side * 0.965, -0.78, 1.375), 0.022, segs=6, mat_idx=0)
        # Chunky matte-black Hilux mirror head (outer edge = 0.975 + 0.070 = 1.045 m)
        add_beveled_box(bm, (side * 0.975, -0.79, 1.395), (0.140, 0.115, 0.165), mat_idx=0, bevel=0.018)
        # Red rally mirror cap accent strip + tiny amber blinker on front face
        add_box(bm, (side * 0.975, -0.848, 1.415), (0.115, 0.014, 0.032), mat_idx=11)
        add_box(bm, (side * 1.020, -0.848, 1.365), (0.035, 0.014, 0.018), mat_idx=4)

    # -------------------------------------------------------------------------
    # E. BLACK REAR TUBULAR ROLLBAR / SPARE-WHEEL CRADLE IN BED + 2 SPARE WHEELS
    #    + SAND RECOVERY BOARDS
    # -------------------------------------------------------------------------
    # Main rear cab hoop rising behind double-cab roof (Z = 1.88 m)
    hoop_pts = [
        (-0.77, 1.03, 1.28),
        (-0.75, 1.03, 1.58),
        (-0.66, 1.01, 1.86),
        ( 0.66, 1.01, 1.86),
        ( 0.75, 1.03, 1.58),
        ( 0.77, 1.03, 1.28),
    ]
    add_polyline_tube(bm, hoop_pts, radius=0.032, segs=8, mat_idx=1)

    # High-mount red LED brake/dust chase light bar on top of rear rollbar hoop
    add_box(bm, (0.0, 1.045, 1.86), (0.58, 0.042, 0.038), mat_idx=0)
    add_box(bm, (0.0, 1.068, 1.86), (0.32, 0.012, 0.022), mat_idx=3)
    for ax in (-0.22, 0.22):
        add_box(bm, (ax, 1.068, 1.86), (0.09, 0.012, 0.022), mat_idx=4)

    # Sloping fastback Dakar tubular side rails down to rear bed corners
    for side in (-1.0, 1.0):
        rail_pts = [
            (side * 0.66, 1.01, 1.86),
            (side * 0.72, 1.62, 1.64),
            (side * 0.77, 2.38, 1.29),
        ]
        add_polyline_tube(bm, rail_pts, radius=0.030, segs=8, mat_idx=1)
        # Lower horizontal bed-rail bar + diagonal truss strut
        add_tube_segment(bm, (side * 0.77, 1.03, 1.31), (side * 0.77, 2.38, 1.31), 0.026, segs=6, mat_idx=1)
        add_tube_segment(bm, (side * 0.72, 1.62, 1.64), (side * 0.77, 1.66, 1.30), 0.022, segs=6, mat_idx=1)
        add_tube_segment(bm, (side * 0.75, 1.03, 1.56), (side * 0.75, 1.64, 1.30), 0.020, segs=6, mat_idx=1)

    # Crossbars & angled spare-wheel cradle frame inside the bed
    add_tube_segment(bm, (-0.72, 1.62, 1.64), (0.72, 1.62, 1.64), 0.026, segs=8, mat_idx=1)
    add_tube_segment(bm, (-0.72, 1.15, 1.06), (0.72, 1.15, 1.06), 0.024, segs=6, mat_idx=1)
    add_tube_segment(bm, (-0.72, 2.15, 0.92), (0.72, 2.15, 0.92), 0.024, segs=6, mat_idx=1)
    for sx in (-0.36, 0.0, 0.36):
        add_tube_segment(bm, (sx, 1.15, 1.06), (sx, 2.15, 0.92), 0.022, segs=6, mat_idx=1)

    # 2 Angled Spare Dakar Wheels nestled side-by-side in the bed cradle!
    # Rotated so their flat tire faces tilt nicely upward (~30 deg) & outward slightly,
    # clearly showcasing the knobby tread + 6-spoke rims + red hubs from our 3/4 view!
    for side in (-1.0, 1.0):
        add_spare_wheel_to_bm(
            bm,
            center_xyz=(side * 0.355, 1.72, 1.24),
            rot_euler=(0.0, math.radians(-62.0), math.radians(-90.0)),
            mat_tire=8,
            mat_rim=9,
            mat_hub=10,
        )
        # Central Y-strap / tie-down bar holding each spare wheel firmly
        add_tube_segment(bm, (side * 0.355, 1.68, 1.38), (side * 0.355, 1.18, 1.08), 0.016, segs=6, mat_idx=1)

    # 2 Matte-Orange Sand Recovery Boards (Maxtrax-style) mounted cleanly on the
    # outer sides of the rear tubular rollbar rack!
    for side in (-1.0, 1.0):
        # Main recovery board slab tilted along the fastback side cage
        bx = side * 0.805
        add_beveled_box(
            bm,
            (bx, 1.68, 1.48),
            (0.036, 0.96, 0.25),
            mat_idx=5,
            rot_euler=(-0.34, 0.0, 0.0),
            bevel=0.008,
        )
        # Molded traction teeth rows & dark mounting pins on the sand board
        for ty in (-0.36, -0.18, 0.0, 0.18, 0.36):
            by = 1.68 + ty * math.cos(-0.34)
            bz = 1.48 + ty * math.sin(-0.34)
            add_box(
                bm,
                (side * 0.826, by, bz),
                (0.012, 0.042, 0.19),
                mat_idx=5,
                rot_euler=(-0.34, 0.0, 0.0),
            )
        # 2 black quick-release mounting pins per board
        for py in (-0.28, 0.28):
            add_cylinder(
                bm,
                (side * 0.785, 1.68 + py * math.cos(-0.34), 1.48 + py * math.sin(-0.34)),
                0.014,
                0.014,
                0.10,
                segs=6,
                mat_idx=0,
                rot_euler=(0.0, math.pi * 0.5, 0.0),
            )

    # -------------------------------------------------------------------------
    # F. VERTICAL RED REAR LED TAILLIGHTS, REAR STEEL BUMPER, MUDFLAPS & EXHAUST
    # -------------------------------------------------------------------------
    # Vertical Hilux LED Taillights at rear corners
    for side in (-1.0, 1.0):
        add_beveled_box(bm, (side * 0.835, 2.485, 1.065), (0.14, 0.11, 0.38), mat_idx=0, bevel=0.012)
        # Glowing vertical red LED brake light blades
        add_box(bm, (side * 0.840, 2.536, 1.145), (0.095, 0.018, 0.145), mat_idx=3)
        add_box(bm, (side * 0.840, 2.536, 0.955), (0.095, 0.018, 0.105), mat_idx=3)
        # Amber turn indicator strip
        add_box(bm, (side * 0.840, 2.536, 1.042), (0.095, 0.018, 0.042), mat_idx=4)

    # Heavy Rear Tubular Off-Road Bumper (rear face at Y = +2.615 -> total length ~5.24 m)
    add_beveled_box(bm, (0.0, 2.555, 0.675), (1.76, 0.135, 0.145), mat_idx=1, bevel=0.014)
    # Recessed license-plate / rear step cutout + brushed aluminum top step plate
    add_box(bm, (0.0, 2.555, 0.752), (1.24, 0.11, 0.014), mat_idx=7)
    # Rear red recovery shackles
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.44, 2.610, 0.635), (0.032, 0.08, 0.065), mat_idx=1)
        add_cylinder(bm, (side * 0.44, 2.625, 0.615), 0.026, 0.026, 0.034, segs=8, mat_idx=10, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # Wide Dakar Rally Mudflaps behind rear wheels (hanging cleanly to Z = 0.18 m!)
    for side in (-1.0, 1.0):
        # Bracket bar
        add_box(bm, (side * 0.855, 2.135, 0.52), (0.34, 0.028, 0.032), mat_idx=1)
        # Flexible matte-red rally mudflap slab angled slightly backward
        add_box(bm, (side * 0.855, 2.160, 0.35), (0.33, 0.018, 0.35), mat_idx=6, rot_euler=(0.12, 0.0, 0.0))
        # Protective aluminum lower scuff strip on mudflap
        add_box(bm, (side * 0.855, 2.185, 0.215), (0.31, 0.022, 0.045), mat_idx=7, rot_euler=(0.12, 0.0, 0.0))

    # Dual Rear/Side Brushed-Aluminum Exhaust Tips (exiting cleanly below rear bumper)
    for side in (-1.0, 1.0):
        add_tube_segment(bm, (side * 0.56, 2.12, 0.49), (side * 0.62, 2.58, 0.52), 0.042, segs=10, mat_idx=7)
        # Dark hollow exhaust bore
        add_cylinder(bm, (side * 0.62, 2.592, 0.52), 0.033, 0.033, 0.020, segs=10, mat_idx=12, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    return finalize_mesh(bm, "Raid_Equipment", vehicle_col, mat_list, smooth=True, split_angle_deg=36.0)


# =============================================================================
# 5. CHASSIS, LADDER FRAME, AXLES & RED LONG-TRAVEL COILOVER SHOCKS
# =============================================================================
def build_chassis_and_suspension(vehicle_col, mats):
    mat_list = [
        mats["steel"],    # 0: Ladder frame rails, axles, A-arms
        mats["alu"],      # 1: Coilover shock bodies & reservoirs
        mats["hub_red"],  # 2: Bright red long-travel coilover springs & upper mounts
        mats["black"],    # 3: Underbody belly pan & fuel cell
    ]
    bm = bmesh.new()

    # Twin longitudinal steel ladder-frame rails (Z = 0.44 to 0.58, well above 0.32 m clearance!)
    for side in (-1.0, 1.0):
        add_box(bm, (side * 0.42, -0.05, 0.49), (0.11, 4.42, 0.14), mat_idx=0)
    # Crossmembers
    for cy in (-2.05, -1.20, -0.15, 0.88, 1.98, 2.40):
        add_box(bm, (0.0, cy, 0.49), (0.86, 0.09, 0.11), mat_idx=0)

    # Central dark belly bash pan / Dakar long-range fuel cell (min Z = 0.36 m)
    add_box(bm, (0.0, 0.08, 0.415), (0.76, 1.95, 0.11), mat_idx=3)

    # Front Independent Double-Wishbone Suspension + Front Differential
    add_cylinder(bm, (0.0, Y_FRONT_AXLE, 0.43), 0.11, 0.11, 0.30, segs=10, mat_idx=0, rot_euler=(0.0, math.pi * 0.5, 0.0))
    for side in (-1.0, 1.0):
        # Lower A-arm wishbone
        add_tube_segment(bm, (side * 0.36, Y_FRONT_AXLE - 0.16, 0.41), (side * 0.72, Y_FRONT_AXLE, 0.39), 0.024, segs=6, mat_idx=0)
        add_tube_segment(bm, (side * 0.36, Y_FRONT_AXLE + 0.16, 0.41), (side * 0.72, Y_FRONT_AXLE, 0.39), 0.024, segs=6, mat_idx=0)
        # Upper A-arm wishbone (red anodized tubular Dakar arm!)
        add_tube_segment(bm, (side * 0.42, Y_FRONT_AXLE - 0.14, 0.64), (side * 0.70, Y_FRONT_AXLE, 0.62), 0.020, segs=6, mat_idx=2)
        add_tube_segment(bm, (side * 0.42, Y_FRONT_AXLE + 0.14, 0.64), (side * 0.70, Y_FRONT_AXLE, 0.62), 0.020, segs=6, mat_idx=2)
        # CV half-shaft & steering knuckle
        add_tube_segment(bm, (side * 0.14, Y_FRONT_AXLE, 0.44), (side * 0.76, Y_FRONT_AXLE, 0.44), 0.028, segs=8, mat_idx=0)
        add_box(bm, (side * 0.73, Y_FRONT_AXLE, 0.49), (0.09, 0.14, 0.28), mat_idx=0)

    # Rear Heavy-Duty Dakar Axle Housing + Differential Pumpkin + Trailing Arms
    # Axle bottom Z = 0.44 - 0.12 = 0.320 m -> matches ~0.32 m raid ground clearance!
    add_cylinder(bm, (0.0, Y_REAR_AXLE, 0.44), 0.068, 0.068, 1.54, segs=10, mat_idx=0, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder(bm, (0.0, Y_REAR_AXLE, 0.44), 0.120, 0.115, 0.28, segs=10, mat_idx=0, rot_euler=(math.pi * 0.5, 0.0, 0.0))
    for side in (-1.0, 1.0):
        add_tube_segment(bm, (side * 0.44, 0.85, 0.43), (side * 0.62, Y_REAR_AXLE, 0.41), 0.028, segs=6, mat_idx=0)
        add_tube_segment(bm, (side * 0.44, 0.96, 0.55), (side * 0.58, Y_REAR_AXLE, 0.54), 0.022, segs=6, mat_idx=2)

    # 4 Visible Long-Travel Red Coilover Shocks + Aluminum Bypass Reservoirs
    # Positioned inside all 4 wheel wells so they catch the studio light cleanly!
    for y_axle, y_off in ((Y_FRONT_AXLE, -0.04), (Y_REAR_AXLE, -0.05)):
        for side in (-1.0, 1.0):
            p_bot = Vector((side * 0.65, y_axle + y_off, 0.43))
            p_top = Vector((side * 0.52, y_axle + y_off * 0.5, 0.96))
            # Brushed aluminum shock damper body
            add_tube_segment(bm, p_bot, p_top, 0.026, segs=8, mat_idx=1)
            # Red anodized upper shock mount cap & spring perch
            add_cylinder(bm, p_top, 0.048, 0.044, 0.045, segs=8, mat_idx=2)
            # Stacked bright-red coil spring rings along the travel shaft (clean & low-poly!)
            dv = p_top - p_bot
            q_sh = Vector((0.0, 0.0, 1.0)).rotation_difference(dv.normalized())
            e_sh = q_sh.to_euler("XYZ")
            for k in range(6):
                t = lerp(0.24, 0.80, k / 5.0)
                c_pos = p_bot.lerp(p_top, t)
                add_cylinder(bm, c_pos, 0.052, 0.052, 0.020, segs=10, mat_idx=2, rot_euler=e_sh)
            # Piggyback aluminum bypass shock reservoir mounted beside main coilover
            add_tube_segment(
                bm,
                (side * 0.60, y_axle + y_off - 0.085, 0.56),
                (side * 0.54, y_axle + y_off - 0.085, 0.88),
                0.022,
                segs=8,
                mat_idx=1,
            )

    return finalize_mesh(bm, "Chassis_Suspension", vehicle_col, mat_list, smooth=True, split_angle_deg=38.0)


# =============================================================================
# 6. 4 SEPARATE RIGGED DAKAR WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
#    Exact rotational center origin at (x, y, TIRE_RADIUS) & min Z == 0.000!
# =============================================================================
def build_dakar_wheel(name, center_xyz, is_left, vehicle_col, mats):
    mat_list = [
        mats["tire"],        # 0: Chunky Dakar knobby tire rubber
        mats["rim"],         # 1: Dark matte-gray 6-spoke rally raid rim
        mats["hub_red"],     # 2: Red anodized center hub
        mats["silver"],      # 3: Brushed steel lug nuts & beadlock bolts
        mats["steel"],       # 4: Brake disc
        mats["grille_mesh"], # 5: Deep dark inner wheel cavity backing
    ]
    bm = bmesh.new()

    sign = 1.0 if is_left else -1.0  # outward face direction (+X on left, -X on right)
    hw = TIRE_WIDTH * 0.5
    r_outer = TIRE_RADIUS - 0.011  # carcass radius; knobby tread lugs reach exact TIRE_RADIUS
    r_rim = 0.238

    # 1. Tall chunky Dakar tire carcass (24 circumferential segments)
    segs = 24
    profile = [
        (-hw * 0.82, r_rim),
        (-hw * 0.98, r_rim + 0.045),
        (-hw,        r_rim + 0.110),
        (-hw * 0.92, r_outer - 0.024),
        (-hw * 0.72, r_outer),
        ( hw * 0.72, r_outer),
        ( hw * 0.92, r_outer - 0.024),
        ( hw,        r_rim + 0.110),
        ( hw * 0.98, r_rim + 0.045),
        ( hw * 0.82, r_rim),
    ]
    rings = []
    for i in range(segs):
        ang = 2.0 * math.pi * (i / segs)
        ca, sa = math.cos(ang), math.sin(ang)
        ring = [bm.verts.new(Vector((px, ca * pr, sa * pr))) for px, pr in profile]
        rings.append(ring)

    n_p = len(profile)
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs]
        for j in range(n_p):
            jn = (j + 1) % n_p
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = 0

    # 2. Aggressive Mud/Sand Knobby Tread Lugs (20 circumferential staggered sets)
    n_lugs = 20
    for i in range(n_lugs):
        ang = 2.0 * math.pi * (i / n_lugs)
        # Outer & inner shoulder biting lugs (staggered)
        for s_side in (-1.0, 1.0):
            a_sh = ang + (0.075 if s_side > 0 else -0.075)
            ca, sa = math.cos(a_sh), math.sin(a_sh)
            q = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, ca, sa)))
            r_lug = TIRE_RADIUS - 0.011
            m_lug = (
                Matrix.Translation((s_side * 0.102, ca * r_lug, sa * r_lug))
                @ q.to_matrix().to_4x4()
                @ Matrix.Diagonal((0.092, 0.022, 0.068, 1.0))
            )
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_lug)
            set_faces_mat(bm, set(ret["verts"]), 0)

        # Center mud/sand paddle lug
        a_mid = ang + (math.pi / n_lugs)
        cm, sm = math.cos(a_mid), math.sin(a_mid)
        qm = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, cm, sm)))
        m_mid = (
            Matrix.Translation((0.0, cm * (TIRE_RADIUS - 0.011), sm * (TIRE_RADIUS - 0.011)))
            @ qm.to_matrix().to_4x4()
            @ Matrix.Diagonal((0.088, 0.022, 0.062, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_mid)
        set_faces_mat(bm, set(ret["verts"]), 0)

    # 3. Open Deep-Dish Dark Matte-Gray Rally Raid Rim Barrel & Beadlock Ring
    # Revolved manifold hollow profile (NO flat covering outer disc!) so the 6 spokes,
    # red center hub, steel lug nuts, and recessed brake disc are 100% visible from outside!
    rim_segs = 18
    u_lip_out = hw * 0.78  # ~0.123 m
    u_lip_in = hw * 0.63   # ~0.099 m
    rim_prof = [
        (sign * (-hw * 0.72), r_rim),
        (sign * (u_lip_in),   r_rim),
        (sign * (u_lip_in),   r_rim + 0.014),
        (sign * (u_lip_out),  r_rim + 0.014),
        (sign * (u_lip_out),  r_rim - 0.024),  # open beadlock ring inner diameter (r = 0.214 m)
        (sign * (u_lip_in),   r_rim - 0.030),  # deep-dish step inward
        (sign * (-0.055),     r_rim - 0.036),  # inner barrel wall recessed behind spokes
        (sign * (-hw * 0.72), r_rim - 0.036),
    ]
    rim_rings = []
    for i in range(rim_segs):
        ang = 2.0 * math.pi * (i / rim_segs)
        ca, sa = math.cos(ang), math.sin(ang)
        ring = [bm.verts.new(Vector((px, ca * pr, sa * pr))) for px, pr in rim_prof]
        rim_rings.append(ring)

    n_rp = len(rim_prof)
    for i in range(rim_segs):
        r0 = rim_rings[i]
        r1 = rim_rings[(i + 1) % rim_segs]
        for j in range(n_rp):
            jn = (j + 1) % n_rp
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = 1

    # Deep recessed dark cavity backing + metallic brake rotor well behind the spokes
    add_cylinder(bm, (sign * (-0.058), 0.0, 0.0), r_rim - 0.032, r_rim - 0.032, 0.022, segs=16, mat_idx=5, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder(bm, (sign * (-0.038), 0.0, 0.0), 0.165, 0.165, 0.020, segs=16, mat_idx=4, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # 4. Central Matte-Gray Spoke Hub Collar & Prominent Red Anodized Center Hub Cap
    x_collar = sign * 0.072
    add_cylinder(bm, (x_collar, 0.0, 0.0), 0.088, 0.084, 0.034, segs=12, mat_idx=1, rot_euler=(0.0, math.pi * 0.5, 0.0))
    # Stepped bright-red anodized center hub protruding cleanly into open rim face
    x_hub = sign * 0.098
    add_cylinder(bm, (x_hub, 0.0, 0.0), 0.052, 0.044, 0.036, segs=12, mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder(bm, (sign * 0.118, 0.0, 0.0), 0.036, 0.032, 0.018, segs=12, mat_idx=2, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # 5. 6 Sculpted Matte-Gray Rally Raid Spokes + 6 Brushed-Steel Lug Nuts + 12 Beadlock Bolts
    for k in range(6):
        ang = 2.0 * math.pi * (k / 6.0)
        dy, dz = math.cos(ang), math.sin(ang)
        r_mid = 0.146
        spoke_c = (sign * 0.088, dy * r_mid, dz * r_mid)
        q_rad = Vector((0.0, 1.0, 0.0)).rotation_difference(Vector((0.0, dy, dz)))
        m_spoke = (
            Matrix.Translation(spoke_c)
            @ q_rad.to_matrix().to_4x4()
            @ Euler((0.0, 0.0, sign * 0.14), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((0.032, 0.146, 0.050, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_spoke)
        set_faces_mat(bm, set(ret["verts"]), 1)

        # 6 Brushed-Steel Lug Nuts cleanly visible around the red center hub on the hub collar
        lug_ang = ang + math.pi / 6.0
        add_cylinder(
            bm,
            (sign * 0.098, math.cos(lug_ang) * 0.068, math.sin(lug_ang) * 0.068),
            0.012,
            0.010,
            0.026,
            segs=6,
            mat_idx=3,
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )

    # 12 silver beadlock bolts cleanly seated around outer beadlock ring face
    for b in range(12):
        bang = 2.0 * math.pi * (b / 12.0)
        add_cylinder(
            bm,
            (sign * (u_lip_out + 0.005), math.cos(bang) * (r_rim - 0.005), math.sin(bang) * (r_rim - 0.005)),
            0.009,
            0.009,
            0.012,
            segs=6,
            mat_idx=3,
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )

    # Guarantee EXACT grounding: min local Z == -TIRE_RADIUS -> world Z == 0.0000
    min_local_z = min(v.co.z for v in bm.verts)
    if abs(min_local_z + TIRE_RADIUS) > 1e-6:
        scale_r = TIRE_RADIUS / abs(min_local_z)
        for v in bm.verts:
            v.co.y *= scale_r
            v.co.z *= scale_r

    return finalize_mesh(bm, name, col=vehicle_col, mat_list=mat_list, smooth=True, split_angle_deg=38.0, location=center_xyz)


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
        bg.inputs["Color"].default_value = hex_to_rgba("#DFE5EC", 1.0)
        bg.inputs["Strength"].default_value = 0.80

    # 3 Soft Studio Area Lights (key on front-right to sculpt the bullbar, snorkel, Gazoo livery & bed!)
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

    add_area_light("Key_Light",  (-6.2, -6.5, 5.5), (0.0, -0.1, 1.00), energy=1550.0, size_x=6.8, size_y=4.4, color_hex="#FFF9F2")
    add_area_light("Fill_Light", ( 6.8, -4.5, 3.9), (0.0,  0.0, 0.95), energy=780.0,  size_x=6.8, size_y=4.2, color_hex="#EDF4FF")
    add_area_light("Rim_Light",  ( 2.8,  7.2, 5.2), (0.0,  0.4, 1.15), energy=1180.0, size_x=7.2, size_y=3.2, color_hex="#FFFFFF")

    # 3/4 Front-Right Hero Camera — showcases bullbar, headlights, Gazoo livery,
    # right-side A-pillar air snorkel, roof scoop/lightbar, knobby tires, AND bed spare wheels/sand boards!
    cdata = bpy.data.cameras.new("Hero_Camera")
    cdata.lens = 48.0
    cdata.clip_start = 0.1
    cdata.clip_end = 150.0
    cobj = bpy.data.objects.new("Hero_Camera", cdata)
    cam_pos = Vector((-5.55, -6.45, 2.18))
    cam_tgt = Vector((0.0, 0.06, 0.96))
    cobj.location = cam_pos
    cobj.rotation_euler = (cam_tgt - cam_pos).to_track_quat("-Z", "Y").to_euler()
    link_object(cobj, studio_col)
    bpy.context.scene.camera = cobj

    # FAST LIGHTWEIGHT BLENDER 5.3.1 EEVEE SETTINGS (Intel HD 500 GPU friendly)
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
    scene.view_settings.exposure = 0.06


# =============================================================================
# 8. METRICS, GLB EXPORT & PREVIEW RENDER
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

    vehicle_col = get_or_create_collection("Toyota_Hilux_Dakar")
    studio_col = get_or_create_collection("Studio")

    build_body_and_cab(vehicle_col, mats)
    build_widebody_fenders(vehicle_col, mats)
    build_front_end_and_bullbar(vehicle_col, mats)
    build_raid_equipment(vehicle_col, mats)
    build_chassis_and_suspension(vehicle_col, mats)

    # 4 Separate Rigged Wheels with exact rotational centers at (x, y, TIRE_RADIUS)
    build_dakar_wheel("Wheel_FL", (+TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), True,  vehicle_col, mats)
    build_dakar_wheel("Wheel_FR", (-TRACK_X, Y_FRONT_AXLE, TIRE_RADIUS), False, vehicle_col, mats)
    build_dakar_wheel("Wheel_RL", (+TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), True,  vehicle_col, mats)
    build_dakar_wheel("Wheel_RR", (-TRACK_X, Y_REAR_AXLE,  TIRE_RADIUS), False, vehicle_col, mats)

    build_studio_and_camera(studio_col, mats)

    bpy.context.view_layer.update()
    total_tris, per_obj, min_co, max_co = compute_vehicle_metrics(vehicle_col)
    size = max_co - min_co

    print("=" * 72)
    print("TOYOTA HILUX 4x4 DAKAR — BUILD METRICS")
    print("=" * 72)
    for obj_name, tris in per_obj:
        print(f"  {obj_name:<30s}: {tris:>6d} tris")
    print("-" * 72)
    print(f"  TOTAL TRIANGLES               : {total_tris:>6d} tris  (target: 10,000 - 20,000)")
    print(f"  BBOX MIN (X, Y, Z)            : ({min_co.x:+.4f}, {min_co.y:+.4f}, {min_co.z:+.4f}) m")
    print(f"  BBOX MAX (X, Y, Z)            : ({max_co.x:+.4f}, {max_co.y:+.4f}, {max_co.z:+.4f}) m")
    print(f"  DIMENSIONS (W x L x H)        : {size.x:.3f} m x {size.y:.3f} m x {size.z:.3f} m")
    print("=" * 72)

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
    print("=" * 72)


if __name__ == "__main__":
    main()
