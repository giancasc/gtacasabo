"""
KTM 450 SX-F (Factory Motocross / Off-Road Dirt Bike)
Procedural 3D Vehicle Builder for GTA Casabo — Blender 5.3.1

Coordinate Convention (Blender -> Three.js Y-up glTF):
  Forward = -Y  (becomes +Z in glTF)
  Up      = +Z  (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  Left    = +X  (becomes +X in glTF)
  Right   = -X

Wheel Rigging:
  Wheel_F : origin at (0.0, -0.745, 0.355), 21" motocross wheel (R = 0.355 m)
  Wheel_R : origin at (0.0, +0.745, 0.340), 19" motocross wheel (R = 0.340 m)

Triangle Budget: 10,000 - 20,000 triangles total.
"""

import math
import os
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# =============================================================================
# PATHS & CONSTANTS
# =============================================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
GLB_PATH = os.path.join(PROJECT_ROOT, "assets", "models", "ktm_450_sxf.glb")
RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
PREVIEW_PATH = os.path.join(RENDER_DIR, "preview.png")
ARTIFACT_PREVIEW_PATH = (
    r"C:\Users\pc\.gemini\antigravity\brain\878ec345-6162-496f-9de7-497e49b240f9"
    r"\ktm_450_sxf_preview.png"
)

# Real KTM 450 SX-F geometry parameters (meters)
WHEELBASE = 1.490
Y_FRONT_AXLE = -WHEELBASE * 0.5      # -0.745
Y_REAR_AXLE = +WHEELBASE * 0.5       # +0.745
R_FRONT = 0.355                      # 21" wheel w/ knobby tread
W_FRONT = 0.095
R_REAR = 0.340                       # 19" wheel w/ knobby tread
W_REAR = 0.125

FORK_RAKE_DEG = 26.1
FORK_RAKE = math.radians(FORK_RAKE_DEG)
FORK_DIR = Vector((0.0, math.sin(FORK_RAKE), math.cos(FORK_RAKE))).normalized()
FORK_FWD = Vector((0.0, -math.cos(FORK_RAKE), math.sin(FORK_RAKE))).normalized()
FORK_HALF_SPACING = 0.095            # 190 mm fork center-to-center

AXLE_F = Vector((0.0, Y_FRONT_AXLE, R_FRONT))
AXLE_R = Vector((0.0, Y_REAR_AXLE, R_REAR))
SWINGARM_PIVOT = Vector((0.0, 0.185, 0.415))


def fork_point(dist_along, fwd_offset=0.0, x=0.0):
    """Point relative to front axle along fork axis and perpendicular forward."""
    p = AXLE_F + FORK_DIR * dist_along + FORK_FWD * fwd_offset
    return Vector((x, p.y, p.z))


# =============================================================================
# COLOR & MATERIAL HELPERS (Blender 5.3 Principled BSDF)
# =============================================================================
def srgb_channel_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (
        srgb_channel_to_linear(r),
        srgb_channel_to_linear(g),
        srgb_channel_to_linear(b),
        1.0,
    )


def make_material(
    name,
    hex_color,
    metallic=0.0,
    roughness=0.45,
    specular=0.45,
    coat_weight=0.0,
    coat_roughness=0.2,
    emission_hex=None,
    emission_strength=0.0,
):
    mat = bpy.data.materials.new(name=name)
    if not mat.use_nodes:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_linear(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = specular
    bsdf.inputs["Coat Weight"].default_value = coat_weight
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    else:
        bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def create_materials():
    return {
        "ktm_orange": make_material(
            "KTM_Orange_Matte", "#E85A0C", metallic=0.02, roughness=0.42, specular=0.42, coat_weight=0.08, coat_roughness=0.30
        ),
        "ktm_frame": make_material(
            "KTM_Orange_Frame", "#F0550A", metallic=0.10, roughness=0.34, specular=0.50, coat_weight=0.14, coat_roughness=0.22
        ),
        "ktm_anodized": make_material(
            "KTM_Orange_Anodized", "#FA5B0A", metallic=0.86, roughness=0.26, specular=0.55
        ),
        "matte_white": make_material(
            "Matte_White_Plastic", "#ECEFF2", metallic=0.0, roughness=0.42, specular=0.40, coat_weight=0.06, coat_roughness=0.30
        ),
        "matte_black": make_material(
            "Matte_Black_Plastic", "#17181C", metallic=0.02, roughness=0.58, specular=0.34
        ),
        "subframe_gray": make_material(
            "Subframe_Dark_Gray", "#2D3036", metallic=0.35, roughness=0.46, specular=0.40
        ),
        "seat_black": make_material(
            "Seat_Grip_Black", "#131417", metallic=0.0, roughness=0.80, specular=0.22
        ),
        "tire_rubber": make_material(
            "Tire_Rubber", "#111214", metallic=0.0, roughness=0.84, specular=0.20
        ),
        "rim_black": make_material(
            "Rim_Anodized_Black", "#181A1F", metallic=0.76, roughness=0.34, specular=0.50
        ),
        "fork_outer": make_material(
            "WP_Fork_Outer", "#CFC8BC", metallic=0.88, roughness=0.24, specular=0.55
        ),
        "chrome": make_material(
            "Chrome_Stanchion", "#E6EAF0", metallic=0.98, roughness=0.08, specular=0.65
        ),
        "aluminum": make_material(
            "Satin_Aluminum", "#B8BEC6", metallic=0.86, roughness=0.32, specular=0.52
        ),
        "magnesium": make_material(
            "Dark_Magnesium", "#423D37", metallic=0.74, roughness=0.38, specular=0.48
        ),
        "steel": make_material(
            "Steel_Hardware", "#9BA2AC", metallic=0.92, roughness=0.28, specular=0.55
        ),
        "titanium": make_material(
            "Titanium_Exhaust", "#A89C8D", metallic=0.85, roughness=0.35, specular=0.50
        ),
        "carbon": make_material(
            "Carbon_Matte", "#1C1E22", metallic=0.18, roughness=0.42, specular=0.42
        ),
        "led_head": make_material(
            "LED_Headlight", "#F4F8FF", metallic=0.0, roughness=0.15, emission_hex="#EBF4FF", emission_strength=6.5
        ),
        "led_tail": make_material(
            "LED_Taillight", "#D41616", metallic=0.0, roughness=0.20, emission_hex="#FF1E1E", emission_strength=4.5
        ),
    }


# =============================================================================
# BMESH GEOMETRY PRIMITIVES & BUILDERS
# =============================================================================
class MeshBuilder:
    """Accumulates clean procedural bmesh geometry with per-face material indices."""

    def __init__(self, name, materials_dict):
        self.name = name
        self.bm = bmesh.new()
        self.materials_dict = materials_dict
        self.mat_list = []
        self.mat_idx_map = {}

    def mat_idx(self, key):
        if key not in self.mat_idx_map:
            self.mat_idx_map[key] = len(self.mat_list)
            self.mat_list.append(self.materials_dict[key])
        return self.mat_idx_map[key]

    def _assign_faces(self, faces, mat_key, smooth=True):
        m = self.mat_idx(mat_key)
        for f in faces:
            f.material_index = m
            f.smooth = smooth
        return faces

    def add_box(self, center, size, mat_key, rot_euler=(0.0, 0.0, 0.0), smooth=False):
        mat = (
            Matrix.Translation(Vector(center))
            @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        )
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mat)
        verts = res["verts"]
        vset = set(verts)
        faces = [f for f in self.bm.faces if all(v in vset for v in f.verts)]
        self._assign_faces(faces, mat_key, smooth=smooth)
        return verts

    def add_tapered_box(self, p0, p1, w0, h0, w1, h1, mat_key, up_hint=(0, 0, 1), smooth=False, cap0=True, cap1=True):
        """Box swept from p0 to p1 with rectangular cross-sections (w0 x h0) -> (w1 x h1)."""
        p0, p1 = Vector(p0), Vector(p1)
        axis = p1 - p0
        if axis.length < 1e-6:
            return []
        t = axis.normalized()
        up = Vector(up_hint)
        if abs(t.dot(up)) > 0.96:
            up = Vector((1.0, 0.0, 0.0))
        right = t.cross(up).normalized()
        up = right.cross(t).normalized()

        def ring(p, w, h):
            hw, hh = w * 0.5, h * 0.5
            pts = [
                p - right * hw - up * hh,
                p + right * hw - up * hh,
                p + right * hw + up * hh,
                p - right * hw + up * hh,
            ]
            return [self.bm.verts.new(pt) for pt in pts]

        r0 = ring(p0, w0, h0)
        r1 = ring(p1, w1, h1)
        faces = []
        for i in range(4):
            ni = (i + 1) % 4
            faces.append(self.bm.faces.new((r0[i], r0[ni], r1[ni], r1[i])))
        if cap0:
            faces.append(self.bm.faces.new((r0[3], r0[2], r0[1], r0[0])))
        if cap1:
            faces.append(self.bm.faces.new((r1[0], r1[1], r1[2], r1[3])))
        self._assign_faces(faces, mat_key, smooth=smooth)
        return r0 + r1

    def add_cylinder_between(
        self, p0, p1, r0, r1=None, segs=12, mat_key="steel", cap0=True, cap1=True, smooth=True
    ):
        if r1 is None:
            r1 = r0
        p0, p1 = Vector(p0), Vector(p1)
        axis = p1 - p0
        if axis.length < 1e-6:
            return []
        t = axis.normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(t.z) < 0.92 else Vector((1.0, 0.0, 0.0))
        u = t.cross(ref).normalized()
        v = t.cross(u).normalized()

        ring0, ring1 = [], []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            dir_r = u * ca + v * sa
            ring0.append(self.bm.verts.new(p0 + dir_r * r0))
            ring1.append(self.bm.verts.new(p1 + dir_r * r1))

        faces = []
        for i in range(segs):
            ni = (i + 1) % segs
            faces.append(self.bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i])))
        if cap0 and r0 > 1e-6:
            faces.append(self.bm.faces.new(list(reversed(ring0))))
        if cap1 and r1 > 1e-6:
            faces.append(self.bm.faces.new(ring1))
        self._assign_faces(faces, mat_key, smooth=smooth)
        return ring0 + ring1

    def add_tube_path(self, points, radii, segs=10, mat_key="ktm_frame", cap_start=True, cap_end=True, smooth=True, oval=(1.0, 1.0)):
        """Sweep a circular/oval tube along a 3D polyline using parallel transport frames."""
        pts = [Vector(p) for p in points]
        n = len(pts)
        if n < 2:
            return []
        if isinstance(radii, (int, float)):
            rads = [float(radii)] * n
        else:
            rads = list(radii)

        tangents = []
        for i in range(n):
            if i == 0:
                t = pts[1] - pts[0]
            elif i == n - 1:
                t = pts[-1] - pts[-2]
            else:
                t = (pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()
            if t.length < 1e-6:
                t = Vector((0.0, 1.0, 0.0))
            tangents.append(t.normalized())

        # Parallel transport frame
        t0 = tangents[0]
        ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u = (ref - t0 * ref.dot(t0)).normalized()
        v = t0.cross(u).normalized()

        rings = []
        for i in range(n):
            if i > 0:
                t_prev = tangents[i - 1]
                t_curr = tangents[i]
                rot_axis = t_prev.cross(t_curr)
                if rot_axis.length > 1e-6:
                    angle = math.acos(max(-1.0, min(1.0, t_prev.dot(t_curr))))
                    q = Matrix.Rotation(angle, 3, rot_axis.normalized())
                    u = (q @ u).normalized()
                u = (u - t_curr * u.dot(t_curr)).normalized()
                v = t_curr.cross(u).normalized()

            ring = []
            r = rads[i]
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                pt = pts[i] + u * (math.cos(a) * r * oval[0]) + v * (math.sin(a) * r * oval[1])
                ring.append(self.bm.verts.new(pt))
            rings.append(ring)

        faces = []
        for i in range(n - 1):
            rA, rB = rings[i], rings[i + 1]
            for s in range(segs):
                ns = (s + 1) % segs
                faces.append(self.bm.faces.new((rA[s], rA[ns], rB[ns], rB[s])))

        if cap_start:
            faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        if cap_end:
            faces.append(self.bm.faces.new(rings[-1]))

        self._assign_faces(faces, mat_key, smooth=smooth)
        return rings

    def add_loft(self, rings_pts, mat_key, closed_u=True, closed_v=False, cap_start=True, cap_end=True, smooth=True):
        """Loft a sequence of 3D rings (list of lists of (x,y,z))."""
        rings = [[self.bm.verts.new(Vector(p)) for p in ring] for ring in rings_pts]
        n_v = len(rings)
        n_u = len(rings[0])
        faces = []

        v_count = n_v if closed_v else n_v - 1
        u_count = n_u if closed_u else n_u - 1

        for iv in range(v_count):
            rA = rings[iv]
            rB = rings[(iv + 1) % n_v]
            for iu in range(u_count):
                niu = (iu + 1) % n_u
                faces.append(self.bm.faces.new((rA[iu], rA[niu], rB[niu], rB[iu])))

        if not closed_v and closed_u:
            if cap_start and n_u >= 3:
                faces.append(self.bm.faces.new(list(reversed(rings[0]))))
            if cap_end and n_u >= 3:
                faces.append(self.bm.faces.new(rings[-1]))

        self._assign_faces(faces, mat_key, smooth=smooth)
        return rings

    def add_thick_surface(self, grid_pts, thickness, mat_key, smooth=True, outward_dir=None):
        """
        Convert a 2D grid of 3D points (rows x cols) into a solid thick shell.
        Each point is offset by +/- thickness/2 along local surface normal.
        """
        rows = len(grid_pts)
        cols = len(grid_pts[0])
        pts = [[Vector(p) for p in row] for row in grid_pts]

        # Compute vertex normals
        norms = [[Vector((0, 0, 0)) for _ in range(cols)] for _ in range(rows)]
        for r in range(rows):
            for c in range(cols):
                r0 = max(0, r - 1)
                r1 = min(rows - 1, r + 1)
                c0 = max(0, c - 1)
                c1 = min(cols - 1, c + 1)
                dr = pts[r1][c] - pts[r0][c]
                dc = pts[r][c1] - pts[r][c0]
                n = dr.cross(dc)
                if n.length < 1e-6:
                    n = Vector((0, 0, 1))
                else:
                    n.normalize()
                if outward_dir is not None and n.dot(Vector(outward_dir)) < 0:
                    n = -n
                norms[r][c] = n

        half_t = thickness * 0.5
        top_v = [
            [self.bm.verts.new(pts[r][c] + norms[r][c] * half_t) for c in range(cols)]
            for r in range(rows)
        ]
        bot_v = [
            [self.bm.verts.new(pts[r][c] - norms[r][c] * half_t) for c in range(cols)]
            for r in range(rows)
        ]

        faces = []
        # Top & bottom skins
        for r in range(rows - 1):
            for c in range(cols - 1):
                faces.append(self.bm.faces.new((top_v[r][c], top_v[r][c + 1], top_v[r + 1][c + 1], top_v[r + 1][c])))
                faces.append(self.bm.faces.new((bot_v[r][c], bot_v[r + 1][c], bot_v[r + 1][c + 1], bot_v[r][c + 1])))

        # Stitch perimeter rim
        for c in range(cols - 1):
            faces.append(self.bm.faces.new((top_v[0][c], bot_v[0][c], bot_v[0][c + 1], top_v[0][c + 1])))
            faces.append(self.bm.faces.new((top_v[rows - 1][c + 1], bot_v[rows - 1][c + 1], bot_v[rows - 1][c], top_v[rows - 1][c])))
        for r in range(rows - 1):
            faces.append(self.bm.faces.new((top_v[r + 1][0], bot_v[r + 1][0], bot_v[r][0], top_v[r][0])))
            faces.append(self.bm.faces.new((top_v[r][cols - 1], bot_v[r][cols - 1], bot_v[r + 1][cols - 1], top_v[r + 1][cols - 1])))

        self._assign_faces(faces, mat_key, smooth=smooth)
        return faces

    def add_lathe_x(self, profile_xr, segs, mat_key, center=(0, 0, 0), smooth=True, close_profile=False):
        """Revolve a 2D (x_local, radius) profile around the X-axis (for wheels, hubs, rims, discs)."""
        cx, cy, cz = center
        n_p = len(profile_xr)
        rings = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for x_loc, r in profile_xr:
                ring.append(self.bm.verts.new((cx + x_loc, cy + r * ca, cz + r * sa)))
            rings.append(ring)

        faces = []
        p_count = n_p if close_profile else n_p - 1
        for s in range(segs):
            rA = rings[s]
            rB = rings[(s + 1) % segs]
            for p in range(p_count):
                np = (p + 1) % n_p
                faces.append(self.bm.faces.new((rA[p], rA[np], rB[np], rB[p])))

        self._assign_faces(faces, mat_key, smooth=smooth)
        return rings

    def add_extruded_poly_x(self, yz_pts, x0, x1, mat_key, smooth=False):
        """Extrude a 2D polygon in the YZ plane from x0 to x1 (x1 > x0)."""
        v0 = [self.bm.verts.new((x0, y, z)) for (y, z) in yz_pts]
        v1 = [self.bm.verts.new((x1, y, z)) for (y, z) in yz_pts]
        n = len(yz_pts)
        faces = []
        for i in range(n):
            ni = (i + 1) % n
            faces.append(self.bm.faces.new((v0[i], v0[ni], v1[ni], v1[i])))
        faces.append(self.bm.faces.new(list(reversed(v0))))
        faces.append(self.bm.faces.new(v1))
        self._assign_faces(faces, mat_key, smooth=smooth)
        return faces

    def finalize(self, collection, location=(0.0, 0.0, 0.0), sharp_angle_deg=42.0):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        # Split sharp edges so shading stays crisp in Blender 5.3 and glTF export
        sharp_thresh = math.radians(sharp_angle_deg)
        sharp_edges = [
            e for e in self.bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > sharp_thresh
        ]
        if sharp_edges:
            bmesh.ops.split_edges(self.bm, edges=sharp_edges)

        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()

        for mat in self.mat_list:
            mesh.materials.append(mat)

        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = Vector(location)
        collection.objects.link(obj)
        return obj


def eval_catmull_rom(ctrl_pts, samples_per_seg=4):
    """Smooth Catmull-Rom spline through 3D control points."""
    pts = [Vector(p) for p in ctrl_pts]
    if len(pts) < 2:
        return pts
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        steps = samples_per_seg
        for s in range(steps):
            t = s / float(steps)
            t2 = t * t
            t3 = t2 * t
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(p)
    out.append(pts[-1])
    return out


# =============================================================================
# 1. WHEELS (Wheel_F & Wheel_R — Exact Origin at Axle Center, Min Z = 0.000)
# =============================================================================
def build_motocross_wheel(
    name,
    axle_pos,
    r_total,
    tire_width,
    r_rim,
    materials,
    collection,
    is_front=True,
):
    """
    Build a high-detail motocross wheel centered at local (0, 0, 0) with object
    origin placed at `axle_pos` = (0.0, y_axle, r_total).
    Guarantees outermost bottom tread touches exact local z = -r_total (world Z = 0.000).
    """
    mb = MeshBuilder(name, materials)
    knob_h = 0.0135 if not is_front else 0.0115
    r_carcass = r_total - knob_h
    hw = tire_width * 0.5
    rim_hw = hw * 0.72

    # --- 1A. Tire Carcass (rounded motocross tire profile) ---
    tire_prof = [
        (-rim_hw * 0.88, r_rim - 0.004),
        (-hw * 0.96, r_rim + (r_carcass - r_rim) * 0.35),
        (-hw * 0.98, r_rim + (r_carcass - r_rim) * 0.72),
        (-hw * 0.68, r_carcass - 0.005),
        (-hw * 0.24, r_carcass),
        (+hw * 0.24, r_carcass),
        (+hw * 0.68, r_carcass - 0.005),
        (+hw * 0.98, r_rim + (r_carcass - r_rim) * 0.72),
        (+hw * 0.96, r_rim + (r_carcass - r_rim) * 0.35),
        (+rim_hw * 0.88, r_rim - 0.004),
    ]
    mb.add_lathe_x(tire_prof, segs=32, mat_key="tire_rubber", smooth=True, close_profile=False)

    # --- 1B. Aggressive Motocross Knobby Tread Blocks ---
    # 28 pitches (divisible by 4 -> exact knob at theta = -pi/2, bottom contact at Z = 0.000!)
    n_pitches = 28
    for i in range(n_pitches):
        theta = -math.pi * 0.5 + 2.0 * math.pi * i / n_pitches
        # Outward radial & circumferential tangent vectors in YZ plane
        rad = Vector((0.0, math.cos(theta), math.sin(theta)))
        tan = Vector((0.0, -math.sin(theta), math.cos(theta)))

        def add_knob(x_c, width_x, len_t, base_r, top_r, tilt_x=0.0):
            # Tapered trapezoidal MX knob; outer top sits at exact top_r
            rx = Vector((1.0, 0.0, 0.0))
            base_c = Vector((x_c, 0.0, 0.0)) + rad * base_r
            top_c = Vector((x_c, 0.0, 0.0)) + rad * top_r + rx * (tilt_x * (top_r - base_r))

            bx, bt = width_x * 0.5, len_t * 0.5
            tx, tt = width_x * 0.40, len_t * 0.38

            b0 = mb.bm.verts.new(base_c - rx * bx - tan * bt)
            b1 = mb.bm.verts.new(base_c + rx * bx - tan * bt)
            b2 = mb.bm.verts.new(base_c + rx * bx + tan * bt)
            b3 = mb.bm.verts.new(base_c - rx * bx + tan * bt)

            t0 = mb.bm.verts.new(top_c - rx * tx - tan * tt)
            t1 = mb.bm.verts.new(top_c + rx * tx - tan * tt)
            t2 = mb.bm.verts.new(top_c + rx * tx + tan * tt)
            t3 = mb.bm.verts.new(top_c - rx * tx + tan * tt)

            faces = [
                mb.bm.faces.new((b0, b1, t1, t0)),
                mb.bm.faces.new((b1, b2, t2, t1)),
                mb.bm.faces.new((b2, b3, t3, t2)),
                mb.bm.faces.new((b3, b0, t0, t3)),
                mb.bm.faces.new((t0, t1, t2, t3)),
            ]
            mb._assign_faces(faces, "tire_rubber", smooth=False)

        if i % 2 == 0:
            # Wide paddle center lug (touches exact r_total at bottom!)
            c_w = tire_width * (0.44 if not is_front else 0.38)
            add_knob(0.0, c_w, 0.030, r_carcass - 0.003, r_total, tilt_x=0.0)
            # Outer aggressive side bite lugs
            sx = hw * 0.78
            add_knob(+sx, tire_width * 0.25, 0.028, r_carcass - 0.010, r_total - 0.006, tilt_x=+0.34)
            add_knob(-sx, tire_width * 0.25, 0.028, r_carcass - 0.010, r_total - 0.006, tilt_x=-0.34)
        else:
            # Twin staggered intermediate lugs
            mx = hw * 0.38
            add_knob(+mx, tire_width * 0.27, 0.030, r_carcass - 0.004, r_total - 0.0015, tilt_x=+0.14)
            add_knob(-mx, tire_width * 0.27, 0.030, r_carcass - 0.004, r_total - 0.0015, tilt_x=-0.14)

    # --- 1C. Matte-Black Anodized Excel-Style Rim Hoop ---
    r_rim_in = r_rim - 0.021
    rim_prof = [
        (-rim_hw, r_rim + 0.001),
        (-rim_hw * 0.92, r_rim_in + 0.005),
        (-rim_hw * 0.45, r_rim_in),
        (+rim_hw * 0.45, r_rim_in),
        (+rim_hw * 0.92, r_rim_in + 0.005),
        (+rim_hw, r_rim + 0.001),
        (+rim_hw * 0.82, r_rim + 0.001),
        (+rim_hw * 0.72, r_rim - 0.006),
        (-rim_hw * 0.72, r_rim - 0.006),
        (-rim_hw * 0.82, r_rim + 0.001),
    ]
    mb.add_lathe_x(rim_prof, segs=32, mat_key="rim_black", smooth=True, close_profile=True)

    # --- 1D. Bright KTM-Orange Anodized CNC Hub ---
    hub_hw = 0.056 if is_front else 0.072
    flange_x = hub_hw * 0.68
    flange_r = 0.052 if is_front else 0.062
    barrel_r = 0.028 if is_front else 0.032
    hub_prof = [
        (-hub_hw, 0.014),
        (-hub_hw, 0.024),
        (-flange_x - 0.007, 0.028),
        (-flange_x - 0.005, flange_r),
        (-flange_x + 0.005, flange_r),
        (-flange_x + 0.008, barrel_r),
        (+flange_x - 0.008, barrel_r),
        (+flange_x - 0.005, flange_r),
        (+flange_x + 0.005, flange_r),
        (+flange_x + 0.007, 0.028),
        (+hub_hw, 0.024),
        (+hub_hw, 0.014),
    ]
    mb.add_lathe_x(hub_prof, segs=20, mat_key="ktm_anodized", smooth=True, close_profile=True)
    # Axle core tube
    mb.add_cylinder_between((-hub_hw - 0.015, 0, 0), (hub_hw + 0.015, 0, 0), 0.013, 0.013, segs=10, mat_key="steel")

    # --- 1E. Laced Wire Spokes (24 spokes per wheel, tangential cross lacing) ---
    n_spokes_side = 12
    for side in (-1, 1):
        for i in range(n_spokes_side):
            a_hub = 2.0 * math.pi * (i + (0.25 if side > 0 else 0.75)) / n_spokes_side
            # Alternate leading/trailing spoke angle for authentic motocross cross-lace
            twist = 0.36 if (i % 2 == 0) else -0.36
            a_rim = a_hub + twist
            p_hub = Vector((
                side * flange_x,
                (flange_r - 0.006) * math.cos(a_hub),
                (flange_r - 0.006) * math.sin(a_hub),
            ))
            p_rim = Vector((
                side * (rim_hw * 0.22),
                (r_rim_in + 0.003) * math.cos(a_rim),
                (r_rim_in + 0.003) * math.sin(a_rim),
            ))
            mb.add_cylinder_between(p_hub, p_rim, 0.0022, 0.0022, segs=4, mat_key="steel", cap0=False, cap1=False, smooth=False)

    # --- 1F. Wave Steel Brake Disc ---
    # Front disc on left (+X), Rear disc on right (-X) (true KTM 450 SX-F layout!)
    disc_side = +1.0 if is_front else -1.0
    disc_x = disc_side * (hub_hw + 0.004)
    disc_r_out = 0.132 if is_front else 0.112
    disc_r_in = disc_r_out - 0.028
    disc_segs = 24
    # Wave outer ring
    ring_l, ring_r = [], []
    ring_in_l, ring_in_r = [], []
    t_disc = 0.0035
    for s in range(disc_segs):
        a = 2.0 * math.pi * s / disc_segs
        wave = 0.0045 * math.sin(a * 6.0)
        ro = disc_r_out + wave
        ri = disc_r_in + wave * 0.4
        ca, sa = math.cos(a), math.sin(a)
        ring_l.append(mb.bm.verts.new((disc_x - t_disc * 0.5, ro * ca, ro * sa)))
        ring_r.append(mb.bm.verts.new((disc_x + t_disc * 0.5, ro * ca, ro * sa)))
        ring_in_l.append(mb.bm.verts.new((disc_x - t_disc * 0.5, ri * ca, ri * sa)))
        ring_in_r.append(mb.bm.verts.new((disc_x + t_disc * 0.5, ri * ca, ri * sa)))

    disc_faces = []
    for s in range(disc_segs):
        ns = (s + 1) % disc_segs
        disc_faces.append(mb.bm.faces.new((ring_in_l[s], ring_l[s], ring_l[ns], ring_in_l[ns])))
        disc_faces.append(mb.bm.faces.new((ring_in_r[ns], ring_r[ns], ring_r[s], ring_in_r[s])))
        disc_faces.append(mb.bm.faces.new((ring_l[s], ring_r[s], ring_r[ns], ring_l[ns])))
        disc_faces.append(mb.bm.faces.new((ring_in_r[s], ring_in_l[s], ring_in_l[ns], ring_in_r[ns])))
    mb._assign_faces(disc_faces, "steel", smooth=False)

    # Disc carrier spokes (6 arms)
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        p0 = Vector((disc_x, 0.025 * math.cos(a), 0.025 * math.sin(a)))
        p1 = Vector((disc_x, (disc_r_in + 0.006) * math.cos(a + 0.14), (disc_r_in + 0.006) * math.sin(a + 0.14)))
        mb.add_tapered_box(p0, p1, 0.004, 0.011, 0.004, 0.009, "steel", up_hint=(1, 0, 0), smooth=False)

    # --- 1G. Rear Anodized-Orange / Steel Sprocket (Left +X side of Rear Wheel) ---
    if not is_front:
        spr_x = +(hub_hw + 0.010)
        spr_r_outer = 0.124
        spr_r_root = 0.114
        spr_r_in = 0.072
        n_teeth = 24
        spr_t = 0.0055

        # Outer toothed band (48 radial verts alternating root & tooth tip)
        n_pts = n_teeth * 2
        v_ol, v_or, v_il, v_ir = [], [], [], []
        for s in range(n_pts):
            a = 2.0 * math.pi * s / n_pts
            r_o = spr_r_outer if (s % 2 == 0) else spr_r_root
            ca, sa = math.cos(a), math.sin(a)
            v_ol.append(mb.bm.verts.new((spr_x - spr_t * 0.5, r_o * ca, r_o * sa)))
            v_or.append(mb.bm.verts.new((spr_x + spr_t * 0.5, r_o * ca, r_o * sa)))
            v_il.append(mb.bm.verts.new((spr_x - spr_t * 0.5, spr_r_in * ca, spr_r_in * sa)))
            v_ir.append(mb.bm.verts.new((spr_x + spr_t * 0.5, spr_r_in * ca, spr_r_in * sa)))

        sfaces = []
        for s in range(n_pts):
            ns = (s + 1) % n_pts
            sfaces.append(mb.bm.faces.new((v_il[s], v_ol[s], v_ol[ns], v_il[ns])))
            sfaces.append(mb.bm.faces.new((v_ir[ns], v_or[ns], v_or[s], v_ir[s])))
            sfaces.append(mb.bm.faces.new((v_ol[s], v_or[s], v_or[ns], v_ol[ns])))
            sfaces.append(mb.bm.faces.new((v_ir[s], v_il[s], v_il[ns], v_ir[ns])))
        mb._assign_faces(sfaces, "ktm_anodized", smooth=False)

        # 6 sprocket spider arms
        for k in range(6):
            a = 2.0 * math.pi * k / 6.0
            p0 = Vector((spr_x, 0.032 * math.cos(a), 0.032 * math.sin(a)))
            p1 = Vector((spr_x, (spr_r_in + 0.008) * math.cos(a), (spr_r_in + 0.008) * math.sin(a)))
            mb.add_tapered_box(p0, p1, 0.0055, 0.017, 0.0055, 0.014, "ktm_anodized", up_hint=(1, 0, 0), smooth=False)

    # Verify exact minimum Z == -r_total (shifts/clamps tiny float epsilon)
    min_local_z = min(v.co.z for v in mb.bm.verts)
    if abs(min_local_z + r_total) > 1e-5:
        scale_z = r_total / abs(min_local_z)
        for v in mb.bm.verts:
            v.co.y *= scale_z
            v.co.z *= scale_z

    return mb.finalize(collection, location=axle_pos, sharp_angle_deg=38.0)


# =============================================================================
# 2. SIGNATURE ORANGE CHROMOLY TRELLIS / CRADLE FRAME + SUBFRAME
# =============================================================================
def build_frame(materials, collection):
    mb = MeshBuilder("KTM_Frame_Chassis", materials)

    # Steering head tube (slightly behind fork axis)
    head_bot = fork_point(0.695, fwd_offset=-0.030, x=0.0)
    head_top = fork_point(0.895, fwd_offset=-0.030, x=0.0)
    mb.add_cylinder_between(head_bot, head_top, 0.029, 0.029, segs=14, mat_key="ktm_frame")

    # Central backbone spine running back from head_top toward shock mount
    shock_mount = Vector((0.0, 0.255, 0.755))
    backbone_pts = eval_catmull_rom([
        head_top - FORK_DIR * 0.04,
        Vector((0.0, -0.18, 0.96)),
        Vector((0.0, 0.06, 0.84)),
        shock_mount,
    ], samples_per_seg=4)
    mb.add_tube_path(backbone_pts, [0.025] * len(backbone_pts), segs=10, mat_key="ktm_frame", oval=(1.1, 0.85))

    # Twin signature KTM orange perimeter spars (left +X, right -X) sweeping down to swingarm pivot
    for side in (-1.0, 1.0):
        spar_pts = eval_catmull_rom([
            Vector((side * 0.022, head_top.y + 0.02, head_top.z - 0.05)),
            Vector((side * 0.088, -0.08, 0.86)),
            Vector((side * 0.118, 0.12, 0.65)),
            Vector((side * 0.112, SWINGARM_PIVOT.y, SWINGARM_PIVOT.z + 0.04)),
            Vector((side * 0.105, SWINGARM_PIVOT.y - 0.01, 0.365)),
        ], samples_per_seg=4)
        mb.add_tube_path(spar_pts, 0.0185, segs=8, mat_key="ktm_frame", oval=(0.85, 1.25))

        # Diagonal trellis brace connecting backbone to lower spar
        mb.add_cylinder_between(
            Vector((side * 0.02, 0.04, 0.84)),
            Vector((side * 0.112, 0.17, 0.56)),
            0.012, 0.012, segs=8, mat_key="ktm_frame"
        )

    # Front downtube from steering head bottom down to engine front cradle
    downtube_split = Vector((0.0, -0.255, 0.515))
    mb.add_cylinder_between(head_bot + FORK_DIR * 0.025, downtube_split, 0.021, 0.019, segs=10, mat_key="ktm_frame")

    # Twin lower engine cradle rails (Ground clearance ~0.35 m!)
    for side in (-1.0, 1.0):
        cradle_pts = eval_catmull_rom([
            downtube_split,
            Vector((side * 0.072, -0.215, 0.382)),
            Vector((side * 0.095, -0.05, 0.362)),
            Vector((side * 0.105, SWINGARM_PIVOT.y - 0.01, 0.365)),
        ], samples_per_seg=3)
        mb.add_tube_path(cradle_pts, 0.0155, segs=8, mat_key="ktm_frame")

        # Forged orange frame pivot gusset plate around swingarm pivot
        mb.add_tapered_box(
            Vector((side * 0.112, SWINGARM_PIVOT.y, 0.360)),
            Vector((side * 0.114, SWINGARM_PIVOT.y + 0.005, 0.565)),
            0.018, 0.068, 0.016, 0.048,
            "ktm_frame", up_hint=(0, 1, 0), smooth=False
        )

    # Crossbars between cradle rails & swingarm pivot shaft
    mb.add_cylinder_between((-0.095, -0.10, 0.362), (0.095, -0.10, 0.362), 0.012, 0.012, segs=8, mat_key="ktm_frame")
    mb.add_cylinder_between((-0.105, 0.08, 0.364), (0.105, 0.08, 0.364), 0.012, 0.012, segs=8, mat_key="ktm_frame")
    mb.add_cylinder_between(
        (-0.128, SWINGARM_PIVOT.y, SWINGARM_PIVOT.z),
        (+0.128, SWINGARM_PIVOT.y, SWINGARM_PIVOT.z),
        0.014, 0.014, segs=10, mat_key="steel"
    )
    # Upper shock tower yoke
    mb.add_box(shock_mount, (0.068, 0.055, 0.048), "ktm_frame", rot_euler=(-0.35, 0, 0))

    # --- Matte-Black Composite Skid Plate (Z min = 0.348) ---
    skid_grid = []
    skid_profile_yz = [
        (-0.265, 0.445, 0.058),
        (-0.225, 0.355, 0.088),
        (-0.080, 0.348, 0.105),
        (+0.120, 0.350, 0.106),
        (+0.195, 0.362, 0.092),
    ]
    for y, z, hw in skid_profile_yz:
        skid_grid.append([
            (-hw, y, z + 0.022),
            (-hw * 0.55, y, z),
            (0.0, y, z - 0.002),
            (+hw * 0.55, y, z),
            (+hw, y, z + 0.022),
        ])
    mb.add_thick_surface(skid_grid, 0.008, "matte_black", smooth=False, outward_dir=(0, 0, -1))

    # --- Aluminum-Reinforced Polyamide Rear Subframe (Signature KTM Dark Gray) ---
    for side in (-1.0, 1.0):
        # Upper subframe rail
        sub_up = eval_catmull_rom([
            Vector((side * 0.055, 0.22, 0.75)),
            Vector((side * 0.085, 0.45, 0.82)),
            Vector((side * 0.070, 0.72, 0.90)),
            Vector((side * 0.045, 0.84, 0.94)),
        ], samples_per_seg=3)
        mb.add_tube_path(sub_up, 0.013, segs=6, mat_key="subframe_gray", smooth=False)

        # Lower diagonal strut
        sub_lo = eval_catmull_rom([
            Vector((side * 0.105, 0.23, 0.51)),
            Vector((side * 0.095, 0.48, 0.69)),
            Vector((side * 0.072, 0.70, 0.89)),
        ], samples_per_seg=3)
        mb.add_tube_path(sub_lo, 0.012, segs=6, mat_key="subframe_gray", smooth=False)

    # Subframe rear bridge
    mb.add_cylinder_between((-0.055, 0.78, 0.92), (0.055, 0.78, 0.92), 0.011, 0.011, segs=6, mat_key="subframe_gray")

    return mb.finalize(collection, sharp_angle_deg=42.0)


# =============================================================================
# 3. INVERTED WP FRONT FORKS, TRIPLE CLAMPS & FRONT BRAKE
# =============================================================================
def build_front_forks(materials, collection):
    mb = MeshBuilder("Front_Forks_WP", materials)

    # Fork tubes (left +X, right -X)
    for side in (-1.0, 1.0):
        x = side * FORK_HALF_SPACING
        # Lower chrome inner stanchion (from axle lug up to outer tube seal)
        p_axle = fork_point(0.0, 0.0, x)
        p_seal = fork_point(0.36, 0.0, x)
        p_top = fork_point(0.935, 0.0, x)

        mb.add_cylinder_between(p_axle, p_seal + FORK_DIR * 0.03, 0.0225, 0.0225, segs=12, mat_key="chrome")
        # Upper inverted WP satin silver/champagne outer fork leg (tapered subtly)
        mb.add_cylinder_between(p_seal, p_top, 0.0275, 0.0285, segs=14, mat_key="fork_outer")
        # Orange anodized WP top fork cap
        mb.add_cylinder_between(p_top, p_top + FORK_DIR * 0.014, 0.026, 0.022, segs=12, mat_key="ktm_anodized")
        # Black dust wiper seal ring at junction
        mb.add_cylinder_between(p_seal - FORK_DIR * 0.015, p_seal + FORK_DIR * 0.015, 0.0295, 0.0295, segs=12, mat_key="matte_black")

        # Cast aluminum lower axle lug clamp (extends slightly forward of stanchion)
        lug_bot = p_axle - FORK_DIR * 0.028
        lug_top = p_axle + FORK_DIR * 0.055
        mb.add_tapered_box(lug_bot, lug_top, 0.036, 0.052, 0.038, 0.046, "aluminum", up_hint=(1, 0, 0), smooth=False)

        # Iconic White Molded Lower Fork Guards (wrapping front & outer face of chrome stanchion)
        guard_grid = []
        for s in range(5):
            t = s / 4.0
            d = 0.055 + t * 0.305
            base = fork_point(d, 0.0, x)
            r_g = 0.031 + (0.004 if t > 0.7 else 0.0)
            row = []
            # Arc wrapping front and outer side of fork tube
            angles = [-0.55, 0.0, 0.65, 1.35] if side > 0 else [0.55, 0.0, -0.65, -1.35]
            for ang in angles:
                # ang=0 is straight forward (FORK_FWD), side*positive is outward in X
                pt = base + FORK_FWD * (r_g * math.cos(ang)) + Vector((math.sin(ang) * r_g, 0.0, 0.0))
                row.append(pt)
            guard_grid.append(row)
        mb.add_thick_surface(guard_grid, 0.0055, "matte_white", smooth=True)

    # Front axle pinch shaft connecting lower lugs
    mb.add_cylinder_between(
        (-FORK_HALF_SPACING - 0.022, Y_FRONT_AXLE, R_FRONT),
        (+FORK_HALF_SPACING + 0.022, Y_FRONT_AXLE, R_FRONT),
        0.013, 0.013, segs=10, mat_key="steel"
    )

    # --- CNC-Machined Anodized KTM-Orange Upper & Lower Triple Clamps ---
    for dist_tc, thick in [(0.705, 0.044), (0.895, 0.030)]:
        c_mid = fork_point(dist_tc, fwd_offset=-0.016, x=0.0)
        # Main machined bridge bar
        p_l = fork_point(dist_tc, fwd_offset=-0.004, x=+FORK_HALF_SPACING)
        p_r = fork_point(dist_tc, fwd_offset=-0.004, x=-FORK_HALF_SPACING)
        # Left & right clamp collars around fork legs
        for side in (-1.0, 1.0):
            p_b = fork_point(dist_tc - thick * 0.5, 0.0, side * FORK_HALF_SPACING)
            p_t = fork_point(dist_tc + thick * 0.5, 0.0, side * FORK_HALF_SPACING)
            mb.add_cylinder_between(p_b, p_t, 0.036, 0.036, segs=12, mat_key="ktm_anodized")
        # Sculpted bridge connecting fork collars and steering stem
        mb.add_tapered_box(
            c_mid - FORK_DIR * (thick * 0.48),
            c_mid + FORK_DIR * (thick * 0.48),
            FORK_HALF_SPACING * 2.0 + 0.025, 0.058,
            FORK_HALF_SPACING * 2.0 + 0.025, 0.058,
            "ktm_anodized", up_hint=FORK_FWD, smooth=False
        )

    # Steering stem nut on top clamp
    stem_top = fork_point(0.915, fwd_offset=-0.028, x=0.0)
    mb.add_cylinder_between(stem_top - FORK_DIR * 0.02, stem_top + FORK_DIR * 0.015, 0.017, 0.015, segs=8, mat_key="steel")

    # Front Brembo-style brake caliper on Left (+X) lower fork lug gripping front disc
    cal_p = Vector((+0.072, Y_FRONT_AXLE + 0.115, R_FRONT + 0.055))
    mb.add_box(cal_p, (0.044, 0.072, 0.054), "aluminum", rot_euler=(0.45, 0.0, 0.0))
    # Caliper mounting bracket to left fork lug
    mb.add_tapered_box(
        fork_point(0.035, 0.0, +FORK_HALF_SPACING),
        cal_p,
        0.016, 0.028, 0.018, 0.026, "aluminum", smooth=False
    )
    # Front braided brake hose curving up inside left fork guard to right bar master cylinder
    hose_pts = eval_catmull_rom([
        cal_p + Vector((0.0, 0.0, 0.02)),
        fork_point(0.32, fwd_offset=-0.035, x=+0.088),
        fork_point(0.66, fwd_offset=-0.025, x=+0.075),
        fork_point(0.88, fwd_offset=+0.035, x=+0.020),
        Vector((-0.14, -0.31, 1.225)),
    ], samples_per_seg=3)
    mb.add_tube_path(hose_pts, 0.0045, segs=6, mat_key="matte_black")

    return mb.finalize(collection, sharp_angle_deg=42.0)


# =============================================================================
# 4. CAST ALUMINUM REAR SWINGARM, COIL MONO-SHOCK & LINKAGE
# =============================================================================
def build_rear_suspension(materials, collection):
    mb = MeshBuilder("Rear_Suspension_WP", materials)

    # --- 4A. Cast Satin-Aluminum Tapered Motocross Swingarm ---
    # Front pivot cross-yoke
    mb.add_cylinder_between(
        (-0.105, SWINGARM_PIVOT.y, SWINGARM_PIVOT.z),
        (+0.105, SWINGARM_PIVOT.y, SWINGARM_PIVOT.z),
        0.034, 0.034, segs=12, mat_key="aluminum"
    )
    mb.add_box((0.0, SWINGARM_PIVOT.y + 0.06, SWINGARM_PIVOT.z + 0.004), (0.195, 0.095, 0.056), "aluminum")

    # Twin gracefully tapered sculpted swingarm beams (left +X, right -X)
    for side in (-1.0, 1.0):
        arm_stations = [
            # (y, z, x_inner, x_outer, height)
            (SWINGARM_PIVOT.y + 0.04, SWINGARM_PIVOT.z + 0.005, 0.058, 0.104, 0.078),
            (0.34, 0.402, 0.082, 0.114, 0.072),
            (0.50, 0.378, 0.088, 0.116, 0.062),
            (0.65, 0.354, 0.086, 0.112, 0.052),
            (Y_REAR_AXLE + 0.035, R_REAR, 0.082, 0.108, 0.044),
        ]
        rings = []
        for y, z, xi, xo, h in arm_stations:
            hh = h * 0.5
            x_in = side * xi
            x_out = side * xo
            # Order consistently depending on side
            if side > 0:
                rings.append([
                    (x_in, y, z - hh),
                    (x_out, y, z - hh * 0.88),
                    (x_out, y, z + hh * 0.88),
                    (x_in, y, z + hh),
                ])
            else:
                rings.append([
                    (x_out, y, z - hh * 0.88),
                    (x_in, y, z - hh),
                    (x_in, y, z + hh),
                    (x_out, y, z + hh * 0.88),
                ])
        mb.add_loft(rings, "aluminum", closed_u=True, closed_v=False, cap_start=True, cap_end=True, smooth=False)

        # CNC orange rear axle block & chain adjuster
        mb.add_box((side * 0.098, Y_REAR_AXLE, R_REAR), (0.026, 0.046, 0.036), "ktm_anodized")

    # Black plastic chain slider hugging the top & front of left (+X) swingarm beam
    mb.add_tapered_box(
        (0.095, SWINGARM_PIVOT.y + 0.01, SWINGARM_PIVOT.z + 0.042),
        (0.100, 0.48, 0.415),
        0.028, 0.014, 0.024, 0.012, "matte_black", smooth=False
    )

    # Rear brake caliper mounted on right (-X) swingarm beam above rear disc
    mb.add_box((-0.078, Y_REAR_AXLE - 0.072, R_REAR + 0.095), (0.046, 0.072, 0.048), "aluminum", rot_euler=(-0.3, 0, 0))

    # --- 4B. WP Rear Mono-Shock with True 3D Helical KTM-Orange Coil Spring ---
    shock_top = Vector((0.0, 0.255, 0.745))
    shock_bot = Vector((0.0, 0.295, 0.365))
    s_axis = (shock_bot - shock_top).normalized()
    s_u = Vector((1.0, 0.0, 0.0))
    s_v = s_axis.cross(s_u).normalized()

    # Shock aluminum body & chrome damper rod
    mb.add_cylinder_between(shock_top, shock_top + s_axis * 0.24, 0.024, 0.024, segs=12, mat_key="aluminum")
    mb.add_cylinder_between(shock_top + s_axis * 0.22, shock_bot, 0.010, 0.010, segs=10, mat_key="chrome")
    # Orange spring preload collar rings
    mb.add_cylinder_between(shock_top + s_axis * 0.055, shock_top + s_axis * 0.075, 0.038, 0.038, segs=12, mat_key="ktm_anodized")
    mb.add_cylinder_between(shock_top + s_axis * 0.305, shock_top + s_axis * 0.322, 0.036, 0.036, segs=12, mat_key="aluminum")

    # Piggyback nitrogen reservoir canister angled off shock head
    res_p0 = shock_top + s_axis * 0.035 + Vector((-0.022, 0.032, 0.0))
    res_p1 = res_p0 + Vector((-0.018, 0.075, -0.045))
    mb.add_cylinder_between(res_p0, res_p1, 0.019, 0.019, segs=10, mat_key="fork_outer")

    # 3D Helical KTM-Orange Coil Spring (6.5 turns)
    n_turns = 6.5
    coil_samples = 46
    coil_r = 0.036
    coil_pts = []
    for i in range(coil_samples + 1):
        t = i / float(coil_samples)
        ang = t * n_turns * 2.0 * math.pi
        z_along = 0.078 + t * 0.225
        pt = shock_top + s_axis * z_along + (s_u * math.cos(ang) + s_v * math.sin(ang)) * coil_r
        coil_pts.append(pt)
    mb.add_tube_path(coil_pts, 0.0068, segs=6, mat_key="ktm_frame", cap_start=True, cap_end=True, smooth=True)

    # --- 4C. Cast Aluminum Pro-Link Rear Suspension Linkage ---
    link_frame = Vector((0.0, SWINGARM_PIVOT.y + 0.01, 0.352))
    link_swing = Vector((0.0, 0.365, 0.382))
    mb.add_tapered_box(link_frame, shock_bot, 0.048, 0.024, 0.044, 0.026, "aluminum", smooth=False)
    for side in (-1.0, 1.0):
        mb.add_tapered_box(
            Vector((side * 0.030, shock_bot.y, shock_bot.z)),
            Vector((side * 0.030, link_swing.y, link_swing.z)),
            0.012, 0.022, 0.012, 0.020, "aluminum", smooth=False
        )

    return mb.finalize(collection, sharp_angle_deg=42.0)


# =============================================================================
# 5. 450cc SOHC ENGINE, TWIN RADIATORS & DRIVE CHAIN (+X LEFT SIDE)
# =============================================================================
def build_engine_drivetrain(materials, collection):
    mb = MeshBuilder("Engine_Radiators_Chain", materials)

    # --- 5A. Compact 450cc Crankcase & Gearbox Housing (Satin Cast Aluminum) ---
    crank_poly = [
        (-0.165, 0.435),
        (-0.125, 0.378),
        (+0.105, 0.378),
        (+0.165, 0.425),
        (+0.160, 0.525),
        (+0.065, 0.565),
        (-0.085, 0.555),
        (-0.155, 0.505),
    ]
    mb.add_extruded_poly_x(crank_poly, -0.072, +0.072, "aluminum", smooth=False)

    # Right-side (-X) Sculpted Dark-Magnesium Clutch Cover & Water Pump
    clutch_c = Vector((-0.090, -0.005, 0.455))
    mb.add_cylinder_between((-0.070, clutch_c.y, clutch_c.z), (-0.108, clutch_c.y, clutch_c.z), 0.072, 0.064, segs=14, mat_key="magnesium")
    # Inner KTM clutch dome
    mb.add_cylinder_between((-0.104, clutch_c.y + 0.015, clutch_c.z + 0.005), (-0.118, clutch_c.y + 0.015, clutch_c.z + 0.005), 0.048, 0.044, segs=12, mat_key="matte_black")
    # Water pump housing ahead of clutch
    mb.add_cylinder_between((-0.072, -0.105, 0.475), (-0.105, -0.105, 0.475), 0.034, 0.030, segs=10, mat_key="aluminum")

    # Left-side (+X) Dark-Magnesium Ignition/Stator Cover & Countershaft Sprocket Guard
    mb.add_cylinder_between((+0.070, -0.045, 0.455), (+0.106, -0.045, 0.455), 0.068, 0.058, segs=14, mat_key="magnesium")
    mb.add_cylinder_between((+0.072, +0.095, 0.445), (+0.104, +0.095, 0.445), 0.042, 0.038, segs=10, mat_key="matte_black")

    # --- 5B. Forward-Canted 450cc Cylinder Barrel & SOHC Head ---
    cyl_base = Vector((0.0, -0.065, 0.545))
    cyl_top = Vector((0.0, -0.092, 0.695))
    mb.add_tapered_box(cyl_base, cyl_top, 0.118, 0.125, 0.124, 0.132, "aluminum", up_hint=(1, 0, 0), smooth=False)
    # Cylinder barrel ribbing/casting detail
    for k in range(3):
        frac = 0.25 + k * 0.25
        p = cyl_base.lerp(cyl_top, frac)
        mb.add_box(p, (0.132, 0.138, 0.010), "aluminum", rot_euler=(0.18, 0, 0))

    # SOHC Cylinder Head & Dark-Magnesium Valve Cover
    head_base = cyl_top
    head_top = Vector((0.0, -0.106, 0.775))
    mb.add_tapered_box(head_base, head_top, 0.138, 0.155, 0.130, 0.145, "aluminum", up_hint=(1, 0, 0), smooth=False)
    mb.add_tapered_box(
        head_top,
        head_top + Vector((0.0, -0.008, 0.042)),
        0.126, 0.138, 0.112, 0.118,
        "magnesium", up_hint=(1, 0, 0), smooth=False
    )

    # Throttle body & intake boot connecting cylinder head back to airbox
    mb.add_cylinder_between((0.0, -0.02, 0.725), (0.0, 0.13, 0.725), 0.034, 0.038, segs=10, mat_key="matte_black")
    # Airbox housing nestled inside rear subframe
    mb.add_tapered_box((0.0, 0.15, 0.73), (0.0, 0.42, 0.78), 0.145, 0.155, 0.125, 0.125, "matte_black", smooth=False)

    # --- 5C. Twin Aluminum Radiators & Louver Grilles ---
    for side in (-1.0, 1.0):
        rad_c = Vector((side * 0.105, -0.255, 0.785))
        # Aluminum radiator core
        mb.add_box(rad_c, (0.036, 0.115, 0.235), "aluminum", rot_euler=(-0.38, side * 0.16, side * 0.28))
        # Matte-black front louver protector fins
        for k in range(4):
            z_off = -0.075 + k * 0.050
            mb.add_box(
                rad_c + Vector((side * 0.008, -0.052 + z_off * 0.35, z_off)),
                (0.034, 0.022, 0.012),
                "matte_black",
                rot_euler=(-0.38, side * 0.16, side * 0.28),
            )
        # Black silicone coolant hoses from radiator bottom to engine
        hose = eval_catmull_rom([
            rad_c + Vector((0.0, 0.02, -0.11)),
            Vector((side * 0.10, -0.18, 0.60)),
            Vector((side * 0.095, -0.105, 0.495)),
        ], samples_per_seg=3)
        mb.add_tube_path(hose, 0.012, segs=6, mat_key="matte_black")

    # --- 5D. Visible Roller Drive Chain on Left Side (+X) ---
    # Front countershaft sprocket at (+0.096, +0.115, 0.445), r = 0.038
    # Rear wheel sprocket at (+0.082, Y_REAR_AXLE, R_REAR), r = 0.120
    chain_x = +0.086
    p_cs = Vector((chain_x, 0.115, 0.445))
    p_rs = Vector((chain_x, Y_REAR_AXLE, R_REAR))
    r_cs = 0.038
    r_rs = 0.120

    # Upper & lower tangent chain runs
    vec = p_rs - p_cs
    dist = vec.length
    base_ang = math.atan2(vec.z, vec.y)
    # Approximate tangent normal offset
    delta_ang = math.asin(max(-0.9, min(0.9, (r_rs - r_cs) / dist)))
    ang_top = base_ang + math.pi * 0.5 - delta_ang
    ang_bot = base_ang - math.pi * 0.5 + delta_ang

    n_top = Vector((0.0, math.cos(ang_top), math.sin(ang_top)))
    n_bot = Vector((0.0, math.cos(ang_bot), math.sin(ang_bot)))

    # Upper chain run (resting slightly over swingarm chain slider)
    u0 = p_cs + n_top * r_cs
    u1 = p_rs + n_top * r_rs
    mb.add_tapered_box(u0, u1, 0.014, 0.013, 0.014, 0.013, "magnesium", up_hint=(1, 0, 0), smooth=False)

    # Lower chain run
    b0 = p_cs + n_bot * r_cs
    b1 = p_rs + n_bot * r_rs
    mb.add_tapered_box(b0, b1, 0.014, 0.013, 0.014, 0.013, "magnesium", up_hint=(1, 0, 0), smooth=False)

    # Chain arc wrapping rear sprocket rear half
    arc_pts = []
    for k in range(7):
        t = k / 6.0
        a = ang_top - t * (ang_top - ang_bot + 2.0 * math.pi if ang_top < ang_bot else (ang_top - ang_bot))
        # Wrap around rear (+Y) side of rear sprocket
        a_rear = (math.pi * 0.5 - 0.15) - t * (math.pi - 0.30)
        arc_pts.append(Vector((chain_x, Y_REAR_AXLE + r_rs * math.cos(a_rear), R_REAR + r_rs * math.sin(a_rear))))
    mb.add_tube_path(arc_pts, 0.008, segs=6, mat_key="magnesium", cap_start=False, cap_end=False, smooth=False)

    # Matte-black rear lower chain guide block under left swingarm
    mb.add_box((chain_x, 0.58, 0.255), (0.032, 0.088, 0.056), "matte_black", rot_euler=(0.15, 0, 0))
    mb.add_tapered_box((chain_x + 0.005, 0.58, 0.28), (0.094, 0.58, 0.35), 0.012, 0.036, 0.012, 0.030, "aluminum", smooth=False)

    return mb.finalize(collection, sharp_angle_deg=42.0)


# =============================================================================
# 6. TITANIUM EXHAUST HEADER & HIGH-MOUNTED MOTOCROSS SILENCER (-X RIGHT SIDE)
# =============================================================================
def build_exhaust(materials, collection):
    mb = MeshBuilder("Exhaust_Titanium", materials)

    # Header pipe exiting front of cylinder head, curving tightly around right (-X) side
    header_ctrl = [
        (0.00, -0.155, 0.720),    # exhaust port
        (-0.072, -0.215, 0.695),  # exits forward-right around downtube
        (-0.130, -0.185, 0.635),  # curves back along right side
        (-0.142, -0.045, 0.595),  # mid-pipe with resonance chamber bulge (tight above clutch)
        (-0.136, +0.115, 0.595),  # passes cleanly along frame spar
        (-0.132, +0.255, 0.640),  # rises up toward silencer
        (-0.140, +0.395, 0.725),  # climbs smoothly into silencer inlet
        (-0.146, +0.505, 0.775),  # silencer entry cleanly below right number plate
    ]
    header_pts = eval_catmull_rom(header_ctrl, samples_per_seg=4)
    # Radius modulation for iconic KTM/FMF powerbomb resonance chamber!
    rads = []
    n_p = len(header_pts)
    for i in range(n_p):
        t = i / float(n_p - 1)
        r = 0.020
        if 0.28 < t < 0.50:
            # Smooth resonance chamber bulge
            bulge = math.sin((t - 0.28) / 0.22 * math.pi)
            r += 0.010 * bulge
        elif t > 0.75:
            r += 0.004 * (t - 0.75) / 0.25
        rads.append(r)
    mb.add_tube_path(header_pts, rads, segs=10, mat_key="titanium", cap_start=True, cap_end=True, smooth=True)

    # Exhaust flange collar at cylinder head
    mb.add_cylinder_between((0.0, -0.145, 0.720), (-0.022, -0.175, 0.715), 0.030, 0.028, segs=10, mat_key="steel")

    # High-mounted pentagonal/oval matte-titanium motocross silencer tucked cleanly beneath right rear panel (-X)
    sil_p0 = Vector((-0.146, 0.495, 0.772))
    sil_p1 = Vector((-0.148, 0.905, 0.902))
    sil_dir = (sil_p1 - sil_p0).normalized()
    sil_r = Vector((-1.0, 0.0, 0.0))
    sil_u = sil_dir.cross(sil_r).normalized()

    def sil_ring(center, w, h):
        # Sleek hexagonal/pentagonal factory muffler cross-section
        pts = [
            (-0.46 * w, -0.35 * h),
            (+0.44 * w, -0.44 * h),
            (+0.50 * w, +0.10 * h),
            (+0.24 * w, +0.50 * h),
            (-0.34 * w, +0.48 * h),
            (-0.50 * w, +0.12 * h),
        ]
        return [center + sil_r * px + sil_u * py for (px, py) in pts]

    can_rings = [
        sil_ring(sil_p0, 0.046, 0.054),
        sil_ring(sil_p0 + sil_dir * 0.055, 0.070, 0.096),
        sil_ring(sil_p1 - sil_dir * 0.045, 0.072, 0.098),
        sil_ring(sil_p1, 0.070, 0.094),
    ]
    mb.add_loft(can_rings, "titanium", closed_u=True, closed_v=False, cap_start=True, cap_end=False, smooth=False)

    # Matte Carbon-Fiber Angled End Cap
    cap_p0 = sil_p1
    cap_p1 = sil_p1 + sil_dir * 0.064
    cap_rings = [
        sil_ring(cap_p0, 0.071, 0.095),
        sil_ring(cap_p0 + sil_dir * 0.036, 0.060, 0.082),
        sil_ring(cap_p1, 0.042, 0.052),
    ]
    mb.add_loft(cap_rings, "carbon", closed_u=True, closed_v=False, cap_start=False, cap_end=True, smooth=False)

    # Dark inner exhaust outlet nozzle
    mb.add_cylinder_between(cap_p1 - sil_dir * 0.015, cap_p1 + sil_dir * 0.022, 0.019, 0.017, segs=10, mat_key="matte_black")

    # Silencer mounting strap to subframe
    strap_c = sil_p0.lerp(sil_p1, 0.56)
    mb.add_tapered_box(strap_c + Vector((0.028, 0, 0.035)), Vector((-0.078, strap_c.y, strap_c.z + 0.078)), 0.010, 0.024, 0.010, 0.022, "aluminum", smooth=False)

    return mb.finalize(collection, sharp_angle_deg=38.0)


# =============================================================================
# 7. RAZOR-SHARP KTM 450 SX-F BODYWORK PLASTICS & INTEGRATED LED BAR
# =============================================================================
def build_bodywork(materials, collection):
    mb = MeshBuilder("KTM_Bodywork_Plastics", materials)

    # --- 7A. Iconic High-Mounted Pointed Orange Front Motocross Mudguard ---
    # Mounted beneath lower triple clamp (~Y=-0.43, Z=0.955), sweeping forward to razor KTM chisel tip!
    fender_stations = [
        # (y, z_center, half_width, drop_edge)
        (-0.345, 0.905, 0.062, 0.018),  # rear splash tail behind clamp
        (-0.435, 0.952, 0.074, 0.020),  # mount under lower triple clamp
        (-0.565, 0.958, 0.080, 0.024),  # arch crest
        (-0.715, 0.946, 0.078, 0.026),  # forward mid blade
        (-0.855, 0.920, 0.066, 0.022),  # tapering aggressively
        (-0.965, 0.892, 0.042, 0.014),  # KTM sharp nose taper
        (-1.035, 0.872, 0.016, 0.005),  # crisp chisel tip
    ]
    ff_grid = []
    for y, zc, hw, de in fender_stations:
        ff_grid.append([
            (-hw, y, zc - de),
            (-hw * 0.52, y, zc - de * 0.12),
            (0.0, y, zc + 0.010),   # signature KTM center spine crease!
            (+hw * 0.52, y, zc - de * 0.12),
            (+hw, y, zc - de),
        ])
    mb.add_thick_surface(ff_grid, 0.0085, "ktm_orange", smooth=True, outward_dir=(0, 0, 1))

    # --- 7B. Flat White/Orange Front Number Plate + Slim Off-Road LED Headlight Bar ---
    # Angled parallel to forks right in front of the triple clamps
    np_grid = []
    np_rows = [
        # (dist_along_fork, fwd_offset, half_width, bow_fwd)
        (0.665, 0.052, 0.068, 0.014),  # bottom chin above front fender
        (0.745, 0.058, 0.104, 0.022),  # widest mid face
        (0.845, 0.054, 0.112, 0.024),  # upper cheek
        (0.935, 0.044, 0.092, 0.016),  # top edge
        (0.975, 0.036, 0.056, 0.010),  # pointed brow
    ]
    for d, fwd, hw, bow in np_rows:
        c = fork_point(d, fwd_offset=fwd, x=0.0)
        np_grid.append([
            c + Vector((-hw, 0, 0)) - FORK_FWD * 0.012,
            c + Vector((-hw * 0.52, 0, 0)) + FORK_FWD * (bow * 0.72),
            c + FORK_FWD * bow,
            c + Vector((+hw * 0.52, 0, 0)) + FORK_FWD * (bow * 0.72),
            c + Vector((+hw, 0, 0)) - FORK_FWD * 0.012,
        ])
    mb.add_thick_surface(np_grid, 0.012, "matte_white", smooth=True, outward_dir=FORK_FWD)

    # Orange KTM aggressive brow / side wing trim framing the front number plate
    for side in (-1.0, 1.0):
        trim_pts = [
            fork_point(0.72, 0.046, side * 0.098),
            fork_point(0.84, 0.044, side * 0.114),
            fork_point(0.94, 0.036, side * 0.090),
        ]
        mb.add_tube_path(trim_pts, [0.011, 0.013, 0.010], segs=6, mat_key="ktm_orange", smooth=False)

    # Slim integrated off-road LED headlight bar tucked cleanly into the lower-center front mask
    led_c = fork_point(0.755, fwd_offset=0.076, x=0.0)
    # Matte black housing bezel
    mb.add_tapered_box(
        led_c - FORK_DIR * 0.022,
        led_c + FORK_DIR * 0.022,
        0.138, 0.026, 0.132, 0.024,
        "matte_black", up_hint=FORK_FWD, smooth=False
    )
    # Bright emissive LED light bar strip
    led_face = led_c + FORK_FWD * 0.011
    mb.add_tapered_box(
        led_face - FORK_DIR * 0.013,
        led_face + FORK_DIR * 0.013,
        0.122, 0.008, 0.118, 0.008,
        "led_head", up_hint=FORK_FWD, smooth=False
    )

    # --- 7C. Compact Matte-Black Motocross Fuel Tank + Billet Cap ---
    tank_rings = [
        # Front near steering head
        [(-0.055, -0.255, 0.915), (+0.055, -0.255, 0.915), (+0.062, -0.255, 0.995), (+0.028, -0.255, 1.028), (-0.028, -0.255, 1.028), (-0.062, -0.255, 0.995)],
        # Wide mid tank tucked inside shrouds
        [(-0.092, -0.145, 0.845), (+0.092, -0.145, 0.845), (+0.098, -0.145, 0.975), (+0.042, -0.145, 1.032), (-0.042, -0.145, 1.032), (-0.098, -0.145, 0.975)],
        # Tapering into seat front
        [(-0.080, -0.025, 0.815), (+0.080, -0.025, 0.815), (+0.082, -0.025, 0.945), (+0.036, -0.025, 0.988), (-0.036, -0.025, 0.988), (-0.082, -0.025, 0.945)],
        # Rear tank tuck under seat
        [(-0.055, +0.065, 0.810), (+0.055, +0.065, 0.810), (+0.058, +0.065, 0.915), (+0.026, +0.065, 0.945), (-0.026, +0.065, 0.945), (-0.058, +0.065, 0.915)],
    ]
    mb.add_loft(tank_rings, "matte_black", closed_u=True, closed_v=False, cap_start=True, cap_end=True, smooth=True)
    # Billet fuel filler cap
    mb.add_cylinder_between((0.0, -0.185, 1.022), (0.0, -0.190, 1.044), 0.028, 0.026, segs=12, mat_key="matte_black")
    mb.add_cylinder_between((0.0, -0.190, 1.044), (0.0, -0.194, 1.064), 0.005, 0.005, segs=6, mat_key="ktm_anodized")

    # --- 7D. Iconic Razor-Sharp Angular KTM Radiator Shrouds (Left & Right) ---
    # Sleek, aggressive KTM boomerang wings hugging the tank & radiators with sharp forward beak
    for side in (-1.0, 1.0):
        # 4 rows (top edge -> upper crease -> lower crease -> bottom sharp sweep) x 5 columns (front tip -> rear blend)
        shroud_rows_data = [
            # Row 0: Upper inner edge hugging fuel tank & seat tightly
            [(0.105, -0.355, 0.955), (0.106, -0.220, 0.985), (0.098, -0.075, 0.962), (0.092, 0.075, 0.942), (0.086, 0.215, 0.922)],
            # Row 1: Razor-sharp forward aerodynamic beak & crease line
            [(0.155, -0.455, 0.935), (0.168, -0.275, 0.920), (0.152, -0.105, 0.900), (0.128, 0.065, 0.892), (0.106, 0.215, 0.885)],
            # Row 2: Slim angular lower plane sloping back cleanly to expose engine & orange frame
            [(0.146, -0.405, 0.855), (0.160, -0.255, 0.822), (0.142, -0.095, 0.825), (0.120, 0.065, 0.842), (0.100, 0.205, 0.852)],
            # Row 3: Sharp swept lower boomerang edge (exposing radiator core & trellis frame!)
            [(0.122, -0.315, 0.745), (0.135, -0.205, 0.740), (0.125, -0.065, 0.780), (0.112, 0.075, 0.810), (0.094, 0.195, 0.830)],
        ]
        s_grid = []
        for row in shroud_rows_data:
            pts = [(side * xm, y, z) for (xm, y, z) in row]
            s_grid.append(pts if side > 0 else list(reversed(pts)))
        mb.add_thick_surface(s_grid, 0.009, "ktm_orange", smooth=False, outward_dir=(side, 0, 0))

        # Crisp Matte-White Factory KTM Racing Graphic Strip proud on the outer shroud face
        accent_data = [
            [(0.155, -0.390, 0.922), (0.168, -0.250, 0.910), (0.150, -0.095, 0.894), (0.128, 0.055, 0.888)],
            [(0.149, -0.365, 0.865), (0.162, -0.240, 0.842), (0.144, -0.090, 0.842), (0.122, 0.055, 0.852)],
        ]
        a_grid = []
        for row in accent_data:
            pts = [(side * (xm + 0.0075), y, z) for (xm, y, z) in row]
            a_grid.append(pts if side > 0 else list(reversed(pts)))
        mb.add_thick_surface(a_grid, 0.0035, "matte_white", smooth=False, outward_dir=(side, 0, 0))

        # Matte-Black Lower Racing Graphic Stripe & Knee Grip Accent proud on outer lower plane
        black_scoop = [
            [(0.144, -0.340, 0.835), (0.155, -0.225, 0.810), (0.138, -0.085, 0.818)],
            [(0.128, -0.305, 0.765), (0.140, -0.205, 0.758), (0.128, -0.075, 0.790)],
        ]
        b_grid = []
        for row in black_scoop:
            pts = [(side * (xm + 0.007), y, z) for (xm, y, z) in row]
            b_grid.append(pts if side > 0 else list(reversed(pts)))
        mb.add_thick_surface(b_grid, 0.0035, "matte_black", smooth=False, outward_dir=(side, 0, 0))

    # --- 7E. Sculpted Rear Side Number Plates / Airbox Covers (Matte White + Matte Black) ---
    for side in (-1.0, 1.0):
        # Right (-X) number plate sweeps cleanly ABOVE the high-mounted titanium silencer (zero clipping!)
        if side < 0:
            side_plate_data = [
                # Top edge under seat & rear fender
                [(0.086, 0.215, 0.918), (0.105, 0.425, 0.922), (0.102, 0.635, 0.952), (0.078, 0.805, 0.980)],
                # Sculpted mid-belly clearing silencer top cleanly
                [(0.118, 0.225, 0.848), (0.145, 0.445, 0.858), (0.142, 0.645, 0.905), (0.108, 0.790, 0.955)],
                # Lower edge swept upward neatly above the silencer canister!
                [(0.112, 0.235, 0.725), (0.135, 0.435, 0.795), (0.134, 0.625, 0.858), (0.102, 0.765, 0.925)],
            ]
        else:
            side_plate_data = [
                [(0.086, 0.215, 0.918), (0.102, 0.425, 0.920), (0.098, 0.635, 0.946), (0.074, 0.805, 0.976)],
                [(0.118, 0.225, 0.842), (0.140, 0.445, 0.840), (0.136, 0.645, 0.880), (0.102, 0.790, 0.935)],
                [(0.110, 0.235, 0.720), (0.126, 0.435, 0.735), (0.122, 0.625, 0.800), (0.094, 0.765, 0.890)],
            ]
        sp_grid = []
        for row in side_plate_data:
            pts = [(side * xm, y, z) for (xm, y, z) in row]
            sp_grid.append(pts if side > 0 else list(reversed(pts)))
        mb.add_thick_surface(sp_grid, 0.009, "matte_white", smooth=False, outward_dir=(side, 0, 0))

        # Matte-black lower airbox cover insert ahead of number plate
        ab_data = [
            [(0.112, 0.165, 0.825), (0.122, 0.315, 0.815), (0.118, 0.425, 0.775)],
            [(0.108, 0.175, 0.665), (0.115, 0.315, 0.685), (0.110, 0.415, 0.715)],
        ]
        ab_grid = []
        for row in ab_data:
            pts = [(side * xm, y, z) for (xm, y, z) in row]
            ab_grid.append(pts if side > 0 else list(reversed(pts)))
        mb.add_thick_surface(ab_grid, 0.0085, "matte_black", smooth=False, outward_dir=(side, 0, 0))

    # --- 7F. Long Slim Rising Rear Orange Motocross Tail Fender ---
    rear_fender_stations = [
        # (y, z_center, half_width, drop_edge)
        (0.560, 0.945, 0.088, 0.022),  # flows cleanly from rear of seat
        (0.685, 0.968, 0.094, 0.024),
        (0.815, 0.992, 0.088, 0.022),
        (0.935, 1.014, 0.072, 0.016),
        (1.030, 1.028, 0.044, 0.010),
        (1.080, 1.034, 0.020, 0.004),  # sharp KTM motocross tail tip
    ]
    rf_grid = []
    for y, zc, hw, de in rear_fender_stations:
        rf_grid.append([
            (-hw, y, zc - de),
            (-hw * 0.52, y, zc - de * 0.14),
            (0.0, y, zc + 0.008),
            (+hw * 0.52, y, zc - de * 0.14),
            (+hw, y, zc - de),
        ])
    mb.add_thick_surface(rf_grid, 0.009, "ktm_orange", smooth=True, outward_dir=(0, 0, 1))

    # Slim tucked red LED tail light strip under rear fender tip (GTA Casabo night visibility)
    mb.add_box((0.0, 1.045, 1.015), (0.072, 0.024, 0.014), "matte_black", rot_euler=(-0.18, 0, 0))
    mb.add_box((0.0, 1.057, 1.014), (0.062, 0.008, 0.009), "led_tail", rot_euler=(-0.18, 0, 0))

    # Matte-black rear shock mud-flap hanging between airbox and rear tire
    flap_grid = [
        [(-0.072, 0.365, 0.725), (0.0, 0.375, 0.725), (+0.072, 0.365, 0.725)],
        [(-0.074, 0.375, 0.565), (0.0, 0.388, 0.565), (+0.074, 0.375, 0.565)],
        [(-0.068, 0.365, 0.415), (0.0, 0.375, 0.415), (+0.068, 0.365, 0.415)],
    ]
    mb.add_thick_surface(flap_grid, 0.006, "matte_black", smooth=False, outward_dir=(0, 1, 0))

    return mb.finalize(collection, sharp_angle_deg=38.0)


# =============================================================================
# 8. RIDER COCKPIT: RIBBED SEAT, TAPERED HANDLEBARS, HANDGUARDS & FOOTPEGS
# =============================================================================
def build_cockpit_controls(materials, collection):
    mb = MeshBuilder("Cockpit_Seat_Controls", materials)

    # --- 8A. Slim Grippy Ribbed Motocross Seat (Seat height ~0.95 m!) ---
    # Sweeps up onto the fuel tank, dips at rider pocket, tapers to rear tail fender
    seat_stations = [
        # (y, z_top, half_w_top, half_w_bot, z_bot)
        (-0.155, 1.015, 0.036, 0.056, 0.975),  # nose climbing up tank
        (-0.045, 0.978, 0.060, 0.082, 0.925),
        (+0.095, 0.952, 0.078, 0.098, 0.892),  # rider pocket (~0.952 m)
        (+0.245, 0.946, 0.086, 0.104, 0.888),  # lowest seat pocket (~0.946 m)
        (+0.405, 0.952, 0.084, 0.098, 0.896),
        (+0.555, 0.962, 0.072, 0.084, 0.920),
        (+0.675, 0.968, 0.048, 0.058, 0.945),  # crisp tail blend
    ]
    seat_rings = []
    for y, zt, wt, wb, zb in seat_stations:
        seat_rings.append([
            (-wb, y, zb),
            (-wt, y, zt - 0.008),
            (0.0, y, zt + 0.004),
            (+wt, y, zt - 0.008),
            (+wb, y, zb),
            (0.0, y, zb - 0.004),
        ])
    mb.add_loft(seat_rings, "seat_black", closed_u=True, closed_v=False, cap_start=True, cap_end=True, smooth=True)

    # 6 Iconic Factory KTM Orange Gripper Ribs across the seat top
    for y_rib in (0.04, 0.13, 0.22, 0.31, 0.40, 0.49):
        # Interpolate approximate seat top Z
        z_rib = 0.952 if y_rib < 0.10 else (0.948 if y_rib < 0.35 else 0.955)
        w_rib = 0.072 if y_rib < 0.10 else 0.082
        rib_pts = [
            (-w_rib, y_rib, z_rib - 0.006),
            (-w_rib * 0.5, y_rib, z_rib + 0.003),
            (0.0, y_rib, z_rib + 0.006),
            (+w_rib * 0.5, y_rib, z_rib + 0.003),
            (+w_rib, y_rib, z_rib - 0.006),
        ]
        mb.add_tube_path(rib_pts, 0.0042, segs=5, mat_key="ktm_orange", smooth=False)

    # --- 8B. Wide Tapered Matte-Black Motocross Handlebars (Width ~0.82 m, Height ~1.26 m) ---
    clamp_c = fork_point(0.905, fwd_offset=-0.006, x=0.0)
    # Billet handlebar risers on top triple clamp
    for side in (-1.0, 1.0):
        rb = clamp_c + Vector((side * 0.052, 0, -0.015))
        rt = clamp_c + Vector((side * 0.052, 0.004, +0.024))
        mb.add_tapered_box(rb, rt, 0.022, 0.030, 0.024, 0.030, "aluminum", smooth=False)

    bar_z0 = clamp_c.z + 0.024
    bar_y0 = clamp_c.y + 0.004
    # Full handlebar spline from right tip (-0.395) to left tip (+0.395)
    bar_pts = [
        Vector((-0.395, bar_y0 + 0.056, bar_z0 + 0.044)),  # right grip end
        Vector((-0.260, bar_y0 + 0.034, bar_z0 + 0.046)),  # right control zone
        Vector((-0.140, bar_y0 + 0.012, bar_z0 + 0.040)),  # right bend
        Vector((-0.092, bar_y0, bar_z0)),                   # right clamp
        Vector((+0.092, bar_y0, bar_z0)),                   # left clamp
        Vector((+0.140, bar_y0 + 0.012, bar_z0 + 0.040)),  # left bend
        Vector((+0.260, bar_y0 + 0.034, bar_z0 + 0.046)),  # left control zone
        Vector((+0.395, bar_y0 + 0.056, bar_z0 + 0.044)),  # left grip end
    ]
    bar_rads = [0.011, 0.011, 0.0125, 0.0145, 0.0145, 0.0125, 0.011, 0.011]
    mb.add_tube_path(bar_pts, bar_rads, segs=10, mat_key="matte_black", smooth=True)

    # Crossbar & Bright KTM-Orange Foam Crossbar Pad
    mb.add_cylinder_between(
        (-0.140, bar_y0 + 0.012, bar_z0 + 0.038),
        (+0.140, bar_y0 + 0.012, bar_z0 + 0.038),
        0.0065, 0.0065, segs=8, mat_key="aluminum"
    )
    mb.add_cylinder_between(
        (-0.086, bar_y0 + 0.012, bar_z0 + 0.038),
        (+0.086, bar_y0 + 0.012, bar_z0 + 0.038),
        0.021, 0.021, segs=10, mat_key="ktm_orange"
    )
    # Matte-black mini digital hour-meter/dash pod tucked behind number plate
    mb.add_box((0.0, bar_y0 - 0.045, bar_z0 + 0.014), (0.068, 0.030, 0.040), "matte_black", rot_euler=(-0.55, 0, 0))

    # Grips, Levers, Master Cylinders & Open KTM Orange/Black Motocross Handguards
    for side in (-1.0, 1.0):
        grip_in = Vector((side * 0.270, bar_y0 + 0.036, bar_z0 + 0.046))
        grip_out = Vector((side * 0.395, bar_y0 + 0.056, bar_z0 + 0.044))
        # Ribbed rubber grip + flange
        mb.add_cylinder_between(grip_in, grip_out, 0.016, 0.0155, segs=10, mat_key="seat_black")
        mb.add_cylinder_between(grip_in, grip_in + Vector((side * 0.008, 0.001, 0)), 0.024, 0.024, segs=10, mat_key="ktm_orange")

        # Brake (-X) / Clutch (+X) perch & hydraulic master cylinder
        perch = Vector((side * 0.240, bar_y0 + 0.030, bar_z0 + 0.047))
        mb.add_box(perch + Vector((0, -0.012, 0.008)), (0.038, 0.036, 0.028), "matte_black")
        # Sculpted aluminum lever blade curving forward of grip
        lever_pts = [
            perch + Vector((0, -0.024, 0.0)),
            Vector((side * 0.290, bar_y0 - 0.006, bar_z0 + 0.042)),
            Vector((side * 0.358, bar_y0 + 0.014, bar_z0 + 0.038)),
        ]
        mb.add_tube_path(lever_pts, [0.005, 0.005, 0.0065], segs=6, mat_key="aluminum", smooth=False)

        # Open Factory KTM Motocross Handguards (Flag-style roost deflectors)
        hg_mount = Vector((side * 0.212, bar_y0 + 0.026, bar_z0 + 0.046))
        hg_front_in = Vector((side * 0.240, bar_y0 - 0.046, bar_z0 + 0.046))
        mb.add_tapered_box(hg_mount, hg_front_in, 0.012, 0.014, 0.010, 0.016, "matte_black", smooth=False)

        # Swept angular orange deflector shield wrapping in front of levers & knuckles
        hg_grid = [
            # Top ridge
            [
                (side * 0.232, bar_y0 - 0.044, bar_z0 + 0.076),
                (side * 0.318, bar_y0 - 0.046, bar_z0 + 0.082),
                (side * 0.392, bar_y0 - 0.020, bar_z0 + 0.074),
                (side * 0.408, bar_y0 + 0.024, bar_z0 + 0.064),
            ],
            # Mid nose crease
            [
                (side * 0.235, bar_y0 - 0.052, bar_z0 + 0.046),
                (side * 0.324, bar_y0 - 0.058, bar_z0 + 0.046),
                (side * 0.402, bar_y0 - 0.030, bar_z0 + 0.044),
                (side * 0.412, bar_y0 + 0.022, bar_z0 + 0.040),
            ],
            # Bottom edge
            [
                (side * 0.236, bar_y0 - 0.042, bar_z0 + 0.020),
                (side * 0.318, bar_y0 - 0.044, bar_z0 + 0.014),
                (side * 0.390, bar_y0 - 0.018, bar_z0 + 0.016),
                (side * 0.404, bar_y0 + 0.022, bar_z0 + 0.022),
            ],
        ]
        if side < 0:
            hg_grid = [list(reversed(r)) for r in hg_grid]
        mb.add_thick_surface(hg_grid, 0.0055, "ktm_orange", smooth=False, outward_dir=(0, -1, 0))

    # --- 8C. Serrated Steel Footpegs, Rear Brake Pedal (-X) & Gear Shifter (+X) ---
    for side in (-1.0, 1.0):
        peg_in = Vector((side * 0.118, 0.155, 0.402))
        peg_out = Vector((side * 0.215, 0.162, 0.408))
        # Mounting clevis on frame
        mb.add_box(peg_in, (0.026, 0.034, 0.032), "ktm_frame")
        # Wide motocross serrated steel footpeg body
        mb.add_tapered_box(peg_in, peg_out, 0.046, 0.020, 0.040, 0.016, "steel", up_hint=(0, 0, 1), smooth=False)
        # Serrated grip teeth bars along top of peg
        for t in (0.28, 0.56, 0.84):
            p = peg_in.lerp(peg_out, t)
            mb.add_box(p + Vector((0, 0, 0.011)), (0.008, 0.042, 0.006), "steel")

    # Right-side (-X) Aluminum Rear Brake Pedal with Orange Tip
    bp_pts = [
        Vector((-0.125, 0.135, 0.398)),
        Vector((-0.145, 0.045, 0.395)),
        Vector((-0.165, -0.025, 0.412)),
    ]
    mb.add_tube_path(bp_pts, 0.008, segs=6, mat_key="aluminum", smooth=False)
    mb.add_box((-0.175, -0.032, 0.415), (0.032, 0.022, 0.014), "ktm_anodized")

    # Left-side (+X) Folding Gear Shift Lever with Orange Tip
    gs_pts = [
        Vector((+0.112, 0.055, 0.410)),
        Vector((+0.145, -0.015, 0.415)),
        Vector((+0.168, -0.068, 0.422)),
    ]
    mb.add_tube_path(gs_pts, 0.007, segs=6, mat_key="aluminum", smooth=False)
    mb.add_cylinder_between((+0.162, -0.068, 0.422), (+0.198, -0.068, 0.422), 0.009, 0.009, segs=8, mat_key="ktm_anodized")

    return mb.finalize(collection, sharp_angle_deg=42.0)


# =============================================================================
# STUDIO SETUP (FAST LIGHTWEIGHT BLENDER 5.3 EEVEE PREVIEW)
# =============================================================================
def setup_studio_and_render(vehicle_objects):
    scene = bpy.context.scene
    studio_col = bpy.data.collections.new("Studio")
    scene.collection.children.link(studio_col)

    # Render engine & fast lightweight EEVEE config (Intel HD 500 friendly)
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = PREVIEW_PATH

    if hasattr(scene, "eevee"):
        ee = scene.eevee
        if hasattr(ee, "taa_render_samples"):
            ee.taa_render_samples = 6
        if hasattr(ee, "use_raytracing"):
            ee.use_raytracing = False
        if hasattr(ee, "use_gtao"):
            ee.use_gtao = True
        if hasattr(ee, "use_shadows"):
            ee.use_shadows = True

    # Color management: Filmic
    scene.view_settings.view_transform = "Filmic"
    try:
        scene.view_settings.look = "Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = -0.15

    # Crisp light-gray studio world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if not world.use_nodes:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.72, 0.74, 0.77, 1.0)
        bg.inputs["Strength"].default_value = 0.45

    # Studio curved cyclorama / matte light-gray floor backdrop (at Z = -0.0005 to avoid z-fighting)
    bm = bmesh.new()
    grid_x = [-5.5, 5.5]
    cyc_yz = [
        (-5.0, -0.0005),
        (+2.2, -0.0005),
        (+2.9, 0.18),
        (+3.5, 0.65),
        (+3.9, 1.45),
        (+4.0, 4.20),
    ]
    rows = []
    for y, z in cyc_yz:
        rows.append([bm.verts.new((x, y, z)) for x in grid_x])
    for i in range(len(rows) - 1):
        f = bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cyc_mesh = bpy.data.meshes.new("Studio_Backdrop")
    bm.to_mesh(cyc_mesh)
    bm.free()
    cyc_mat = make_material("Studio_Floor", "#CED3DA", metallic=0.0, roughness=0.84, specular=0.22)
    cyc_mesh.materials.append(cyc_mat)
    cyc_obj = bpy.data.objects.new("Studio_Backdrop", cyc_mesh)
    studio_col.objects.link(cyc_obj)

    # 3 Studio Area Lights (Key, Fill, Rim — balanced so orange & white plastics never blow out)
    def add_area_light(name, loc, target, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        studio_col.objects.link(lobj)
        return lobj

    target_center = Vector((0.0, 0.0, 0.64))
    add_area_light("Key_Light", (-2.8, -2.6, 2.6), target_center, energy=220.0, size=2.4, color=(1.0, 0.98, 0.95))
    add_area_light("Fill_Light", (+3.0, -1.8, 1.8), target_center, energy=115.0, size=2.8, color=(0.93, 0.96, 1.0))
    add_area_light("Rim_Light", (+1.8, +2.8, 2.3), target_center, energy=150.0, size=2.0, color=(1.0, 0.99, 0.97))

    # 3/4 Front-Right Hero Camera framing the ENTIRE KTM 450 SX-F cleanly (bars to tires!)
    cam_data = bpy.data.cameras.new("Hero_Camera")
    cam_data.lens = 48.0
    cam_obj = bpy.data.objects.new("Hero_Camera", cam_data)
    cam_loc = Vector((-2.95, -2.45, 1.12))
    cam_target = Vector((0.0, -0.02, 0.65))
    cam_obj.location = cam_loc
    cam_obj.rotation_euler = (cam_target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    os.makedirs(RENDER_DIR, exist_ok=True)
    bpy.ops.render.render(write_still=True)

    # Copy preview PNG to artifact directory
    os.makedirs(os.path.dirname(ARTIFACT_PREVIEW_PATH), exist_ok=True)
    shutil.copy2(PREVIEW_PATH, ARTIFACT_PREVIEW_PATH)


# =============================================================================
# STATS, VERIFICATION & GLB EXPORT
# =============================================================================
def print_vehicle_stats(vehicle_objects):
    bpy.context.view_layer.update()
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))

    print("\n" + "=" * 68)
    print("KTM 450 SX-F — MESH & BOUNDING BOX REPORT")
    print("=" * 68)
    for obj in vehicle_objects:
        me = obj.data
        me.calc_loop_triangles()
        tris = len(me.loop_triangles)
        total_tris += tris
        mw = obj.matrix_world
        obj_min_z = 1e9
        for v in me.vertices:
            wco = mw @ v.co
            min_co.x = min(min_co.x, wco.x)
            min_co.y = min(min_co.y, wco.y)
            min_co.z = min(min_co.z, wco.z)
            max_co.x = max(max_co.x, wco.x)
            max_co.y = max(max_co.y, wco.y)
            max_co.z = max(max_co.z, wco.z)
            obj_min_z = min(obj_min_z, wco.z)
        print(
            f"  {obj.name:<26s} | {tris:6d} tris | origin=({obj.location.x:+.3f}, {obj.location.y:+.3f}, {obj.location.z:+.3f}) | minZ={obj_min_z:+.4f}"
        )

    dims = max_co - min_co
    print("-" * 68)
    print(f"  TOTAL TRIANGLES : {total_tris:,d}  (target: 10,000 - 20,000)")
    print(f"  BOUNDING BOX    : X=[{min_co.x:+.3f}, {max_co.x:+.3f}]  Y=[{min_co.y:+.3f}, {max_co.y:+.3f}]  Z=[{min_co.z:+.4f}, {max_co.z:+.3f}]")
    print(f"  DIMENSIONS (m)  : Length={dims.y:.3f} m | Width={dims.x:.3f} m | Height={dims.z:.3f} m")
    print("=" * 68 + "\n")
    return total_tris, min_co, max_co


def export_glb(vehicle_objects):
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in vehicle_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = vehicle_objects[0]
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(GLB_PATH) / 1024.0
    print(f"Exported GLB: {GLB_PATH} ({size_kb:.1f} KB)")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    clear_scene()
    materials = create_materials()

    vehicle_col = bpy.data.collections.new("KTM_450_SXF")
    bpy.context.scene.collection.children.link(vehicle_col)

    wheel_f = build_motocross_wheel(
        "Wheel_F", AXLE_F, R_FRONT, W_FRONT, r_rim=0.272,
        materials=materials, collection=vehicle_col, is_front=True
    )
    wheel_r = build_motocross_wheel(
        "Wheel_R", AXLE_R, R_REAR, W_REAR, r_rim=0.242,
        materials=materials, collection=vehicle_col, is_front=False
    )
    frame = build_frame(materials, vehicle_col)
    forks = build_front_forks(materials, vehicle_col)
    rear_susp = build_rear_suspension(materials, vehicle_col)
    engine = build_engine_drivetrain(materials, vehicle_col)
    exhaust = build_exhaust(materials, vehicle_col)
    bodywork = build_bodywork(materials, vehicle_col)
    cockpit = build_cockpit_controls(materials, vehicle_col)

    vehicle_objects = [
        wheel_f, wheel_r, frame, forks, rear_susp, engine, exhaust, bodywork, cockpit
    ]

    total_tris, min_co, max_co = print_vehicle_stats(vehicle_objects)

    # Export ONLY the vehicle meshes before adding studio lights/camera/backdrop
    export_glb(vehicle_objects)

    # Build studio and render preview PNG
    setup_studio_and_render(vehicle_objects)
    print(f"Rendered preview: {PREVIEW_PATH}")
    print(f"Copied artifact : {ARTIFACT_PREVIEW_PATH}")


if __name__ == "__main__":
    main()
