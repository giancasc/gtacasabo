"""
Casa de Anuel ("La Casa Grande") — Modern Luxury Mansion Blender 5.3 Builder
Exports:
  - assets/casa_anuel/casa_anuel.blend
  - assets/models/casa_anuel.glb  (Y-up, packed PBR textures, optimized draw calls)
  - assets/models/casa_anuel.json (Bounds, anchor metadata, 3D colliders)

Coordinate Convention:
  All helper functions take Three.js local coordinates (x, y, z):
    +X = East  (Resort pool deck & glass living pavilion)
    -X = West  (Attached 2-car garage & driveway apron, facing west fence gate)
    +Y = Up    (0.0 = ground grade; foundation plinth extends down to FOUND_Y)
    +Z = South (Front Facade — grand double-height portico facing the large yard)
    -Z = North (Rear Facade — garden terrace & panoramic rear glazing)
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
BLEND_OUT = os.path.join(SCRIPT_DIR, "casa_anuel.blend")
GLB_OUT = os.path.join(REPO_DIR, "assets", "models", "casa_anuel.glb")
JSON_OUT = os.path.join(REPO_DIR, "assets", "models", "casa_anuel.json")

if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
import generate_textures


# ==============================================================================
#  Master Architectural Constants (Three.js local space, meters)
# ==============================================================================
FOUND_Y = -3.00      # Deep foundation plinth so no corner floats on sloped terrain
GROUND_Y = 0.00      # Reference terrain grade at mansion center
TERRACE_Y = 0.55     # Main elevated travertine podium / ground-floor level
FLOOR2_Y = 4.35      # Second-floor slab top
ROOF_Y = 8.25        # Rooftop terrace deck level
PARAPET_Y = 9.25     # Rooftop perimeter parapet top
PENTHOUSE_Y = 10.90  # Rooftop penthouse lounge roof top

# Blueprint it_8 reference center (x in [-156.1, -122.24], z in [-148.53, -125.77])
DEFAULT_ANCHOR_X = -139.17
DEFAULT_ANCHOR_Z = -137.15

META = {
    "id": "casa_anuel",
    "name": "Casa de Anuel",
    "glb": "assets/models/casa_anuel.glb",
    "blend": "assets/casa_anuel/casa_anuel.blend",
    "origin": "center_ground",
    "frontDirection": "+Z",
    "defaultAnchor": {"x": DEFAULT_ANCHOR_X, "z": DEFAULT_ANCHOR_Z, "rotationY": 0.0},
    "elevations": {
        "foundationY": FOUND_Y,
        "groundY": GROUND_Y,
        "terraceY": TERRACE_Y,
        "floor2Y": FLOOR2_Y,
        "roofY": ROOF_Y,
        "parapetY": PARAPET_Y,
        "penthouseY": PENTHOUSE_Y,
    },
    "bounds": {},
    "colliders3D": [],
    "walkableSurfaces": [],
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


def add_walkable(x0, z0, x1, z1, y):
    META["walkableSurfaces"].append([
        round(min(x0, x1), 3), round(min(z0, z1), 3),
        round(max(x0, x1), 3), round(max(z0, z1), 3),
        round(float(y), 3),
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


def make_pbr_mat(name, prefix=None, base_color=(0.5, 0.5, 0.5), metallic=0.0, roughness=0.75,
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
        tex_alb = nodes.new('ShaderNodeTexImage')
        tex_alb.image = load_tex(f"{prefix}_albedo.png", 'sRGB')
        links.new(tex_coord.outputs['UV'], tex_alb.inputs['Vector'])
        links.new(tex_alb.outputs['Color'], bsdf.inputs['Base Color'])

        r_path = os.path.join(TEX_DIR, f"{prefix}_rough.png")
        if os.path.exists(r_path):
            tex_r = nodes.new('ShaderNodeTexImage')
            tex_r.image = load_tex(f"{prefix}_rough.png", 'Non-Color')
            links.new(tex_coord.outputs['UV'], tex_r.inputs['Vector'])
            links.new(tex_r.outputs['Color'], bsdf.inputs['Roughness'])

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


class MeshBucket:
    """Collects geometry per material and generates clean world-space triplanar UVs."""
    def __init__(self, name, mat, uv_scale=0.35, smooth=False):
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
        pts = [
            t2b(xa, ya, za), t2b(xb, ya, za), t2b(xb, ya, zb), t2b(xa, ya, zb),
            t2b(xa, yb, za), t2b(xb, yb, za), t2b(xb, yb, zb), t2b(xa, yb, zb),
        ]
        vs = [self.bm.verts.new(p) for p in pts]
        faces = [
            (vs[0], vs[1], vs[2], vs[3]),  # bottom
            (vs[4], vs[7], vs[6], vs[5]),  # top
            (vs[0], vs[4], vs[5], vs[1]),  # north (-Z)
            (vs[2], vs[6], vs[7], vs[3]),  # south (+Z)
            (vs[0], vs[3], vs[7], vs[4]),  # west (-X)
            (vs[1], vs[5], vs[6], vs[2]),  # east (+X)
        ]
        for f in faces:
            try:
                self.bm.faces.new(f)
            except ValueError:
                pass

    def add_quad_prism(self, bot_pts_t, top_pts_t, cap_bot=True, cap_top=True):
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

    def add_sloped_slab(self, x0, x1, z0, z1, y_z0, y_z1, thickness=0.25):
        top = [(x0, y_z0, z0), (x1, y_z0, z0), (x1, y_z1, z1), (x0, y_z1, z1)]
        bot = [(x0, y_z0 - thickness, z0), (x1, y_z0 - thickness, z0),
               (x1, y_z1 - thickness, z1), (x0, y_z1 - thickness, z1)]
        self.add_quad_prism(bot, top, cap_bot=True, cap_top=True)

    def add_cylinder(self, cx, cz, y0, y1, r_bot, r_top=None, segs=16, cap_bot=True, cap_top=True):
        if r_top is None:
            r_top = r_bot
        bot, top = [], []
        for i in range(segs):
            a = (i / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            bot.append((cx + ca * r_bot, y0, cz + sa * r_bot))
            top.append((cx + ca * r_top, y1, cz + sa * r_top))
        self.add_quad_prism(bot, top, cap_bot=cap_bot, cap_top=cap_top)

    def add_sphere(self, cx, cy, cz, radius, segs=12, rings=8):
        mat_tr = Matrix.Translation(t2b(cx, cy, cz))
        bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=radius, matrix=mat_tr)

    def finalize(self, collection):
        if len(self.bm.faces) == 0:
            self.bm.free()
            return None
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        uv_layer = self.bm.loops.layers.uv.verify()
        s = self.uv_scale
        for f in self.bm.faces:
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    u, v = co.x * s, co.y * s
                elif ax >= ay and ax >= az:
                    u, v = co.y * s, co.z * s
                else:
                    u, v = co.x * s, co.z * s
                loop[uv_layer].uv = (u, v)

        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()

        if self.smooth:
            for p in mesh.polygons:
                p.use_smooth = True

        mesh.materials.append(self.mat)
        ob = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(ob)
        return ob


# ==============================================================================
#  Reusable Architectural Component Helpers
# ==============================================================================
def add_recessed_window_z(b_metal, b_glass, b_interior, x0, x1, y0, y1, z_face,
                          facing=+1, recess=0.24, cols=3, transom_y=None):
    """
    Modern floor-to-ceiling or horizontal recessed tinted-glass window on a Z-facing wall.
    Builds a crisp proud architectural surround frame projecting outward by `recess` from z_face,
    with dark interior backing just outside the wall face and reflective tinted glass + mullions
    recessed inside the surround frame (zero occlusion by the solid stucco core!).
    """
    ft = 0.10   # outer architectural surround thickness
    z_back = z_face + facing * 0.02
    z_glass = z_face + facing * 0.09
    z_out = z_face + facing * recess

    # Dark interior backing proud of stucco wall face
    b_interior.add_box(x0 + ft * 0.4, y0 + ft * 0.4, min(z_face, z_back),
                       x1 - ft * 0.4, y1 - ft * 0.4, max(z_face, z_back))

    # Sleek tinted glass pane recessed cleanly inside the surround frame
    g_t = 0.02
    b_glass.add_box(x0 + ft * 0.6, y0 + ft * 0.6, z_glass - g_t,
                    x1 - ft * 0.6, y1 - ft * 0.6, z_glass + g_t)

    # Projecting dark aluminum surround frame (creates true 3D recessed window shadow!)
    za = min(z_face, z_out)
    zb = max(z_face, z_out)
    b_metal.add_box(x0, y0, za, x1, y0 + ft, zb)            # sill
    b_metal.add_box(x0, y1 - ft, za, x1, y1, zb)            # head
    b_metal.add_box(x0, y0, za, x0 + ft, y1, zb)            # left jamb
    b_metal.add_box(x1 - ft, y0, za, x1, y1, zb)            # right jamb

    # Crisp vertical mullions sitting slightly proud of glass
    mw = 0.06
    zm_a = min(z_back, z_glass + facing * 0.05)
    zm_b = max(z_back, z_glass + facing * 0.05)
    for i in range(1, cols):
        mx = x0 + (x1 - x0) * (i / cols)
        b_metal.add_box(mx - mw * 0.5, y0 + ft, zm_a,
                        mx + mw * 0.5, y1 - ft, zm_b)

    # Optional horizontal transom bar
    if transom_y is not None and y0 + 0.25 < transom_y < y1 - 0.25:
        b_metal.add_box(x0 + ft, transom_y - 0.038, zm_a,
                        x1 - ft, transom_y + 0.038, zm_b)


def add_recessed_window_x(b_metal, b_glass, b_interior, z0, z1, y0, y1, x_face,
                          facing=+1, recess=0.24, cols=3, transom_y=None):
    """Modern recessed tinted-glass window on an X-facing wall (facing=+1 East, -1 West)."""
    ft = 0.10
    x_back = x_face + facing * 0.02
    x_glass = x_face + facing * 0.09
    x_out = x_face + facing * recess

    b_interior.add_box(min(x_face, x_back), y0 + ft * 0.4, z0 + ft * 0.4,
                       max(x_face, x_back), y1 - ft * 0.4, z1 - ft * 0.4)
    g_t = 0.02
    b_glass.add_box(x_glass - g_t, y0 + ft * 0.6, z0 + ft * 0.6,
                    x_glass + g_t, y1 - ft * 0.6, z1 - ft * 0.6)

    xa = min(x_face, x_out)
    xb = max(x_face, x_out)
    b_metal.add_box(xa, y0, z0, xb, y0 + ft, z1)
    b_metal.add_box(xa, y1 - ft, z0, xb, y1, z1)
    b_metal.add_box(xa, y0, z0, xb, y1, z0 + ft)
    b_metal.add_box(xa, y0, z1 - ft, xb, y1, z1)

    mw = 0.06
    xm_a = min(x_back, x_glass + facing * 0.05)
    xm_b = max(x_back, x_glass + facing * 0.05)
    for i in range(1, cols):
        mz = z0 + (z1 - z0) * (i / cols)
        b_metal.add_box(xm_a, y0 + ft, mz - mw * 0.5,
                        xm_b, y1 - ft, mz + mw * 0.5)

    if transom_y is not None and y0 + 0.25 < transom_y < y1 - 0.25:
        b_metal.add_box(xm_a, transom_y - 0.038, z0 + ft,
                        xm_b, transom_y + 0.038, z1 - ft)


def add_glass_railing_z(b_metal, b_glass, x0, x1, y_base, z_pos, height=1.08, posts=4):
    """Frameless tinted-glass balustrade running along X at z=z_pos."""
    # Bottom U-channel & top dark anodized aluminum handrail
    b_metal.add_box(x0, y_base, z_pos - 0.04, x1, y_base + 0.08, z_pos + 0.04)
    b_metal.add_box(x0, y_base + height - 0.045, z_pos - 0.035, x1, y_base + height, z_pos + 0.035)
    # Glass panel
    b_glass.add_box(x0 + 0.04, y_base + 0.08, z_pos - 0.015,
                    x1 - 0.04, y_base + height - 0.045, z_pos + 0.015)
    # Slim vertical stanchion posts
    for i in range(posts + 1):
        px = x0 + (x1 - x0) * (i / max(1, posts))
        b_metal.add_box(px - 0.025, y_base, z_pos - 0.03, px + 0.025, y_base + height, z_pos + 0.03)


def add_glass_railing_x(b_metal, b_glass, z0, z1, y_base, x_pos, height=1.08, posts=3):
    """Frameless tinted-glass balustrade running along Z at x=x_pos."""
    b_metal.add_box(x_pos - 0.04, y_base, z0, x_pos + 0.04, y_base + 0.08, z1)
    b_metal.add_box(x_pos - 0.035, y_base + height - 0.045, z0, x_pos + 0.035, y_base + height, z1)
    b_glass.add_box(x_pos - 0.015, y_base + 0.08, z0 + 0.04,
                    x_pos + 0.015, y_base + height - 0.045, z1 - 0.04)
    for i in range(posts + 1):
        pz = z0 + (z1 - z0) * (i / max(1, posts))
        b_metal.add_box(x_pos - 0.03, y_base, pz - 0.025, x_pos + 0.03, y_base + height, pz + 0.025)


def add_wall_sconce(b_metal, b_light, cx, cy, cz, normal_axis='z', normal_dir=+1):
    """Sleek modern up/down architectural exterior wall sconce."""
    if normal_axis == 'z':
        z0 = cz
        z1 = cz + normal_dir * 0.14
        b_metal.add_box(cx - 0.06, cy - 0.24, min(z0, z1), cx + 0.06, cy + 0.24, max(z0, z1))
        b_light.add_box(cx - 0.045, cy - 0.26, min(z0, z1) + 0.02, cx + 0.045, cy - 0.22, max(z0, z1) - 0.02)
        b_light.add_box(cx - 0.045, cy + 0.22, min(z0, z1) + 0.02, cx + 0.045, cy + 0.26, max(z0, z1) - 0.02)
    else:
        x0 = cx
        x1 = cx + normal_dir * 0.14
        b_metal.add_box(min(x0, x1), cy - 0.24, cz - 0.06, max(x0, x1), cy + 0.24, cz + 0.06)
        b_light.add_box(min(x0, x1) + 0.02, cy - 0.26, cz - 0.045, max(x0, x1) - 0.02, cy - 0.22, cz + 0.045)
        b_light.add_box(min(x0, x1) + 0.02, cy + 0.22, cz - 0.045, max(x0, x1) - 0.02, cy + 0.26, cz + 0.045)


def add_sun_lounger(b_wood, b_cushion, b_metal, cx, cz, y_base):
    """Modern teak & cream luxury poolside sun lounger oriented along Z."""
    # Teak frame
    b_wood.add_box(cx - 0.42, y_base + 0.22, cz - 0.95, cx + 0.42, y_base + 0.30, cz + 0.95)
    # 4 slim dark metal legs
    for dx in (-0.36, 0.36):
        for dz in (-0.82, 0.82):
            b_metal.add_box(cx + dx - 0.03, y_base, cz + dz - 0.03,
                            cx + dx + 0.03, y_base + 0.22, cz + dz + 0.03)
    # Flat seat cushion
    b_cushion.add_box(cx - 0.38, y_base + 0.30, cz - 0.28, cx + 0.38, y_base + 0.42, cz + 0.90)
    # Angled backrest cushion
    bot_p = [(cx - 0.38, y_base + 0.30, cz - 0.30), (cx + 0.38, y_base + 0.30, cz - 0.30),
             (cx + 0.38, y_base + 0.68, cz - 0.88), (cx - 0.38, y_base + 0.68, cz - 0.88)]
    top_p = [(p[0], p[1] + 0.11, p[2] + 0.06) for p in bot_p]
    b_cushion.add_quad_prism(bot_p, top_p)


# ==============================================================================
#  1. Foundation Plinth, Elevated Terrace, Entry Steps, Driveway & Plunge Pool
# ==============================================================================
def build_foundation_and_terrace(b_stone, b_concrete, b_travertine, b_metal,
                                 b_glass, b_water, b_wood, b_cushion, b_foliage, b_light):
    # Deep monolithic foundation plinth under the entire mansion footprint (never floats on slope)
    b_stone.add_box(-15.0, FOUND_Y, -8.8, 14.8, GROUND_Y - 0.02, 9.8)
    # Slightly stepped concrete sub-base skirt under garage driveway apron (stopped below sloped apron)
    b_concrete.add_box(-15.0, FOUND_Y, 7.0, -5.8, GROUND_Y - 0.08, 10.2)

    # Garage driveway apron (sloped smoothly from y=0.14 at garage door down to y=0.02 at z=10.2)
    b_concrete.add_sloped_slab(-14.8, -5.8, 7.15, 10.2, 0.14, 0.02, thickness=0.16)

    # Main elevated travertine podium terrace (y = 0.0 to TERRACE_Y = 0.55)
    # Covers central entrance + east living wing + front-east pool deck + rear terrace
    b_travertine.add_box(-5.8, 0.0, -8.8, 14.8, TERRACE_Y, 7.6)
    b_travertine.add_box(-5.8, 0.0, 7.6, 5.4, TERRACE_Y, 9.4)      # portico landing
    b_travertine.add_box(5.4, 0.0, 7.6, 14.8, TERRACE_Y, 9.8)      # pool deck front

    # Dark stone plinth trim around terrace perimeter edges
    b_stone.add_box(-5.85, 0.0, -8.85, 14.85, TERRACE_Y - 0.06, -8.75)
    b_stone.add_box(14.75, 0.0, -8.85, 14.85, TERRACE_Y - 0.06, 9.85)
    b_stone.add_box(5.4, 0.0, 9.75, 14.85, TERRACE_Y - 0.06, 9.85)

    # Grand monumental floating entry steps descending from z=9.4 (y=0.55) to z=10.6 (y=0.0)
    steps = 4
    step_w0, step_w1 = -4.2, 1.8
    for i in range(steps):
        sy0 = TERRACE_Y * (1.0 - (i + 1) / steps)
        sy1 = TERRACE_Y * (1.0 - i / steps)
        sz0 = 9.0 + i * 0.42
        sz1 = sz0 + 0.48
        # Travertine step tread with recessed shadow riser
        b_travertine.add_box(step_w0, sy1 - 0.08, sz0, step_w1, sy1, sz1)
        b_stone.add_box(step_w0 + 0.08, sy0, sz0, step_w1 - 0.08, sy1 - 0.08, sz1 - 0.08)
        # Warm LED strip tucked under each step nosing
        b_light.add_box(step_w0 + 0.15, sy1 - 0.10, sz1 - 0.05, step_w1 - 0.15, sy1 - 0.075, sz1 - 0.01)

    # Sculptural front planter boxes flanking the entry staircase
    for px0, px1 in [(-5.8, -4.3), (1.9, 5.2)]:
        b_stone.add_box(px0, 0.0, 8.6, px1, 0.78, 10.1)
        # Lush sculpted boxwood hedge row inside planter
        b_foliage.add_box(px0 + 0.18, 0.65, 8.78, px1 - 0.18, 1.22, 9.92)
        # Rounded ornamental shrubs along top
        span = (px1 - px0) - 0.6
        n_shrub = max(2, int(span / 0.85) + 1)
        for j in range(n_shrub):
            sx = (px0 + 0.35) + (span * j / max(1, n_shrub - 1)) if n_shrub > 1 else 0.5 * (px0 + px1)
            b_foliage.add_sphere(sx, 1.32, 9.35, 0.34, segs=10, rings=6)

    # Front-East Luxury Plunge Pool (inset into travertine deck at x in [6.8, 13.8], z in [6.4, 9.1])
    # Coping border
    b_stone.add_box(6.55, TERRACE_Y, 6.15, 14.05, TERRACE_Y + 0.12, 6.42)
    b_stone.add_box(6.55, TERRACE_Y, 9.08, 14.05, TERRACE_Y + 0.12, 9.35)
    b_stone.add_box(6.55, TERRACE_Y, 6.15, 6.82, TERRACE_Y + 0.12, 9.35)
    b_stone.add_box(13.78, TERRACE_Y, 6.15, 14.05, TERRACE_Y + 0.12, 9.35)
    # Glowing turquoise water surface
    b_water.add_box(6.82, TERRACE_Y + 0.02, 6.42, 13.78, TERRACE_Y + 0.08, 9.08)
    # Subtle warm/cyan underwater rim light strip
    b_light.add_box(6.85, TERRACE_Y + 0.07, 6.43, 13.75, TERRACE_Y + 0.10, 6.47)

    # Poolside luxury sun loungers on the east terrace (x ~ 11.4, 13.0, z ~ 4.4)
    add_sun_lounger(b_wood, b_cushion, b_metal, 11.2, 4.6, TERRACE_Y)
    add_sun_lounger(b_wood, b_cushion, b_metal, 12.8, 4.6, TERRACE_Y)
    # Modern low stone side table between loungers
    b_stone.add_box(11.82, TERRACE_Y, 4.2, 12.18, TERRACE_Y + 0.38, 4.56)

    # Frameless glass safety rail along outer front-east pool edge
    add_glass_railing_z(b_metal, b_glass, 5.5, 14.7, TERRACE_Y, 9.72, height=0.95, posts=4)
    add_glass_railing_x(b_metal, b_glass, 6.0, 9.72, TERRACE_Y, 14.72, height=0.95, posts=2)

    # Walkable front steps, portico landing & poolside terrace
    for i in range(steps):
        sy1 = TERRACE_Y * (1.0 - i / steps)
        sz0 = 9.0 + i * 0.42
        sz1 = sz0 + 0.48
        add_walkable(step_w0, sz0, step_w1, sz1, sy1)
    add_walkable(-5.8, 6.2, 5.4, 9.4, TERRACE_Y)     # Grand entrance portico landing
    add_walkable(5.4, 5.8, 14.7, 9.7, TERRACE_Y)     # Front-east pool terrace deck
    add_walkable(-14.8, 7.2, -5.8, 10.2, 0.08)       # Garage driveway apron
    add_walkable(-14.45, -6.50, -6.15, 7.25, 0.14)   # Hollow 2-car garage interior floor

    # Planter box colliders & pool perimeter railing colliders
    add_collider(-5.8, 8.6, -4.3, 10.1, GROUND_Y, 1.35)
    add_collider(1.9, 8.6, 5.2, 10.1, GROUND_Y, 1.35)
    add_collider(5.5, 9.65, 14.75, 9.80, GROUND_Y, TERRACE_Y + 0.95)
    add_collider(14.65, 6.0, 14.80, 9.80, GROUND_Y, TERRACE_Y + 0.95)


# ==============================================================================
#  2. Ground Floor (2-Car Garage, Grand Portico, Stone Feature Tower, Glass Pavilion)
# ==============================================================================
def build_ground_floor(b_stucco, b_stone, b_wood, b_metal, b_glass, b_interior, b_bronze, b_light, b_concrete):
    y0 = TERRACE_Y
    y1 = FLOOR2_Y

    # --- A. West Wing: Attached Functional Hollow 2-Car Luxury Garage (x in [-14.8, -5.8], z in [-7.6, +7.25]) ---
    gy0 = 0.14
    ceil_y = 3.92
    # Polished concrete interior garage floor slab (seamless with driveway apron y=0.14)
    b_concrete.add_box(-14.78, -0.02, -7.58, -5.82, gy0, 7.16)
    # Hollow perimeter garage walls & ceiling slab (0.42 m thick)
    b_stucco.add_box(-14.80, gy0, -7.60, -14.38, y1, 6.90)   # West outer wall
    b_stucco.add_box(-6.22, gy0, -7.60, -5.80, y1, 6.90)     # East shared wall (towards house)
    b_stucco.add_box(-14.38, gy0, -7.60, -6.22, y1, -7.18)   # North back wall
    b_stucco.add_box(-14.80, ceil_y, -7.60, -5.80, y1, 6.90) # Garage ceiling slab under 2nd floor
    # Front garage wing piers framing the two wide open car bays (stop cleanly at y=3.05 under lintel)
    b_stucco.add_box(-14.80, gy0, 6.90, -14.05, 3.05, 7.25)  # west corner pier
    b_stucco.add_box(-10.55, gy0, 6.90, -10.05, 3.05, 7.25)  # center mullion pier
    b_stucco.add_box(-6.55, gy0, 6.90, -5.80, 3.05, 7.25)    # east garage pier
    b_stucco.add_box(-14.80, 3.05, 6.90, -5.80, y1, 7.25)    # lintel header above doors
    # Dark stone base wainscot on exterior garage piers & west wall
    b_stone.add_box(-14.85, gy0, -7.65, -14.75, 1.35, 7.28)
    b_stone.add_box(-14.85, gy0, 7.20, -14.02, 1.35, 7.28)
    b_stone.add_box(-10.58, gy0, 7.20, -10.02, 1.35, 7.28)
    b_stone.add_box(-6.58, gy0, 7.20, -5.78, 1.35, 7.28)
    # Interior dark stone baseboard trim along garage walls
    b_stone.add_box(-14.38, gy0, -7.18, -14.30, 0.55, 6.90)
    b_stone.add_box(-6.30, gy0, -7.18, -6.22, 0.55, 6.90)
    b_stone.add_box(-14.38, gy0, -7.18, -6.22, 0.55, -7.10)

    # Open perimeter door jamb frames + overhead sectional tracks (dynamic animated doors are built in casaAnuel.js!)
    for gx0, gx1 in [(-14.05, -10.55), (-10.05, -6.55)]:
        b_metal.add_box(gx0, gy0, 6.92, gx0 + 0.08, 3.05, 7.10)   # left jamb
        b_metal.add_box(gx1 - 0.08, gy0, 6.92, gx1, 3.05, 7.10)   # right jamb
        b_metal.add_box(gx0, 2.97, 6.92, gx1, 3.05, 7.10)         # top header
        # Overhead sectional ceiling guide tracks running back inside garage
        b_metal.add_box(gx0 + 0.04, 3.24, 2.80, gx0 + 0.11, 3.31, 6.92)
        b_metal.add_box(gx1 - 0.11, 3.24, 2.80, gx1 - 0.04, 3.31, 6.92)
        # Warm exterior soffit downlight centered over each garage bay
        gcx = 0.5 * (gx0 + gx1)
        b_light.add_box(gcx - 0.18, 3.02, 7.10, gcx + 0.18, 3.05, 7.20)
        # Architectural linear ceiling LED showroom strip inside each garage bay
        b_light.add_box(gcx - 0.12, ceil_y - 0.05, -4.80, gcx + 0.12, ceil_y, 4.60)

    # Luxury built-in garage workbench, dark aluminum tool cabinets & under-cabinet LED along back North wall
    b_metal.add_box(-13.85, gy0, -7.14, -6.75, 0.94, -6.48)       # lower cabinet bank
    b_stone.add_box(-13.90, 0.94, -7.16, -6.70, 1.01, -6.42)      # polished dark stone countertop
    b_metal.add_box(-13.85, 2.02, -7.14, -6.75, 2.86, -6.68)      # upper wall storage cabinets
    b_bronze.add_box(-13.60, 0.80, -6.48, -6.95, 0.84, -6.45)     # bronze drawer trim pulls
    b_light.add_box(-13.70, 1.97, -7.02, -6.90, 2.02, -6.94)      # warm under-cabinet LED strip
    # Interior cedar door on East wall leading to main house
    b_metal.add_box(-6.28, gy0, -4.45, -6.20, 2.38, -3.35)
    b_wood.add_box(-6.26, gy0 + 0.02, -4.38, -6.21, 2.32, -3.42)
    b_bronze.add_box(-6.30, 1.02, -3.60, -6.25, 1.38, -3.55)
    # Wall-mounted garage keypad housing on center pier (dynamic LED added in casaAnuel.js)
    b_metal.add_box(-10.38, 1.38, 7.24, -10.22, 1.66, 7.30)

    # Architectural wall sconces on garage piers
    add_wall_sconce(b_metal, b_light, -14.42, 2.25, 7.25, 'z', +1)
    add_wall_sconce(b_metal, b_light, -10.30, 2.25, 7.25, 'z', +1)
    add_wall_sconce(b_metal, b_light, -6.18, 2.25, 7.25, 'z', +1)

    # West garage exterior wall (-X = -14.8, facing west entrance gate!)
    # Add recessed horizontal clerestory window + stone accent pilaster + sconces
    b_stone.add_box(-14.92, gy0, -1.8, -14.78, y1, 0.8)
    add_recessed_window_x(b_metal, b_glass, b_interior, 1.6, 5.8, 2.25, 3.65, -14.80, facing=-1, recess=0.22, cols=3)
    add_recessed_window_x(b_metal, b_glass, b_interior, -6.2, -2.6, 2.25, 3.65, -14.80, facing=-1, recess=0.22, cols=2)
    add_wall_sconce(b_metal, b_light, -14.92, 2.25, -0.5, 'x', -1)

    # --- B. Central Grand Double-Height Entrance & Feature Stone Tower ---
    # Main central core volume (x in [-5.8, +5.4], z in [-8.4, +6.2])
    b_stucco.add_box(-5.8, y0, -8.4, 5.4, y1, 6.2)

    # Iconic Double-Height Dark Ledger-Stone Feature Tower (x in [+1.8, +5.4], z in [+5.4, +7.6], y = 0.55 to 9.30!)
    b_stone.add_box(1.8, y0, 5.4, 5.4, PARAPET_Y + 0.10, 7.6)
    # Brushed bronze architectural accent plaque + subtle backlit halo on front of stone tower
    b_bronze.add_box(2.75, 2.35, 7.60, 4.45, 2.85, 7.66)
    b_light.add_box(2.82, 2.32, 7.59, 4.38, 2.88, 7.62)

    # Recessed Grand Pivot Entry Wall (x in [-5.2, +1.8], z = +6.2)
    # Warm cedar-clad recessed entry vestibule ceiling
    b_wood.add_box(-5.6, y1 - 0.14, 6.0, 2.0, y1, 7.8)
    # Tall sidelight glazing left & right of pivot door
    add_recessed_window_z(b_metal, b_glass, b_interior, -5.0, -2.1, y0 + 0.05, y1 - 0.20, 6.22, facing=+1, recess=0.20, cols=2, transom_y=3.35)
    add_recessed_window_z(b_metal, b_glass, b_interior, 0.3, 1.7, y0 + 0.05, y1 - 0.20, 6.22, facing=+1, recess=0.20, cols=1, transom_y=3.35)
    # Monumental Oversized Pivot Entry Door (x in [-2.05, +0.25], y = 0.55 to 3.45)
    b_metal.add_box(-2.12, y0, 6.06, 0.32, 3.55, 6.26)
    b_wood.add_box(-2.02, y0 + 0.02, 6.10, 0.22, 3.46, 6.22)
    # Tall brushed-bronze vertical pull handle bar
    b_bronze.add_box(-0.18, y0 + 0.75, 6.22, -0.10, 2.85, 6.32)
    # Transom glass above pivot door
    add_recessed_window_z(b_metal, b_glass, b_interior, -2.05, 0.25, 3.52, y1 - 0.20, 6.22, facing=+1, recess=0.18, cols=2)

    # Double-Height Portico Structural Columns (rising from y=0.55 to y=7.85 at z=+9.15)
    for col_x in (-5.25, 2.15):
        b_stone.add_box(col_x - 0.36, y0, 8.80, col_x + 0.36, 7.85, 9.48)
        b_metal.add_box(col_x - 0.38, y0, 8.78, col_x + 0.38, y0 + 0.14, 9.50)
        b_metal.add_box(col_x - 0.38, 7.72, 8.78, col_x + 0.38, 7.85, 9.50)
        add_wall_sconce(b_metal, b_light, col_x, 2.40, 9.48, 'z', +1)

    # --- C. East Wing: Open-Plan Glass Living Pavilion (x in [+5.4, +14.4], z in [-8.4, +5.8]) ---
    # Core stucco volume & structural corner pier
    b_stucco.add_box(5.4, y0, -8.4, 14.4, y1, 5.8)
    # Massive floor-to-ceiling recessed glass wall facing Front (+Z) overlooking plunge pool
    add_recessed_window_z(b_metal, b_glass, b_interior, 5.8, 13.8, y0 + 0.08, y1 - 0.25, 5.82, facing=+1, recess=0.35, cols=4)
    # Massive floor-to-ceiling recessed glass wall facing East (+X)
    add_recessed_window_x(b_metal, b_glass, b_interior, -6.8, 4.8, y0 + 0.08, y1 - 0.25, 14.42, facing=+1, recess=0.35, cols=5)

    # Warm cedar vertical brise-soleil privacy louvers on East-Front corner (x = 14.55)
    for i in range(6):
        lz = 4.6 + i * 0.22
        b_wood.add_box(14.42, y0 + 0.05, lz - 0.03, 14.62, y1 - 0.10, lz + 0.03)

    # Ground-floor colliders (hollow double garage walls + front piers so both bays are drive-in!)
    add_collider(-14.80, -7.60, -14.35, 7.25, FOUND_Y, FLOOR2_Y)  # Garage west wall
    add_collider(-6.25, -7.60, -5.80, 7.25, FOUND_Y, FLOOR2_Y)    # Garage east wall
    add_collider(-14.80, -7.60, -5.80, -6.40, FOUND_Y, FLOOR2_Y)  # Garage north back wall + workbench
    add_collider(-14.80, 6.88, -14.00, 7.28, FOUND_Y, FLOOR2_Y)   # Garage front west pier
    add_collider(-10.58, 6.88, -10.02, 7.28, FOUND_Y, FLOOR2_Y)   # Garage front center mullion pier
    add_collider(-6.60, 6.88, -5.80, 7.28, FOUND_Y, FLOOR2_Y)     # Garage front east pier
    add_collider(-14.80, -7.60, -5.80, 7.25, 3.12, FLOOR2_Y)      # Garage lintel & ceiling slab
    add_collider(-5.8, -8.4, 1.8, 6.22, FOUND_Y, FLOOR2_Y)      # Central lobby core
    add_collider(1.8, -8.4, 5.4, 7.60, FOUND_Y, PARAPET_Y)      # Double-height stone feature tower
    add_collider(5.4, -8.4, 14.4, 5.82, FOUND_Y, FLOOR2_Y)      # East glass living pavilion
    add_collider(-5.65, 8.75, -4.85, 9.55, GROUND_Y, 8.25)      # West portico column
    add_collider(1.75, 8.75, 2.55, 9.55, GROUND_Y, 8.25)        # East portico column


# ==============================================================================
#  3. Second Floor (Cantilevered White Stucco Volumes, Wrap Balconies, Louvers)
# ==============================================================================
def build_second_floor(b_stucco, b_stone, b_wood, b_metal, b_glass, b_interior, b_travertine, b_light):
    y0 = FLOOR2_Y
    y1 = ROOF_Y

    # --- A. Cantilevered Floor Slab, Dark Fascia & Cedar Soffits ---
    # Main second-floor slab projecting over garage & east living wing
    b_metal.add_box(-15.2, y0 - 0.12, -8.6, 14.8, y0 + 0.28, 8.0)
    # Warm cedar underside soffit panels on overhangs
    b_wood.add_box(-15.1, y0 - 0.16, 6.8, -5.6, y0 - 0.10, 7.95)
    b_wood.add_box(5.4, y0 - 0.16, 5.6, 14.7, y0 - 0.10, 7.95)
    # Subtle warm linear LED architectural cove strip under front cantilevers
    b_light.add_box(-14.9, y0 - 0.15, 7.82, -5.9, y0 - 0.11, 7.88)
    b_light.add_box(5.6, y0 - 0.15, 7.82, 14.5, y0 - 0.11, 7.88)

    # --- B. Upper-Floor Stucco Volumes ---
    # West Master/Guest Wing (x in [-15.2, -5.6], z in [-8.4, +6.6]) — cantilevered 0.4m past garage west wall!
    b_stucco.add_box(-15.2, y0 + 0.25, -8.4, -5.6, y1, 6.6)
    # Central Gallery / Double-Height Stair Atrium (x in [-5.6, +1.8], z in [-8.4, +6.4])
    b_stucco.add_box(-5.6, y0 + 0.25, -8.4, 1.8, y1, 6.4)
    # East Master Suite Wing (x in [+5.4, +14.6], z in [-8.4, +6.2])
    b_stucco.add_box(5.4, y0 + 0.25, -8.4, 14.6, y1, 6.2)

    # --- C. Upper-Floor Panoramic Recessed Glazing ---
    # Front (+Z) West Wing panoramic balcony doors
    add_recessed_window_z(b_metal, b_glass, b_interior, -14.2, -6.4, y0 + 0.30, y1 - 0.35, 6.62, facing=+1, recess=0.32, cols=4)
    # Front (+Z) Central Double-Height Gallery Window above portico
    add_recessed_window_z(b_metal, b_glass, b_interior, -4.8, 1.2, y0 + 0.35, y1 - 0.35, 6.42, facing=+1, recess=0.30, cols=3, transom_y=7.05)
    # Front (+Z) East Master Suite panoramic balcony doors
    add_recessed_window_z(b_metal, b_glass, b_interior, 6.0, 13.8, y0 + 0.30, y1 - 0.35, 6.22, facing=+1, recess=0.32, cols=4)

    # West Facade (-X = -15.2, facing entrance gate)
    add_recessed_window_x(b_metal, b_glass, b_interior, -6.8, -0.8, y0 + 0.55, y1 - 0.45, -15.22, facing=-1, recess=0.30, cols=3)
    # Signature vertical cedar wood architectural screen wrapping upper-west front corner
    for i in range(18):
        lz = 0.6 + i * 0.32
        b_wood.add_box(-15.36, y0 + 0.30, lz - 0.04, -15.16, y1 - 0.15, lz + 0.04)

    # East Facade (+X = +14.6)
    add_recessed_window_x(b_metal, b_glass, b_interior, -6.8, 4.8, y0 + 0.35, y1 - 0.40, 14.62, facing=+1, recess=0.32, cols=5)

    # --- D. Wide Front Balconies with Frameless Glass Railings ---
    # West Balcony Deck (x in [-15.1, -5.6], z in [+6.6, +8.0])
    b_travertine.add_box(-15.1, y0 + 0.25, 6.6, -5.6, y0 + 0.34, 7.95)
    add_glass_railing_z(b_metal, b_glass, -15.05, -5.65, y0 + 0.34, 7.90, height=1.10, posts=4)
    add_glass_railing_x(b_metal, b_glass, 6.6, 7.90, y0 + 0.34, -15.05, height=1.10, posts=1)

    # East Master Balcony Deck (x in [+5.4, +14.7], z in [+6.2, +8.0])
    b_travertine.add_box(5.4, y0 + 0.25, 6.2, 14.7, y0 + 0.34, 7.95)
    add_glass_railing_z(b_metal, b_glass, 5.45, 14.65, y0 + 0.34, 7.90, height=1.10, posts=4)
    add_glass_railing_x(b_metal, b_glass, 6.2, 7.90, y0 + 0.34, 14.65, height=1.10, posts=1)

    # --- E. Monumental Roof Overhang & Double-Height Portico Canopy ---
    # Main upper cantilevered roof slab with crisp dark anthracite edge band
    b_stucco.add_box(-15.4, y1 - 0.10, -8.8, 15.0, y1 + 0.22, 8.5)
    b_metal.add_box(-15.45, y1 - 0.14, -8.85, 15.05, y1 + 0.26, -8.75)
    b_metal.add_box(-15.45, y1 - 0.14, 8.45, 15.05, y1 + 0.26, 8.55)
    b_metal.add_box(-15.45, y1 - 0.14, -8.85, -15.35, y1 + 0.26, 8.55)
    b_metal.add_box(14.95, y1 - 0.14, -8.85, 15.05, y1 + 0.26, 8.55)

    # Projecting Double-Height Entrance Portico Canopy (reaching z = +9.85!)
    b_stucco.add_box(-5.8, y1 - 0.25, 6.4, 5.5, y1 + 0.25, 9.85)
    b_metal.add_box(-5.85, y1 - 0.28, 9.75, 5.55, y1 + 0.28, 9.88)
    # Warm cedar slatted ceiling under the grand entrance canopy & balcony ceilings
    b_wood.add_box(-5.7, y1 - 0.30, 6.4, 5.4, y1 - 0.24, 9.72)
    b_wood.add_box(-15.2, y1 - 0.16, 6.5, -5.8, y1 - 0.10, 8.4)
    b_wood.add_box(5.5, y1 - 0.16, 6.1, 14.8, y1 - 0.10, 8.4)

    # Recessed warm downlights under entrance canopy
    for lx in (-4.0, -1.6, 0.8, 3.4):
        b_light.add_box(lx - 0.16, y1 - 0.32, 8.20, lx + 0.16, y1 - 0.29, 8.52)

    # Upper-floor colliders
    add_collider(-15.2, -8.4, 14.6, 8.0, FLOOR2_Y, ROOF_Y)


# ==============================================================================
#  4. Rear Facade Details (-Z = -8.4)
# ==============================================================================
def build_rear_facade(b_stone, b_metal, b_glass, b_interior, b_light):
    # Ground floor rear panoramic windows
    add_recessed_window_z(b_metal, b_glass, b_interior, -13.2, -7.2, TERRACE_Y + 0.30, FLOOR2_Y - 0.40, -7.62, facing=-1, recess=0.26, cols=3)
    add_recessed_window_z(b_metal, b_glass, b_interior, -4.4, 4.0, TERRACE_Y + 0.12, FLOOR2_Y - 0.30, -8.42, facing=-1, recess=0.30, cols=4)
    add_recessed_window_z(b_metal, b_glass, b_interior, 6.2, 13.4, TERRACE_Y + 0.12, FLOOR2_Y - 0.30, -8.42, facing=-1, recess=0.30, cols=3)

    # Second floor rear panoramic windows
    add_recessed_window_z(b_metal, b_glass, b_interior, -13.8, -6.8, FLOOR2_Y + 0.40, ROOF_Y - 0.40, -8.42, facing=-1, recess=0.30, cols=3)
    add_recessed_window_z(b_metal, b_glass, b_interior, -4.4, 4.0, FLOOR2_Y + 0.40, ROOF_Y - 0.40, -8.42, facing=-1, recess=0.30, cols=4)
    add_recessed_window_z(b_metal, b_glass, b_interior, 6.2, 13.4, FLOOR2_Y + 0.40, ROOF_Y - 0.40, -8.42, facing=-1, recess=0.30, cols=3)

    # Rear dark-stone accent pier tying both floors together
    b_stone.add_box(4.2, TERRACE_Y, -8.62, 5.8, PARAPET_Y, -8.35)
    # Rear warm sconces
    for rx in (-5.6, 5.0, 14.0):
        add_wall_sconce(b_metal, b_light, rx, 2.35, -8.45, 'z', -1)


# ==============================================================================
#  5. Rooftop Terrace, Penthouse Lounge, Timber Pergola & Screened HVAC
# ==============================================================================
def build_rooftop_terrace(b_stucco, b_stone, b_travertine, b_wood, b_metal,
                          b_glass, b_interior, b_cushion, b_light):
    y_deck = ROOF_Y + 0.22
    y_par = PARAPET_Y

    # Travertine rooftop terrace surface
    b_travertine.add_box(-15.0, y_deck - 0.04, -8.4, 14.6, y_deck + 0.04, 8.1)

    # Perimeter white stucco parapet wall (rear, west, east) with dark metal coping cap
    pt = 0.34
    # Rear parapet
    b_stucco.add_box(-15.2, y_deck, -8.6, 14.8, y_par, -8.6 + pt)
    b_metal.add_box(-15.24, y_par, -8.64, 14.84, y_par + 0.08, -8.6 + pt + 0.04)
    # West parapet
    b_stucco.add_box(-15.2, y_deck, -8.6, -15.2 + pt, y_par, 6.2)
    b_metal.add_box(-15.24, y_par, -8.64, -15.2 + pt + 0.04, y_par + 0.08, 6.24)
    # East parapet
    b_stucco.add_box(14.8 - pt, y_deck, -8.6, 14.8, y_par, 6.2)
    b_metal.add_box(14.8 - pt - 0.04, y_par, -8.64, 14.84, y_par + 0.08, 6.24)

    # Front Rooftop Viewing Terrace: sleek frameless glass balustrades
    add_glass_railing_z(b_metal, b_glass, -14.8, 1.8, y_deck + 0.04, 8.10, height=1.08, posts=7)
    add_glass_railing_z(b_metal, b_glass, 5.4, 14.5, y_deck + 0.04, 8.10, height=1.08, posts=4)
    add_glass_railing_x(b_metal, b_glass, 6.2, 8.10, y_deck + 0.04, -14.8, height=1.08, posts=1)
    add_glass_railing_x(b_metal, b_glass, 6.2, 8.10, y_deck + 0.04, 14.5, height=1.08, posts=1)

    # --- A. Rooftop Penthouse / Stair Bulkhead Pavilion (x in [-6.2, +2.6], z in [-7.6, -1.8]) ---
    b_stucco.add_box(-6.2, y_deck, -7.6, 2.6, PENTHOUSE_Y - 0.25, -1.8)
    # Cantilevered dark-rimmed penthouse roof cap with cedar soffit
    b_metal.add_box(-6.6, PENTHOUSE_Y - 0.25, -8.0, 3.0, PENTHOUSE_Y, -1.0)
    b_wood.add_box(-6.5, PENTHOUSE_Y - 0.29, -7.9, 2.9, PENTHOUSE_Y - 0.24, -1.1)
    # Front glass sliding doors opening from penthouse onto rooftop terrace
    add_recessed_window_z(b_metal, b_glass, b_interior, -5.6, 2.0, y_deck + 0.08, PENTHOUSE_Y - 0.35, -1.78, facing=+1, recess=0.25, cols=4)

    # --- B. Rooftop Timber Pergola & Chill-Out Lounge (x in [+4.4, +13.0], z in [-6.2, +4.2]) ---
    py_top = y_deck + 2.35
    # 6 slim dark steel posts
    for px in (4.5, 12.9):
        for pz in (-6.1, -0.9, 4.1):
            b_metal.add_box(px - 0.09, y_deck, pz - 0.09, px + 0.09, py_top, pz + 0.09)
    # Perimeter steel pergola beams
    b_metal.add_box(4.4, py_top - 0.16, -6.2, 4.6, py_top + 0.04, 4.2)
    b_metal.add_box(12.8, py_top - 0.16, -6.2, 13.0, py_top + 0.04, 4.2)
    b_metal.add_box(4.4, py_top - 0.16, -6.2, 13.0, py_top + 0.04, -6.0)
    b_metal.add_box(4.4, py_top - 0.16, 4.0, 13.0, py_top + 0.04, 4.2)
    # 18 warm cedar overhead louver rafters
    for i in range(18):
        rz = -5.8 + i * 0.56
        b_wood.add_box(4.55, py_top - 0.14, rz - 0.04, 12.85, py_top + 0.02, rz + 0.04)

    # Built-in L-shaped Rooftop Lounge Sofa + Fire-Pit Coffee Table
    # Base plinth
    b_stucco.add_box(6.0, y_deck, -4.8, 11.4, y_deck + 0.42, -3.7)
    b_stucco.add_box(10.3, y_deck, -4.8, 11.4, y_deck + 0.42, 1.4)
    # Plush cream seat & back cushions
    b_cushion.add_box(6.1, y_deck + 0.42, -4.7, 11.3, y_deck + 0.60, -3.75)
    b_cushion.add_box(6.1, y_deck + 0.60, -4.75, 11.3, y_deck + 0.98, -4.45)
    b_cushion.add_box(10.35, y_deck + 0.42, -3.75, 11.3, y_deck + 0.60, 1.35)
    b_cushion.add_box(11.0, y_deck + 0.60, -4.45, 11.3, y_deck + 0.98, 1.35)
    # Dark stone fire-pit table with warm glowing ember strip
    b_stone.add_box(7.0, y_deck, -2.2, 9.2, y_deck + 0.44, -0.6)
    b_light.add_box(7.45, y_deck + 0.42, -1.55, 8.75, y_deck + 0.48, -1.25)

    # --- C. Screened Rooftop HVAC / AC Mechanical Bay (x in [-13.8, -8.2], z in [-7.4, -3.4]) ---
    # Louvered dark metal mechanical privacy screen
    b_metal.add_box(-13.8, y_deck, -3.45, -8.2, y_deck + 1.25, -3.35)
    b_metal.add_box(-8.25, y_deck, -7.4, -8.15, y_deck + 1.25, -3.35)
    # Two realistic HVAC condenser units inside the screened bay
    for hx in (-12.6, -10.0):
        b_metal.add_box(hx - 0.85, y_deck, -6.2, hx + 0.85, y_deck + 0.92, -4.6)
        b_interior.add_cylinder(hx, -5.4, y_deck + 0.90, y_deck + 0.96, 0.55, segs=16)

    # Rooftop penthouse collider
    add_collider(-6.2, -7.6, 2.6, -1.8, ROOF_Y, PENTHOUSE_Y)


# ==============================================================================
#  Preview Renders (Clean Daylight 3/4 Hero + Opposite Rear/East Angle)
# ==============================================================================
def render_previews(out_dir):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 10
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 1
    scene.cycles.transparent_max_bounces = 2
    scene.render.resolution_x = 800
    scene.render.resolution_y = 450
    scene.render.image_settings.file_format = 'PNG'

    # Bright warm coastal sunlight
    sun_d = bpy.data.lights.new("PreviewSun", type='SUN')
    sun_d.energy = 3.8
    sun_d.color = (1.0, 0.95, 0.86)
    sun = bpy.data.objects.new("PreviewSun", sun_d)
    sun.rotation_euler = (math.radians(48), math.radians(15), math.radians(-35))
    bpy.context.scene.collection.objects.link(sun)

    # Soft sky environment
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = next((n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg:
        bg.inputs['Color'].default_value = (0.50, 0.70, 0.92, 1.0)
        bg.inputs['Strength'].default_value = 0.85

    # Temporary ground plane for realistic contact shadows during preview render
    bpy.ops.mesh.primitive_plane_add(size=120, location=(0, 0, -0.02))
    gnd = bpy.context.active_object
    gnd_mat = make_pbr_mat("PreviewGround", base_color=(0.28, 0.34, 0.22), roughness=0.92)
    gnd.data.materials.append(gnd_mat)

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 32
    cam_d.clip_end = 500
    cam = bpy.data.objects.new("PreviewCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    scene.camera = cam

    views = [
        ("casa_anuel_front_hero.png", t2b(-22.0, 12.5, 29.0), t2b(0.0, 4.2, 1.0)),
        ("casa_anuel_east_pool_roof.png", t2b(26.0, 15.5, 22.0), t2b(1.5, 4.5, 0.5)),
    ]
    os.makedirs(out_dir, exist_ok=True)
    for fname, pos, tgt in views:
        cam.location = pos
        cam.rotation_euler = (tgt - pos).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, fname)
        bpy.ops.render.render(write_still=True)
        print(f"Rendered preview -> {scene.render.filepath}")

    # Cleanup preview-only objects
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)
    bpy.data.objects.remove(gnd, do_unlink=True)


# ==============================================================================
#  Main Build Pipeline
# ==============================================================================
def build_casa_anuel():
    generate_textures.generate_all(TEX_DIR)
    clear_scene()

    col_root = bpy.data.collections.new("Casa_de_Anuel")
    bpy.context.scene.collection.children.link(col_root)

    # Luxury Modern Architectural PBR Materials
    mat_stucco = make_pbr_mat("Mat_White_Stucco", prefix="stucco", roughness=0.78, normal_strength=0.65)
    mat_stone = make_pbr_mat("Mat_Dark_Stone", prefix="stone", roughness=0.76, normal_strength=1.25)
    mat_travertine = make_pbr_mat("Mat_Travertine", prefix="travertine", roughness=0.58, normal_strength=0.85)
    mat_wood = make_pbr_mat("Mat_Cedar_Wood", prefix="wood", roughness=0.52, normal_strength=0.95)
    mat_concrete = make_pbr_mat("Mat_Concrete", prefix="concrete", roughness=0.82, normal_strength=0.75)
    mat_water = make_pbr_mat("Mat_Pool_Water", prefix="water", metallic=0.05, roughness=0.08,
                             normal_strength=0.7, emission=(0.06, 0.42, 0.55), emission_strength=0.45)
    mat_metal = make_pbr_mat("Mat_Dark_Aluminum", base_color=(0.09, 0.10, 0.11), metallic=0.78, roughness=0.34)
    mat_bronze = make_pbr_mat("Mat_Brushed_Bronze", base_color=(0.56, 0.43, 0.25), metallic=0.88, roughness=0.28)
    mat_glass = make_pbr_mat("Mat_Tinted_Glass", base_color=(0.06, 0.14, 0.22), metallic=0.25,
                             roughness=0.06, alpha=0.68, double_sided=True)
    mat_interior = make_pbr_mat("Mat_Interior_Shadow", base_color=(0.05, 0.06, 0.08), roughness=0.92)
    mat_cushion = make_pbr_mat("Mat_Lounge_Cushion", base_color=(0.90, 0.87, 0.80), roughness=0.88)
    mat_foliage = make_pbr_mat("Mat_Planter_Hedge", base_color=(0.14, 0.29, 0.11), roughness=0.85)
    mat_light = make_pbr_mat("Mat_AccentLight_Emissive", base_color=(1.0, 0.90, 0.68), roughness=0.2,
                             emission=(1.0, 0.80, 0.45), emission_strength=3.0)

    # Mesh Buckets (grouped by material -> ultra-low draw calls in Three.js)
    b_stucco = MeshBucket("Casa_White_Stucco", mat_stucco, uv_scale=0.28)
    b_stone = MeshBucket("Casa_Dark_Stone", mat_stone, uv_scale=0.36)
    b_travertine = MeshBucket("Casa_Travertine_Deck", mat_travertine, uv_scale=0.32)
    b_wood = MeshBucket("Casa_Cedar_Wood", mat_wood, uv_scale=0.48)
    b_concrete = MeshBucket("Casa_Concrete_Driveway", mat_concrete, uv_scale=0.24)
    b_water = MeshBucket("Casa_Pool_Water", mat_water, uv_scale=0.35)
    b_metal = MeshBucket("Casa_Dark_Aluminum", mat_metal, uv_scale=0.5)
    b_bronze = MeshBucket("Casa_Brushed_Bronze", mat_bronze, uv_scale=0.5)
    b_glass = MeshBucket("Casa_Tinted_Glass", mat_glass, uv_scale=0.5)
    b_interior = MeshBucket("Casa_Interior_Backing", mat_interior, uv_scale=0.5)
    b_cushion = MeshBucket("Casa_Lounge_Cushions", mat_cushion, uv_scale=0.5)
    b_foliage = MeshBucket("Casa_Planter_Foliage", mat_foliage, uv_scale=0.6, smooth=True)
    b_light = MeshBucket("Casa_AccentLight_Emissive", mat_light, uv_scale=1.0)

    # Build all architectural assemblies
    build_foundation_and_terrace(b_stone, b_concrete, b_travertine, b_metal,
                                 b_glass, b_water, b_wood, b_cushion, b_foliage, b_light)
    build_ground_floor(b_stucco, b_stone, b_wood, b_metal, b_glass, b_interior, b_bronze, b_light, b_concrete)
    build_second_floor(b_stucco, b_stone, b_wood, b_metal, b_glass, b_interior, b_travertine, b_light)
    build_rear_facade(b_stone, b_metal, b_glass, b_interior, b_light)
    build_rooftop_terrace(b_stucco, b_stone, b_travertine, b_wood, b_metal,
                          b_glass, b_interior, b_cushion, b_light)

    buckets = [b_stucco, b_stone, b_travertine, b_wood, b_concrete, b_water,
               b_metal, b_bronze, b_glass, b_interior, b_cushion, b_foliage, b_light]
    for bk in buckets:
        bk.finalize(col_root)

    # Compute exact Three.js bounds & stats
    objs = [o for o in col_root.all_objects if o.type == 'MESH']
    total_tris = 0
    min_b = Vector((1e9, 1e9, 1e9))
    max_b = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            min_b.x, min_b.y, min_b.z = min(min_b.x, wc.x), min(min_b.y, wc.y), min(min_b.z, wc.z)
            max_b.x, max_b.y, max_b.z = max(max_b.x, wc.x), max(max_b.y, wc.y), max(max_b.z, wc.z)

    # Convert Blender (x, y=-z_three, z=y_three) back to Three.js bounds
    tx_min, tx_max = round(min_b.x, 3), round(max_b.x, 3)
    ty_min, ty_max = round(min_b.z, 3), round(max_b.z, 3)
    tz_min, tz_max = round(-max_b.y, 3), round(-min_b.y, 3)
    META["bounds"] = {
        "min": [tx_min, ty_min, tz_min],
        "max": [tx_max, ty_max, tz_max],
        "size": [round(tx_max - tx_min, 3), round(ty_max - ty_min, 3), round(tz_max - tz_min, 3)],
        "meshes": len(objs),
        "triangles": total_tris,
    }
    print(f"Casa de Anuel built! Meshes: {len(objs)} | Tris: {total_tris:,} | "
          f"Three.js Size: X={tx_max - tx_min:.2f}m, Y={ty_max - ty_min:.2f}m, Z={tz_max - tz_min:.2f}m | "
          f"X=[{tx_min}, {tx_max}], Y=[{ty_min}, {ty_max}], Z=[{tz_min}, {tz_max}]")

    # Save .blend (with packed textures)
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

    # Render clean verification previews if requested
    if "--render-previews" in sys.argv:
        preview_dir = os.path.join(SCRIPT_DIR, "previews")
        for arg in sys.argv:
            if arg.startswith("--preview-dir="):
                preview_dir = arg.split("=", 1)[1]
        render_previews(preview_dir)


if __name__ == "__main__":
    build_casa_anuel()
