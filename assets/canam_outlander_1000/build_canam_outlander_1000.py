"""
Can-Am Outlander 1000 XT-P / Max (Heavy-Duty 4x4 Utility Off-Road Quad / ATV)
Procedural 3D Vehicle Builder for GTA Casabo — Blender 5.3.1

Coordinate Convention (Three.js Y-up glTF export):
  - Blender Forward : -Y (becomes +Z in glTF)
  - Blender Up      : +Z (becomes +Y in glTF; lowest tire tread touches Z = 0.000)
  - Blender Left    : +X (becomes +X in glTF)

Target Specs:
  - Length ~2.18 m, Width ~1.22 m, Overall Height ~1.26 m, Seat ~0.88 m, Clearance ~0.28 m
  - 4 separate wheel objects: Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR
    with origins at exact rotational center (x, y, tire_radius) and open 6-spoke beadlock rims
  - Triangle budget: 10,000 - 20,000 tris total
  - Outputs:
      * c:/Users/pc/Downloads/gtacasabo-main/assets/models/canam_outlander_1000.glb
      * c:/Users/pc/Downloads/gtacasabo-main/assets/canam_outlander_1000/renders/preview.png
      * Artifact copy of preview PNG
"""

import os
import math
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
ROOT_DIR = r"c:\Users\pc\Downloads\gtacasabo-main"
ASSET_DIR = os.path.join(ROOT_DIR, "assets", "canam_outlander_1000")
RENDER_DIR = os.path.join(ASSET_DIR, "renders")
GLB_PATH = os.path.join(ROOT_DIR, "assets", "models", "canam_outlander_1000.glb")
PREVIEW_PATH = os.path.join(RENDER_DIR, "preview.png")
ARTIFACT_PREVIEW_PATH = r"C:\Users\pc\.gemini\antigravity\brain\807440d2-0af5-4323-8ffd-5ad57caff369\canam_outlander_1000_preview.png"

os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
os.makedirs(os.path.dirname(ARTIFACT_PREVIEW_PATH), exist_ok=True)

# ---------------------------------------------------------------------------
# Key Vehicle Dimensions (meters)
# ---------------------------------------------------------------------------
TIRE_RADIUS = 0.345          # Massive 27-inch class mud/utility ATV tire
FRONT_TIRE_W = 0.240
REAR_TIRE_W = 0.270
WHEEL_Y_FRONT = -0.660       # Forward = -Y
WHEEL_Y_REAR = 0.675         # Wheelbase = 1.335 m
WHEEL_X_FRONT = 0.485        # Outer front tire = +/-0.605 m
WHEEL_X_REAR = 0.475         # Outer rear tire  = +/-0.610 m
GROUND_CLEARANCE = 0.280

# ---------------------------------------------------------------------------
# Scene Reset & Collections
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_collection(name):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


# ---------------------------------------------------------------------------
# Color & Material Helpers (Blender 5.3 Principled BSDF)
# ---------------------------------------------------------------------------
def srgb_channel_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = srgb_channel_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_channel_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_channel_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def make_material(
    name,
    hex_color,
    metallic=0.0,
    roughness=0.5,
    specular=0.45,
    coat_weight=0.0,
    coat_roughness=0.25,
    emission_hex=None,
    emission_strength=0.0,
    alpha=1.0,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = None
    for n in nt.nodes:
        if n.type == "BSDF_PRINCIPLED":
            bsdf = n
            break
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_color, alpha)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission_hex is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_materials():
    mats = {}
    # Bold Matte/Satin Can-Am Yellow (#E8B710)
    mats["yellow"] = make_material(
        "Mat_CanAm_Yellow", "#E8B710",
        metallic=0.02, roughness=0.42, specular=0.45,
        coat_weight=0.14, coat_roughness=0.35
    )
    # Matte black heavy-duty molded ATV mudguards & plastics
    mats["black_plastic"] = make_material(
        "Mat_Black_Plastic", "#1D1F23",
        metallic=0.0, roughness=0.62, specular=0.35
    )
    # Slightly lighter charcoal matte armor / rear expedition box
    mats["charcoal"] = make_material(
        "Mat_Charcoal_Armor", "#2B2F36",
        metallic=0.04, roughness=0.58, specular=0.38
    )
    # Textured powder-coated matte black tubular steel (racks, bullbar, frame, A-arms)
    mats["steel_black"] = make_material(
        "Mat_Powdercoat_Steel", "#16181B",
        metallic=0.48, roughness=0.50, specular=0.45
    )
    # Deep matte off-road mud tire rubber
    mats["tire"] = make_material(
        "Mat_Tire_Rubber", "#18191C",
        metallic=0.0, roughness=0.86, specular=0.22
    )
    # Matte black cast alloy rim
    mats["rim_black"] = make_material(
        "Mat_Rim_MatteBlack", "#1A1C20",
        metallic=0.68, roughness=0.40, specular=0.50
    )
    # Brushed aluminum (skid plate, footpegs, winch fairlead, exhaust shield)
    mats["aluminum"] = make_material(
        "Mat_Aluminum_Brushed", "#B6BCC4",
        metallic=0.86, roughness=0.32, specular=0.55
    )
    # Cast dark alloy (V-twin engine block, rear diff, brake rotors)
    mats["engine_cast"] = make_material(
        "Mat_Engine_Cast", "#4A4F57",
        metallic=0.72, roughness=0.45, specular=0.50
    )
    # FOX anodized gold shock reservoirs & collars
    mats["fox_gold"] = make_material(
        "Mat_FOX_Gold", "#DDA418",
        metallic=0.88, roughness=0.26, specular=0.60
    )
    # Polished chrome/steel (shock pistons, exhaust tips, bolts, cable)
    mats["chrome"] = make_material(
        "Mat_Chrome_Steel", "#DCE1E6",
        metallic=0.95, roughness=0.14, specular=0.65
    )
    # Plush matte black ATV saddle vinyl
    mats["seat"] = make_material(
        "Mat_Seat_Vinyl", "#1C1D20",
        metallic=0.0, roughness=0.76, specular=0.22
    )
    # Utility red (winch hook, RotopaX fuel pack, tow accents)
    mats["red_accent"] = make_material(
        "Mat_Red_Utility", "#C91C1C",
        metallic=0.12, roughness=0.38, specular=0.45
    )
    # Bright LED headlight / lightbar optics
    mats["led_white"] = make_material(
        "Mat_LED_Headlight", "#F5FAFF",
        metallic=0.0, roughness=0.12, specular=0.60,
        emission_hex="#EBF6FF", emission_strength=4.5
    )
    # Red LED taillights
    mats["led_red"] = make_material(
        "Mat_LED_Taillight", "#C91414",
        metallic=0.0, roughness=0.18, specular=0.55,
        emission_hex="#FF1E14", emission_strength=3.8
    )
    # Digital LCD gauge screen
    mats["lcd"] = make_material(
        "Mat_Digital_Gauge", "#101E28",
        metallic=0.0, roughness=0.14, specular=0.60,
        emission_hex="#33C4E8", emission_strength=1.8
    )
    # Dark interior grille backing
    mats["grille_dark"] = make_material(
        "Mat_Grille_Dark", "#0F1114",
        metallic=0.15, roughness=0.72, specular=0.25
    )
    return mats


# ---------------------------------------------------------------------------
# BMesh Geometry Primitives & Helpers
# ---------------------------------------------------------------------------
class MeshBuilder:
    """Accumulates clean geometry into a single bmesh with per-face materials & smoothing."""

    def __init__(self, name, collection, mat_list):
        self.name = name
        self.collection = collection
        self.mat_list = mat_list
        self.mat_index = {m.name: i for i, m in enumerate(mat_list)}
        self.bm = bmesh.new()

    def _m_idx(self, mat):
        if mat.name not in self.mat_index:
            self.mat_index[mat.name] = len(self.mat_list)
            self.mat_list.append(mat)
        return self.mat_index[mat.name]

    def _apply_face_attrs(self, faces, mat, smooth=False):
        mi = self._m_idx(mat)
        for f in faces:
            f.material_index = mi
            f.smooth = smooth

    def add_box(self, center, size, mat, rot_euler=(0.0, 0.0, 0.0), bevel=0.0, smooth=False):
        """Add an oriented box (optionally beveled)."""
        sx, sy, sz = size
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret["verts"]
        for v in verts:
            v.co.x *= sx
            v.co.y *= sy
            v.co.z *= sz
        if bevel > 0.0:
            edges = list({e for v in verts for e in v.link_edges})
            bev = bmesh.ops.bevel(
                self.bm,
                geom=edges,
                offset=bevel,
                segments=1,
                affect="EDGES",
                clamp_overlap=True,
            )
            verts = [v for v in (set(bev["verts"]) | set(verts)) if v.is_valid]
        mat_xform = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(self.bm, matrix=mat_xform, verts=verts)
        faces = list({f for v in verts if v.is_valid for f in v.link_faces if f.is_valid})
        self._apply_face_attrs(faces, mat, smooth=smooth)
        return verts

    def add_tapered_box(self, y0, y1, x0_bot, x0_top, z0_bot, z0_top,
                        x1_bot, x1_top, z1_bot, z1_top, mat, smooth=False,
                        x_offset0=0.0, x_offset1=0.0):
        """Create a sculpted 8-vertex hexahedron spanning y0..y1 (great for bodywork/hoods)."""
        v0 = self.bm.verts.new((x_offset0 - x0_bot, y0, z0_bot))
        v1 = self.bm.verts.new((x_offset0 + x0_bot, y0, z0_bot))
        v2 = self.bm.verts.new((x_offset0 + x0_top, y0, z0_top))
        v3 = self.bm.verts.new((x_offset0 - x0_top, y0, z0_top))

        v4 = self.bm.verts.new((x_offset1 - x1_bot, y1, z1_bot))
        v5 = self.bm.verts.new((x_offset1 + x1_bot, y1, z1_bot))
        v6 = self.bm.verts.new((x_offset1 + x1_top, y1, z1_top))
        v7 = self.bm.verts.new((x_offset1 - x1_top, y1, z1_top))

        quads = [
            (v0, v1, v2, v3),
            (v5, v4, v7, v6),
            (v4, v5, v1, v0),
            (v3, v2, v6, v7),
            (v1, v5, v6, v2),
            (v4, v0, v3, v7),
        ]
        faces = []
        for q in quads:
            try:
                faces.append(self.bm.faces.new(q))
            except ValueError:
                pass
        self._apply_face_attrs(faces, mat, smooth=smooth)
        return faces

    def add_loft(self, rings, mat, cap_start=True, cap_end=True, smooth=True):
        """Loft a sequence of equal-length 3D point rings (list of list of (x,y,z))."""
        bm_rings = [[self.bm.verts.new(p) for p in ring] for ring in rings]
        n = len(bm_rings[0])
        side_faces = []
        for i in range(len(bm_rings) - 1):
            r0 = bm_rings[i]
            r1 = bm_rings[i + 1]
            for j in range(n):
                jn = (j + 1) % n
                try:
                    f = self.bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                    side_faces.append(f)
                except ValueError:
                    pass
        self._apply_face_attrs(side_faces, mat, smooth=smooth)

        cap_faces = []
        if cap_start and n >= 3:
            try:
                cap_faces.append(self.bm.faces.new(list(reversed(bm_rings[0]))))
            except ValueError:
                pass
        if cap_end and n >= 3:
            try:
                cap_faces.append(self.bm.faces.new(bm_rings[-1]))
            except ValueError:
                pass
        self._apply_face_attrs(cap_faces, mat, smooth=False)
        return side_faces + cap_faces

    def add_cylinder_between(self, p0, p1, r0, r1=None, segs=10, mat=None, cap=True, smooth=True):
        """Create a cylinder or tapered tube directly between p0 and p1."""
        if r1 is None:
            r1 = r0
        v0 = Vector(p0)
        v1 = Vector(p1)
        dv = v1 - v0
        length = dv.length
        if length < 1e-6:
            return []
        z_axis = dv.normalized()
        up = Vector((0, 0, 1)) if abs(z_axis.z) < 0.92 else Vector((1, 0, 0))
        x_axis = up.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()

        ring0 = []
        ring1 = []
        for i in range(segs):
            ang = 2.0 * math.pi * i / segs
            ca, sa = math.cos(ang), math.sin(ang)
            d = x_axis * ca + y_axis * sa
            ring0.append(v0 + d * r0)
            ring1.append(v1 + d * r1)
        return self.add_loft([ring0, ring1], mat, cap_start=cap, cap_end=cap, smooth=smooth)

    def add_tube_path(self, points, radius, segs=8, mat=None, closed=False, cap=True, smooth=True):
        """Sweep a circular tube along a 3D polyline with mitered frames."""
        pts = [Vector(p) for p in points]
        if len(pts) < 2:
            return []
        rings = []
        n_pts = len(pts)
        prev_x = None
        for i, p in enumerate(pts):
            if i == 0:
                t = (pts[1] - pts[0]).normalized() if not closed else (pts[1] - pts[-1]).normalized()
            elif i == n_pts - 1:
                t = (pts[-1] - pts[-2]).normalized() if not closed else (pts[0] - pts[-2]).normalized()
            else:
                t1 = (pts[i] - pts[i - 1]).normalized()
                t2 = (pts[i + 1] - pts[i]).normalized()
                t = (t1 + t2)
                t = t.normalized() if t.length > 1e-5 else t1

            if prev_x is None:
                ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                x_axis = ref.cross(t).normalized()
            else:
                x_axis = (prev_x - t * prev_x.dot(t))
                if x_axis.length < 1e-5:
                    ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                    x_axis = ref.cross(t).normalized()
                else:
                    x_axis.normalize()
            y_axis = t.cross(x_axis).normalized()
            prev_x = x_axis

            ring = []
            for k in range(segs):
                ang = 2.0 * math.pi * k / segs
                ring.append(p + (x_axis * math.cos(ang) + y_axis * math.sin(ang)) * radius)
            rings.append(ring)

        if closed:
            rings.append(rings[0])
            return self.add_loft(rings, mat, cap_start=False, cap_end=False, smooth=smooth)
        return self.add_loft(rings, mat, cap_start=cap, cap_end=cap, smooth=smooth)

    def add_coil_spring(self, p0, p1, coil_radius, wire_radius, turns=7, steps_per_turn=8, segs=5, mat=None):
        """Build a real 3D helical coilover spring between p0 and p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        axis = v1 - v0
        length = axis.length
        if length < 1e-5:
            return
        z_ax = axis.normalized()
        ref = Vector((1, 0, 0)) if abs(z_ax.x) < 0.9 else Vector((0, 1, 0))
        x_ax = ref.cross(z_ax).normalized()
        y_ax = z_ax.cross(x_ax).normalized()

        total_steps = turns * steps_per_turn
        pts = []
        for i in range(total_steps + 1):
            t = i / total_steps
            ang = t * turns * 2.0 * math.pi
            pt = v0 + z_ax * (t * length) + (x_ax * math.cos(ang) + y_ax * math.sin(ang)) * coil_radius
            pts.append(pt)
        self.add_tube_path(pts, wire_radius, segs=segs, mat=mat, closed=False, cap=True, smooth=True)

    def add_extruded_profile_x(self, profile_yz, x0, x1, mat, smooth=False):
        """Extrude a closed 2D (y, z) polygon along X from x0 to x1."""
        ring0 = [(x0, y, z) for (y, z) in profile_yz]
        ring1 = [(x1, y, z) for (y, z) in profile_yz]
        return self.add_loft([ring0, ring1], mat, cap_start=True, cap_end=True, smooth=smooth)

    def add_extruded_profile_z(self, profile_xy, z0, z1, mat, smooth=False):
        """Extrude a closed 2D (x, y) polygon along Z from z0 to z1."""
        ring0 = [(x, y, z0) for (x, y) in profile_xy]
        ring1 = [(x, y, z1) for (x, y) in profile_xy]
        return self.add_loft([ring0, ring1], mat, cap_start=True, cap_end=True, smooth=smooth)

    def finish(self, location=(0.0, 0.0, 0.0)):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for m in self.mat_list:
            mesh.materials.append(m)
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = Vector(location)
        self.collection.objects.link(obj)
        return obj


# ---------------------------------------------------------------------------
# 1. WHEELS (Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR)
#    Massive mud/utility tires + OPEN 6-spoke beadlock rims with yellow rings
# ---------------------------------------------------------------------------
def build_wheel(name, center_xyz, tire_width, is_left, mats, col):
    """
    Build a single ATV mud wheel with:
      - Origin at exact rotational center (x, y, TIRE_RADIUS)
      - Deep-lug chevron mud tire carcass whose lowest lug touches local z = -TIRE_RADIUS
      - Open hollow 6-spoke matte black beadlock rim (NO solid cap!)
      - Can-Am Yellow outer beadlock ring + 12 bolts
      - Recessed hub, 4 lug nuts, and inner brake rotor visible through open spokes
    """
    mb = MeshBuilder(name, col, [])
    half_w = tire_width * 0.5
    out_sign = 1.0 if is_left else -1.0  # +X is outer side on Left wheels, -X on Right wheels

    # --- A. Tire Carcass (revolved around X axis) ---
    # Carcass sits at R = 0.322 m; deep mud lugs rise to R = 0.345 m.
    r_bead = 0.184
    r_mid = 0.258
    r_shld = 0.312
    r_crown = 0.323
    w_bead = half_w * 0.78
    w_bulge = half_w * 1.00
    w_shld = half_w * 0.88
    w_crown = half_w * 0.62

    # 10-point cross-section (x_local, radius)
    profile = [
        (-w_bead, r_bead),
        (-w_bulge, r_mid),
        (-w_shld, r_shld),
        (-w_crown, r_crown),
        (w_crown, r_crown),
        (w_shld, r_shld),
        (w_bulge, r_mid),
        (w_bead, r_bead),
    ]
    n_rad = 24
    rings = []
    for i in range(n_rad):
        ang = 2.0 * math.pi * i / n_rad
        cy, cz = math.cos(ang), math.sin(ang)
        ring = [(px, pr * cy, pr * cz) for (px, pr) in profile]
        rings.append(ring)
    rings.append(rings[0])
    mb.add_loft(rings, mats["tire"], cap_start=False, cap_end=False, smooth=True)

    # --- B. Deep-Lug Aggressive Mud Tread Blocks (Staggered V-Chevrons) ---
    # 16 lug pairs around circumference -> phase aligned so a lug sits straight at bottom (-pi/2)
    n_lugs = 16
    r_lug_base = 0.314
    r_lug_top = TIRE_RADIUS  # exact 0.345 m
    lug_ang_half = (2.0 * math.pi / n_lugs) * 0.27

    for i in range(n_lugs):
        base_ang = -math.pi * 0.5 + (2.0 * math.pi * i / n_lugs)
        for side in (-1, 1):
            # Stagger left/right chevron lugs by half pitch
            ang_center = base_ang + (0.0 if side == 1 else (math.pi / n_lugs))
            # Chevron sweeps slightly backward toward outer shoulder
            ang_inner = ang_center - 0.035
            ang_outer = ang_center + 0.055

            x_in = side * (half_w * 0.08)
            x_out = side * (half_w * 0.90)
            r_in_top = r_lug_top
            r_out_top = r_lug_top - 0.008  # slightly crowned shoulder

            # Build tapered 3D lug block (8 verts)
            # Base vertices embedded slightly into carcass so zero gaps
            def pt(x, r, a):
                return (x, r * math.cos(a), r * math.sin(a))

            a_in_0, a_in_1 = ang_inner - lug_ang_half, ang_inner + lug_ang_half
            a_out_0, a_out_1 = ang_outer - lug_ang_half * 0.9, ang_outer + lug_ang_half * 0.9
            # Tapered top slightly narrower
            t_in_0, t_in_1 = ang_inner - lug_ang_half * 0.72, ang_inner + lug_ang_half * 0.72
            t_out_0, t_out_1 = ang_outer - lug_ang_half * 0.65, ang_outer + lug_ang_half * 0.65

            v0 = mb.bm.verts.new(pt(x_in, r_lug_base, a_in_0))
            v1 = mb.bm.verts.new(pt(x_in, r_lug_base, a_in_1))
            v2 = mb.bm.verts.new(pt(x_out, r_lug_base - 0.006, a_out_1))
            v3 = mb.bm.verts.new(pt(x_out, r_lug_base - 0.006, a_out_0))

            v4 = mb.bm.verts.new(pt(x_in, r_in_top, t_in_0))
            v5 = mb.bm.verts.new(pt(x_in, r_in_top, t_in_1))
            v6 = mb.bm.verts.new(pt(x_out, r_out_top, t_out_1))
            v7 = mb.bm.verts.new(pt(x_out, r_out_top, t_out_0))

            quads = [
                (v4, v5, v6, v7),  # outer tread top
                (v0, v1, v5, v4),
                (v1, v2, v6, v5),
                (v2, v3, v7, v6),
                (v3, v0, v4, v7),
            ]
            faces = []
            for q in quads:
                try:
                    faces.append(mb.bm.faces.new(q))
                except ValueError:
                    pass
            mb._apply_face_attrs(faces, mats["tire"], smooth=False)

    # --- C. Open Hollow Rim Barrel (Matte Black Alloy) ---
    r_barrel_in = 0.164
    r_barrel_out = 0.186
    w_rim_in = -out_sign * (half_w * 0.72)
    w_rim_out = out_sign * (half_w * 0.74)
    w_lip_out = out_sign * (half_w * 0.80)

    # Hollow annular profile (NO solid cap across the center!)
    barrel_prof = [
        (w_rim_in, r_barrel_in),
        (w_rim_in, r_barrel_out),
        (w_rim_out, r_barrel_out),
        (w_lip_out, r_barrel_out + 0.005),
        (w_lip_out, r_barrel_in + 0.006),
        (w_rim_out, r_barrel_in),
    ]
    n_rim = 24
    b_rings = []
    for i in range(n_rim):
        ang = 2.0 * math.pi * i / n_rim
        cy, cz = math.cos(ang), math.sin(ang)
        b_rings.append([(px, pr * cy, pr * cz) for (px, pr) in barrel_prof])
    b_rings.append(b_rings[0])
    mb.add_loft(b_rings, mats["rim_black"], cap_start=False, cap_end=False, smooth=True)

    # --- D. Can-Am Yellow Outer Beadlock Accent Ring + 12 Bolts ---
    x_bl_in = out_sign * (half_w * 0.76)
    x_bl_out = out_sign * (half_w * 0.84)
    r_bl_in = 0.168
    r_bl_out = 0.193
    bl_prof = [
        (x_bl_in, r_bl_in),
        (x_bl_in, r_bl_out),
        (x_bl_out, r_bl_out - 0.003),
        (x_bl_out, r_bl_in + 0.003),
    ]
    bl_rings = []
    for i in range(n_rim):
        ang = 2.0 * math.pi * i / n_rim
        cy, cz = math.cos(ang), math.sin(ang)
        bl_rings.append([(px, pr * cy, pr * cz) for (px, pr) in bl_prof])
    bl_rings.append(bl_rings[0])
    mb.add_loft(bl_rings, mats["yellow"], cap_start=False, cap_end=False, smooth=True)

    # 12 Beadlock bolts around yellow ring
    r_bolt_ring = 0.180
    for i in range(12):
        ang = 2.0 * math.pi * i / 12.0
        by = r_bolt_ring * math.cos(ang)
        bz = r_bolt_ring * math.sin(ang)
        mb.add_cylinder_between(
            (x_bl_out - out_sign * 0.003, by, bz),
            (x_bl_out + out_sign * 0.007, by, bz),
            r0=0.0055, r1=0.005, segs=6, mat=mats["chrome"], cap=True, smooth=False
        )

    # --- E. Open 6-Spoke Sculpted Center Spider (Hollow windows between spokes!) ---
    x_hub_face = out_sign * (half_w * 0.34)
    x_hub_back = -out_sign * (half_w * 0.12)
    x_spoke_outer = out_sign * (half_w * 0.62)

    # Center hub barrel (compact so open windows around it are huge & clear)
    mb.add_cylinder_between(
        (x_hub_back, 0.0, 0.0),
        (x_hub_face, 0.0, 0.0),
        r0=0.062, r1=0.056, segs=12, mat=mats["rim_black"], cap=True, smooth=True
    )
    # Recessed yellow center hub cap logo ring
    mb.add_cylinder_between(
        (x_hub_face - out_sign * 0.002, 0.0, 0.0),
        (x_hub_face + out_sign * 0.016, 0.0, 0.0),
        r0=0.025, r1=0.021, segs=10, mat=mats["yellow"], cap=True, smooth=True
    )
    # 4 Exposed chrome lug nuts on hub face
    for i in range(4):
        ang = math.pi * 0.25 + i * math.pi * 0.5
        ly = 0.040 * math.cos(ang)
        lz = 0.040 * math.sin(ang)
        mb.add_cylinder_between(
            (x_hub_face - out_sign * 0.004, ly, lz),
            (x_hub_face + out_sign * 0.018, ly, lz),
            r0=0.0085, r1=0.007, segs=6, mat=mats["chrome"], cap=True, smooth=False
        )

    # 6 Split/tapered radial spokes connecting hub to inner rim barrel
    for i in range(6):
        ang = 2.0 * math.pi * i / 6.0
        dy, dz = math.cos(ang), math.sin(ang)
        ty, tz = -dz, dy  # tangent
        # Slight concave dish from hub out to rim barrel
        r_s0 = 0.052
        r_s1 = 0.168
        w0 = 0.018
        w1 = 0.013
        thick = 0.018

        x0_f = x_hub_face + out_sign * 0.004
        x0_b = x0_f - out_sign * thick
        x1_f = x_spoke_outer
        x1_b = x1_f - out_sign * (thick * 0.9)

        def sv(x, r, w_off):
            return mb.bm.verts.new((x, dy * r + ty * w_off, dz * r + tz * w_off))

        v0 = sv(x0_b, r_s0, -w0)
        v1 = sv(x0_b, r_s0, w0)
        v2 = sv(x0_f, r_s0, w0 * 0.85)
        v3 = sv(x0_f, r_s0, -w0 * 0.85)

        v4 = sv(x1_b, r_s1, -w1)
        v5 = sv(x1_b, r_s1, w1)
        v6 = sv(x1_f, r_s1, w1 * 0.85)
        v7 = sv(x1_f, r_s1, -w1 * 0.85)

        quads = [
            (v3, v2, v6, v7),  # front face
            (v4, v5, v1, v0),  # back face
            (v1, v5, v6, v2),
            (v4, v0, v3, v7),
        ]
        faces = [mb.bm.faces.new(q) for q in quads]
        mb._apply_face_attrs(faces, mats["rim_black"], smooth=False)

    # --- F. Internal Brake Rotor Disc (Visible through open spokes!) ---
    x_rotor_in = -out_sign * (half_w * 0.24)
    x_rotor_out = -out_sign * (half_w * 0.16)
    mb.add_cylinder_between(
        (x_rotor_in, 0.0, 0.0),
        (x_rotor_out, 0.0, 0.0),
        r0=0.112, r1=0.112, segs=16, mat=mats["engine_cast"], cap=True, smooth=True
    )

    # Guarantee exact local min_z == -TIRE_RADIUS so world min_z == 0.000
    min_local_z = min(v.co.z for v in mb.bm.verts)
    if abs(min_local_z + TIRE_RADIUS) > 1e-5:
        scale_z = TIRE_RADIUS / abs(min_local_z)
        for v in mb.bm.verts:
            v.co.y *= scale_z
            v.co.z *= scale_z

    return mb.finish(location=center_xyz)


# ---------------------------------------------------------------------------
# 2. CHASSIS, SKID PLATE, V-TWIN ENGINE & DUAL MUFFLER
# ---------------------------------------------------------------------------
def build_chassis_engine(mats, col):
    mb = MeshBuilder("Chassis_Engine_Exhaust", col, [])

    # High-clearance brushed aluminum center & front skid plate (lowest chassis point = 0.280 m)
    # Center flat belly pan: Y = -0.58..+0.58, Z = 0.280..0.305
    mb.add_box((0.0, 0.0, 0.292), (0.36, 1.12, 0.024), mats["aluminum"])
    # Angled front bash/skid plate curving up to front bullbar
    mb.add_tapered_box(
        y0=-0.92, y1=-0.56,
        x0_bot=0.16, x0_top=0.17, z0_bot=0.45, z0_top=0.475,
        x1_bot=0.18, x1_top=0.18, z1_bot=0.280, z1_top=0.305,
        mat=mats["aluminum"]
    )
    # Angled rear skid plate rising to rear diff
    mb.add_tapered_box(
        y0=0.56, y1=0.84,
        x0_bot=0.18, x0_top=0.18, z0_bot=0.280, z0_top=0.305,
        x1_bot=0.16, x1_top=0.16, z1_bot=0.38, z1_top=0.405,
        mat=mats["aluminum"]
    )

    # SST G2 Main Steel Chassis Spar Rails (Left & Right)
    for s in (-1, 1):
        # Lower main frame tubes
        mb.add_tube_path([
            (s * 0.145, -0.84, 0.44),
            (s * 0.155, -0.54, 0.32),
            (s * 0.155, 0.56, 0.32),
            (s * 0.145, 0.86, 0.48),
        ], radius=0.024, segs=8, mat=mats["steel_black"])
        # Upper frame rails supporting tank, seat & shock towers
        mb.add_tube_path([
            (s * 0.165, -0.78, 0.68),
            (s * 0.180, -0.44, 0.72),
            (s * 0.180, 0.38, 0.74),
            (s * 0.175, 0.84, 0.76),
        ], radius=0.022, segs=8, mat=mats["steel_black"])
        # Vertical shock tower uprights (front & rear)
        mb.add_cylinder_between(
            (s * 0.155, WHEEL_Y_FRONT, 0.34),
            (s * 0.175, WHEEL_Y_FRONT, 0.72),
            0.020, 0.020, segs=8, mat=mats["steel_black"]
        )
        mb.add_cylinder_between(
            (s * 0.155, WHEEL_Y_REAR, 0.36),
            (s * 0.175, WHEEL_Y_REAR, 0.75),
            0.020, 0.020, segs=8, mat=mats["steel_black"]
        )

    # Front & Rear Differentials (Visco-Lok 4x4)
    mb.add_box((0.0, WHEEL_Y_FRONT, 0.37), (0.20, 0.22, 0.16), mats["engine_cast"], bevel=0.015)
    mb.add_box((0.0, WHEEL_Y_REAR, 0.39), (0.22, 0.24, 0.17), mats["engine_cast"], bevel=0.015)

    # --- Rotax 976cc V-Twin Engine & CVT Cover peeking cleanly beneath side plastics ---
    # Lower crankcase
    mb.add_box((0.0, -0.04, 0.42), (0.30, 0.42, 0.20), mats["engine_cast"], bevel=0.015)
    # V-Twin Cylinders (angled fore & aft)
    mb.add_box((0.0, -0.14, 0.56), (0.24, 0.15, 0.17), mats["aluminum"], rot_euler=(-0.38, 0.0, 0.0), bevel=0.01)
    mb.add_box((0.0, 0.07, 0.56), (0.24, 0.15, 0.17), mats["aluminum"], rot_euler=(0.38, 0.0, 0.0), bevel=0.01)
    # Cylinder valve covers (dark cast)
    mb.add_box((0.0, -0.17, 0.65), (0.25, 0.14, 0.045), mats["steel_black"], rot_euler=(-0.38, 0.0, 0.0))
    mb.add_box((0.0, 0.10, 0.65), (0.25, 0.14, 0.045), mats["steel_black"], rot_euler=(0.38, 0.0, 0.0))
    # Right-side sculpted CVT belt drive housing (prominent Can-Am mechanical signature)
    mb.add_box((-0.185, -0.02, 0.44), (0.09, 0.46, 0.19), mats["charcoal"], bevel=0.018)
    mb.add_cylinder_between((-0.24, -0.15, 0.44), (-0.17, -0.15, 0.44), 0.085, 0.09, segs=12, mat=mats["charcoal"])
    mb.add_cylinder_between((-0.24, 0.11, 0.44), (-0.17, 0.11, 0.44), 0.085, 0.09, segs=12, mat=mats["charcoal"])
    # Left-side stator/clutch cover
    mb.add_cylinder_between((0.15, -0.04, 0.43), (0.21, -0.04, 0.43), 0.105, 0.095, segs=12, mat=mats["engine_cast"])

    # Radiator core angled cleanly behind front grille
    mb.add_box((0.0, -0.74, 0.62), (0.38, 0.055, 0.28), mats["grille_dark"], rot_euler=(0.24, 0.0, 0.0))
    # Horizontal radiator cooling fins
    for k in range(5):
        z_fin = 0.52 + k * 0.048
        y_fin = -0.77 + (z_fin - 0.62) * 0.24
        mb.add_box((0.0, y_fin, z_fin), (0.36, 0.012, 0.008), mats["aluminum"])

    # --- Exhaust Header & Rear Dual-Outlet Muffler (Right-Rear) ---
    mb.add_tube_path([
        (-0.14, -0.08, 0.56),
        (-0.22, 0.05, 0.52),
        (-0.22, 0.34, 0.54),
        (-0.23, 0.52, 0.62),
    ], radius=0.024, segs=8, mat=mats["engine_cast"])
    # Muffler canister (brushed steel/black)
    mb.add_cylinder_between(
        (-0.23, 0.50, 0.62), (-0.23, 0.90, 0.64),
        0.068, 0.070, segs=12, mat=mats["steel_black"]
    )
    # Brushed aluminum muffler heat shield
    mb.add_box((-0.275, 0.70, 0.63), (0.04, 0.34, 0.11), mats["aluminum"], bevel=0.008)
    # Dual chrome exhaust tips protruding cleanly at rear
    for dz_tip in (-0.024, 0.024):
        mb.add_cylinder_between(
            (-0.23 + dz_tip * 0.4, 0.89, 0.64 + dz_tip),
            (-0.23 + dz_tip * 0.4, 0.97, 0.645 + dz_tip),
            0.021, 0.021, segs=10, mat=mats["chrome"]
        )

    # Rear 2-inch Trailer Hitch Receiver + Pin
    mb.add_box((0.0, 0.92, 0.43), (0.075, 0.14, 0.075), mats["steel_black"])
    mb.add_box((0.0, 0.99, 0.43), (0.055, 0.02, 0.055), mats["grille_dark"])
    mb.add_cylinder_between((-0.055, 0.94, 0.43), (0.055, 0.94, 0.43), 0.008, 0.008, segs=6, mat=mats["chrome"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 3. SUSPENSION & FOX PODIUM COILOVER SHOCKS (Double A-Arm Front + TTI Rear)
# ---------------------------------------------------------------------------
def build_suspension(mats, col):
    mb = MeshBuilder("Suspension_FOX", col, [])

    # --- Front Double A-Arm Suspension ---
    for s in (-1, 1):
        # Hub upright / steering knuckle inside front wheel
        x_hub = s * (WHEEL_X_FRONT - 0.055)
        mb.add_box((x_hub, WHEEL_Y_FRONT, TIRE_RADIUS), (0.065, 0.10, 0.18), mats["engine_cast"], bevel=0.008)

        # High-clearance arched Lower A-arm (authentic Can-Am XT-P arched tubes!)
        p_lbj = (x_hub, WHEEL_Y_FRONT, TIRE_RADIUS - 0.052)
        mb.add_tube_path([
            (s * 0.155, WHEEL_Y_FRONT - 0.15, 0.325),
            (s * 0.30,  WHEEL_Y_FRONT - 0.08, 0.355),
            p_lbj,
        ], radius=0.017, segs=8, mat=mats["steel_black"])
        mb.add_tube_path([
            (s * 0.155, WHEEL_Y_FRONT + 0.15, 0.325),
            (s * 0.30,  WHEEL_Y_FRONT + 0.08, 0.355),
            p_lbj,
        ], radius=0.017, segs=8, mat=mats["steel_black"])

        # Upper A-arm
        p_ubj = (x_hub, WHEEL_Y_FRONT, TIRE_RADIUS + 0.078)
        mb.add_cylinder_between((s * 0.165, WHEEL_Y_FRONT - 0.12, 0.49), p_ubj, 0.015, 0.014, segs=8, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.165, WHEEL_Y_FRONT + 0.12, 0.49), p_ubj, 0.015, 0.014, segs=8, mat=mats["steel_black"])

        # Front CV Half-Shaft + rubber boots
        mb.add_cylinder_between((s * 0.09, WHEEL_Y_FRONT, 0.365), (x_hub, WHEEL_Y_FRONT, TIRE_RADIUS), 0.016, 0.016, segs=8, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.11, WHEEL_Y_FRONT, 0.364), (s * 0.18, WHEEL_Y_FRONT, 0.360), 0.030, 0.022, segs=8, mat=mats["tire"])
        mb.add_cylinder_between((s * 0.34, WHEEL_Y_FRONT, 0.350), (s * 0.40, WHEEL_Y_FRONT, 0.347), 0.022, 0.030, segs=8, mat=mats["tire"])

        # Front FOX Podium Coilover Shock (prominently visible in front wheel arch!)
        p_sh_top = (s * 0.195, WHEEL_Y_FRONT - 0.025, 0.705)
        p_sh_bot = (s * 0.355, WHEEL_Y_FRONT - 0.025, 0.335)
        # Chrome damper shaft & upper gold body
        mb.add_cylinder_between(p_sh_top, p_sh_bot, 0.013, 0.012, segs=8, mat=mats["chrome"])
        mid_sh = Vector(p_sh_top).lerp(Vector(p_sh_bot), 0.42)
        mb.add_cylinder_between(p_sh_top, mid_sh, 0.025, 0.025, segs=10, mat=mats["fox_gold"])
        # Piggyback FOX gold reservoir canister!
        res_top = (s * 0.228, WHEEL_Y_FRONT - 0.072, 0.675)
        res_bot = (s * 0.258, WHEEL_Y_FRONT - 0.072, 0.560)
        mb.add_cylinder_between(res_top, res_bot, 0.021, 0.021, segs=10, mat=mats["fox_gold"])
        # Bright Can-Am Yellow helical coil spring!
        sp_top = Vector(p_sh_top).lerp(Vector(p_sh_bot), 0.10)
        sp_bot = Vector(p_sh_top).lerp(Vector(p_sh_bot), 0.88)
        mb.add_coil_spring(sp_top, sp_bot, coil_radius=0.036, wire_radius=0.0075, turns=7, steps_per_turn=8, segs=5, mat=mats["yellow"])

    # --- Rear TTI (Torsional Trailing Arm Independent) Suspension ---
    for s in (-1, 1):
        x_hub_r = s * (WHEEL_X_REAR - 0.065)
        mb.add_box((x_hub_r, WHEEL_Y_REAR, TIRE_RADIUS), (0.07, 0.11, 0.16), mats["engine_cast"], bevel=0.008)

        # Heavy boxed trailing arm sweeping backward from central pivot (Y = +0.26) to rear hub
        mb.add_cylinder_between(
            (s * 0.18, 0.26, 0.36),
            (x_hub_r - s * 0.02, WHEEL_Y_REAR, TIRE_RADIUS - 0.02),
            0.030, 0.034, segs=8, mat=mats["steel_black"]
        )
        # Rear lateral tie/stabilizer link
        mb.add_cylinder_between(
            (s * 0.15, WHEEL_Y_REAR + 0.08, 0.42),
            (x_hub_r, WHEEL_Y_REAR + 0.04, TIRE_RADIUS + 0.05),
            0.014, 0.014, segs=6, mat=mats["steel_black"]
        )
        # Rear CV Axle + boots
        mb.add_cylinder_between((s * 0.10, WHEEL_Y_REAR, 0.385), (x_hub_r, WHEEL_Y_REAR, TIRE_RADIUS), 0.017, 0.017, segs=8, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.12, WHEEL_Y_REAR, 0.382), (s * 0.19, WHEEL_Y_REAR, 0.375), 0.030, 0.022, segs=8, mat=mats["tire"])

        # Rear FOX Podium Coilover Shock
        p_r_top = (s * 0.190, WHEEL_Y_REAR - 0.04, 0.74)
        p_r_bot = (s * 0.340, WHEEL_Y_REAR - 0.04, 0.345)
        mb.add_cylinder_between(p_r_top, p_r_bot, 0.012, 0.011, segs=8, mat=mats["chrome"])
        mid_r = Vector(p_r_top).lerp(Vector(p_r_bot), 0.40)
        mb.add_cylinder_between(p_r_top, mid_r, 0.024, 0.024, segs=10, mat=mats["fox_gold"])
        sp_rt = Vector(p_r_top).lerp(Vector(p_r_bot), 0.12)
        sp_rb = Vector(p_r_top).lerp(Vector(p_r_bot), 0.86)
        mb.add_coil_spring(sp_rt, sp_rb, coil_radius=0.034, wire_radius=0.007, turns=7, steps_per_turn=8, segs=5, mat=mats["yellow"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 4. BODYWORK: BOLD CAN-AM YELLOW UPPER PLASTICS + WIDE BLACK MUDGUARDS/FOOTWELLS
# ---------------------------------------------------------------------------
def build_bodywork(mats, col):
    mb = MeshBuilder("Bodywork_Outlander", col, [])

    # =========================================================================
    # A. CENTRAL SCULPTED CAN-AM YELLOW HOOD, NOSE COWL & FUEL TANK SHROUDS
    # =========================================================================
    # Signature Can-Am Outlander nose & raised twin-rib hood (Y = -0.98 .. -0.34)
    # Multi-section lofted hood for crisp muscular bevels
    hood_sections = [
        # (y, half_w_bot, half_w_top, z_bot, z_top, ridge_h)
        (-0.98, 0.24, 0.21, 0.72, 0.80, 0.018),  # Nose brow above headlights
        (-0.84, 0.34, 0.29, 0.73, 0.86, 0.026),  # Front hood swell
        (-0.62, 0.36, 0.30, 0.74, 0.90, 0.030),  # Mid hood peak
        (-0.40, 0.30, 0.24, 0.76, 0.92, 0.022),  # Base of steering cowl
        (-0.20, 0.26, 0.20, 0.75, 0.88, 0.012),  # Fuel tank / knee bridge
        (0.02,  0.23, 0.17, 0.73, 0.82, 0.005),  # Transition into saddle
    ]
    hood_rings = []
    for (y, wb, wt, zb, zt, rh) in hood_sections:
        ring = [
            (-wb, y, zb),
            (-wt, y, zt),
            (-wt * 0.42, y, zt + rh),
            (wt * 0.42, y, zt + rh),
            (wt, y, zt),
            (wb, y, zb),
            (wb * 0.72, y, zb - 0.07),
            (-wb * 0.72, y, zb - 0.07),
        ]
        hood_rings.append(ring)
    mb.add_loft(hood_rings, mats["yellow"], cap_start=True, cap_end=True, smooth=False)

    # Center matte-black raised hood louver / air intake panel (iconic Outlander detail!)
    mb.add_tapered_box(
        y0=-0.84, y1=-0.46,
        x0_bot=0.115, x0_top=0.095, z0_bot=0.865, z0_top=0.905,
        x1_bot=0.130, x1_top=0.110, z1_bot=0.910, z1_top=0.945,
        mat=mats["black_plastic"]
    )
    # 3 subtle horizontal intake slats on black hood cowl
    for k in range(3):
        yk = -0.78 + k * 0.095
        zk = 0.90 + k * 0.015
        mb.add_box((0.0, yk, zk), (0.16, 0.028, 0.018), mats["charcoal"])

    # Lower side tank / knee shroud panels (sculpted inward so V-twin engine peeks cleanly below)
    for s in (-1, 1):
        # Sweeping yellow side radiator/tank wings tapering sleekly along rider knees
        side_wing_rings = [
            [(s * 0.22, -0.78, 0.74), (s * 0.32, -0.78, 0.74), (s * 0.30, -0.78, 0.63), (s * 0.20, -0.78, 0.58)],
            [(s * 0.23, -0.44, 0.80), (s * 0.33, -0.44, 0.78), (s * 0.30, -0.44, 0.63), (s * 0.20, -0.44, 0.59)],
            [(s * 0.19, -0.10, 0.79), (s * 0.26, -0.10, 0.76), (s * 0.24, -0.10, 0.64), (s * 0.18, -0.10, 0.62)],
            [(s * 0.19,  0.24, 0.78), (s * 0.26,  0.24, 0.76), (s * 0.25,  0.24, 0.65), (s * 0.18,  0.24, 0.64)],
        ]
        if s < 0:
            side_wing_rings = [list(reversed(r)) for r in side_wing_rings]
        mb.add_loft(side_wing_rings, mats["yellow"], cap_start=True, cap_end=True, smooth=False)

        # Charcoal mesh side vent louver cut into front radiator shroud
        mb.add_box((s * 0.315, -0.58, 0.69), (0.028, 0.19, 0.085), mats["charcoal"], rot_euler=(0.0, s * 0.18, -s * 0.08))

    # =========================================================================
    # B. WIDE MUSCULAR FRONT FENDERS (Yellow Upper Deck + Matte-Black Flared Mudguards)
    # =========================================================================
    for s in (-1, 1):
        # Upper yellow fender deck sweeping cleanly over front wheel (X = 0.22..0.505, zero overlap!)
        ff_rings = [
            [(s * 0.21, -0.97, 0.76), (s * 0.455, -0.95, 0.745), (s * 0.460, -0.95, 0.695), (s * 0.21, -0.97, 0.71)],
            [(s * 0.26, -0.78, 0.835), (s * 0.505, -0.78, 0.810), (s * 0.510, -0.78, 0.760), (s * 0.26, -0.78, 0.785)],
            [(s * 0.26, -0.54, 0.835), (s * 0.505, -0.54, 0.810), (s * 0.510, -0.54, 0.760), (s * 0.26, -0.54, 0.785)],
            [(s * 0.23, -0.34, 0.765), (s * 0.470, -0.34, 0.710), (s * 0.472, -0.34, 0.660), (s * 0.23, -0.34, 0.715)],
        ]
        if s < 0:
            ff_rings = [list(reversed(r)) for r in ff_rings]
        mb.add_loft(ff_rings, mats["yellow"], cap_start=True, cap_end=True, smooth=False)

        # Wide Matte-Black Flared Mudguard Arch meeting outer edge of yellow deck cleanly (to X = +/-0.618!)
        f_flare_rings = [
            [(s * 0.455, -0.96, 0.742), (s * 0.560, -0.97, 0.665), (s * 0.560, -0.97, 0.625), (s * 0.455, -0.96, 0.692)],
            [(s * 0.505, -0.82, 0.808), (s * 0.615, -0.82, 0.735), (s * 0.615, -0.82, 0.695), (s * 0.505, -0.82, 0.758)],
            [(s * 0.505, -0.66, 0.812), (s * 0.618, -0.66, 0.755), (s * 0.618, -0.66, 0.715), (s * 0.505, -0.66, 0.762)],
            [(s * 0.505, -0.50, 0.805), (s * 0.615, -0.50, 0.730), (s * 0.615, -0.50, 0.690), (s * 0.505, -0.50, 0.755)],
            [(s * 0.470, -0.34, 0.708), (s * 0.575, -0.34, 0.600), (s * 0.575, -0.34, 0.560), (s * 0.470, -0.34, 0.658)],
            [(s * 0.420, -0.25, 0.470), (s * 0.530, -0.25, 0.445), (s * 0.530, -0.25, 0.405), (s * 0.420, -0.25, 0.425)],
        ]
        if s < 0:
            f_flare_rings = [list(reversed(r)) for r in f_flare_rings]
        mb.add_loft(f_flare_rings, mats["black_plastic"], cap_start=True, cap_end=True, smooth=False)

    # =========================================================================
    # C. FULL ENCLOSED MATTE-BLACK FOOTWELLS / FLOORBOARDS + ALUMINUM FOOTPEGS
    # =========================================================================
    for s in (-1, 1):
        # Main flat enclosed floorboard pan (Y = -0.26..+0.34, X = 0.17..0.52, Z = 0.365)
        mb.add_box((s * 0.345, 0.04, 0.375), (0.35, 0.60, 0.032), mats["black_plastic"])
        # Front vertical mud-guard wall connecting floorboard up to front fender
        mb.add_tapered_box(
            y0=-0.32, y1=-0.24,
            x0_bot=0.16, x0_top=0.17, z0_bot=0.39, z0_top=0.68,
            x1_bot=0.16, x1_top=0.17, z1_bot=0.36, z1_top=0.64,
            mat=mats["black_plastic"],
            x_offset0=s * 0.34, x_offset1=s * 0.34
        )
        # Rear vertical heel-guard wall connecting floorboard up to rear fender
        mb.add_tapered_box(
            y0=0.32, y1=0.40,
            x0_bot=0.16, x0_top=0.17, z0_bot=0.36, z0_top=0.68,
            x1_bot=0.16, x1_top=0.17, z1_bot=0.40, z1_top=0.72,
            mat=mats["black_plastic"],
            x_offset0=s * 0.34, x_offset1=s * 0.34
        )
        # Outer raised splash lip / nerf lip along footboard edge
        mb.add_box((s * 0.515, 0.04, 0.42), (0.032, 0.60, 0.075), mats["black_plastic"])
        # Inner boot guard wall beside engine
        mb.add_box((s * 0.185, 0.04, 0.47), (0.025, 0.56, 0.17), mats["black_plastic"])
        # Raised serrated aluminum utility footpeg bar + grip cleats
        mb.add_box((s * 0.36, 0.08, 0.402), (0.24, 0.075, 0.024), mats["aluminum"])
        for k in range(4):
            mb.add_box((s * (0.28 + k * 0.055), 0.08, 0.418), (0.014, 0.070, 0.012), mats["aluminum"])
        # Passenger elevated footrest peg (Outlander MAX feature!)
        mb.add_box((s * 0.36, 0.24, 0.445), (0.18, 0.065, 0.022), mats["aluminum"])

    # =========================================================================
    # D. WIDE MUSCULAR REAR FENDERS (Yellow Upper Body + Matte-Black Flared Mudguards)
    # =========================================================================
    # Center rear upper deck under rear rack (Y = +0.40..+0.98, Z = 0.78..0.85)
    mb.add_tapered_box(
        y0=0.38, y1=0.98,
        x0_bot=0.46, x0_top=0.44, z0_bot=0.75, z0_top=0.83,
        x1_bot=0.44, x1_top=0.42, z1_bot=0.74, z1_top=0.84,
        mat=mats["yellow"]
    )
    # Rear black tail fascia housing taillights
    mb.add_tapered_box(
        y0=0.95, y1=1.01,
        x0_bot=0.44, x0_top=0.46, z0_bot=0.62, z0_top=0.77,
        x1_bot=0.40, x1_top=0.44, z1_bot=0.64, z1_top=0.78,
        mat=mats["black_plastic"]
    )

    for s in (-1, 1):
        # Upper yellow rear quarter fenders
        rf_rings = [
            [(s * 0.22, 0.34, 0.78), (s * 0.49, 0.36, 0.75), (s * 0.49, 0.36, 0.70), (s * 0.22, 0.34, 0.73)],
            [(s * 0.24, 0.56, 0.84), (s * 0.53, 0.56, 0.82), (s * 0.54, 0.56, 0.77), (s * 0.24, 0.56, 0.79)],
            [(s * 0.24, 0.80, 0.84), (s * 0.53, 0.80, 0.82), (s * 0.54, 0.80, 0.77), (s * 0.24, 0.80, 0.79)],
            [(s * 0.22, 0.99, 0.82), (s * 0.48, 0.99, 0.78), (s * 0.48, 0.99, 0.73), (s * 0.22, 0.99, 0.77)],
        ]
        if s < 0:
            rf_rings = [list(reversed(r)) for r in rf_rings]
        mb.add_loft(rf_rings, mats["yellow"], cap_start=True, cap_end=True, smooth=False)

        # Wide Matte-Black Flared Rear Mudguards (to X = +/-0.618 m) + Rear Mudflaps
        r_flare_rings = [
            [(s * 0.43, 0.32, 0.50), (s * 0.54, 0.32, 0.48), (s * 0.54, 0.32, 0.44), (s * 0.43, 0.32, 0.46)],
            [(s * 0.48, 0.42, 0.74), (s * 0.59, 0.42, 0.67), (s * 0.59, 0.42, 0.63), (s * 0.48, 0.42, 0.70)],
            [(s * 0.51, 0.58, 0.82), (s * 0.618, 0.58, 0.76), (s * 0.618, 0.58, 0.72), (s * 0.51, 0.58, 0.77)],
            [(s * 0.51, 0.78, 0.82), (s * 0.618, 0.78, 0.76), (s * 0.618, 0.78, 0.72), (s * 0.51, 0.78, 0.77)],
            [(s * 0.48, 0.96, 0.78), (s * 0.59, 0.96, 0.69), (s * 0.59, 0.96, 0.65), (s * 0.48, 0.96, 0.73)],
            [(s * 0.45, 1.01, 0.56), (s * 0.57, 1.01, 0.52), (s * 0.57, 1.01, 0.48), (s * 0.45, 1.01, 0.52)],
        ]
        if s < 0:
            r_flare_rings = [list(reversed(r)) for r in r_flare_rings]
        mb.add_loft(r_flare_rings, mats["black_plastic"], cap_start=True, cap_end=True, smooth=False)

    return mb.finish()


# ---------------------------------------------------------------------------
# 5. HEAVY-DUTY FRONT END: 4-ELEMENT LED HEADLIGHTS, GRILLE, WINCH BULLBAR, LIGHTBAR
# ---------------------------------------------------------------------------
def build_front_end(mats, col):
    mb = MeshBuilder("Front_Bullbar_Lighting_Winch", col, [])

    # --- A. Aggressive Recessed Black Front Fascia & Honeycomb Grille ---
    # Main front nose housing (Y = -0.99 .. -0.82, Z = 0.52 .. 0.74)
    mb.add_tapered_box(
        y0=-0.99, y1=-0.82,
        x0_bot=0.22, x0_top=0.42, z0_bot=0.52, z0_top=0.74,
        x1_bot=0.26, x1_top=0.45, z1_bot=0.50, z1_top=0.75,
        mat=mats["black_plastic"]
    )
    # Recessed center grille cavity
    mb.add_box((0.0, -0.995, 0.635), (0.34, 0.03, 0.165), mats["grille_dark"])
    # Raised angular grille surround & crossbars (Can-Am hexagonal grille styling)
    for z_bar in (0.58, 0.62, 0.66, 0.70):
        mb.add_box((0.0, -1.005, z_bar), (0.32, 0.018, 0.012), mats["charcoal"])
    for x_bar in (-0.12, -0.04, 0.04, 0.12):
        mb.add_box((x_bar, -1.005, 0.64), (0.012, 0.018, 0.14), mats["charcoal"])
    # Center Can-Am yellow nose badge emblem
    mb.add_box((0.0, -1.015, 0.735), (0.095, 0.016, 0.030), mats["yellow"])

    # --- B. Signature 4-Element Twin LED Projector Headlights (2 distinct pods per side = 4 total) ---
    for s in (-1, 1):
        # Angular aggressive black headlight bezel pod
        mb.add_box(
            (s * 0.305, -0.962, 0.685),
            (0.225, 0.080, 0.105),
            mats["charcoal"],
            rot_euler=(0.0, 0.0, -s * 0.18),
            bevel=0.010
        )
        # Inner & outer round LED projector lamps cleanly protruding from bezel (all 4 unmistakable!)
        for (x_off, y_off, z_off, rad) in [
            (0.242, -1.010, 0.682, 0.032),
            (0.352, -0.992, 0.692, 0.034),
        ]:
            # Chrome/aluminum projector reflector bezel ring
            mb.add_cylinder_between(
                (s * x_off, y_off + 0.024, z_off),
                (s * x_off, y_off - 0.014, z_off),
                rad + 0.008, rad + 0.006, segs=12, mat=mats["aluminum"]
            )
            # Glowing LED projector lens core
            mb.add_cylinder_between(
                (s * x_off, y_off + 0.004, z_off),
                (s * x_off, y_off - 0.018, z_off),
                rad, rad * 0.86, segs=12, mat=mats["led_white"]
            )

    # --- C. Heavy Tubular Steel Wrap-Around Front Brush Guard / Bullbar ---
    # Lower horizontal bash tube
    mb.add_tube_path([
        (-0.52, -0.96, 0.56),
        (-0.34, -1.06, 0.53),
        (0.34, -1.06, 0.53),
        (0.52, -0.96, 0.56),
    ], radius=0.022, segs=8, mat=mats["steel_black"])

    # Upper wrap-around headlight guard bar (extends to Y = -1.085 -> full length ~2.18 m!)
    mb.add_tube_path([
        (-0.56, -0.88, 0.72),
        (-0.46, -1.03, 0.74),
        (-0.24, -1.085, 0.78),
        (0.24, -1.085, 0.78),
        (0.46, -1.03, 0.74),
        (0.56, -0.88, 0.72),
    ], radius=0.021, segs=8, mat=mats["steel_black"])

    # Center A-frame push bar uprights & diagonals + chassis mount struts
    for s in (-1, 1):
        # Vertical center bumper stanchion connecting chassis frame to bullbar
        mb.add_cylinder_between((s * 0.19, -1.055, 0.47), (s * 0.19, -1.080, 0.78), 0.020, 0.020, segs=8, mat=mats["steel_black"])
        # Side wrap upright connecting lower & upper brush guard bars
        mb.add_cylinder_between((s * 0.51, -0.96, 0.56), (s * 0.54, -0.90, 0.72), 0.019, 0.019, segs=8, mat=mats["steel_black"])
        # Horizontal headlight protector mid-bar
        mb.add_cylinder_between((s * 0.19, -1.065, 0.65), (s * 0.49, -0.99, 0.65), 0.014, 0.014, segs=8, mat=mats["steel_black"])
        # Heavy mounting brackets anchoring bullbar back to front frame rails
        mb.add_cylinder_between((s * 0.16, -0.84, 0.45), (s * 0.19, -1.05, 0.53), 0.022, 0.022, segs=8, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.18, -0.84, 0.70), (s * 0.22, -1.07, 0.77), 0.018, 0.018, segs=8, mat=mats["steel_black"])

    # Lower steel bumper bash plate with winch fairlead cutout
    mb.add_box((0.0, -1.035, 0.495), (0.42, 0.035, 0.105), mats["steel_black"], rot_euler=(-0.22, 0.0, 0.0))

    # --- D. Integrated 3,500-lb Utility Winch Drum, Fairlead & Red Tow Hook ---
    # Winch motor & wound cable drum tucked right behind bash plate
    mb.add_cylinder_between((-0.11, -0.96, 0.50), (0.11, -0.96, 0.50), 0.044, 0.044, segs=12, mat=mats["engine_cast"])
    mb.add_cylinder_between((-0.06, -0.96, 0.50), (0.06, -0.96, 0.50), 0.036, 0.036, segs=10, mat=mats["chrome"])
    # Winch mounting plate
    mb.add_box((0.0, -0.96, 0.455), (0.26, 0.11, 0.016), mats["steel_black"])
    # Brushed Aluminum Roller Fairlead mounted on front bumper face
    mb.add_box((0.0, -1.058, 0.50), (0.155, 0.026, 0.058), mats["aluminum"], bevel=0.004)
    mb.add_box((0.0, -1.066, 0.50), (0.095, 0.018, 0.022), mats["grille_dark"])
    # Bright RED Heavy Steel Tow Hook hanging from fairlead!
    mb.add_tube_path([
        (0.0, -1.060, 0.50),
        (0.0, -1.095, 0.495),
        (0.0, -1.102, 0.462),
        (0.0, -1.080, 0.440),
        (0.0, -1.058, 0.458),
    ], radius=0.0105, segs=6, mat=mats["red_accent"])

    # --- E. Auxiliary Mini LED Lightbar on Top Center of Bullbar ---
    mb.add_box((0.0, -1.075, 0.822), (0.28, 0.052, 0.046), mats["steel_black"], bevel=0.005)
    # Emissive LED optic strip facing forward (-Y)
    mb.add_box((0.0, -1.102, 0.822), (0.25, 0.010, 0.028), mats["led_white"])
    # Left & right mounting feet onto top bullbar tube
    for s in (-1, 1):
        mb.add_box((s * 0.125, -1.078, 0.795), (0.018, 0.032, 0.032), mats["steel_black"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 6. FRONT & REAR LinQ UTILITY CARGO RACKS + REAR EXPEDITION DRY-BOX & FUEL PACK
# ---------------------------------------------------------------------------
def build_racks_and_cargo(mats, col):
    mb = MeshBuilder("Utility_Racks_Cargo", col, [])

    # =========================================================================
    # A. FRONT LinQ-STYLE TUBULAR STEEL CARGO RACK (Y = -0.94 .. -0.42, Z = 0.86 .. 0.93)
    # =========================================================================
    # Main flat perimeter frame
    mb.add_tube_path([
        (-0.46, -0.91, 0.875),
        (0.46, -0.91, 0.875),
        (0.51, -0.78, 0.885),
        (0.50, -0.44, 0.885),
        (-0.50, -0.44, 0.885),
        (-0.51, -0.78, 0.885),
    ], radius=0.016, segs=8, mat=mats["steel_black"], closed=True)

    # Raised perimeter utility tie-down rail around front & sides of front rack
    mb.add_tube_path([
        (-0.48, -0.50, 0.935),
        (-0.49, -0.78, 0.935),
        (-0.44, -0.90, 0.930),
        (0.44, -0.90, 0.930),
        (0.49, -0.78, 0.935),
        (0.48, -0.50, 0.935),
    ], radius=0.012, segs=6, mat=mats["steel_black"], closed=False)

    # Stanchions connecting upper rail to lower rack frame + mounting legs down into fenders
    for (px, py) in [(-0.44, -0.89), (0.44, -0.89), (-0.49, -0.76), (0.49, -0.76), (-0.48, -0.52), (0.48, -0.52)]:
        mb.add_cylinder_between((px, py, 0.875), (px, py, 0.935), 0.010, 0.010, segs=6, mat=mats["steel_black"])
    # Mounting legs into front fender/hood deck (solidly anchored!)
    for (px, py, zb) in [
        (-0.38, -0.88, 0.77), (0.38, -0.88, 0.77),
        (-0.44, -0.50, 0.78), (0.44, -0.50, 0.78),
        (-0.20, -0.88, 0.82), (0.20, -0.88, 0.82),
    ]:
        mb.add_cylinder_between((px, py, zb), (px, py, 0.885), 0.013, 0.013, segs=6, mat=mats["steel_black"])

    # Flat LinQ steel cross-slats across front rack (leaving slight notch for hood intake)
    for y_slat in (-0.84, -0.74, -0.64, -0.54):
        mb.add_box((0.0, y_slat, 0.875), (0.96, 0.036, 0.014), mats["charcoal"])
    # Longitudinal deck ribs on left & right wings
    for x_rib in (-0.36, -0.22, 0.22, 0.36):
        mb.add_box((x_rib, -0.68, 0.878), (0.030, 0.44, 0.014), mats["charcoal"])

    # =========================================================================
    # B. REAR LinQ-STYLE TUBULAR STEEL CARGO RACK (Y = +0.46 .. +1.01, Z = 0.88 .. 0.95)
    # =========================================================================
    mb.add_tube_path([
        (-0.50, 0.48, 0.895),
        (0.50, 0.48, 0.895),
        (0.52, 0.96, 0.895),
        (0.44, 1.02, 0.895),
        (-0.44, 1.02, 0.895),
        (-0.52, 0.96, 0.895),
    ], radius=0.017, segs=8, mat=mats["steel_black"], closed=True)

    # Raised rear perimeter grab/cargo rail
    mb.add_tube_path([
        (-0.49, 0.54, 0.955),
        (-0.50, 0.95, 0.955),
        (-0.43, 1.01, 0.955),
        (0.43, 1.01, 0.955),
        (0.50, 0.95, 0.955),
        (0.49, 0.54, 0.955),
    ], radius=0.012, segs=6, mat=mats["steel_black"], closed=False)

    # Stanchions & solid mounting posts into rear fender deck
    for (px, py) in [(-0.49, 0.56), (0.49, 0.56), (-0.50, 0.94), (0.50, 0.94), (0.0, 1.01)]:
        mb.add_cylinder_between((px, py, 0.895), (px, py, 0.955), 0.010, 0.010, segs=6, mat=mats["steel_black"])
    for (px, py, zb) in [
        (-0.42, 0.52, 0.80), (0.42, 0.52, 0.80),
        (-0.42, 0.94, 0.78), (0.42, 0.94, 0.78),
        (-0.18, 0.96, 0.80), (0.18, 0.96, 0.80),
    ]:
        mb.add_cylinder_between((px, py, zb), (px, py, 0.895), 0.014, 0.014, segs=6, mat=mats["steel_black"])

    # Flat rear rack deck slats
    for y_slat in (0.56, 0.68, 0.80, 0.92):
        mb.add_box((0.0, y_slat, 0.895), (0.98, 0.045, 0.015), mats["charcoal"])

    # =========================================================================
    # C. REAR WATERPROOF EXPEDITION CARGO DRY-BOX + RED FUEL PACK (LinQ Trunk)
    # =========================================================================
    # Rugged contoured matte-charcoal/black expedition trunk sitting flush on rear rack (Z = 0.90 .. 1.15)
    # Main lower box body
    mb.add_tapered_box(
        y0=0.56, y1=0.97,
        x0_bot=0.41, x0_top=0.43, z0_bot=0.902, z0_top=1.08,
        x1_bot=0.40, x1_top=0.42, z1_bot=0.902, z1_top=1.08,
        mat=mats["charcoal"]
    )
    # Molded overhanging waterproof lid (slightly darker black plastic with bevel)
    mb.add_tapered_box(
        y0=0.55, y1=0.98,
        x0_bot=0.44, x0_top=0.40, z0_bot=1.075, z0_top=1.155,
        x1_bot=0.43, x1_top=0.39, z1_bot=1.075, z1_top=1.155,
        mat=mats["black_plastic"]
    )
    # Structural reinforcement ribs across top lid
    for x_rib in (-0.28, -0.14, 0.0, 0.14, 0.28):
        mb.add_box((x_rib, 0.765, 1.160), (0.032, 0.36, 0.014), mats["charcoal"])
    # Yellow LinQ latch clasps on rear & sides of cargo box!
    for s in (-1, 1):
        mb.add_box((s * 0.24, 0.982, 1.070), (0.045, 0.024, 0.062), mats["yellow"])
        # Tie-down strap / side grab bracket
        mb.add_box((s * 0.435, 0.765, 1.01), (0.022, 0.16, 0.032), mats["steel_black"])
    # Can-Am Yellow accent badge strip on rear of box
    mb.add_box((0.0, 0.978, 1.015), (0.20, 0.016, 0.035), mats["yellow"])

    # Auxiliary Red RotopaX-style Expedition Fuel Pack strapped flat on top of box lid
    mb.add_box((0.0, 0.77, 1.192), (0.34, 0.26, 0.056), mats["red_accent"], bevel=0.012)
    # Black center T-handle locking mount + cap on fuel pack
    mb.add_box((0.0, 0.77, 1.224), (0.11, 0.028, 0.020), mats["steel_black"])
    mb.add_cylinder_between((0.12, 0.69, 1.215), (0.12, 0.69, 1.236), 0.020, 0.018, segs=8, mat=mats["black_plastic"])

    # =========================================================================
    # D. REAR TUBULAR BUMPER & TWIN RED LED TAILLIGHTS
    # =========================================================================
    # Heavy rear tubular steel bumper protecting rear fascia (extends to Y = +1.08)
    mb.add_tube_path([
        (-0.50, 0.96, 0.62),
        (-0.42, 1.075, 0.62),
        (0.42, 1.075, 0.62),
        (0.50, 0.96, 0.62),
    ], radius=0.021, segs=8, mat=mats["steel_black"])
    # Lower rear bumper bar & uprights anchored to frame
    mb.add_tube_path([
        (-0.42, 1.06, 0.52),
        (0.42, 1.06, 0.52),
    ], radius=0.017, segs=8, mat=mats["steel_black"])
    for s in (-1, 1):
        mb.add_cylinder_between((s * 0.36, 1.065, 0.52), (s * 0.36, 1.070, 0.62), 0.016, 0.016, segs=6, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.16, 0.85, 0.50), (s * 0.24, 1.06, 0.52), 0.018, 0.018, segs=6, mat=mats["steel_black"])
        mb.add_cylinder_between((s * 0.18, 0.85, 0.74), (s * 0.32, 1.06, 0.62), 0.018, 0.018, segs=6, mat=mats["steel_black"])

    # Twin Red LED Taillights inset cleanly in rear fascia
    for s in (-1, 1):
        mb.add_box((s * 0.30, 1.008, 0.725), (0.14, 0.028, 0.056), mats["steel_black"])
        mb.add_box((s * 0.30, 1.022, 0.725), (0.115, 0.014, 0.036), mats["led_red"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 7. CONTOURED PLUSH ATV SADDLE, PASSENGER BACKREST & GRAB HANDLES
# ---------------------------------------------------------------------------
def build_seat_and_backrest(mats, col):
    mb = MeshBuilder("Seat_Backrest", col, [])

    # Wide contoured plush black ATV saddle (seat top = ~0.88 m!)
    seat_sections = [
        # (y, w_bot, w_top, z_bot, z_top, crown)
        (-0.18, 0.16, 0.13, 0.77, 0.88, 0.015),  # Front tank rise
        (-0.04, 0.18, 0.15, 0.76, 0.865, 0.018), # Narrow thigh waist
        (0.14,  0.22, 0.19, 0.77, 0.875, 0.020), # Rider plush bucket (Z = 0.88..0.895)
        (0.32,  0.23, 0.20, 0.78, 0.895, 0.022), # Wide rear cushion
        (0.48,  0.22, 0.19, 0.80, 0.920, 0.018), # Rear saddle bolster
        (0.54,  0.19, 0.16, 0.81, 0.905, 0.010), # Tail end abutting cargo box
    ]
    rings = []
    for (y, wb, wt, zb, zt, cr) in seat_sections:
        ring = [
            (-wb, y, zb),
            (-wb * 1.03, y, (zb + zt) * 0.52),
            (-wt, y, zt),
            (0.0, y, zt + cr),
            (wt, y, zt),
            (wb * 1.03, y, (zb + zt) * 0.52),
            (wb, y, zb),
        ]
        rings.append(ring)
    mb.add_loft(rings, mats["seat"], cap_start=True, cap_end=True, smooth=True)

    # Subtle yellow piping trim line along lower seat edge
    for s in (-1, 1):
        mb.add_tube_path([
            (s * 0.17, -0.14, 0.78),
            (s * 0.225, 0.14, 0.78),
            (s * 0.225, 0.46, 0.81),
        ], radius=0.006, segs=5, mat=mats["yellow"])

    # Contoured Lumbar / Passenger Backrest Pad (anchored solidly right in front of rear box)
    mb.add_box((0.0, 0.515, 1.025), (0.32, 0.085, 0.155), mats["seat"], rot_euler=(-0.14, 0.0, 0.0), bevel=0.022, smooth=True)
    # Backrest steel spine support stanchions
    for s in (-1, 1):
        mb.add_cylinder_between((s * 0.10, 0.52, 0.86), (s * 0.10, 0.53, 1.00), 0.014, 0.014, segs=6, mat=mats["steel_black"])

    # Ergonomic Passenger Side Grab Handles (looping out from rear seat bolster)
    for s in (-1, 1):
        mb.add_tube_path([
            (s * 0.21, 0.34, 0.82),
            (s * 0.31, 0.36, 0.88),
            (s * 0.31, 0.50, 0.90),
            (s * 0.22, 0.52, 0.85),
        ], radius=0.014, segs=8, mat=mats["black_plastic"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 8. COCKPIT: HANDLEBARS, YELLOW/BLACK HANDGUARDS, DIGITAL GAUGE CLUSTER & SHIFTER
# ---------------------------------------------------------------------------
def build_cockpit(mats, col):
    mb = MeshBuilder("Cockpit_Handlebars", col, [])

    # Steering column stem emerging cleanly from top hood cowl
    mb.add_cylinder_between((0.0, -0.39, 0.84), (0.0, -0.32, 1.10), 0.022, 0.020, segs=10, mat=mats["steel_black"])
    # Handlebar riser clamp & center crossbar pad
    mb.add_box((0.0, -0.315, 1.115), (0.11, 0.055, 0.045), mats["aluminum"], bevel=0.006)

    # Tapered heavy-duty matte-black handlebars (width ~0.82 m, height ~1.20 m)
    mb.add_tube_path([
        (-0.415, -0.225, 1.185),
        (-0.310, -0.275, 1.195),
        (-0.140, -0.315, 1.135),
        (0.0,    -0.315, 1.125),
        (0.140,  -0.315, 1.135),
        (0.310,  -0.275, 1.195),
        (0.415,  -0.225, 1.185),
    ], radius=0.0145, segs=8, mat=mats["steel_black"])

    # Center reinforcement crossbar + Can-Am yellow/black bar pad
    mb.add_cylinder_between((-0.24, -0.295, 1.175), (0.24, -0.295, 1.175), 0.009, 0.009, segs=6, mat=mats["steel_black"])
    mb.add_cylinder_between((-0.10, -0.295, 1.175), (0.10, -0.295, 1.175), 0.024, 0.024, segs=10, mat=mats["black_plastic"])
    mb.add_box((0.0, -0.295, 1.199), (0.14, 0.022, 0.008), mats["yellow"])

    # Rubber waffle handgrips, switch pods, brake lever & thumb throttle
    for s in (-1, 1):
        # Grips
        mb.add_cylinder_between(
            (s * 0.305, -0.278, 1.195),
            (s * 0.420, -0.222, 1.184),
            0.020, 0.0195, segs=10, mat=mats["tire"]
        )
        # Control switch cube
        mb.add_box((s * 0.275, -0.288, 1.196), (0.048, 0.048, 0.052), mats["black_plastic"])

        # --- Signature Can-Am Yellow & Black Curved Wrap-Around Handguards (Peak Z = ~1.255 m!) ---
        # Aluminum wrap spine bar
        mb.add_tube_path([
            (s * 0.25, -0.30, 1.190),
            (s * 0.31, -0.37, 1.202),
            (s * 0.43, -0.32, 1.195),
            (s * 0.425, -0.225, 1.184),
        ], radius=0.009, segs=6, mat=mats["steel_black"])
        # Sleek curved Can-Am Yellow handguard shell lofted along wrap contour
        hg_rings = [
            [(s * 0.285, -0.355, 1.168), (s * 0.285, -0.340, 1.168), (s * 0.285, -0.342, 1.236), (s * 0.285, -0.357, 1.236)],
            [(s * 0.355, -0.375, 1.160), (s * 0.355, -0.358, 1.160), (s * 0.355, -0.356, 1.246), (s * 0.355, -0.373, 1.246)],
            [(s * 0.425, -0.335, 1.165), (s * 0.425, -0.318, 1.165), (s * 0.425, -0.316, 1.236), (s * 0.425, -0.333, 1.236)],
            [(s * 0.440, -0.265, 1.175), (s * 0.428, -0.265, 1.175), (s * 0.428, -0.265, 1.212), (s * 0.440, -0.265, 1.212)],
        ]
        if s < 0:
            hg_rings = [list(reversed(r)) for r in hg_rings]
        mb.add_loft(hg_rings, mats["yellow"], cap_start=True, cap_end=True, smooth=False)
        # Matte-black upper visor brow on curved handguard (top reaches ~1.258 m)
        hg_brow = [
            [(s * 0.290, -0.358, 1.234), (s * 0.290, -0.338, 1.234), (s * 0.290, -0.334, 1.252), (s * 0.290, -0.354, 1.252)],
            [(s * 0.355, -0.375, 1.244), (s * 0.355, -0.354, 1.244), (s * 0.355, -0.348, 1.260), (s * 0.355, -0.369, 1.260)],
            [(s * 0.422, -0.335, 1.234), (s * 0.422, -0.315, 1.234), (s * 0.422, -0.312, 1.248), (s * 0.422, -0.332, 1.248)],
        ]
        if s < 0:
            hg_brow = [list(reversed(r)) for r in hg_brow]
        mb.add_loft(hg_brow, mats["black_plastic"], cap_start=True, cap_end=True, smooth=False)

    # Left brake lever + Right thumb throttle lever
    mb.add_box((0.33, -0.315, 1.182), (0.11, 0.012, 0.016), mats["aluminum"], rot_euler=(0.0, 0.0, -0.35))
    mb.add_box((-0.295, -0.255, 1.172), (0.045, 0.014, 0.016), mats["steel_black"], rot_euler=(0.0, 0.0, 0.45))

    # --- Digital Gauge Cluster Pod & Handlebar Visor Cowl ---
    # Molded matte-black instrument housing sitting cleanly ahead of stem
    mb.add_box((0.0, -0.405, 1.075), (0.20, 0.10, 0.095), mats["black_plastic"], rot_euler=(0.55, 0.0, 0.0), bevel=0.014)
    # Yellow accent brow cap over instrument pod
    mb.add_box((0.0, -0.438, 1.118), (0.19, 0.07, 0.026), mats["yellow"], rot_euler=(0.45, 0.0, 0.0), bevel=0.006)
    # Glowing Can-Am Digital LCD telemetry display facing rider (+Y/+Z)
    mb.add_box((0.0, -0.368, 1.088), (0.145, 0.014, 0.068), mats["lcd"], rot_euler=(0.55, 0.0, 0.0))

    # Right-side CVT P-R-N-H-L Gear Selector Lever
    mb.add_cylinder_between((-0.23, -0.22, 0.80), (-0.255, -0.20, 0.92), 0.008, 0.008, segs=6, mat=mats["chrome"])
    mb.add_box((-0.258, -0.20, 0.932), (0.036, 0.028, 0.028), mats["black_plastic"], bevel=0.005)
    mb.add_box((-0.23, -0.22, 0.805), (0.048, 0.11, 0.018), mats["charcoal"])

    return mb.finish()


# ---------------------------------------------------------------------------
# 9. STUDIO LIGHTING, BACKDROP & 3/4 HERO CAMERA (Excluded from GLB!)
# ---------------------------------------------------------------------------
def setup_studio(studio_col):
    scene = bpy.context.scene

    # World background (soft neutral studio fill)
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#E4E7EC", 1.0)
        bg.inputs["Strength"].default_value = 0.65

    # Crisp light-gray studio cyclorama floor + curved backdrop
    mat_bg = make_material("Mat_Studio_Backdrop", "#DCE0E6", metallic=0.0, roughness=0.92, specular=0.12)
    mb = MeshBuilder("Studio_Backdrop", studio_col, [mat_bg])

    # Curved studio sweep (flat floor Z = 0.000, curves gently upward behind the vehicle)
    # Camera looks from front-left-ish (-X/+X, -Y) toward +Y; let's put a wide circular floor
    # plus gentle curved backdrop behind (+Y and -X/+X far corners)
    r_floor = 12.0
    n_seg = 32
    center_v = mb.bm.verts.new((0.0, 0.0, -0.0005))
    rim_v = [mb.bm.verts.new((r_floor * math.cos(2 * math.pi * i / n_seg),
                              r_floor * math.sin(2 * math.pi * i / n_seg), -0.0005))
             for i in range(n_seg)]
    faces = []
    for i in range(n_seg):
        faces.append(mb.bm.faces.new((center_v, rim_v[i], rim_v[(i + 1) % n_seg])))
    mb._apply_face_attrs(faces, mat_bg, smooth=False)
    mb.finish()

    # 3 Studio Area Lights (Key, Fill, Rim)
    def add_area_light(name, loc, target, energy, size_x, size_y, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.shape = "RECTANGLE"
        ldata.size = size_x
        ldata.size_y = size_y
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        studio_col.objects.link(lobj)
        return lobj

    # Key light: front-left-top for crisp yellow highlights & grounded shadow
    add_area_light("Key_Light", (3.2, -3.4, 3.6), (0.0, 0.0, 0.55), energy=480.0, size_x=3.0, size_y=2.4, color=(1.0, 0.985, 0.96))
    # Fill light: front-right softer cool fill so matte-black details stay legible
    add_area_light("Fill_Light", (-3.8, -2.2, 2.2), (0.0, 0.0, 0.55), energy=220.0, size_x=3.8, size_y=2.6, color=(0.94, 0.97, 1.0))
    # Rim/Back light: rear-top separation edge light highlighting cargo rack, box, handguards & tires
    add_area_light("Rim_Light", (-1.8, 3.8, 2.8), (0.0, 0.1, 0.65), energy=320.0, size_x=3.6, size_y=1.6, color=(1.0, 1.0, 1.0))

    # 3/4 Front-Left Hero Camera framing the ENTIRE quad cleanly with generous studio margins
    cam_data = bpy.data.cameras.new("Hero_Camera")
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("Hero_Camera", cam_data)
    cam_loc = Vector((2.68, -3.10, 1.46))
    cam_target = Vector((0.0, 0.04, 0.56))
    cam_obj.location = cam_loc
    cam_obj.rotation_euler = (cam_target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    # Lightweight Fast EEVEE Render Settings (Blender 5.3.1 Intel HD 500 friendly)
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 720
    scene.render.resolution_y = 405
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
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

    scene.view_settings.view_transform = "Filmic"
    if hasattr(scene.view_settings, "look"):
        try:
            scene.view_settings.look = "Medium High Contrast"
        except Exception:
            scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0


# ---------------------------------------------------------------------------
# 10. STATS, VALIDATION, GLB EXPORT & RENDER
# ---------------------------------------------------------------------------
def inspect_and_report(vehicle_col):
    bpy.context.view_layer.update()
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))

    print("\n" + "=" * 68)
    print("CAN-AM OUTLANDER 1000 — MESH & BOUNDING BOX REPORT")
    print("=" * 68)
    for obj in vehicle_col.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        n_tris = len(mesh.loop_triangles)
        total_tris += n_tris

        # Compute exact world-space bounds from vertices
        mw = obj.matrix_world
        o_min = Vector((1e9, 1e9, 1e9))
        o_max = Vector((-1e9, -1e9, -1e9))
        for v in mesh.vertices:
            w = mw @ v.co
            for i in range(3):
                if w[i] < o_min[i]:
                    o_min[i] = w[i]
                if w[i] > o_max[i]:
                    o_max[i] = w[i]
                if w[i] < min_co[i]:
                    min_co[i] = w[i]
                if w[i] > max_co[i]:
                    max_co[i] = w[i]
        print(
            f"  {obj.name:<30s} | tris: {n_tris:6d} | "
            f"origin: ({obj.location.x:+.3f}, {obj.location.y:+.3f}, {obj.location.z:+.3f}) | "
            f"Z: [{o_min.z:.4f}, {o_max.z:.4f}]"
        )

    dims = max_co - min_co
    print("-" * 68)
    print(f"  TOTAL TRIANGLES : {total_tris:,d}  (target: 10,000 - 20,000)")
    print(f"  BOUNDING BOX X  : [{min_co.x:+.4f}, {max_co.x:+.4f}] -> Width  = {dims.x:.3f} m")
    print(f"  BOUNDING BOX Y  : [{min_co.y:+.4f}, {max_co.y:+.4f}] -> Length = {dims.y:.3f} m")
    print(f"  BOUNDING BOX Z  : [{min_co.z:+.4f}, {max_co.z:+.4f}] -> Height = {dims.z:.3f} m")
    print("=" * 68 + "\n")
    return total_tris, dims, min_co, max_co


def export_vehicle_glb(vehicle_col):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in vehicle_col.objects:
        if obj.type == "MESH":
            obj.select_set(True)
    bpy.context.view_layer.objects.active = vehicle_col.objects[0]

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    size_bytes = os.path.getsize(GLB_PATH)
    print(f"Exported GLB: {GLB_PATH} ({size_bytes:,d} bytes / {size_bytes / 1024.0:.1f} KB)")


def main():
    clear_scene()
    vehicle_col = get_or_create_collection("CanAm_Outlander_1000")
    studio_col = get_or_create_collection("Studio")

    mats = build_materials()

    # 1. Build 4 Wheels (Exact Required Names + Rotational Origins at Z = TIRE_RADIUS)
    build_wheel("Wheel_FL", ( WHEEL_X_FRONT, WHEEL_Y_FRONT, TIRE_RADIUS), FRONT_TIRE_W, True,  mats, vehicle_col)
    build_wheel("Wheel_FR", (-WHEEL_X_FRONT, WHEEL_Y_FRONT, TIRE_RADIUS), FRONT_TIRE_W, False, mats, vehicle_col)
    build_wheel("Wheel_RL", ( WHEEL_X_REAR,  WHEEL_Y_REAR,  TIRE_RADIUS), REAR_TIRE_W,  True,  mats, vehicle_col)
    build_wheel("Wheel_RR", (-WHEEL_X_REAR,  WHEEL_Y_REAR,  TIRE_RADIUS), REAR_TIRE_W,  False, mats, vehicle_col)

    # 2. Build Chassis, Skid Plate, Rotax V-Twin Engine & Dual-Outlet Muffler
    build_chassis_engine(mats, vehicle_col)

    # 3. Build Double A-Arm Front + TTI Rear Suspension with FOX Yellow/Gold Coilovers
    build_suspension(mats, vehicle_col)

    # 4. Build Bold Can-Am Yellow Bodywork + Wide Matte-Black Flared Mudguards & Footwells
    build_bodywork(mats, vehicle_col)

    # 5. Build Heavy Front End (4-Element LED Headlights, Grille, Winch Bullbar, Mini LED Lightbar)
    build_front_end(mats, vehicle_col)

    # 6. Build Front & Rear LinQ Cargo Racks, Rear Expedition Box + Fuel Pack, Rear Bumper & Taillights
    build_racks_and_cargo(mats, vehicle_col)

    # 7. Build Contoured Plush ATV Saddle, Backrest & Grab Handles
    build_seat_and_backrest(mats, vehicle_col)

    # 8. Build Handlebars, Yellow/Black Handguards, Digital Gauge Cluster & Shifter
    build_cockpit(mats, vehicle_col)

    # 9. Inspect stats & export ONLY vehicle meshes to GLB
    total_tris, dims, min_co, max_co = inspect_and_report(vehicle_col)
    export_vehicle_glb(vehicle_col)

    # 10. Setup studio lighting & camera, render preview PNG, and copy to artifact dir
    setup_studio(studio_col)
    bpy.ops.render.render(write_still=True)
    shutil.copy2(PREVIEW_PATH, ARTIFACT_PREVIEW_PATH)
    print(f"Rendered preview: {PREVIEW_PATH}")
    print(f"Copied artifact : {ARTIFACT_PREVIEW_PATH}")


if __name__ == "__main__":
    main()
