"""
Fortaleza General Artigas (Fortaleza del Cerro de Montevideo) — High-Craft Blender 5.3 Builder
Exports:
  - assets/fortaleza_cerro/fortaleza_cerro.blend
  - assets/models/fortaleza_cerro.glb  (Y-up, packed PBR textures, optimized draw calls)
  - assets/models/fortaleza_cerro.json (Exact walkables, 3D colliders, stairs, spiral tower, doors, lanterns)

Coordinate Convention:
  All helper functions take Three.js local coordinates (x, y, z):
    +X = East (Bahia de Montevideo)
    +Y = Up   (0.0 = Cerro summit plateau FORT_Y=53.0)
    -Z = North (Main Pediment Gate & Approach Ramp facing subida_cima_fortaleza)
    +Z = South
  Converted internally to Blender Z-up via (bx, by, bz) = (x, -z, y), so glTF export_yup=True
  produces exact 1:1 Three.js coordinates with zero axis/sign mismatch.
"""
import os
import sys
import json
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
BLEND_OUT = os.path.join(SCRIPT_DIR, "fortaleza_cerro.blend")
GLB_OUT = os.path.join(REPO_DIR, "assets", "models", "fortaleza_cerro.glb")
JSON_OUT = os.path.join(REPO_DIR, "assets", "models", "fortaleza_cerro.json")

if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
import generate_textures


# ==============================================================================
#  Master Architectural Constants (Three.js local space, meters)
# ==============================================================================
FOUND_Y = -5.50        # Deep hillside foundation anchor skirt
GROUND_Y = 0.00        # Summit plateau reference (FORT_Y = 53.0)
PLAZA_Y = 1.20         # Outer forecourt & perimeter plaza inside star fort
PATIO_Y = 1.40         # Inner vaulted pavilion floor & cobblestone courtyard
RAMPART_Y = 5.40       # Bastion rampart deck (adarve) & inner pavilion roof terrace (azotea)
PARAPET_Y = 6.75       # Outer star fort crenellated parapet top
AZOTEA_PAR_Y = 6.35    # Inner pavilion roof parapet top

# Outer Star Fort dimensions (~92 m tip-to-tip of corner bastions)
CURT_OUT = 32.0        # Outer curtain wall face at rampart top
CURT_IN = 28.4         # Inner curtain wall face (enclosing 56.8 x 56.8 m esplanade)
FLANK_START = 20.5     # Curtain ends and bastion flank begins
FLANK_OUT = 25.0       # Bastion shoulder inner coord
SHOULDER_EXT = 39.5    # Bastion shoulder outer coord
BASTION_TIP = 46.0     # Salient tip of each of the 4 corner bastions (tip-to-tip = 92.0 m)
BATTER_OUT = 1.90      # Outward talud slope flare from y=5.40 down to y=-5.50

# North Main Gate & Approach Ramp
GATE_HALF_W = 2.80     # 5.6 m wide clear vehicular arch (Pagani Zonda fits with ease)
GATE_CLEAR_H = 3.95    # Clear arch crown at y = 5.15 m
RAMP_Z0 = -46.0        # Ramp bottom meeting summit road (y = 0.0)
RAMP_Z1 = -32.2        # Ramp top meeting gate threshold (y = 1.20)
RAMP_HALF_W = 3.40     # 6.8 m wide straight symmetrical driveable stone ramp

# Inner Colonial Vaulted Pavilion (40 x 40 m, centered at z = +3.0 -> 11.4 m deep North Forecourt)
PAV_CX = 0.0
PAV_CZ = 3.0
PAV_HALF = 20.0        # x in [-20, +20], z in [-17, +23]
PATIO_HALF = 12.2      # x in [-12.2, +12.2], z in [-9.2, +15.2] (24.4 x 24.4 m cobblestone patio)
WALL_T = 0.90          # Thick colonial masonry walls

# Central Lighthouse Tower (centered in cobblestone patio at x=0, z=+3.0)
LH_CX = 0.0
LH_CZ = 3.0
LH_BASE_Y = PATIO_Y    # 1.40
LH_DECK_Y = 23.40      # Observation balcony / gallery (22.0 m climb)
LH_TURNS = 4.0         # 4 full turns -> 5.50 m vertical clearance per turn
LH_RIN = 2.75          # Inner hollow shaft radius
LH_RNEWEL = 0.72       # Central stone newel column radius
LH_ROUT_BOT = 3.85     # Outer tapered radius at base
LH_ROUT_TOP = 3.22     # Outer tapered radius under cornice
LH_GALLERY_R = 4.35    # Observation balcony outer radius
LH_LANTERN_R = 2.25    # Glazed lantern room radius
LH_DOME_BASE_Y = 27.60
LH_FINIAL_TOP_Y = 32.60

# Metadata collector for fortaleza_cerro.json
META = {
    "id": "fortaleza_cerro",
    "name": "Fortaleza General Artigas (Cerro de Montevideo)",
    "glb": "assets/models/fortaleza_cerro.glb",
    "blend": "assets/fortaleza_cerro/fortaleza_cerro.blend",
    "elevations": {
        "groundY": GROUND_Y,
        "plazaY": PLAZA_Y,
        "patioY": PATIO_Y,
        "rampartY": RAMPART_Y,
        "parapetY": PARAPET_Y,
        "azoteaParapetY": AZOTEA_PAR_Y,
        "lighthouseDeckY": LH_DECK_Y,
        "lighthouseTopY": LH_FINIAL_TOP_Y,
    },
    "starFort": {
        "curtOut": CURT_OUT,
        "curtIn": CURT_IN,
        "bastionTip": BASTION_TIP,
        "gateHalfW": GATE_HALF_W,
        "rampZ0": RAMP_Z0,
        "rampZ1": RAMP_Z1,
        "rampHalfW": RAMP_HALF_W,
        "outerPoly2D": [],
        "bastionPolys2D": [],
        "garitas": [],
    },
    "pavilion": {
        "cx": PAV_CX,
        "cz": PAV_CZ,
        "half": PAV_HALF,
        "patioHalf": PATIO_HALF,
        "wallT": WALL_T,
        "coliseoDoorLocal": {"x": 18.2, "y": PATIO_Y, "z": PAV_CZ},
    },
    "lighthouse": {
        "cx": LH_CX,
        "cz": LH_CZ,
        "baseY": LH_BASE_Y,
        "deckY": LH_DECK_Y,
        "turns": LH_TURNS,
        "rIn": LH_RIN,
        "rNewel": LH_RNEWEL,
        "rOutBot": LH_ROUT_BOT,
        "rOutTop": LH_ROUT_TOP,
        "galleryR": LH_GALLERY_R,
        "lanternR": LH_LANTERN_R,
        "beaconY": 26.15,
    },
    "stairs": [],
    "bridges": [],
    "colliders3D": [],
    "polygonWalls3D": [],
    "lanternPositions": [],
}


# ==============================================================================
#  Coordinate & BMesh Helpers (Three.js local -> Blender Z-up)
# ==============================================================================
def t2b(x, y, z):
    """Three.js local (x, y, z) -> Blender (x, -z, y)."""
    return Vector((float(x), float(-z), float(y)))


def add_collider(x0, z0, x1, z1, y0, y1):
    META["colliders3D"].append([
        round(min(x0, x1), 3), round(min(z0, z1), 3),
        round(max(x0, x1), 3), round(max(z0, z1), 3),
        round(min(y0, y1), 3), round(max(y0, y1), 3),
    ])


def clear_scene():
    if bpy.context.mode != 'OBJECT':
        try:
            bpy.ops.object.mode_set(mode='OBJECT')
        except Exception:
            pass
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    for lt in list(bpy.data.lights):
        bpy.data.lights.remove(lt)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam)


def set_in(node, name, val):
    if name in node.inputs:
        node.inputs[name].default_value = val


def load_tex(filename, colorspace='sRGB'):
    path = os.path.join(TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    try:
        img.pack()
    except Exception:
        pass
    return img


def make_pbr_mat(name, prefix=None, base_color=(0.5, 0.5, 0.5), metallic=0.0, roughness=0.8,
                 normal_strength=1.0, alpha=1.0, emission=None, emission_strength=0.0,
                 double_sided=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')

    set_in(bsdf, 'Metallic', metallic)
    set_in(bsdf, 'Roughness', roughness)
    set_in(bsdf, 'Alpha', alpha)

    if prefix:
        tex_coord = nodes.new('ShaderNodeTexCoord')
        # Albedo
        tex_alb = nodes.new('ShaderNodeTexImage')
        tex_alb.image = load_tex(f"{prefix}_albedo.png", 'sRGB')
        links.new(tex_coord.outputs['UV'], tex_alb.inputs['Vector'])
        links.new(tex_alb.outputs['Color'], bsdf.inputs['Base Color'])

        # Roughness
        r_path = os.path.join(TEX_DIR, f"{prefix}_rough.png")
        if os.path.exists(r_path):
            tex_r = nodes.new('ShaderNodeTexImage')
            tex_r.image = load_tex(f"{prefix}_rough.png", 'Non-Color')
            links.new(tex_coord.outputs['UV'], tex_r.inputs['Vector'])
            links.new(tex_r.outputs['Color'], bsdf.inputs['Roughness'])

        # Normal
        n_path = os.path.join(TEX_DIR, f"{prefix}_normal.png")
        if os.path.exists(n_path):
            tex_n = nodes.new('ShaderNodeTexImage')
            tex_n.image = load_tex(f"{prefix}_normal.png", 'Non-Color')
            nmap = nodes.new('ShaderNodeNormalMap')
            nmap.inputs['Strength'].default_value = normal_strength
            links.new(tex_coord.outputs['UV'], tex_n.inputs['Vector'])
            links.new(tex_n.outputs['Color'], nmap.inputs['Color'])
            links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    else:
        set_in(bsdf, 'Base Color', (*base_color, 1.0))

    if emission is not None and emission_strength > 0.0:
        set_in(bsdf, 'Emission Color', (*emission, 1.0))
        set_in(bsdf, 'Emission Strength', emission_strength)

    if alpha < 0.99:
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'HASHED'
    mat.use_backface_culling = not double_sided
    return mat


def make_flag_mat():
    mat = bpy.data.materials.new("Mat_Uruguay_Flag")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    set_in(bsdf, 'Roughness', 0.72)
    tex_alb = nt.nodes.new('ShaderNodeTexImage')
    tex_alb.image = load_tex("uruguay_flag.png", 'sRGB')
    nt.links.new(tex_alb.outputs['Color'], bsdf.inputs['Base Color'])
    mat.use_backface_culling = False
    return mat


class MeshBucket:
    """Collects geometry per material and generates clean world-space triplanar UVs."""
    def __init__(self, name, mat, uv_scale=0.25, smooth=False):
        self.name = name
        self.mat = mat
        self.uv_scale = uv_scale
        self.smooth = smooth
        self.bm = bmesh.new()

    def add_box(self, x0, y0, z0, x1, y1, z1):
        xa, xb = (x0, x1) if x0 < x1 else (x1, x0)
        ya, yb = (y0, y1) if y0 < y1 else (y1, y0)
        za, zb = (z0, z1) if z0 < z1 else (z1, z0)
        if xb - xa < 1e-4 or yb - ya < 1e-4 or zb - za < 1e-4:
            return
        # 8 corners in Blender space
        pts = [
            t2b(xa, ya, za), t2b(xb, ya, za), t2b(xb, ya, zb), t2b(xa, ya, zb),
            t2b(xa, yb, za), t2b(xb, yb, za), t2b(xb, yb, zb), t2b(xa, yb, zb),
        ]
        vs = [self.bm.verts.new(p) for p in pts]
        faces = [
            (vs[0], vs[1], vs[2], vs[3]),  # bottom
            (vs[4], vs[7], vs[6], vs[5]),  # top
            (vs[0], vs[4], vs[5], vs[1]),  # north (-Z -> +Y)
            (vs[2], vs[6], vs[7], vs[3]),  # south (+Z -> -Y)
            (vs[0], vs[3], vs[7], vs[4]),  # west (-X)
            (vs[1], vs[5], vs[6], vs[2]),  # east (+X)
        ]
        for f in faces:
            try:
                self.bm.faces.new(f)
            except ValueError:
                pass

    def add_quad_prism(self, bot_pts_t, top_pts_t, cap_bot=True, cap_top=True):
        """Extruded n-gon prism between two matching lists of Three.js (x, y, z) points."""
        n = len(bot_pts_t)
        assert n == len(top_pts_t) and n >= 3
        vb = [self.bm.verts.new(t2b(*p)) for p in bot_pts_t]
        vt = [self.bm.verts.new(t2b(*p)) for p in top_pts_t]
        for i in range(n):
            j = (i + 1) % n
            try:
                self.bm.faces.new((vb[i], vb[j], vt[j], vt[i]))
            except ValueError:
                pass
        if cap_bot:
            try:
                self.bm.faces.new(tuple(reversed(vb)))
            except ValueError:
                pass
        if cap_top:
            try:
                self.bm.faces.new(tuple(vt))
            except ValueError:
                pass

    def add_poly_slab(self, poly_xz, y0, y1):
        """Vertical extruded polygon slab from y0 to y1."""
        bot = [(p[0], y0, p[1]) for p in poly_xz]
        top = [(p[0], y1, p[1]) for p in poly_xz]
        self.add_quad_prism(bot, top, cap_bot=True, cap_top=True)

    def add_wall_seg(self, p0, p1, y0, y1, thickness, batter_out=0.0):
        """
        Wall segment from 2D (x0, z0) to (x1, z1) where outer normal is to the LEFT of p0->p1
        (for clockwise top-down Three.js polygon: dx, dz -> outward normal = (dz, -dx)/L).
        Actually let's compute outward normal explicitly!
        """
        dx = p1[0] - p0[0]
        dz = p1[1] - p0[1]
        L = math.hypot(dx, dz)
        if L < 1e-4:
            return
        # Outward normal for clockwise loop in Three.js (+X right, +Z down):
        # Going East (1, 0) along North edge -> outward is North (0, -1) => (dz, -dx)
        nx = dz / L
        nz = -dx / L
        # Outer face at top = p0..p1; outer face at bottom flares out by batter_out
        # Inner face = p0 - n*thickness .. p1 - n*thickness
        b_out0 = (p0[0] + nx * batter_out, y0, p0[1] + nz * batter_out)
        b_out1 = (p1[0] + nx * batter_out, y0, p1[1] + nz * batter_out)
        b_in1 = (p1[0] - nx * thickness, y0, p1[1] - nz * thickness)
        b_in0 = (p0[0] - nx * thickness, y0, p0[1] - nz * thickness)

        t_out0 = (p0[0], y1, p0[1])
        t_out1 = (p1[0], y1, p1[1])
        t_in1 = (p1[0] - nx * thickness, y1, p1[1] - nz * thickness)
        t_in0 = (p0[0] - nx * thickness, y1, p0[1] - nz * thickness)
        self.add_quad_prism([b_out0, b_out1, b_in1, b_in0], [t_out0, t_out1, t_in1, t_in0])

    def add_cylinder(self, cx, cz, y0, y1, r_bot, r_top=None, segs=24, cap_bot=True, cap_top=True):
        if r_top is None:
            r_top = r_bot
        bot, top = [], []
        for i in range(segs):
            a = (i / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            bot.append((cx + ca * r_bot, y0, cz + sa * r_bot))
            top.append((cx + ca * r_top, y1, cz + sa * r_top))
        self.add_quad_prism(bot, top, cap_bot=cap_bot, cap_top=cap_top)

    def add_annulus(self, cx, cz, y0, y1, r_in_bot, r_out_bot, r_in_top=None, r_out_top=None,
                    segs=32, a_start=0.0, a_end=math.tau, close_ends=False):
        """Hollow cylindrical ring or arc sector."""
        if r_in_top is None:
            r_in_top = r_in_bot
        if r_out_top is None:
            r_out_top = r_out_bot
        full = abs((a_end - a_start) - math.tau) < 1e-4
        n = segs if full else segs + 1
        bo, bi, to, ti = [], [], [], []
        for i in range(n):
            t = i / segs
            a = a_start + (a_end - a_start) * t
            ca, sa = math.cos(a), math.sin(a)
            bo.append(self.bm.verts.new(t2b(cx + ca * r_out_bot, y0, cz + sa * r_out_bot)))
            bi.append(self.bm.verts.new(t2b(cx + ca * r_in_bot, y0, cz + sa * r_in_bot)))
            to.append(self.bm.verts.new(t2b(cx + ca * r_out_top, y1, cz + sa * r_out_top)))
            ti.append(self.bm.verts.new(t2b(cx + ca * r_in_top, y1, cz + sa * r_in_top)))
        steps = segs
        for i in range(steps):
            j = (i + 1) % n if full else i + 1
            for quad in [
                (bo[i], bo[j], to[j], to[i]),  # outer
                (bi[j], bi[i], ti[i], ti[j]),  # inner
                (to[i], to[j], ti[j], ti[i]),  # top
                (bi[i], bi[j], bo[j], bo[i]),  # bottom
            ]:
                try:
                    self.bm.faces.new(quad)
                except ValueError:
                    pass
        if not full and close_ends:
            for quad in [
                (bi[0], bo[0], to[0], ti[0]),
                (bo[-1], bi[-1], ti[-1], to[-1]),
            ]:
                try:
                    self.bm.faces.new(quad)
                except ValueError:
                    pass

    def add_dome(self, cx, cz, y_base, radius, height, segs=20, rings=8):
        """Hemispherical / slightly pointed dome."""
        ring_verts = []
        for r_i in range(rings):
            phi = (r_i / rings) * (math.pi * 0.5)
            cr = radius * math.cos(phi)
            cy = y_base + height * math.sin(phi)
            row = []
            for s in range(segs):
                a = (s / segs) * math.tau
                row.append(self.bm.verts.new(t2b(cx + math.cos(a) * cr, cy, cz + math.sin(a) * cr)))
            ring_verts.append(row)
        apex = self.bm.verts.new(t2b(cx, y_base + height, cz))
        for r_i in range(rings - 1):
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    self.bm.faces.new((ring_verts[r_i][s], ring_verts[r_i][sn],
                                       ring_verts[r_i + 1][sn], ring_verts[r_i + 1][s]))
                except ValueError:
                    pass
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                self.bm.faces.new((ring_verts[-1][s], ring_verts[-1][sn], apex))
            except ValueError:
                pass

    def add_sphere(self, cx, cy, cz, radius, segs=14, rings=8):
        mat_tr = Matrix.Translation(t2b(cx, cy, cz))
        bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=radius, matrix=mat_tr)

    def add_arch_opening_wall(self, axis, fixed_c, span0, span1, y0, y1, thickness,
                              open0, open1, open_y0, spring_y, crown_y, segs=10):
        """
        Wall along 'x' (fixed_c = z center, span along X) or 'z' (fixed_c = x center, span along Z)
        with a clean semicircular/segmental arched opening cut through it!
        """
        ht = thickness * 0.5
        def box_uv(u0, u1, ya, yb):
            if axis == 'x':
                self.add_box(u0, ya, fixed_c - ht, u1, yb, fixed_c + ht)
            else:
                self.add_box(fixed_c - ht, ya, u0, fixed_c + ht, yb, u1)

        # Left and right solid piers
        if open0 > span0 + 1e-3:
            box_uv(span0, open0, y0, y1)
        if span1 > open1 + 1e-3:
            box_uv(open1, span1, y0, y1)
        # Sill below opening if any
        if open_y0 > y0 + 1e-3:
            box_uv(open0, open1, y0, open_y0)
        # Spandrel above arch crown
        if y1 > crown_y + 1e-3:
            box_uv(open0, open1, crown_y, y1)

        # Curved arch spandrel wedges from spring_y to crown_y
        mid = 0.5 * (open0 + open1)
        rx = 0.5 * (open1 - open0)
        ry = max(0.05, crown_y - spring_y)
        for i in range(segs):
            a0 = math.pi * (i / segs)
            a1 = math.pi * ((i + 1) / segs)
            u0 = mid - rx * math.cos(a0)
            u1 = mid - rx * math.cos(a1)
            ay0 = spring_y + ry * math.sin(a0)
            ay1 = spring_y + ry * math.sin(a1)
            # Quad between arch curve and crown_y horizontal top
            if axis == 'x':
                front = [(u0, ay0, fixed_c - ht), (u1, ay1, fixed_c - ht),
                         (u1, crown_y, fixed_c - ht), (u0, crown_y, fixed_c - ht)]
                back = [(u0, ay0, fixed_c + ht), (u1, ay1, fixed_c + ht),
                        (u1, crown_y, fixed_c + ht), (u0, crown_y, fixed_c + ht)]
            else:
                front = [(fixed_c - ht, ay0, u0), (fixed_c - ht, ay1, u1),
                         (fixed_c - ht, crown_y, u1), (fixed_c - ht, crown_y, u0)]
                back = [(fixed_c + ht, ay0, u0), (fixed_c + ht, ay1, u1),
                        (fixed_c + ht, crown_y, u1), (fixed_c + ht, crown_y, u0)]
            self.add_quad_prism(front, back, cap_bot=True, cap_top=True)

    def add_barrel_vault(self, x0, x1, z0, z1, spring_y, crown_y, roof_y, along='z', segs=10):
        """
        Solid masonry barrel vault ceiling over rectangular room [x0..x1, z0..z1]
        from spring_y up to roof_y (solid fill above the arch curve so exterior roof is sealed!).
        """
        if along == 'z':
            mid = 0.5 * (x0 + x1)
            rx = 0.5 * (x1 - x0)
            ry = crown_y - spring_y
            for i in range(segs):
                a0 = math.pi * (i / segs)
                a1 = math.pi * ((i + 1) / segs)
                ux0 = mid - rx * math.cos(a0)
                ux1 = mid - rx * math.cos(a1)
                uy0 = spring_y + ry * math.sin(a0)
                uy1 = spring_y + ry * math.sin(a1)
                p_start = [(ux0, uy0, z0), (ux1, uy1, z0), (ux1, roof_y, z0), (ux0, roof_y, z0)]
                p_end = [(ux0, uy0, z1), (ux1, uy1, z1), (ux1, roof_y, z1), (ux0, roof_y, z1)]
                self.add_quad_prism(p_start, p_end)
        else:
            mid = 0.5 * (z0 + z1)
            rz = 0.5 * (z1 - z0)
            ry = crown_y - spring_y
            for i in range(segs):
                a0 = math.pi * (i / segs)
                a1 = math.pi * ((i + 1) / segs)
                uz0 = mid - rz * math.cos(a0)
                uz1 = mid - rz * math.cos(a1)
                uy0 = spring_y + ry * math.sin(a0)
                uy1 = spring_y + ry * math.sin(a1)
                p_start = [(x0, uy0, uz0), (x0, uy1, uz1), (x0, roof_y, uz1), (x0, roof_y, uz0)]
                p_end = [(x1, uy0, uz0), (x1, uy1, uz1), (x1, roof_y, uz1), (x1, roof_y, uz0)]
                self.add_quad_prism(p_start, p_end)

    def add_rotated_box(self, cx, cy, cz, sx, sy, sz, rot_y_rad):
        """Box centered at Three.js (cx, cy, cz) with size (sx, sy, sz) rotated around Three.js +Y (Blender +Z)."""
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        cs, sn = math.cos(rot_y_rad), math.sin(rot_y_rad)
        corners = []
        for dy in (-hy, hy):
            for dx, dz in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz)):
                rx = cx + dx * cs - dz * sn
                rz = cz + dx * sn + dz * cs
                corners.append(t2b(rx, cy + dy, rz))
        vs = [self.bm.verts.new(p) for p in corners]
        faces = [
            (vs[0], vs[1], vs[2], vs[3]),
            (vs[4], vs[7], vs[6], vs[5]),
            (vs[0], vs[4], vs[5], vs[1]),
            (vs[2], vs[6], vs[7], vs[3]),
            (vs[0], vs[3], vs[7], vs[4]),
            (vs[1], vs[5], vs[6], vs[2]),
        ]
        for f in faces:
            try:
                self.bm.faces.new(f)
            except ValueError:
                pass

    def add_sloped_ramp_slab(self, x0, x1, z0, z1, y_z0, y_z1, thickness=0.5, axis='z'):
        """Sloped ramp slab along Z (height changes z0->z1) or X (height changes x0->x1)."""
        if axis == 'z':
            top = [(x0, y_z0, z0), (x1, y_z0, z0), (x1, y_z1, z1), (x0, y_z1, z1)]
            bot = [(x0, y_z0 - thickness, z0), (x1, y_z0 - thickness, z0),
                   (x1, y_z1 - thickness, z1), (x0, y_z1 - thickness, z1)]
        else:
            top = [(x0, y_z0, z0), (x1, y_z1, z0), (x1, y_z1, z1), (x0, y_z0, z1)]
            bot = [(x0, y_z0 - thickness, z0), (x1, y_z1 - thickness, z0),
                   (x1, y_z1 - thickness, z1), (x0, y_z0 - thickness, z1)]
        self.add_quad_prism(bot, top)

    def finalize(self, collection):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        uv_layer = self.bm.loops.layers.uv.verify()
        s = self.uv_scale
        for f in self.bm.faces:
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for lp in f.loops:
                co = lp.vert.co
                if az >= ax and az >= ay:
                    u, v = co.x * s, co.y * s
                elif ax >= ay:
                    u, v = co.y * s, co.z * s
                else:
                    u, v = co.x * s, co.z * s
                lp[uv_layer].uv = (u, v)

        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()

        if self.smooth:
            for p in me.polygons:
                p.use_smooth = True

        me.materials.append(self.mat)
        obj = bpy.data.objects.new(self.name, me)
        collection.objects.link(obj)
        return obj


# ==============================================================================
#  Star Fort Polygon Geometry
# ==============================================================================
def build_star_outer_polygon():
    """
    Clockwise top-down Three.js (x, z) polygon of the 4-bastion star fort (92m tip-to-tip).
    -Z is North (top of blueprint).
    """
    c = CURT_OUT
    fl = FLANK_START
    fo = FLANK_OUT
    sh = SHOULDER_EXT
    tp = BASTION_TIP
    return [
        # North curtain (West -> East)
        (-fl, -c), (fl, -c),
        # NE Bastion
        (fo, -sh), (tp, -tp), (sh, -fo),
        # East curtain (North -> South)
        (c, -fl), (c, fl),
        # SE Bastion
        (sh, fo), (tp, tp), (fo, sh),
        # South curtain (East -> West)
        (fl, c), (-fl, c),
        # SW Bastion
        (-fo, sh), (-tp, tp), (-sh, fo),
        # West curtain (South -> North)
        (-c, fl), (-c, -fl),
        # NW Bastion
        (-sh, -fo), (-tp, -tp), (-fo, -sh),
    ]


def offset_polygon_outward(poly, dist):
    """Miter-offset a clockwise 2D (x, z) polygon outward by dist."""
    n = len(poly)
    out = []
    for i in range(n):
        p_prev = poly[(i - 1) % n]
        p_curr = poly[i]
        p_next = poly[(i + 1) % n]

        d1x, d1z = p_curr[0] - p_prev[0], p_curr[1] - p_prev[1]
        l1 = math.hypot(d1x, d1z) or 1.0
        n1x, n1z = d1z / l1, -d1x / l1

        d2x, d2z = p_next[0] - p_curr[0], p_next[1] - p_curr[1]
        l2 = math.hypot(d2x, d2z) or 1.0
        n2x, n2z = d2z / l2, -d2x / l2

        bx, bz = n1x + n2x, n1z + n2z
        bl = math.hypot(bx, bz)
        if bl < 1e-4:
            out.append((p_curr[0] + n1x * dist, p_curr[1] + n1z * dist))
        else:
            bx /= bl
            bz /= bl
            denom = max(0.35, bx * n1x + bz * n1z)
            scale = min(dist * 2.2, dist / denom)
            out.append((p_curr[0] + bx * scale, p_curr[1] + bz * scale))
    return out


# ==============================================================================
#  Component Builders
# ==============================================================================
def build_outer_star_fort(b_granite, b_dressed, b_plaster, b_wood, b_iron, b_cobble, b_lantern):
    outer_top = build_star_outer_polygon()
    outer_bot = offset_polygon_outward(outer_top, BATTER_OUT)
    outer_cornice = offset_polygon_outward(outer_top, 0.32)
    inner_parapet = offset_polygon_outward(outer_top, -1.25)

    META["starFort"]["outerPoly2D"] = [[round(p[0], 3), round(p[1], 3)] for p in outer_top]

    # 1. Ground plaza slab inside star fort (y = FOUND_Y .. PLAZA_Y)
    # Use outer_bot down to FOUND_Y so the whole fort sits on an airtight bedrock plinth
    b_granite.add_quad_prism(
        [(p[0], FOUND_Y, p[1]) for p in outer_bot],
        [(p[0], PLAZA_Y - 0.08, p[1]) for p in offset_polygon_outward(outer_top, BATTER_OUT * 0.45)],
        cap_bot=True, cap_top=True
    )
    # Walkable cobblestone/flagstone forecourt & perimeter plaza floor (56.8 x 56.8 m)
    b_cobble.add_box(-CURT_IN - 0.5, PLAZA_Y - 0.15, -CURT_IN - 0.5,
                     CURT_IN + 0.5, PLAZA_Y, CURT_IN + 0.5)

    # 2. Outer battered stone curtain walls & solid bastion bodies (y = FOUND_Y .. RAMPART_Y)
    # Build perimeter ring segment-by-segment, leaving a clean arch opening at North Gate!
    n_pts = len(outer_top)
    for i in range(n_pts):
        j = (i + 1) % n_pts
        p0, p1 = outer_top[i], outer_top[j]
        pb0, pb1 = outer_bot[i], outer_bot[j]
        pc0, pc1 = outer_cornice[i], outer_cornice[j]
        pi0, pi1 = inner_parapet[i], inner_parapet[j]

        # Special handling for North curtain (index 0: (-20.5, -32) -> (+20.5, -32)): split around Gate!
        if i == 0:
            # Left of gate: x = -20.5 .. -2.8
            for (xa, xb) in [(-FLANK_START, -GATE_HALF_W), (GATE_HALF_W, FLANK_START)]:
                # Battered outer skin
                pa_b = (xa - (BATTER_OUT * 0.35 if xa < -10 else 0.0), FOUND_Y, -CURT_OUT - BATTER_OUT)
                pb_b = (xb + (BATTER_OUT * 0.35 if xb > 10 else 0.0), FOUND_Y, -CURT_OUT - BATTER_OUT)
                b_granite.add_quad_prism(
                    [pa_b, pb_b, (xb, FOUND_Y, -CURT_IN), (xa, FOUND_Y, -CURT_IN)],
                    [(xa, RAMPART_Y, -CURT_OUT), (xb, RAMPART_Y, -CURT_OUT),
                     (xb, RAMPART_Y, -CURT_IN), (xa, RAMPART_Y, -CURT_IN)]
                )
                # Cornice cordon
                b_dressed.add_box(xa, RAMPART_Y - 0.10, -CURT_OUT - 0.32, xb, RAMPART_Y + 0.22, -CURT_OUT + 0.12)
                # Colliders for curtain wall left/right of gate (ground up to rampart)
                add_collider(xa, -CURT_OUT - 0.6, xb, -CURT_IN, GROUND_Y, RAMPART_Y - 0.1)

            # Bridge / Arch lintel OVER the North Gate (y = 5.15 .. RAMPART_Y = 5.40, plus arch spandrels)
            b_dressed.add_arch_opening_wall(
                'x', -0.5 * (CURT_OUT + CURT_IN), -GATE_HALF_W - 0.4, GATE_HALF_W + 0.4,
                PLAZA_Y, RAMPART_Y, CURT_OUT - CURT_IN,
                -GATE_HALF_W, GATE_HALF_W, PLAZA_Y, PLAZA_Y + 2.45, PLAZA_Y + GATE_CLEAR_H, segs=12
            )
            # Walkable deck slab right over the North gate
            b_dressed.add_box(-GATE_HALF_W - 0.4, RAMPART_Y - 0.22, -CURT_OUT,
                              GATE_HALF_W + 0.4, RAMPART_Y, -CURT_IN)
            # Inner rampart low stone curb along North curtain (non-blocking at bridge/stairs)
            b_dressed.add_box(-FLANK_START, RAMPART_Y, -CURT_IN, FLANK_START, RAMPART_Y + 0.32, -CURT_IN + 0.35)
        else:
            # Check if this is one of the other 3 cardinal curtain walls (indices 5, 10, 15)
            is_curtain = i in (5, 10, 15)
            if is_curtain:
                # Solid curtain wall from CURT_OUT to CURT_IN
                if i == 5:  # East (+X)
                    in0, in1 = (CURT_IN, p0[1]), (CURT_IN, p1[1])
                    add_collider(CURT_IN, -FLANK_START, CURT_OUT + 0.6, FLANK_START, GROUND_Y, RAMPART_Y - 0.1)
                elif i == 10:  # South (+Z)
                    in0, in1 = (p0[0], CURT_IN), (p1[0], CURT_IN)
                    add_collider(-FLANK_START, CURT_IN, FLANK_START, CURT_OUT + 0.6, GROUND_Y, RAMPART_Y - 0.1)
                else:  # West (-X)
                    in0, in1 = (-CURT_IN, p0[1]), (-CURT_IN, p1[1])
                    add_collider(-CURT_OUT - 0.6, -FLANK_START, -CURT_IN, FLANK_START, GROUND_Y, RAMPART_Y - 0.1)

                b_granite.add_quad_prism(
                    [(pb0[0], FOUND_Y, pb0[1]), (pb1[0], FOUND_Y, pb1[1]),
                     (in1[0], FOUND_Y, in1[1]), (in0[0], FOUND_Y, in0[1])],
                    [(p0[0], RAMPART_Y, p0[1]), (p1[0], RAMPART_Y, p1[1]),
                     (in1[0], RAMPART_Y, in1[1]), (in0[0], RAMPART_Y, in0[1])]
                )
            else:
                # Bastion face or flank outer battered skin (solid bastion terrace filled below!)
                b_granite.add_quad_prism(
                    [(pb0[0], FOUND_Y, pb0[1]), (pb1[0], FOUND_Y, pb1[1]),
                     (pi1[0], FOUND_Y, pi1[1]), (pi0[0], FOUND_Y, pi0[1])],
                    [(p0[0], RAMPART_Y, p0[1]), (p1[0], RAMPART_Y, p1[1]),
                     (pi1[0], RAMPART_Y, pi1[1]), (pi0[0], RAMPART_Y, pi0[1])]
                )

            # Dressed stone cordon cornice along every outer edge
            b_dressed.add_quad_prism(
                [(pc0[0], RAMPART_Y - 0.12, pc0[1]), (pc1[0], RAMPART_Y - 0.12, pc1[1]),
                 (p1[0], RAMPART_Y - 0.12, p1[1]), (p0[0], RAMPART_Y - 0.12, p0[1])],
                [(pc0[0], RAMPART_Y + 0.22, pc0[1]), (pc1[0], RAMPART_Y + 0.22, pc1[1]),
                 (p1[0], RAMPART_Y + 0.22, p1[1]), (p0[0], RAMPART_Y + 0.22, p0[1])]
            )

        # 3. Crenellated Parapet with Gun Embrasures (cañoneras) on top of EVERY outer edge!
        seg_len = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        # Determine embrasure intervals along t in [0..1]
        if i == 0:
            # North curtain: 2 embrasures left of pediment, 2 right of pediment (pediment occupies center)
            embrasures = [(0.11, 0.17), (0.27, 0.33), (0.67, 0.73), (0.83, 0.89)]
        elif i in (5, 10, 15):
            # E/S/W curtains: 5 evenly spaced embrasures
            embrasures = [(0.12 + k * 0.18, 0.17 + k * 0.18) for k in range(5)]
        elif seg_len > 15.0:
            # Bastion long faces (caras): 2 embrasures each (leave tip clean for garita!)
            embrasures = [(0.22, 0.32), (0.56, 0.66)]
        else:
            # Bastion flanks (flancos): 1 embrasure
            embrasures = [(0.36, 0.56)]

        # Build parapet merlons (full height RAMPART_Y..PARAPET_Y) and embrasure sills (RAMPART_Y..6.02)
        def lerp2(a, b, t):
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

        cursor = 0.0
        for (e0, e1) in embrasures:
            if e0 > cursor + 0.005:
                o0, o1 = lerp2(p0, p1, cursor), lerp2(p0, p1, e0)
                in0, in1 = lerp2(pi0, pi1, cursor), lerp2(pi0, pi1, e0)
                b_granite.add_quad_prism(
                    [(o0[0], RAMPART_Y, o0[1]), (o1[0], RAMPART_Y, o1[1]),
                     (in1[0], RAMPART_Y, in1[1]), (in0[0], RAMPART_Y, in0[1])],
                    [(o0[0], PARAPET_Y - 0.14, o0[1]), (o1[0], PARAPET_Y - 0.14, o1[1]),
                     (in1[0], PARAPET_Y - 0.14, in1[1]), (in0[0], PARAPET_Y - 0.14, in0[1])]
                )
                # Dressed-stone coping cap
                b_dressed.add_quad_prism(
                    [(o0[0], PARAPET_Y - 0.14, o0[1]), (o1[0], PARAPET_Y - 0.14, o1[1]),
                     (in1[0], PARAPET_Y - 0.14, in1[1]), (in0[0], PARAPET_Y - 0.14, in0[1])],
                    [(o0[0], PARAPET_Y, o0[1]), (o1[0], PARAPET_Y, o1[1]),
                     (in1[0], PARAPET_Y, in1[1]), (in0[0], PARAPET_Y, in0[1])]
                )
            # Embrasure lower sill
            o0, o1 = lerp2(p0, p1, e0), lerp2(p0, p1, e1)
            in0, in1 = lerp2(pi0, pi1, e0), lerp2(pi0, pi1, e1)
            b_dressed.add_quad_prism(
                [(o0[0], RAMPART_Y, o0[1]), (o1[0], RAMPART_Y, o1[1]),
                 (in1[0], RAMPART_Y, in1[1]), (in0[0], RAMPART_Y, in0[1])],
                [(o0[0], RAMPART_Y + 0.62, o0[1]), (o1[0], RAMPART_Y + 0.62, o1[1]),
                 (in1[0], RAMPART_Y + 0.62, in1[1]), (in0[0], RAMPART_Y + 0.62, in0[1])]
            )
            cursor = e1
        if cursor < 0.995:
            o0, o1 = lerp2(p0, p1, cursor), lerp2(p0, p1, 1.0)
            in0, in1 = lerp2(pi0, pi1, cursor), lerp2(pi0, pi1, 1.0)
            b_granite.add_quad_prism(
                [(o0[0], RAMPART_Y, o0[1]), (o1[0], RAMPART_Y, o1[1]),
                 (in1[0], RAMPART_Y, in1[1]), (in0[0], RAMPART_Y, in0[1])],
                [(o0[0], PARAPET_Y - 0.14, o0[1]), (o1[0], PARAPET_Y - 0.14, o1[1]),
                 (in1[0], PARAPET_Y - 0.14, in1[1]), (in0[0], PARAPET_Y - 0.14, in0[1])]
            )
            b_dressed.add_quad_prism(
                [(o0[0], PARAPET_Y - 0.14, o0[1]), (o1[0], PARAPET_Y - 0.14, o1[1]),
                 (in1[0], PARAPET_Y - 0.14, in1[1]), (in0[0], PARAPET_Y - 0.14, in0[1])],
                [(o0[0], PARAPET_Y, o0[1]), (o1[0], PARAPET_Y, o1[1]),
                 (in1[0], PARAPET_Y, in1[1]), (in0[0], PARAPET_Y, in0[1])]
            )

        # Register outer parapet edge for 3D polygon wall collision on rampart deck
        META["polygonWalls3D"].append({
            "x0": round(pi0[0], 3), "z0": round(pi0[1], 3),
            "x1": round(pi1[0], 3), "z1": round(pi1[1], 3),
            "y0": RAMPART_Y, "y1": PARAPET_Y + 0.5,
        })

    # 4. Solid raised Bastion Gun Platforms (4 corners at y = RAMPART_Y = 5.40) + 4 Visitable Garitas!
    for idx, (sx, sz) in enumerate([(1, -1), (1, 1), (-1, 1), (-1, -1)]):
        # Bastion interior deck polygon (connects curtain corner to the salient tip!)
        # In clockwise/CCW order:
        b_poly = [
            (sx * FLANK_START, sz * CURT_IN),
            (sx * CURT_IN, sz * CURT_IN),
            (sx * CURT_IN, sz * FLANK_START),
            (sx * CURT_OUT, sz * FLANK_START),
            (sx * SHOULDER_EXT, sz * FLANK_OUT),
            (sx * BASTION_TIP, sz * BASTION_TIP),
            (sx * FLANK_OUT, sz * SHOULDER_EXT),
            (sx * FLANK_START, sz * CURT_OUT),
        ]
        # Ensure consistent winding for bmesh slab & add inner curtain transition cap
        if sx * sz > 0:
            b_poly = list(reversed(b_poly))
        # Solid masonry body under bastion deck from FOUND_Y to RAMPART_Y - 0.16
        b_granite.add_poly_slab(b_poly, FOUND_Y, RAMPART_Y - 0.16)
        # Paved dressed-stone bastion top deck (clean non-coplanar slab!)
        b_dressed.add_poly_slab(b_poly, RAMPART_Y - 0.15, RAMPART_Y + 0.01)
        META["starFort"]["bastionPolys2D"].append([[round(p[0], 3), round(p[1], 3)] for p in b_poly])

        # Ground-level corner retaining colliders enclosing the solid bastion base
        x_a, x_b = sorted([sx * FLANK_START, sx * CURT_OUT])
        z_a, z_b = sorted([sz * FLANK_START, sz * CURT_OUT])
        add_collider(x_a, z_a, x_b, z_b, GROUND_Y, RAMPART_Y - 0.1)

        # ---- Visitable Domed Garita (Bartizan) overhanging salient tip ----
        gx = sx * (BASTION_TIP - 0.35)
        gz = sz * (BASTION_TIP - 0.35)
        inward_ang = math.atan2(-sz, -sx)  # Points straight back into bastion deck!
        META["starFort"]["garitas"].append({
            "x": round(gx, 3), "z": round(gz, 3),
            "rIn": 1.32, "rOut": 1.68,
            "inwardAng": round(inward_ang, 4),
            "y0": RAMPART_Y, "y1": RAMPART_Y + 4.8,
        })

        # Multi-tiered corbeled stone console pedestal under garita
        b_dressed.add_cylinder(gx, gz, RAMPART_Y - 1.55, RAMPART_Y - 1.05, 0.55, 1.05, segs=12)
        b_dressed.add_cylinder(gx, gz, RAMPART_Y - 1.05, RAMPART_Y - 0.45, 1.05, 1.48, segs=12)
        b_dressed.add_cylinder(gx, gz, RAMPART_Y - 0.45, RAMPART_Y + 0.04, 1.48, 1.82, segs=16)

        # Garita whitewashed colonial circular wall with open inward doorway (arc gap of ±0.46 rad!)
        door_half_ang = 0.46
        wall_a0 = inward_ang + door_half_ang
        wall_a1 = inward_ang + math.tau - door_half_ang
        # Lower solid wall up to window sill (y = RAMPART_Y .. RAMPART_Y + 1.15)
        b_plaster.add_annulus(gx, gz, RAMPART_Y, RAMPART_Y + 1.15, 1.32, 1.68, segs=20,
                              a_start=wall_a0, a_end=wall_a1, close_ends=True)
        # Middle wall band with 3 narrow vertical musket windows (troneras) facing outward
        out_ang = inward_ang + math.pi
        win_centers = [out_ang - 0.95, out_ang, out_ang + 0.95]
        win_half = 0.13
        # Build piers between door and 3 windows (y = RAMPART_Y + 1.15 .. RAMPART_Y + 2.35)
        segs_ang = [
            (wall_a0, win_centers[0] - win_half),
            (win_centers[0] + win_half, win_centers[1] - win_half),
            (win_centers[1] + win_half, win_centers[2] - win_half),
            (win_centers[2] + win_half, wall_a1),
        ]
        for (aa, ab) in segs_ang:
            if ab > aa + 0.03:
                b_plaster.add_annulus(gx, gz, RAMPART_Y + 1.15, RAMPART_Y + 2.35, 1.32, 1.68, segs=6,
                                      a_start=aa, a_end=ab, close_ends=True)
        # Upper full ring lintel over door & windows (y = RAMPART_Y + 2.35 .. RAMPART_Y + 2.95)
        b_plaster.add_annulus(gx, gz, RAMPART_Y + 2.35, RAMPART_Y + 2.95, 1.32, 1.68, segs=20)
        # Dressed stone cornice ring + whitewashed colonial dome + stone ball finial
        b_dressed.add_cylinder(gx, gz, RAMPART_Y + 2.95, RAMPART_Y + 3.18, 1.78, 1.84, segs=18)
        b_plaster.add_dome(gx, gz, RAMPART_Y + 3.16, 1.66, 1.35, segs=18, rings=7)
        b_dressed.add_cylinder(gx, gz, RAMPART_Y + 4.42, RAMPART_Y + 4.78, 0.24, 0.10, segs=10)
        b_dressed.add_sphere(gx, RAMPART_Y + 4.86, gz, 0.22, segs=10, rings=6)

        # ---- Historical Cast-Iron Cannons on each Bastion (2 per bastion = 8) ----
        # Aimed outward along the two bastion faces!
        c_pos1 = (sx * (BASTION_TIP - 11.0), sz * (BASTION_TIP - 6.0))
        c_ang1 = math.atan2(sz * 0.35, sx * 0.94)
        add_historical_cannon(b_iron, b_wood, c_pos1[0], RAMPART_Y, c_pos1[1], c_ang1)

        c_pos2 = (sx * (BASTION_TIP - 6.0), sz * (BASTION_TIP - 11.0))
        c_ang2 = math.atan2(sz * 0.94, sx * 0.35)
        add_historical_cannon(b_iron, b_wood, c_pos2[0], RAMPART_Y, c_pos2[1], c_ang2)

    # 4 extra historical cannons on cardinal curtain walls (N, E, S, W)
    add_historical_cannon(b_iron, b_wood, -12.0, RAMPART_Y, -CURT_OUT + 2.1, -math.pi * 0.5)
    add_historical_cannon(b_iron, b_wood, +12.0, RAMPART_Y, -CURT_OUT + 2.1, -math.pi * 0.5)
    add_historical_cannon(b_iron, b_wood, +CURT_OUT - 2.1, RAMPART_Y, -9.5, 0.0)
    add_historical_cannon(b_iron, b_wood, -CURT_OUT + 2.1, RAMPART_Y, -9.5, math.pi)

    # 5. Classical Pediment Portal (Frontón Clásico) on North Main Gate (z = -CURT_OUT = -32.0)
    gz_f = -CURT_OUT - 0.15
    # Twin classical pilasters flanking the arch (x = ±3.25)
    for sx in (-1, 1):
        px = sx * (GATE_HALF_W + 0.52)
        b_dressed.add_box(px - 0.55, GROUND_Y, gz_f - 0.85, px + 0.55, PLAZA_Y + 0.45, gz_f + 0.35)  # Plinth
        b_dressed.add_box(px - 0.44, PLAZA_Y + 0.45, gz_f - 0.72, px + 0.44, RAMPART_Y + 0.25, gz_f + 0.25)  # Shaft
        b_dressed.add_box(px - 0.58, RAMPART_Y + 0.25, gz_f - 0.88, px + 0.58, RAMPART_Y + 0.62, gz_f + 0.35)  # Capital
        # Gate exterior & interior colonial lanterns
        add_colonial_lantern(b_iron, b_lantern, px, PLAZA_Y + 3.25, gz_f - 0.92)
        add_colonial_lantern(b_iron, b_lantern, px, PLAZA_Y + 3.25, -CURT_IN + 0.45)

    # Entablature & Frieze beam over gate
    b_dressed.add_box(-4.25, RAMPART_Y + 0.58, gz_f - 0.95, 4.25, RAMPART_Y + 1.25, gz_f + 0.45)
    # Triangular Classical Pediment (Frontón) rising from y = 6.65 to y = 8.45
    ped_f = [(-4.45, RAMPART_Y + 1.25, gz_f - 1.05), (4.45, RAMPART_Y + 1.25, gz_f - 1.05),
             (0.0, RAMPART_Y + 3.05, gz_f - 1.05)]
    ped_b = [(-4.45, RAMPART_Y + 1.25, gz_f + 0.45), (4.45, RAMPART_Y + 1.25, gz_f + 0.45),
             (0.0, RAMPART_Y + 3.05, gz_f + 0.45)]
    b_dressed.add_quad_prism(ped_f, ped_b)
    # Recessed circular stone emblem medallion flat on North pediment face
    med_pts_f, med_pts_b = [], []
    for k in range(16):
        a = (k / 16.0) * math.tau
        mx = math.cos(a) * 0.48
        my = RAMPART_Y + 1.98 + math.sin(a) * 0.48
        med_pts_f.append((mx, my, gz_f - 1.16))
        med_pts_b.append((mx, my, gz_f - 1.02))
    b_dressed.add_quad_prism(med_pts_b, med_pts_f)

    # Heavy Open Wooden Fortress Gate Doors (swung 110° open inward flush against portal reveals!)
    for sx in (-1, 1):
        door_w = 2.45
        door_h = 3.55
        dcx = sx * (GATE_HALF_W - 0.14)
        dcz = -CURT_IN - 0.20 + door_w * 0.5
        b_wood.add_box(dcx - 0.09, PLAZA_Y, dcz - door_w * 0.5, dcx + 0.09, PLAZA_Y + door_h, dcz + door_w * 0.5)
        for sy_off in (0.75, 1.85, 2.95):
            b_iron.add_box(dcx - 0.12, PLAZA_Y + sy_off - 0.07, dcz - door_w * 0.46,
                           dcx + 0.12, PLAZA_Y + sy_off + 0.07, dcz + door_w * 0.46)

    # 6. North Approach Ramp (100% Straight Symmetrical Stone Ramp with Twin Side Parapet Walls!)
    # Straight cobblestone ramp deck: x in [-3.4, +3.4], z = -46.0 (y=0.0) -> z = -32.2 (y=1.20)
    b_cobble.add_sloped_ramp_slab(-RAMP_HALF_W, RAMP_HALF_W, RAMP_Z0, RAMP_Z1, GROUND_Y, PLAZA_Y, thickness=0.35, axis='z')
    # Solid granite foundation wedge under straight ramp anchored deep down to FOUND_Y
    b_granite.add_quad_prism(
        [(-RAMP_HALF_W - 0.62, FOUND_Y, RAMP_Z0), (RAMP_HALF_W + 0.62, FOUND_Y, RAMP_Z0),
         (RAMP_HALF_W + 0.62, FOUND_Y, RAMP_Z1), (-RAMP_HALF_W - 0.62, FOUND_Y, RAMP_Z1)],
        [(-RAMP_HALF_W - 0.62, GROUND_Y - 0.12, RAMP_Z0), (RAMP_HALF_W + 0.62, GROUND_Y - 0.12, RAMP_Z0),
         (RAMP_HALF_W + 0.62, PLAZA_Y - 0.12, RAMP_Z1), (-RAMP_HALF_W - 0.62, PLAZA_Y - 0.12, RAMP_Z1)]
    )
    # Symmetrical straight East & West dressed-stone ramp parapet walls + entry bollards with lanterns
    for sx in (-1, 1):
        wx0, wx1 = sorted([sx * RAMP_HALF_W, sx * (RAMP_HALF_W + 0.60)])
        b_granite.add_sloped_ramp_slab(wx0, wx1, RAMP_Z0, RAMP_Z1,
                                       GROUND_Y + 0.62, PLAZA_Y + 0.68, thickness=1.45, axis='z')
        b_dressed.add_sloped_ramp_slab(wx0 - 0.04, wx1 + 0.04, RAMP_Z0, RAMP_Z1,
                                       GROUND_Y + 0.78, PLAZA_Y + 0.84, thickness=0.18, axis='z')
        add_collider(wx0, RAMP_Z0, wx1, RAMP_Z1, GROUND_Y - 0.2, PLAZA_Y + 1.1)
        # Dressed-stone entry pier at foot of straight ramp (z = -46.0)
        px = sx * (RAMP_HALF_W + 0.30)
        b_dressed.add_box(px - 0.48, FOUND_Y, RAMP_Z0 - 0.48, px + 0.48, GROUND_Y + 1.35, RAMP_Z0 + 0.48)
        b_dressed.add_box(px - 0.56, GROUND_Y + 1.35, RAMP_Z0 - 0.56, px + 0.56, GROUND_Y + 1.52, RAMP_Z0 + 0.56)
        add_colonial_lantern(b_iron, b_lantern, px, GROUND_Y + 1.85, RAMP_Z0)

    # 7. Two Forecourt Stone Staircases (NW & NE corners) rising directly from Plaza (1.20) -> Bastion Rampart (5.40)
    for sx in (-1, 1):
        if sx == 1:
            sx_bot, sx_top = 18.0, CURT_IN
        else:
            sx_bot, sx_top = -18.0, -CURT_IN
        build_straight_stair(
            b_dressed, b_granite,
            axis='x', u_bot=sx_bot, u_top=sx_top,
            v0=-CURT_IN, v1=-CURT_IN + 2.3,
            y_bot=PLAZA_Y, y_top=RAMPART_Y, steps=18,
            railing_side='max', label=f"forecourt_stair_{'E' if sx > 0 else 'W'}"
        )


def build_straight_stair(b_tread, b_body, axis, u_bot, u_top, v0, v1, y_bot, y_top,
                         steps=16, railing_side='none', label='stair'):
    """Builds a solid stone staircase with individual beveled treads & registers walkable ramp metadata."""
    du = (u_top - u_bot) / steps
    dy = (y_top - y_bot) / steps
    for i in range(steps):
        ua = u_bot + i * du
        ub = u_bot + (i + 1) * du
        ya = y_bot + (i + 1) * dy
        if axis == 'x':
            b_body.add_box(ua, y_bot, v0, ub, ya - 0.08, v1)
            b_tread.add_box(ua, ya - 0.08, v0 - 0.04, ub, ya, v1 + 0.04)
        else:
            b_body.add_box(v0, y_bot, ua, v1, ya - 0.08, ub)
            b_tread.add_box(v0 - 0.04, ya - 0.08, ua, v1 + 0.04, ya, ub)

    # Optional sloped stone balustrade wall on one side
    if railing_side in ('min', 'max'):
        rw = 0.28
        rv0 = v0 if railing_side == 'min' else v1 - rw
        rv1 = v0 + rw if railing_side == 'min' else v1
        if axis == 'x':
            x0, x1 = (u_bot, u_top) if u_bot < u_top else (u_top, u_bot)
            yb, yt = (y_bot, y_top) if u_bot < u_top else (y_top, y_bot)
            b_tread.add_sloped_ramp_slab(x0, x1, rv0, rv1, yb + 0.85, yt + 0.85, thickness=0.95, axis='x')
        else:
            z0, z1 = (u_bot, u_top) if u_bot < u_top else (u_top, u_bot)
            yb, yt = (y_bot, y_top) if u_bot < u_top else (y_top, y_bot)
            b_tread.add_sloped_ramp_slab(rv0, rv1, z0, z1, yb + 0.85, yt + 0.85, thickness=0.95, axis='z')

    if axis == 'x':
        META["stairs"].append({
            "label": label, "axis": "x",
            "x0": round(min(u_bot, u_top), 3), "x1": round(max(u_bot, u_top), 3),
            "z0": round(min(v0, v1), 3), "z1": round(max(v0, v1), 3),
            "uBot": round(u_bot, 3), "uTop": round(u_top, 3),
            "yBot": round(y_bot, 3), "yTop": round(y_top, 3),
        })
    else:
        META["stairs"].append({
            "label": label, "axis": "z",
            "x0": round(min(v0, v1), 3), "x1": round(max(v0, v1), 3),
            "z0": round(min(u_bot, u_top), 3), "z1": round(max(u_bot, u_top), 3),
            "uBot": round(u_bot, 3), "uTop": round(u_top, 3),
            "yBot": round(y_bot, 3), "yTop": round(y_top, 3),
        })


def add_historical_cannon(b_iron, b_wood, cx, y, cz, yaw):
    """Colonial cast-iron cannon barrel + wooden naval carriage + 4 iron wheels."""
    # Carriage cheeks
    b_wood.add_rotated_box(cx, y + 0.42, cz, 1.55, 0.56, 0.92, yaw)
    # 4 small wooden/iron carriage wheels
    cs, sn = math.cos(yaw), math.sin(yaw)
    for lx in (-0.52, 0.52):
        for lz in (-0.50, 0.50):
            wx = cx + lx * cs - lz * sn
            wz = cz + lx * sn + lz * cs
            b_iron.add_rotated_box(wx, y + 0.22, wz, 0.36, 0.36, 0.14, yaw)
    # Cast-iron tapered barrel (3 stacked segments along local +X)
    for ox, sl, r in [(-0.55, 0.85, 0.24), (0.35, 1.05, 0.20), (1.25, 0.85, 0.16)]:
        bx = cx + ox * cs
        bz = cz + ox * sn
        b_iron.add_rotated_box(bx, y + 0.82, bz, sl, r * 1.9, r * 1.9, yaw)
    # Cascabel knob at breech & muzzle ring
    b_iron.add_sphere(cx - 1.08 * cs, y + 0.82, cz - 1.08 * sn, 0.14, segs=8, rings=5)
    # Small stack of 3 cannonballs beside carriage
    px = cx - 0.75 * sn
    pz = cz + 0.75 * cs
    for bx_o, bz_o, by_o in [(0, 0, 0.12), (0.24, 0, 0.12), (0.12, 0.21, 0.12), (0.12, 0.07, 0.31)]:
        b_iron.add_sphere(px + bx_o, y + by_o, pz + bz_o, 0.12, segs=8, rings=5)


def add_colonial_lantern(b_iron, b_lantern, x, y, z):
    """Wrought-iron colonial wall bracket lantern with warm emissive glass core."""
    b_iron.add_box(x - 0.18, y + 0.22, z - 0.18, x + 0.18, y + 0.32, z + 0.18)  # Top cap
    b_iron.add_box(x - 0.14, y - 0.22, z - 0.14, x + 0.14, y - 0.15, z + 0.14)  # Bottom pan
    b_iron.add_box(x - 0.05, y + 0.32, z - 0.05, x + 0.05, y + 0.44, z + 0.05)  # Finial
    b_lantern.add_box(x - 0.12, y - 0.15, z - 0.12, x + 0.12, y + 0.22, z + 0.12)
    META["lanternPositions"].append([round(x, 2), round(y, 2), round(z, 2)])


# ==============================================================================
#  Inner Colonial Vaulted Pavilion (media_1798397497504_f532aaba.jpg)
# ==============================================================================
def build_inner_pavilion(b_plaster, b_vault, b_dressed, b_cobble, b_wood, b_iron, b_lantern, b_water):
    cx, cz = PAV_CX, PAV_CZ
    H = PAV_HALF       # 20.0
    P = PATIO_HALF     # 12.2
    WT = WALL_T        # 0.90

    xL, xR = cx - H, cx + H           # -20.0 .. +20.0
    zN, zS = cz - H, cz + H           # -17.0 .. +23.0
    pxL, pxR = cx - P, cx + P         # -12.2 .. +12.2
    pzN, pzS = cz - P, cz + P         #  -9.2 .. +15.2

    # 1. Raised Pavilion Base Floor & Irregular Cobblestone Courtyard (y = PLAZA_Y .. PATIO_Y)
    b_dressed.add_box(xL, PLAZA_Y - 0.05, zN, xR, PATIO_Y, zS)
    b_cobble.add_box(pxL + 0.05, PATIO_Y - 0.04, pzN + 0.05, pxR - 0.05, PATIO_Y + 0.01, pzS - 0.05)

    # 3-step entrance stoop leading from North Forecourt (1.20) into Zaguán (1.40)
    b_dressed.add_box(-2.4, PLAZA_Y, zN - 1.35, 2.4, PLAZA_Y + 0.07, zN - 0.90)
    b_dressed.add_box(-2.4, PLAZA_Y, zN - 0.90, 2.4, PLAZA_Y + 0.14, zN - 0.45)
    b_dressed.add_box(-2.4, PLAZA_Y, zN - 0.45, 2.4, PATIO_Y, zN + 0.10)

    # 2. Outer Perimeter Walls of Pavilion (end at RAMPART_Y - 0.16 so ZERO coplanar overlap with Azotea roof slab!)
    wall_top = RAMPART_Y - 0.16
    # North outer wall (z = zN + WT/2): central grand arched Zaguán entrance x in [-1.7, +1.7]
    b_plaster.add_arch_opening_wall(
        'x', zN + WT * 0.5, xL, xR, PLAZA_Y, wall_top, WT,
        -1.75, 1.75, PATIO_Y, PATIO_Y + 2.15, PATIO_Y + 3.25, segs=12
    )
    # Dressed stone portal surround on Zaguán North face
    for sx in (-1, 1):
        b_dressed.add_box(sx * 1.75 - 0.25, PLAZA_Y, zN - 0.14, sx * 1.75 + 0.25, PATIO_Y + 3.45, zN + 0.18)
    b_dressed.add_box(-2.15, PATIO_Y + 3.35, zN - 0.18, 2.15, PATIO_Y + 3.68, zN + 0.22)
    add_colonial_lantern(b_iron, b_lantern, -2.35, PATIO_Y + 2.85, zN - 0.28)
    add_colonial_lantern(b_iron, b_lantern, +2.35, PATIO_Y + 2.85, zN - 0.28)
    # Colliders for North outer wall (leaving zaguán doorway open!)
    add_collider(xL, zN, -1.75, zN + WT, PATIO_Y, RAMPART_Y)
    add_collider(1.75, zN, xR, zN + WT, PATIO_Y, RAMPART_Y)

    # South, West, East outer walls (solid plaster with recessed colonial window frames & iron grilles!)
    b_plaster.add_box(xL, PLAZA_Y, zS - WT, xR, wall_top, zS)
    add_collider(xL, zS - WT, xR, zS, PATIO_Y, RAMPART_Y)

    b_plaster.add_box(xL, PLAZA_Y, zN + WT, xL + WT, wall_top, zS - WT)
    add_collider(xL, zN, xL + WT, zS, PATIO_Y, RAMPART_Y)

    b_plaster.add_box(xR - WT, PLAZA_Y, zN + WT, xR, wall_top, zS - WT)
    add_collider(xR - WT, zN, xR, zS, PATIO_Y, RAMPART_Y)

    # Decorative colonial windows along all 4 exterior facades of the pavilion (matching 1798397000214.jpg!)
    win_y0, win_y1 = PATIO_Y + 1.35, PATIO_Y + 2.95
    for wx in (-15.5, -8.0, 8.0, 15.5):
        for wz, dir_z in [(zN - 0.05, -1), (zS + 0.05, 1)]:
            b_dressed.add_box(wx - 0.72, win_y0 - 0.14, wz - 0.08, wx + 0.72, win_y1 + 0.14, wz + 0.08)
            b_wood.add_box(wx - 0.56, win_y0, wz - 0.06, wx + 0.56, win_y1, wz + 0.06)
            for bx in (-0.28, 0.0, 0.28):
                b_iron.add_box(wx + bx - 0.03, win_y0, wz + dir_z * 0.07, wx + bx + 0.03, win_y1, wz + dir_z * 0.12)
    for wz in (-13.0, -5.0, 3.0, 11.0, 19.0):
        for wx, dir_x in [(xL - 0.05, -1), (xR + 0.05, 1)]:
            b_dressed.add_box(wx - 0.08, win_y0 - 0.14, wz - 0.72, wx + 0.08, win_y1 + 0.14, wz + 0.72)
            b_wood.add_box(wx - 0.06, win_y0, wz - 0.56, wx + 0.06, win_y1, wz + 0.56)
            for bz in (-0.28, 0.0, 0.28):
                b_iron.add_box(wx + dir_x * 0.07, win_y0, wz + bz - 0.03, wx + dir_x * 0.12, win_y1, wz + bz + 0.03)

    # 3. Inner Courtyard Facades (with arched doorways into ALL vaulted rooms + Zaguán!)
    # Helper to build a wall line with multiple arched doorways AND matching exact colliders
    def build_courtyard_wall(axis, fixed_c, span0, span1, doors):
        doors = sorted(doors, key=lambda d: d[0])
        cur = span0
        for (d0, d1, spring_h, crown_h) in doors:
            seg_end = d1 + 0.6 if d1 + 0.6 < span1 else span1
            # Solid wall up to d0 + arch over [d0, d1]
            b_plaster.add_arch_opening_wall(
                axis, fixed_c, cur, d1, PATIO_Y, wall_top, WT,
                d0, d1, PATIO_Y, PATIO_Y + spring_h, PATIO_Y + crown_h, segs=10
            )
            # Dressed stone arch jambs
            if axis == 'x':
                if d0 > cur + 0.05:
                    add_collider(cur, fixed_c - WT * 0.5, d0, fixed_c + WT * 0.5, PATIO_Y, RAMPART_Y)
            else:
                if d0 > cur + 0.05:
                    add_collider(fixed_c - WT * 0.5, cur, fixed_c + WT * 0.5, d0, PATIO_Y, RAMPART_Y)
            cur = d1
        if cur < span1 - 0.05:
            if axis == 'x':
                b_plaster.add_box(cur, PATIO_Y, fixed_c - WT * 0.5, span1, wall_top, fixed_c + WT * 0.5)
                add_collider(cur, fixed_c - WT * 0.5, span1, fixed_c + WT * 0.5, PATIO_Y, RAMPART_Y)
            else:
                b_plaster.add_box(fixed_c - WT * 0.5, PATIO_Y, cur, fixed_c + WT * 0.5, wall_top, span1)
                add_collider(fixed_c - WT * 0.5, cur, fixed_c + WT * 0.5, span1, PATIO_Y, RAMPART_Y)

    # North Courtyard Wall (z = pzN - WT/2): West Guardroom door, central Zaguán arch, East Guardroom door
    build_courtyard_wall('x', pzN - WT * 0.5, pxL - WT, pxR + WT, [
        (-8.2, -6.0, 2.0, 2.95),
        (-1.75, 1.75, 2.15, 3.25),
        (5.5, 7.7, 2.0, 2.95),
    ])
    # South Courtyard Wall (z = pzS + WT/2): 3 vaulted hall doors (avoiding SW/SE stair landings!)
    build_courtyard_wall('x', pzS + WT * 0.5, pxL - WT, pxR + WT, [
        (-5.2, -3.0, 2.0, 2.95),
        (-1.1, 1.1, 2.0, 2.95),
        (3.0, 5.2, 2.0, 2.95),
    ])
    # West Courtyard Wall (x = pxL - WT/2): 3 vaulted hall doors (avoiding SW stair flight at z > 7.4!)
    build_courtyard_wall('z', pxL - WT * 0.5, pzN, pzS, [
        (-6.2, -4.0, 2.0, 2.95),
        (1.9, 4.1, 2.0, 2.95),
    ])
    # East Courtyard Wall (x = pxR + WT/2): 2 vaulted hall doors (Middle East hall = Coliseo!)
    build_courtyard_wall('z', pxR + WT * 0.5, pzN, pzS, [
        (1.9, 4.1, 2.1, 3.10),   # Middle East vaulted hall (Coliseo de la Fortaleza!)
        (-1.2, 0.8, 2.0, 2.95),  # North-East vaulted hall (below NE stair)
    ])

    # Courtyard warm colonial lanterns on all 4 patio walls
    for lx, lz in [(-3.2, pzN + 0.2), (3.2, pzN + 0.2), (-3.2, pzS - 0.2), (3.2, pzS - 0.2),
                   (pxL + 0.2, 3.0), (pxR - 0.2, 3.0)]:
        add_colonial_lantern(b_iron, b_lantern, lx, PATIO_Y + 3.05, lz)

    # 4. Interior Partition Walls (creating interconnected vaulted chambers!) & Barrel Vault Ceilings!
    PT = 0.65  # Interior partition wall thickness
    def add_partition_with_arch(axis, fixed_c, span0, span1, open0, open1):
        b_vault.add_arch_opening_wall(
            axis, fixed_c, span0, span1, PATIO_Y, wall_top, PT,
            open0, open1, PATIO_Y, PATIO_Y + 1.95, PATIO_Y + 2.85, segs=8
        )
        if axis == 'x':
            add_collider(span0, fixed_c - PT * 0.5, open0, fixed_c + PT * 0.5, PATIO_Y, RAMPART_Y)
            add_collider(open1, fixed_c - PT * 0.5, span1, fixed_c + PT * 0.5, PATIO_Y, RAMPART_Y)
        else:
            add_collider(fixed_c - PT * 0.5, span0, fixed_c + PT * 0.5, open0, PATIO_Y, RAMPART_Y)
            add_collider(fixed_c - PT * 0.5, open1, fixed_c + PT * 0.5, span1, PATIO_Y, RAMPART_Y)

    # North Wing partitions (x = -12.2, -3.0, +3.0, +12.2) spanning z in [zN+WT, pzN-WT]
    for px in (-12.2, -3.0, 3.0, 12.2):
        add_partition_with_arch('z', px, zN + WT, pzN - WT, zN + 3.0, zN + 5.0)
    # South Wing partitions (x = -12.2, -2.5, +2.5, +12.2) spanning z in [pzS+WT, zS-WT]
    for px in (-12.2, -2.5, 2.5, 12.2):
        add_partition_with_arch('z', px, pzS + WT, zS - WT, pzS + 3.0, pzS + 5.0)
    # West Wing partitions (z = -9.2, -1.0, +7.0, +15.2) spanning x in [xL+WT, pxL-WT]
    for pz in (-9.2, -1.0, 7.0, 15.2):
        add_partition_with_arch('x', pz, xL + WT, pxL - WT, xL + 3.0, xL + 5.0)
    # East Wing partitions (z = -9.2, -1.0, +7.0, +15.2) spanning x in [pxR+WT, xR-WT]
    for pz in (-9.2, -1.0, 7.0, 15.2):
        add_partition_with_arch('x', pz, pxR + WT, xR - WT, pxR + 2.8, pxR + 4.8)

    # Barrel Vault Ceilings over ALL 4 wings (end cleanly at RAMPART_Y - 0.18 so ZERO coplanar overlap with Azotea deck!)
    vault_top = RAMPART_Y - 0.18
    # North Wing vault (along X)
    b_vault.add_barrel_vault(xL + WT, xR - WT, zN + WT, pzN - WT, PATIO_Y + 2.15, PATIO_Y + 3.55, vault_top, along='x', segs=10)
    # South Wing vault (along X)
    b_vault.add_barrel_vault(xL + WT, xR - WT, pzS + WT, zS - WT, PATIO_Y + 2.15, PATIO_Y + 3.55, vault_top, along='x', segs=10)
    # West Wing vault (along Z)
    b_vault.add_barrel_vault(xL + WT, pxL - WT, pzN - WT, pzS + WT, PATIO_Y + 2.15, PATIO_Y + 3.55, vault_top, along='z', segs=10)
    # East Wing vault (along Z)
    b_vault.add_barrel_vault(pxR + WT, xR - WT, pzN - WT, pzS + WT, PATIO_Y + 2.15, PATIO_Y + 3.55, vault_top, along='z', segs=10)

    # 5. Pavilion Roof Terrace (Azotea at y = RAMPART_Y = 5.40) + Low Parapet Walls (with gaps for 3 stairs & 3 bridges!)
    # Dressed-stone azotea deck ring (starts at RAMPART_Y - 0.15, cleanly above vault_top!)
    b_dressed.add_box(xL, RAMPART_Y - 0.15, zN, xR, RAMPART_Y, pzN)
    b_dressed.add_box(xL, RAMPART_Y - 0.15, pzS, xR, RAMPART_Y, zS)
    b_dressed.add_box(xL, RAMPART_Y - 0.15, pzN, pxL, RAMPART_Y, pzS)
    b_dressed.add_box(pxR, RAMPART_Y - 0.15, pzN, xR, RAMPART_Y, pzS)

    # Outer Azotea Parapet (y = RAMPART_Y .. AZOTEA_PAR_Y = 6.35), leaving 3.6m bridge mouths on W, E, S!
    PT_OUT = 0.55
    # North outer azotea parapet (continuous)
    b_plaster.add_box(xL, RAMPART_Y, zN, xR, AZOTEA_PAR_Y, zN + PT_OUT)
    b_dressed.add_box(xL - 0.08, AZOTEA_PAR_Y, zN - 0.08, xR + 0.08, AZOTEA_PAR_Y + 0.14, zN + PT_OUT + 0.08)
    add_collider(xL, zN, xR, zN + PT_OUT, RAMPART_Y, AZOTEA_PAR_Y + 0.4)
    # South outer azotea parapet (gap x in [-1.8, +1.8] for South Bridge!)
    for (xa, xb) in [(xL, -1.8), (1.8, xR)]:
        b_plaster.add_box(xa, RAMPART_Y, zS - PT_OUT, xb, AZOTEA_PAR_Y, zS)
        b_dressed.add_box(xa, AZOTEA_PAR_Y, zS - PT_OUT - 0.08, xb, AZOTEA_PAR_Y + 0.14, zS + 0.08)
        add_collider(xa, zS - PT_OUT, xb, zS, RAMPART_Y, AZOTEA_PAR_Y + 0.4)
    # West & East outer azotea parapets (gap z in [1.2, 4.8] for West & East Bridges!)
    for wx0, wx1 in [(xL, xL + PT_OUT), (xR - PT_OUT, xR)]:
        for (za, zb) in [(zN + PT_OUT, 1.2), (4.8, zS - PT_OUT)]:
            b_plaster.add_box(wx0, RAMPART_Y, za, wx1, AZOTEA_PAR_Y, zb)
            b_dressed.add_box(wx0 - 0.06, AZOTEA_PAR_Y, za, wx1 + 0.06, AZOTEA_PAR_Y + 0.14, zb)
            add_collider(wx0, za, wx1, zb, RAMPART_Y, AZOTEA_PAR_Y + 0.4)

    # Inner Courtyard Azotea Parapet (overlooking patio, leaving gaps for the 3 courtyard stair landings!)
    PT_IN = 0.42
    # North inner parapet: gap at NE stair landing x in [9.8, 12.2]
    b_plaster.add_box(pxL - PT_IN, RAMPART_Y, pzN - PT_IN, 9.8, AZOTEA_PAR_Y, pzN)
    add_collider(pxL - PT_IN, pzN - PT_IN, 9.8, pzN, RAMPART_Y, AZOTEA_PAR_Y + 0.4)
    # South inner parapet: gaps at SW stair landing x in [-7.6, -5.0] and SE landing x in [5.0, 7.6]
    for (xa, xb) in [(pxL - PT_IN, -7.6), (-5.0, 5.0), (7.6, pxR + PT_IN)]:
        b_plaster.add_box(xa, RAMPART_Y, pzS, xb, AZOTEA_PAR_Y, pzS + PT_IN)
        add_collider(xa, pzS, xb, pzS + PT_IN, RAMPART_Y, AZOTEA_PAR_Y + 0.4)
    # West inner parapet (continuous — SW stair lands on South edge!)
    b_plaster.add_box(pxL - PT_IN, RAMPART_Y, pzN, pxL, AZOTEA_PAR_Y, pzS)
    add_collider(pxL - PT_IN, pzN, pxL, pzS, RAMPART_Y, AZOTEA_PAR_Y + 0.4)
    # East inner parapet (gap at NE stair top z in [-9.2, -7.2])
    b_plaster.add_box(pxR, RAMPART_Y, -7.2, pxR + PT_IN, AZOTEA_PAR_Y, pzS)
    add_collider(pxR, -7.2, pxR + PT_IN, pzS, RAMPART_Y, AZOTEA_PAR_Y + 0.4)

    # 6. 3 Arched Stone Bridges connecting Pavilion Azotea (5.40) <-> Outer Star Fort Rampart (5.40)
    def add_azotea_bridge(axis, u0, u1, v0, v1, label):
        if axis == 'x':
            b_dressed.add_box(u0, RAMPART_Y - 0.35, v0, u1, RAMPART_Y, v1)
            # Side balustrades
            b_plaster.add_box(u0, RAMPART_Y, v0, u1, RAMPART_Y + 0.92, v0 + 0.28)
            b_plaster.add_box(u0, RAMPART_Y, v1 - 0.28, u1, RAMPART_Y + 0.92, v1)
            add_collider(u0, v0, u1, v0 + 0.28, RAMPART_Y, RAMPART_Y + 1.1)
            add_collider(u0, v1 - 0.28, u1, v1, RAMPART_Y, RAMPART_Y + 1.1)
            # Decorative stone arch ribs underneath
            b_dressed.add_arch_opening_wall('x', v0 + 0.35, u0, u1, PLAZA_Y, RAMPART_Y - 0.35, 0.45,
                                            u0 + 0.8, u1 - 0.8, PLAZA_Y, PLAZA_Y + 1.8, RAMPART_Y - 0.55, segs=10)
            b_dressed.add_arch_opening_wall('x', v1 - 0.35, u0, u1, PLAZA_Y, RAMPART_Y - 0.35, 0.45,
                                            u0 + 0.8, u1 - 0.8, PLAZA_Y, PLAZA_Y + 1.8, RAMPART_Y - 0.55, segs=10)
            META["bridges"].append({"label": label, "x0": u0, "x1": u1, "z0": v0, "z1": v1, "y": RAMPART_Y})
        else:
            b_dressed.add_box(v0, RAMPART_Y - 0.35, u0, v1, RAMPART_Y, u1)
            b_plaster.add_box(v0, RAMPART_Y, u0, v0 + 0.28, RAMPART_Y + 0.92, u1)
            b_plaster.add_box(v1 - 0.28, RAMPART_Y, u0, v1, RAMPART_Y + 0.92, u1)
            add_collider(v0, u0, v0 + 0.28, u1, RAMPART_Y, RAMPART_Y + 1.1)
            add_collider(v1 - 0.28, u0, v1, u1, RAMPART_Y, RAMPART_Y + 1.1)
            b_dressed.add_arch_opening_wall('z', v0 + 0.35, u0, u1, PLAZA_Y, RAMPART_Y - 0.35, 0.45,
                                            u0 + 0.6, u1 - 0.6, PLAZA_Y, PLAZA_Y + 1.8, RAMPART_Y - 0.55, segs=10)
            b_dressed.add_arch_opening_wall('z', v1 - 0.35, u0, u1, PLAZA_Y, RAMPART_Y - 0.35, 0.45,
                                            u0 + 0.6, u1 - 0.6, PLAZA_Y, PLAZA_Y + 1.8, RAMPART_Y - 0.55, segs=10)
            META["bridges"].append({"label": label, "x0": v0, "x1": v1, "z0": u0, "z1": u1, "y": RAMPART_Y})

    add_azotea_bridge('x', -CURT_IN - 0.2, xL + 0.1, 1.2, 4.8, "bridge_west")
    add_azotea_bridge('x', xR - 0.1, CURT_IN + 0.2, 1.2, 4.8, "bridge_east")
    add_azotea_bridge('z', zS - 0.1, CURT_IN + 0.2, -1.8, 1.8, "bridge_south")

    # 7. 3 Courtyard Stone Staircases rising from Cobblestone Patio (1.40) -> Pavilion Azotea (5.40)
    # SW L-Stair: Flight 1 along West wall z = 7.4 -> 13.0 (y=1.40 -> 3.60), Landing x=[-12.2,-10.0], z=[13.0,15.2],
    #             Flight 2 along South wall x = -10.0 -> -6.0 (y=3.60 -> 5.40) + top landing x=[-6.2,-5.0]
    build_straight_stair(b_dressed, b_plaster, 'z', 7.4, 13.0, pxL, pxL + 2.2, PATIO_Y, 3.60,
                         steps=10, railing_side='max', label="courtyard_sw_f1")
    b_dressed.add_box(pxL, PATIO_Y, 13.0, pxL + 2.2, 3.60, pzS)
    META["bridges"].append({"label": "landing_sw", "x0": pxL, "x1": pxL + 2.2, "z0": 13.0, "z1": pzS, "y": 3.60})
    build_straight_stair(b_dressed, b_plaster, 'x', pxL + 2.2, -6.0, pzS - 2.2, pzS, 3.60, RAMPART_Y,
                         steps=8, railing_side='min', label="courtyard_sw_f2")
    b_dressed.add_box(-6.0, PATIO_Y, pzS - 2.2, -5.0, RAMPART_Y, pzS + 0.25)
    META["bridges"].append({"label": "landing_sw_top", "x0": -6.2, "x1": -5.0, "z0": pzS - 2.2, "z1": pzS + 0.4, "y": RAMPART_Y})

    # SE L-Stair (mirror of SW)
    build_straight_stair(b_dressed, b_plaster, 'z', 7.4, 13.0, pxR - 2.2, pxR, PATIO_Y, 3.60,
                         steps=10, railing_side='min', label="courtyard_se_f1")
    b_dressed.add_box(pxR - 2.2, PATIO_Y, 13.0, pxR, 3.60, pzS)
    META["bridges"].append({"label": "landing_se", "x0": pxR - 2.2, "x1": pxR, "z0": 13.0, "z1": pzS, "y": 3.60})
    build_straight_stair(b_dressed, b_plaster, 'x', pxR - 2.2, 6.0, pzS - 2.2, pzS, 3.60, RAMPART_Y,
                         steps=8, railing_side='min', label="courtyard_se_f2")
    b_dressed.add_box(5.0, PATIO_Y, pzS - 2.2, 6.0, RAMPART_Y, pzS + 0.25)
    META["bridges"].append({"label": "landing_se_top", "x0": 5.0, "x1": 6.2, "z0": pzS - 2.2, "z1": pzS + 0.4, "y": RAMPART_Y})

    # NE Straight Courtyard Stair (along East wall z = -0.8 -> -9.2, y = 1.40 -> 5.40)
    build_straight_stair(b_dressed, b_plaster, 'z', -0.8, pzN, pxR - 2.2, pxR, PATIO_Y, RAMPART_Y,
                         steps=18, railing_side='min', label="courtyard_ne")

    # 8. Circular Stone Well / Cistern (Aljibe) in NW Cobblestone Courtyard (matching blueprint!)
    wx, wz = -6.8, -3.5
    b_dressed.add_annulus(wx, wz, PATIO_Y, PATIO_Y + 0.96, 1.02, 1.42, segs=20)
    b_dressed.add_annulus(wx, wz, PATIO_Y + 0.96, PATIO_Y + 1.08, 0.98, 1.48, segs=20)
    b_water.add_cylinder(wx, wz, PATIO_Y + 0.10, PATIO_Y + 0.52, 1.04, 1.04, segs=18)
    # Wrought-iron hoist arch over well
    for sx in (-1, 1):
        b_iron.add_box(wx + sx * 1.22 - 0.06, PATIO_Y + 1.0, wz - 0.06, wx + sx * 1.22 + 0.06, PATIO_Y + 2.55, wz + 0.06)
    b_iron.add_box(wx - 1.28, PATIO_Y + 2.52, wz - 0.06, wx + 1.28, PATIO_Y + 2.64, wz + 0.06)
    b_iron.add_cylinder(wx, wz, PATIO_Y + 2.28, PATIO_Y + 2.52, 0.14, 0.14, segs=10)
    add_collider(wx - 1.45, wz - 1.45, wx + 1.45, wz + 1.45, PATIO_Y, PATIO_Y + 2.2)

    # 9. Coliseo de la Fortaleza Ornate Double Door inside Middle East Vaulted Hall (x = +19.0, z = +3.0)
    cd_x = xR - WT - 0.15
    b_dressed.add_box(cd_x - 0.22, PATIO_Y, cz - 1.95, cd_x + 0.22, PATIO_Y + 3.45, cz - 1.60)
    b_dressed.add_box(cd_x - 0.22, PATIO_Y, cz + 1.60, cd_x + 0.22, PATIO_Y + 3.45, cz + 1.95)
    b_dressed.add_box(cd_x - 0.25, PATIO_Y + 3.35, cz - 2.05, cd_x + 0.25, PATIO_Y + 3.72, cz + 2.05)
    b_wood.add_box(cd_x - 0.08, PATIO_Y, cz - 1.60, cd_x + 0.12, PATIO_Y + 3.35, cz + 1.60)
    b_iron.add_box(cd_x - 0.12, PATIO_Y + 1.45, cz - 0.25, cd_x - 0.04, PATIO_Y + 1.75, cz - 0.15)
    b_iron.add_box(cd_x - 0.12, PATIO_Y + 1.45, cz + 0.15, cd_x - 0.04, PATIO_Y + 1.75, cz + 0.25)
    add_colonial_lantern(b_iron, b_lantern, cd_x - 0.40, PATIO_Y + 2.95, cz - 2.10)
    add_colonial_lantern(b_iron, b_lantern, cd_x - 0.40, PATIO_Y + 2.95, cz + 2.10)

    # 10. Historical Museum / Barracks Interior Props (tucked neatly along walls!)
    # Wooden benches along walls of vaulted halls
    for bx, bz, rot in [
        (-18.2, -5.0, math.pi * 0.5), (-18.2, 3.0, math.pi * 0.5), (-18.2, 11.0, math.pi * 0.5),
        (-7.5, -15.3, 0.0), (7.5, -15.3, 0.0), (-7.5, 21.3, 0.0), (7.5, 21.3, 0.0),
    ]:
        b_wood.add_rotated_box(bx, PATIO_Y + 0.46, bz, 2.4, 0.12, 0.58, rot)
        b_wood.add_rotated_box(bx, PATIO_Y + 0.23, bz, 2.0, 0.46, 0.42, rot)
    # Powder crates & oak barrels in corner vaults & south Polvorín
    for kx, kz in [(-17.8, -14.8), (-16.6, -14.8), (17.5, -14.8), (-17.5, 20.5), (17.5, 20.5), (0.0, 21.0)]:
        b_wood.add_box(kx - 0.52, PATIO_Y, kz - 0.52, kx + 0.52, PATIO_Y + 0.92, kz + 0.52)
        b_iron.add_box(kx - 0.54, PATIO_Y + 0.15, kz - 0.54, kx + 0.54, PATIO_Y + 0.22, kz + 0.54)
        b_iron.add_box(kx - 0.54, PATIO_Y + 0.72, kz - 0.54, kx + 0.54, PATIO_Y + 0.79, kz + 0.54)
        # Barrel next to crate
        b_wood.add_cylinder(kx + 1.05, kz, PATIO_Y, PATIO_Y + 1.05, 0.36, 0.36, segs=10)
        b_iron.add_cylinder(kx + 1.05, kz, PATIO_Y + 0.20, PATIO_Y + 0.27, 0.38, 0.38, segs=10)
        b_iron.add_cylinder(kx + 1.05, kz, PATIO_Y + 0.78, PATIO_Y + 0.85, 0.38, 0.38, segs=10)
    # Cannonball pyramids in vaulted armory halls
    for px, pz in [(-14.2, 10.8), (14.2, -5.2), (14.2, 10.8)]:
        for ox in (-0.28, 0.0, 0.28):
            for oz in (-0.28, 0.0, 0.28):
                b_iron.add_sphere(px + ox, PATIO_Y + 0.13, pz + oz, 0.13, segs=8, rings=5)
        for ox in (-0.14, 0.14):
            for oz in (-0.14, 0.14):
                b_iron.add_sphere(px + ox, PATIO_Y + 0.34, pz + oz, 0.13, segs=8, rings=5)
        b_iron.add_sphere(px, PATIO_Y + 0.55, pz, 0.13, segs=8, rings=5)
    # Warm hanging interior lanterns in vaulted halls
    for lx, lz in [(-16.1, -5.0), (-16.1, 3.0), (-16.1, 11.0),
                   (16.1, -5.0), (16.1, 3.0), (16.1, 11.0),
                   (0.0, -13.1), (-7.5, -13.1), (7.5, -13.1),
                   (0.0, 19.1), (-7.5, 19.1), (7.5, 19.1)]:
        add_colonial_lantern(b_iron, b_lantern, lx, PATIO_Y + 3.20, lz)


# ==============================================================================
#  Central Lighthouse Tower with Functional Spiral Staircase
# ==============================================================================
def build_lighthouse(b_plaster, b_dressed, b_iron, b_copper, b_glass, b_lantern, b_beacon, col_root):
    cx, cz = LH_CX, LH_CZ
    y0 = LH_BASE_Y      # 1.40
    y_deck = LH_DECK_Y  # 23.40
    r_in = LH_RIN       # 2.75
    r_new = LH_RNEWEL   # 0.72
    r_ob = LH_ROUT_BOT  # 3.85
    r_ot = LH_ROUT_TOP  # 3.22

    # Entry doorway faces North (-Z, angle = -pi/2 in Three.js atan2(z - cz, x - cx))
    door_ang = -math.pi * 0.5
    door_half = 0.31    # ~1.95 m wide arched door opening

    # 1. Octagonal/Circular Dressed-Stone Base Plinth (y = 1.40 .. 4.40) with North Door Opening
    b_dressed.add_annulus(cx, cz, y0, y0 + 3.05, r_in, 4.22, r_in, 3.92, segs=24,
                          a_start=door_ang + door_half, a_end=door_ang + math.tau - door_half, close_ends=True)
    # Stone arch doorway surround on North face
    b_dressed.add_box(cx - 1.38, y0, cz - 4.28, cx - 1.02, y0 + 3.25, cz - 3.62)
    b_dressed.add_box(cx + 1.02, y0, cz - 4.28, cx + 1.38, y0 + 3.25, cz - 3.62)
    b_dressed.add_box(cx - 1.45, y0 + 3.05, cz - 4.34, cx + 1.45, y0 + 3.42, cz - 3.58)
    add_colonial_lantern(b_iron, b_lantern, cx - 1.55, y0 + 2.75, cz - 4.38)
    add_colonial_lantern(b_iron, b_lantern, cx + 1.55, y0 + 2.75, cz - 4.38)

    # 2. Tapered Hollow Masonry Shaft (y = 4.45 .. 22.50) with Spiral Slit Windows!
    # Build in 8 vertical tiers; alternating tiers have 4 small arched slit windows
    n_tiers = 8
    y_bot_s = y0 + 3.05
    y_top_s = y_deck - 0.90
    for ti in range(n_tiers):
        f0 = ti / n_tiers
        f1 = (ti + 1) / n_tiers
        ya = y_bot_s + (y_top_s - y_bot_s) * f0
        yb = y_bot_s + (y_top_s - y_bot_s) * f1
        ra = r_ob + (r_ot - r_ob) * f0
        rb = r_ob + (r_ot - r_ob) * f1
        if ti % 2 == 1:
            # Pierced tier with 4 slit windows (rotated slightly per tier to follow spiral)
            w_off = ti * 0.45
            w_half = 0.085
            for k in range(4):
                a0 = w_off + k * (math.pi * 0.5) + w_half
                a1 = w_off + (k + 1) * (math.pi * 0.5) - w_half
                b_plaster.add_annulus(cx, cz, ya, yb, r_in, ra, r_in, rb, segs=6,
                                      a_start=a0, a_end=a1, close_ends=True)
        else:
            b_plaster.add_annulus(cx, cz, ya, yb, r_in, ra, r_in, rb, segs=28)
            # Subtle dressed stone decorative belt band at mid-height
            if ti in (2, 4, 6):
                b_dressed.add_annulus(cx, cz, ya - 0.12, ya + 0.16, ra - 0.05, ra + 0.12,
                                      ra - 0.05, ra + 0.12, segs=28)

    # 3. Corbeled Stone Gallery Cornice & Walkable Observation Deck (y = 22.50 .. 23.40)
    b_dressed.add_annulus(cx, cz, y_deck - 0.90, y_deck - 0.35, r_in, r_ot, r_in, LH_GALLERY_R - 0.25, segs=28)
    b_dressed.add_annulus(cx, cz, y_deck - 0.35, y_deck, r_in, LH_GALLERY_R, r_in, LH_GALLERY_R, segs=32)
    # 16 stone corbel brackets under the gallery overhang
    for k in range(16):
        a = (k / 16.0) * math.tau
        bx = cx + math.cos(a) * (r_ot + 0.42)
        bz = cz + math.sin(a) * (r_ot + 0.42)
        b_dressed.add_rotated_box(bx, y_deck - 0.68, bz, 0.95, 0.65, 0.28, -a)

    # 4. Central Stone Newel Column (y = 1.40 .. 23.40)
    b_dressed.add_cylinder(cx, cz, y0, y_deck, r_new, r_new, segs=18)

    # 5. Functional Walkable Spiral Staircase (4 full turns, 128 solid stone wedge treads!)
    # Starts at angle = -pi/2 (North doorway, y = 1.40) and spirals +angle (clockwise from above in Three.js)
    # Wait: in Three.js (+X East, +Z South), increasing atan2(z, x) goes:
    # -pi/2 (North) -> 0 (East) -> +pi/2 (South) -> pi (West) -> +3pi/2 (North)! That IS clockwise looking down!
    total_steps = 128
    total_ang = LH_TURNS * math.tau
    dy_total = y_deck - y0
    d_ang = total_ang / total_steps
    d_y = dy_total / total_steps

    for s in range(total_steps):
        a0 = door_ang + s * d_ang
        a1 = door_ang + (s + 1) * d_ang + 0.015  # tiny overlap for watertight continuous stairs
        sy_top = y0 + (s + 1) * d_y
        sy_bot = max(y0, sy_top - 0.36)
        b_dressed.add_annulus(cx, cz, sy_bot, sy_top, r_new - 0.04, r_in + 0.04,
                              r_new - 0.04, r_in + 0.04, segs=1, a_start=a0, a_end=a1, close_ends=True)
        # Inner wrought-iron helical handrail post every 4 steps
        if s % 4 == 0:
            am = 0.5 * (a0 + a1)
            hx = cx + math.cos(am) * (r_new + 0.14)
            hz = cz + math.sin(am) * (r_new + 0.14)
            b_iron.add_box(hx - 0.03, sy_top, hz - 0.03, hx + 0.03, sy_top + 0.95, hz + 0.03)
    # Continuous helical iron handrail tube segments along inner column
    for s in range(0, total_steps, 2):
        a0 = door_ang + s * d_ang
        a1 = door_ang + min(total_steps, s + 2) * d_ang
        y_a = y0 + s * d_y + 0.95
        y_b = y0 + min(total_steps, s + 2) * d_y + 0.95
        r_h = r_new + 0.14
        p0 = (cx + math.cos(a0) * r_h, y_a, cz + math.sin(a0) * r_h)
        p1 = (cx + math.cos(a1) * r_h, y_b, cz + math.sin(a1) * r_h)
        # Small quad rail bar
        b_iron.add_quad_prism(
            [(p0[0] - 0.03, p0[1] - 0.03, p0[2] - 0.03), (p1[0] - 0.03, p1[1] - 0.03, p1[2] - 0.03),
             (p1[0] + 0.03, p1[1] - 0.03, p1[2] + 0.03), (p0[0] + 0.03, p0[1] - 0.03, p0[2] + 0.03)],
            [(p0[0] - 0.03, p0[1] + 0.03, p0[2] - 0.03), (p1[0] - 0.03, p1[1] + 0.03, p1[2] - 0.03),
             (p1[0] + 0.03, p1[1] + 0.03, p1[2] + 0.03), (p0[0] + 0.03, p0[1] + 0.03, p0[2] + 0.03)],
        )

    # 6. Observation Balcony Perimeter Wrought-Iron Railing (y = 23.40 .. 24.58)
    r_rail = LH_GALLERY_R - 0.12
    b_iron.add_annulus(cx, cz, y_deck + 1.06, y_deck + 1.15, r_rail - 0.05, r_rail + 0.05, segs=32)
    b_iron.add_annulus(cx, cz, y_deck + 0.55, y_deck + 0.61, r_rail - 0.03, r_rail + 0.03, segs=32)
    for k in range(32):
        a = (k / 32.0) * math.tau
        rx = cx + math.cos(a) * r_rail
        rz = cz + math.sin(a) * r_rail
        b_iron.add_box(rx - 0.035, y_deck, rz - 0.035, rx + 0.035, y_deck + 1.12, rz + 0.035)

    # 7. Top Stairwell Exit & Lantern Room (y = 23.40 .. 27.60)
    # Lantern masonry base drum (r = 2.38, y = 23.40 .. 24.80) with North exit doorway from spiral stairs!
    b_plaster.add_annulus(cx, cz, y_deck, y_deck + 1.40, 2.02, 2.38, segs=24,
                          a_start=door_ang + 0.42, a_end=door_ang + math.tau - 0.42, close_ends=True)
    # Floor cap over top of stairwell (except exit sector) so lantern sits cleanly above!
    b_dressed.add_annulus(cx, cz, y_deck - 0.08, y_deck + 0.02, 0.05, 2.75, segs=24,
                          a_start=door_ang + 0.65, a_end=door_ang + math.tau - 0.25, close_ends=True)
    # Door frame around top balcony exit
    b_dressed.add_box(cx - 1.12, y_deck, cz - 2.52, cx - 0.88, y_deck + 2.35, cz - 2.10)
    b_dressed.add_box(cx + 0.88, y_deck, cz - 2.52, cx + 1.12, y_deck + 2.35, cz - 2.10)
    b_dressed.add_box(cx - 1.18, y_deck + 2.28, cz - 2.56, cx + 1.18, y_deck + 2.52, cz - 2.06)

    # Glazed Lantern Room (y = 24.80 .. 27.60): 12 vertical iron mullions + horizontal rings + glass drum
    b_iron.add_annulus(cx, cz, y_deck + 1.38, y_deck + 1.50, LH_LANTERN_R - 0.08, LH_LANTERN_R + 0.12, segs=24)
    b_iron.add_annulus(cx, cz, LH_DOME_BASE_Y - 0.12, LH_DOME_BASE_Y + 0.08, LH_LANTERN_R - 0.08, LH_LANTERN_R + 0.16, segs=24)
    for k in range(12):
        a = (k / 12.0) * math.tau
        mx = cx + math.cos(a) * LH_LANTERN_R
        mz = cz + math.sin(a) * LH_LANTERN_R
        b_iron.add_box(mx - 0.06, y_deck + 1.45, mz - 0.06, mx + 0.06, LH_DOME_BASE_Y, mz + 0.06)
    b_glass.add_annulus(cx, cz, y_deck + 1.48, LH_DOME_BASE_Y - 0.10,
                        LH_LANTERN_R - 0.06, LH_LANTERN_R + 0.02, segs=24)

    # Emissive Fresnel Beacon Core inside lantern room (named object for dynamic pulse/beam anchor!)
    b_beacon.add_cylinder(cx, cz, 25.35, 26.95, 0.92, 0.92, segs=16)
    b_beacon.add_sphere(cx, 26.15, cz, 1.02, segs=16, rings=10)

    # 8. Copper/Bronze Dome, Cupola & Lightning-Rod Spire (y = 27.60 .. 32.60)
    b_copper.add_dome(cx, cz, LH_DOME_BASE_Y, LH_LANTERN_R + 0.14, 2.15, segs=24, rings=9)
    b_copper.add_cylinder(cx, cz, LH_DOME_BASE_Y + 2.05, LH_DOME_BASE_Y + 2.55, 0.42, 0.34, segs=14)
    b_copper.add_sphere(cx, LH_DOME_BASE_Y + 2.75, cz, 0.38, segs=12, rings=8)
    b_iron.add_cylinder(cx, cz, LH_DOME_BASE_Y + 3.05, LH_FINIAL_TOP_Y, 0.06, 0.02, segs=8)

    # 9. Uruguayan Flagpole & Separate Waving Flag Mesh (mounted on SE gallery stanchion!)
    fx = cx + 2.95
    fz = cz + 2.95
    b_iron.add_cylinder(fx, fz, y_deck, y_deck + 7.60, 0.09, 0.05, segs=10)
    b_copper.add_sphere(fx, y_deck + 7.68, fz, 0.12, segs=8, rings=6)

    # Flag cloth mesh as its own named object ("Uruguay_Flag") with proper [0..1] UVs & gentle wave!
    bm_flag = bmesh.new()
    uv_f = bm_flag.loops.layers.uv.verify()
    fw, fh = 3.4, 2.25
    nx_f, ny_f = 10, 4
    grid = []
    for iy in range(ny_f + 1):
        row = []
        v_t = iy / ny_f
        for ix in range(nx_f + 1):
            u_t = ix / nx_f
            wave_z = math.sin(u_t * math.pi * 2.2) * 0.22 * u_t
            px = fx + 0.08 + u_t * fw
            py = y_deck + 7.45 - (1.0 - v_t) * fh
            pz = fz + wave_z
            row.append(bm_flag.verts.new(t2b(px, py, pz)))
        grid.append(row)
    for iy in range(ny_f):
        for ix in range(nx_f):
            f = bm_flag.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
            uvs = [
                (ix / nx_f, iy / ny_f),
                ((ix + 1) / nx_f, iy / ny_f),
                ((ix + 1) / nx_f, (iy + 1) / ny_f),
                (ix / nx_f, (iy + 1) / ny_f),
            ]
            for lp, uv in zip(f.loops, uvs):
                lp[uv_f].uv = uv
    bmesh.ops.recalc_face_normals(bm_flag, faces=bm_flag.faces)
    me_flag = bpy.data.meshes.new("Uruguay_Flag")
    bm_flag.to_mesh(me_flag)
    bm_flag.free()
    for p in me_flag.polygons:
        p.use_smooth = True
    me_flag.materials.append(make_flag_mat())
    ob_flag = bpy.data.objects.new("Uruguay_Flag", me_flag)
    col_root.objects.link(ob_flag)


# ==============================================================================
#  Verification Renders (Quick Workbench/EEVEE orthographic & hero angles)
# ==============================================================================
def render_previews(col_root, out_dir):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.render.resolution_x = 800
    scene.render.resolution_y = 450
    scene.render.image_settings.file_format = 'PNG'

    # Sun + sky ambient light
    sun_d = bpy.data.lights.new("PreviewSun", type='SUN')
    sun_d.energy = 3.2
    sun_d.color = (1.0, 0.94, 0.84)
    sun = bpy.data.objects.new("PreviewSun", sun_d)
    sun.rotation_euler = (math.radians(52), math.radians(12), math.radians(-38))
    bpy.context.scene.collection.objects.link(sun)

    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg:
        bg.inputs['Color'].default_value = (0.48, 0.66, 0.88, 1.0)
        bg.inputs['Strength'].default_value = 0.75

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 30
    cam_d.clip_end = 500
    cam = bpy.data.objects.new("PreviewCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    scene.camera = cam

    views = [
        ("preview_iso.png", t2b(86, 56, -86), t2b(0, 6, 0)),
        ("preview_courtyard.png", t2b(-11, 14, -10), t2b(2, 6, 6)),
    ]
    os.makedirs(out_dir, exist_ok=True)
    for fname, pos, tgt in views:
        cam.location = pos
        cam.rotation_euler = (tgt - pos).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, fname)
        bpy.ops.render.render(write_still=True)
        print(f"Rendered preview -> {scene.render.filepath}")

    # Cleanup preview helpers before saving/exporting
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)


# ==============================================================================
#  Main Build Pipeline
# ==============================================================================
def build_fortaleza():
    generate_textures.generate_all(TEX_DIR)
    clear_scene()

    col_root = bpy.data.collections.new("Fortaleza_Cerro")
    bpy.context.scene.collection.children.link(col_root)

    # Materials (historical Fortaleza General Artigas palette)
    mat_granite = make_pbr_mat("Mat_Granite_Wall", prefix="granite", roughness=0.88, normal_strength=1.35)
    mat_dressed = make_pbr_mat("Mat_Dressed_Stone", prefix="dressed", roughness=0.78, normal_strength=1.0)
    mat_plaster = make_pbr_mat("Mat_Colonial_Plaster", prefix="plaster", roughness=0.82, normal_strength=0.65)
    mat_vault = make_pbr_mat("Mat_Vault_Plaster", prefix="vault_plaster", roughness=0.86, normal_strength=0.75)
    mat_cobble = make_pbr_mat("Mat_Cobblestone", prefix="cobble", roughness=0.80, normal_strength=1.2)
    mat_wood = make_pbr_mat("Mat_Colonial_Wood", prefix="wood", roughness=0.74, normal_strength=0.9)
    mat_iron = make_pbr_mat("Mat_Cast_Iron", base_color=(0.11, 0.12, 0.13), metallic=0.82, roughness=0.44)
    mat_copper = make_pbr_mat("Mat_Copper_Dome", base_color=(0.24, 0.30, 0.27), metallic=0.68, roughness=0.38)
    mat_glass = make_pbr_mat("Mat_Lantern_Glass", base_color=(0.82, 0.90, 0.96), metallic=0.05, roughness=0.12, alpha=0.38, double_sided=True)
    mat_water = make_pbr_mat("Mat_Well_Water", base_color=(0.06, 0.16, 0.22), metallic=0.1, roughness=0.08)
    mat_lantern = make_pbr_mat("Mat_Lantern_Glow", base_color=(1.0, 0.88, 0.56), roughness=0.2,
                               emission=(1.0, 0.78, 0.35), emission_strength=2.2)
    mat_beacon = make_pbr_mat("Mat_Lighthouse_Beacon", base_color=(1.0, 0.96, 0.80), roughness=0.1,
                              emission=(1.0, 0.94, 0.68), emission_strength=4.5)

    # Mesh Buckets (grouped cleanly by material -> minimal draw calls in Three.js!)
    b_granite = MeshBucket("Fort_Granite_Walls", mat_granite, uv_scale=0.18, smooth=False)
    b_dressed = MeshBucket("Fort_Dressed_Stone", mat_dressed, uv_scale=0.28, smooth=False)
    b_plaster = MeshBucket("Fort_Colonial_Plaster", mat_plaster, uv_scale=0.22, smooth=False)
    b_vault = MeshBucket("Fort_Vault_Interiors", mat_vault, uv_scale=0.24, smooth=False)
    b_cobble = MeshBucket("Fort_Cobblestone", mat_cobble, uv_scale=0.25, smooth=False)
    b_wood = MeshBucket("Fort_Wood_Details", mat_wood, uv_scale=0.55, smooth=False)
    b_iron = MeshBucket("Fort_Iron_Cannons_Rails", mat_iron, uv_scale=0.5, smooth=True)
    b_copper = MeshBucket("Fort_Lighthouse_Dome", mat_copper, uv_scale=0.4, smooth=True)
    b_glass = MeshBucket("Fort_Lantern_Glazing", mat_glass, uv_scale=0.5, smooth=True)
    b_water = MeshBucket("Fort_Well_Water", mat_water, uv_scale=0.5, smooth=True)
    b_lantern = MeshBucket("Fort_Colonial_Lanterns_Emissive", mat_lantern, uv_scale=1.0, smooth=False)
    b_beacon = MeshBucket("Lighthouse_Beacon_Core", mat_beacon, uv_scale=1.0, smooth=True)

    # Assemble all architectural assemblies
    build_outer_star_fort(b_granite, b_dressed, b_plaster, b_wood, b_iron, b_cobble, b_lantern)
    build_inner_pavilion(b_plaster, b_vault, b_dressed, b_cobble, b_wood, b_iron, b_lantern, b_water)
    build_lighthouse(b_plaster, b_dressed, b_iron, b_copper, b_glass, b_lantern, b_beacon, col_root)

    # Finalize all buckets into Blender objects
    buckets = [b_granite, b_dressed, b_plaster, b_vault, b_cobble, b_wood,
               b_iron, b_copper, b_glass, b_water, b_lantern, b_beacon]
    for bk in buckets:
        bk.finalize(col_root)

    # Report stats
    objs = [o for o in col_root.all_objects if o.type == 'MESH']
    total_tris = 0
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            min_co.x, min_co.y, min_co.z = min(min_co.x, wc.x), min(min_co.y, wc.y), min(min_co.z, wc.z)
            max_co.x, max_co.y, max_co.z = max(max_co.x, wc.x), max(max_co.y, wc.y), max(max_co.z, wc.z)
    sz = max_co - min_co
    print(f"Fortaleza built! Meshes: {len(objs)} | Tris: {total_tris:,} | "
          f"BBox X={sz.x:.2f}m Y(depth)={sz.y:.2f}m Z(height)={sz.z:.2f}m | "
          f"Z=[{min_co.z:.2f}, {max_co.z:.2f}] | Colliders3D={len(META['colliders3D'])} | "
          f"Stairs={len(META['stairs'])}")

    # Save .blend (packed textures)
    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"Saved .blend -> {BLEND_OUT}")

    # Export game-ready GLB (Y-up, embedded textures)
    os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
        export_image_format='AUTO',
    )
    print(f"Exported GLB -> {GLB_OUT} ({os.path.getsize(GLB_OUT) / 1024:.1f} KB)")

    # Write JSON metadata
    with open(JSON_OUT, "w", encoding="utf-8") as f:
        json.dump(META, f, indent=2)
    print(f"Exported JSON -> {JSON_OUT}")

    # Render verification previews only when --render-previews is passed (fast 2s build by default)
    if "--render-previews" in sys.argv:
        render_previews(col_root, os.path.join(SCRIPT_DIR, "previews"))


if __name__ == "__main__":
    build_fortaleza()
