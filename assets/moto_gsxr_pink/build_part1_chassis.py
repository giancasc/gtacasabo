"""
Part 1: Shared utilities, Materials, Wheels, Brakes, USD Forks, Frame, Swingarm & Rear Suspension
for the Pink Suzuki GSX-R Custom Sportbike (Blender 3.6).

Coordinate System (GTA Casabo / glTF Y-up compatible):
  - Forward: -Y   |  Back: +Y
  - Up:      +Z   |  Ground: Z = 0.0
  - Left:    +X   |  Right: -X (Exhaust side = -X, Chain/Sprocket side = +X)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

TEX_DIR = r"c:\Users\GABI\Documents\Gta casabo\assets\moto_gsxr_pink\textures"

# Shared livery UV projection bounds (must match generate_textures.py)
UV_Y_MIN = -0.92
UV_Y_MAX =  1.08
UV_Z_MIN =  0.10
UV_Z_MAX =  1.10

# Key dimensional constants (meters)
FRONT_Y = -0.700
FRONT_Z =  0.300
FRONT_R =  0.300
FRONT_RIM_R = 0.214
FRONT_W =  0.122

REAR_Y =  0.700
REAR_Z =  0.315
REAR_R =  0.315
REAR_RIM_R = 0.214
REAR_W =  0.192

FORK_RAKE_DEG = 23.5
FORK_HALF_X = 0.102


# ==============================================================================
#  Utilities
# ==============================================================================
def pchip(pts, x):
    pts = sorted(pts, key=lambda p: p[0])
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    n = len(xs)
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1 = 2 * h[i] + h[i - 1]
            w2 = h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    m[0] = ((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1])
    if m[0] * d[0] <= 0:
        m[0] = 0.0
    elif abs(m[0]) > 3 * abs(d[0]):
        m[0] = 3 * d[0]
    m[-1] = ((2 * h[-1] + h[-2]) * d[-1] - h[-1] * d[-2]) / (h[-1] + h[-2])
    if m[-1] * d[-1] <= 0:
        m[-1] = 0.0
    elif abs(m[-1]) > 3 * abs(d[-1]):
        m[-1] = 3 * d[-1]
    lo, hi = 0, n - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if xs[mid] <= x:
            lo = mid
        else:
            hi = mid
    t = (x - xs[lo]) / h[lo]
    t2 = t * t
    t3 = t2 * t
    return (
        (2 * t3 - 3 * t2 + 1) * ys[lo]
        + (t3 - 2 * t2 + t) * h[lo] * m[lo]
        + (-2 * t3 + 3 * t2) * ys[hi]
        + (t3 - t2) * h[lo] * m[hi]
    )


def smoothstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def ensure_collection(name, parent=None):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def set_in(node, name, val):
    if name in node.inputs:
        node.inputs[name].default_value = val


def load_image(filepath, colorspace='sRGB'):
    name = os.path.basename(filepath)
    if name in bpy.data.images:
        img = bpy.data.images[name]
        img.reload()
    else:
        img = bpy.data.images.load(filepath)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def finish_mesh(bm, name, col, mat=None, smooth=True, auto_smooth_deg=42.0, location=(0, 0, 0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(auto_smooth_deg)
    ob = bpy.data.objects.new(name, me)
    ob.location = location
    col.objects.link(ob)
    if mat is not None:
        if isinstance(mat, list):
            for m in mat:
                ob.data.materials.append(m)
        else:
            ob.data.materials.append(mat)
    return ob


def apply_side_livery_uv(ob):
    """Assign world-space side-projection UVs (U=Y, V=Z) for seamless flame livery."""
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv_layer = me.uv_layers.active.data
    mw = ob.matrix_world
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = mw @ me.vertices[me.loops[li].vertex_index].co
            u = (v.y - UV_Y_MIN) / (UV_Y_MAX - UV_Y_MIN)
            vv = (v.z - UV_Z_MIN) / (UV_Z_MAX - UV_Z_MIN)
            uv_layer[li].uv = (u, vv)


def create_tube_along_points(bm, pts, radii, segs=16, cap_start=True, cap_end=True, mat_idx=0):
    """Build a smooth variable-radius tube along a 3D polyline inside an existing bmesh."""
    pts = [Vector(p) for p in pts]
    if isinstance(radii, (int, float)):
        radii = [float(radii)] * len(pts)
    n = len(pts)
    rings = []

    prev_n = None
    for i in range(n):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = ((pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized())
            if t.length < 1e-6:
                t = (pts[i + 1] - pts[i - 1]).normalized()
            else:
                t.normalize()

        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            norm = t.cross(ref).normalized()
        else:
            norm = prev_n - t * prev_n.dot(t)
            if norm.length < 1e-5:
                ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                norm = t.cross(ref).normalized()
            else:
                norm.normalize()
        binorm = t.cross(norm).normalized()
        prev_n = norm

        r = radii[i]
        rx, ry = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            p = pts[i] + norm * (math.cos(ang) * rx) + binorm * (math.sin(ang) * ry)
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            s1 = (s + 1) % segs
            try:
                f = bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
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
    return rings


def add_cylinder(bm, p0, p1, r0, r1=None, segs=24, cap=True, mat_idx=0):
    if r1 is None:
        r1 = r0
    return create_tube_along_points(bm, [p0, p1], [r0, r1], segs=segs, cap_start=cap, cap_end=cap, mat_idx=mat_idx)


def add_box(bm, center, size, rot_euler=(0, 0, 0), bevel=0.0, mat_idx=0):
    mat = Matrix.Translation(Vector(center)) @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret['verts']
    for v in verts:
        for f in v.link_faces:
            f.material_index = mat_idx
    if bevel > 0.0:
        edges = list({e for v in verts for e in v.link_edges})
        res = bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
        for f in res.get('faces', []):
            f.material_index = mat_idx
    return verts


# ==============================================================================
#  Material Library
# ==============================================================================
def build_materials():
    mats = {}

    def make_pbr(name, color, metallic=0.0, roughness=0.4, clearcoat=0.0, cc_rough=0.06,
                 ior=1.45, alpha=1.0, transmission=0.0, emission=None, em_str=0.0, blend='OPAQUE'):
        if name in bpy.data.materials:
            bpy.data.materials.remove(bpy.data.materials[name])
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        set_in(bsdf, 'Base Color', (*color, 1.0))
        set_in(bsdf, 'Metallic', metallic)
        set_in(bsdf, 'Roughness', roughness)
        set_in(bsdf, 'Clearcoat', clearcoat)
        set_in(bsdf, 'Clearcoat Roughness', cc_rough)
        set_in(bsdf, 'IOR', ior)
        set_in(bsdf, 'Alpha', alpha)
        set_in(bsdf, 'Transmission', transmission)
        if emission is not None:
            set_in(bsdf, 'Emission', (*emission, 1.0))
            set_in(bsdf, 'Emission Strength', em_str)
        m.diffuse_color = (*color, alpha)
        if blend != 'OPAQUE':
            m.blend_method = blend
            m.shadow_method = 'NONE' if blend == 'BLEND' else 'OPAQUE'
            m.use_backface_culling = False
        mats[name] = m
        return m

    # 1. Pink Metallic Flame Livery (Texture-driven)
    m_livery = make_pbr('Mat_Pink_Flame_Livery', (0.86, 0.34, 0.56), metallic=0.35, roughness=0.14, clearcoat=1.0, cc_rough=0.04)
    nt = m_livery.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    tex_alb = nt.nodes.new('ShaderNodeTexImage')
    tex_alb.image = load_image(os.path.join(TEX_DIR, 'gsxr_pink_livery_albedo.png'), 'sRGB')
    tex_alb.extension = 'EXTEND'
    nt.links.new(tex_alb.outputs['Color'], bsdf.inputs['Base Color'])

    tex_met = nt.nodes.new('ShaderNodeTexImage')
    tex_met.image = load_image(os.path.join(TEX_DIR, 'gsxr_pink_livery_metallic.png'), 'Non-Color')
    tex_met.extension = 'EXTEND'
    nt.links.new(tex_met.outputs['Color'], bsdf.inputs['Metallic'])

    tex_rgh = nt.nodes.new('ShaderNodeTexImage')
    tex_rgh.image = load_image(os.path.join(TEX_DIR, 'gsxr_pink_livery_roughness.png'), 'Non-Color')
    tex_rgh.extension = 'EXTEND'
    nt.links.new(tex_rgh.outputs['Color'], bsdf.inputs['Roughness'])

    # 2. Solid Pearl Pink (front fender, tank top, tail hump top — exact match to livery base!)
    make_pbr('Mat_Pink_Solid', (0.76, 0.17, 0.40), metallic=0.34, roughness=0.12, clearcoat=1.0, cc_rough=0.04)

    # 3. Chrome / Polished Aluminum (3-spoke wheels, fork stanchions, bar ends, headlight reflector)
    make_pbr('Mat_Chrome', (0.94, 0.95, 0.97), metallic=0.98, roughness=0.06)
    make_pbr('Mat_Alloy_Silver', (0.78, 0.80, 0.83), metallic=0.92, roughness=0.20)
    make_pbr('Mat_Brake_Rotor', (0.64, 0.66, 0.69), metallic=0.92, roughness=0.22)

    # 4. Anodized Gold (USD fork upper tubes, radial brake calipers, rotor buttons)
    make_pbr('Mat_Fork_Gold', (0.78, 0.50, 0.11), metallic=0.94, roughness=0.16, clearcoat=0.35)
    make_pbr('Mat_Caliper_Gold', (0.66, 0.44, 0.11), metallic=0.88, roughness=0.24)

    # 5. Satin Black Frame, Swingarm, Engine, Plastics
    make_pbr('Mat_Frame_Black', (0.022, 0.023, 0.026), metallic=0.55, roughness=0.30)
    make_pbr('Mat_Engine_Black', (0.016, 0.017, 0.020), metallic=0.45, roughness=0.36)
    make_pbr('Mat_Plastic_Black', (0.014, 0.015, 0.018), metallic=0.06, roughness=0.40)
    make_pbr('Mat_Dark_Cavity', (0.004, 0.004, 0.005), metallic=0.0, roughness=0.85)
    make_pbr('Mat_Rubber_Grip', (0.012, 0.012, 0.014), metallic=0.0, roughness=0.75)

    # 6. Tire Rubber with curved sport tread bump
    m_tire = make_pbr('Mat_Tire_Rubber', (0.012, 0.013, 0.015), metallic=0.0, roughness=0.58)
    nt = m_tire.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t_tread = nt.nodes.new('ShaderNodeTexImage')
    t_tread.image = load_image(os.path.join(TEX_DIR, 'gsxr_tire_tread_bump.png'), 'Non-Color')
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.35
    bump.inputs['Distance'].default_value = 0.004
    nt.links.new(t_tread.outputs['Color'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    # 7. Quilted Black Leather Seat
    m_seat = make_pbr('Mat_Seat_Quilted', (0.028, 0.029, 0.033), metallic=0.0, roughness=0.48, clearcoat=0.12)
    nt = m_seat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t_seat = nt.nodes.new('ShaderNodeTexImage')
    t_seat.image = load_image(os.path.join(TEX_DIR, 'gsxr_seat_quilted_bump.png'), 'Non-Color')
    sbump = nt.nodes.new('ShaderNodeBump')
    sbump.inputs['Strength'].default_value = 0.65
    sbump.inputs['Distance'].default_value = 0.006
    nt.links.new(t_seat.outputs['Color'], sbump.inputs['Height'])
    nt.links.new(sbump.outputs['Normal'], bsdf.inputs['Normal'])

    # 8. Carbon Fiber Exhaust Canister
    m_carb = make_pbr('Mat_Carbon_Fiber', (0.04, 0.042, 0.046), metallic=0.25, roughness=0.28, clearcoat=0.6, cc_rough=0.12)
    nt = m_carb.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tc_alb = nt.nodes.new('ShaderNodeTexImage')
    tc_alb.image = load_image(os.path.join(TEX_DIR, 'gsxr_carbon_albedo.png'), 'sRGB')
    tc_bmp = nt.nodes.new('ShaderNodeTexImage')
    tc_bmp.image = load_image(os.path.join(TEX_DIR, 'gsxr_carbon_bump.png'), 'Non-Color')
    cbump = nt.nodes.new('ShaderNodeBump')
    cbump.inputs['Strength'].default_value = 0.25
    cbump.inputs['Distance'].default_value = 0.002
    nt.links.new(tc_alb.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tc_bmp.outputs['Color'], cbump.inputs['Height'])
    nt.links.new(cbump.outputs['Normal'], bsdf.inputs['Normal'])

    # 9. Exhaust Titanium / Heated Stainless Pipe
    make_pbr('Mat_Exhaust_Steel', (0.58, 0.50, 0.42), metallic=0.92, roughness=0.24)
    make_pbr('Mat_Chain_Steel', (0.14, 0.13, 0.12), metallic=0.85, roughness=0.38)

    # 10. Smoked Windscreen, Clear Lenses, Mirrors & Lights
    make_pbr('Mat_Windscreen_Smoked', (0.04, 0.04, 0.05), metallic=0.05, roughness=0.04,
             clearcoat=1.0, alpha=0.56, ior=1.52, blend='BLEND')
    make_pbr('Mat_Glass_Clear', (0.96, 0.98, 1.0), metallic=0.0, roughness=0.02,
             clearcoat=1.0, alpha=0.14, transmission=0.95, ior=1.48, blend='BLEND')
    make_pbr('Mat_Headlight_LED', (1.0, 0.99, 0.96), metallic=0.0, roughness=0.1,
             emission=(1.0, 0.98, 0.92), em_str=3.2)
    make_pbr('Mat_Taillight_Clear', (0.85, 0.87, 0.90), metallic=0.1, roughness=0.12,
             clearcoat=0.8, emission=(0.75, 0.12, 0.14), em_str=0.45)
    make_pbr('Mat_Mirror_Glass', (0.88, 0.92, 0.95), metallic=0.99, roughness=0.02)
    make_pbr('Mat_Fluid_Cup', (0.88, 0.85, 0.72), metallic=0.0, roughness=0.25, alpha=0.85)
    make_pbr('Mat_LCD_Dash', (0.18, 0.28, 0.36), metallic=0.1, roughness=0.15,
             emission=(0.25, 0.55, 0.85), em_str=0.8)

    return mats


# ==============================================================================
#  Wheels, Tires & Brake Rotors (Suzuki 3-Spoke Polished Chrome)
# ==============================================================================
def build_sport_wheel(name, col, mats, center, outer_r, rim_r, width,
                      dual_disc=True, disc_r=0.155, disc_x=0.068, has_sprocket=False):
    """Build a complete spinning wheel centered at its axle (local origin = axle)."""
    bm = bmesh.new()
    # Material slot mapping on wheel mesh:
    # 0: Tire Rubber, 1: Chrome Rim, 2: Rotor Steel, 3: Frame Black (carrier/hub), 4: Gold (buttons), 5: Alloy Silver (sprocket)
    mat_list = [
        mats['Mat_Tire_Rubber'],
        mats['Mat_Chrome'],
        mats['Mat_Brake_Rotor'],
        mats['Mat_Frame_Black'],
        mats['Mat_Fork_Gold'],
        mats['Mat_Alloy_Silver'],
    ]

    uv_layer = bm.loops.layers.uv.new("UVMap")

    # 1. TIRE (Revolved cross-section with rounded sport crown)
    n_u = 64  # around wheel
    # Cross-section (x, r) from left rim bead over crown to right rim bead
    hw = width * 0.5
    rim_hw = width * 0.38
    prof = []
    n_p = 20
    for j in range(n_p + 1):
        s = j / n_p  # 0..1 across width
        ang = -math.pi * 0.5 + s * math.pi  # -pi/2 .. +pi/2
        # Rounded sportbike tire crown + slightly pinched sidewall at bead
        t_rad = rim_r - 0.004 + (outer_r - rim_r + 0.004) * (math.cos(ang) ** 0.72)
        t_x = math.sin(ang) * hw
        # Pull extreme ends in slightly to seat inside rim lip
        if j == 0:
            t_x, t_rad = -rim_hw, rim_r - 0.006
        elif j == n_p:
            t_x, t_rad = rim_hw, rim_r - 0.006
        elif j == 1:
            t_x, t_rad = -hw * 0.90, rim_r + (outer_r - rim_r) * 0.25
        elif j == n_p - 1:
            t_x, t_rad = hw * 0.90, rim_r + (outer_r - rim_r) * 0.25
        prof.append((t_x, t_rad, s))

    tire_rings = []
    for i in range(n_u):
        theta = 2.0 * math.pi * i / n_u
        cy, cz = math.cos(theta), math.sin(theta)
        ring = [bm.verts.new((px, cy * pr, cz * pr)) for (px, pr, _) in prof]
        tire_rings.append(ring)

    for i in range(n_u):
        i1 = (i + 1) % n_u
        u0 = i / n_u
        u1 = (i + 1) / n_u
        for j in range(len(prof) - 1):
            f = bm.faces.new((tire_rings[i][j], tire_rings[i1][j], tire_rings[i1][j + 1], tire_rings[i][j + 1]))
            f.material_index = 0
            v0, v1 = prof[j][2], prof[j + 1][2]
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    # 2. POLISHED CHROME RIM BARREL (deep lip + inner drop-center)
    rim_prof = [
        (-rim_hw * 1.08, rim_r + 0.006),
        (-rim_hw * 1.08, rim_r - 0.010),
        (-rim_hw * 0.85, rim_r - 0.016),
        (-rim_hw * 0.40, rim_r - 0.024),
        ( 0.0,           rim_r - 0.027),
        ( rim_hw * 0.40, rim_r - 0.024),
        ( rim_hw * 0.85, rim_r - 0.016),
        ( rim_hw * 1.08, rim_r - 0.010),
        ( rim_hw * 1.08, rim_r + 0.006),
        ( rim_hw * 0.94, rim_r + 0.006),
        ( rim_hw * 0.88, rim_r - 0.006),
        (-rim_hw * 0.88, rim_r - 0.006),
        (-rim_hw * 0.94, rim_r + 0.006),
    ]
    rim_rings = []
    for i in range(n_u):
        theta = 2.0 * math.pi * i / n_u
        cy, cz = math.cos(theta), math.sin(theta)
        rim_rings.append([bm.verts.new((px, cy * pr, cz * pr)) for (px, pr) in rim_prof])
    nr = len(rim_prof)
    for i in range(n_u):
        i1 = (i + 1) % n_u
        for j in range(nr):
            j1 = (j + 1) % nr
            f = bm.faces.new((rim_rings[i][j], rim_rings[i1][j], rim_rings[i1][j1], rim_rings[i][j1]))
            f.material_index = 1

    # 3. CENTRAL WHEEL HUB
    hub_hw = rim_hw * 0.95
    add_cylinder(bm, (-hub_hw, 0, 0), (hub_hw, 0, 0), 0.056, 0.056, segs=32, cap=True, mat_idx=1)
    add_cylinder(bm, (-hub_hw - 0.008, 0, 0), (hub_hw + 0.008, 0, 0), 0.022, 0.022, segs=20, cap=True, mat_idx=3)

    # 4. ICONIC SUZUKI 3-SPOKE SCULPTED CAST ALLOY SPOKES (curved hollow-cast look)
    for sp in range(3):
        base_ang = sp * (2.0 * math.pi / 3.0) + 0.35
        # Build each spoke as a tapered oval-section loft from hub to rim barrel with subtle graceful S-sweep
        spoke_steps = 8
        spoke_rings = []
        for k in range(spoke_steps + 1):
            t = k / spoke_steps
            rad = 0.046 + t * (rim_r - 0.018 - 0.046)
            # Slight graceful sweep angle
            ang = base_ang + 0.14 * math.sin(t * math.pi * 0.85)
            # Tapered width in tangential direction & axial thickness
            tang_w = (0.026 * (1.0 - t) + 0.019 * t) * (1.0 + 0.18 * (t ** 3))
            ax_w = (0.024 * (1.0 - t) + 0.015 * t)
            cy, cz = math.cos(ang), math.sin(ang)
            ty, tz = -math.sin(ang), math.cos(ang)
            center_pt = Vector((0.0, cy * rad, cz * rad))
            ring = []
            for s in range(10):
                a2 = 2.0 * math.pi * s / 10
                # Flattened teardrop/hex spoke cross section
                dx = math.cos(a2) * ax_w
                dt = math.sin(a2) * tang_w
                pt = center_pt + Vector((dx, ty * dt, tz * dt))
                ring.append(bm.verts.new(pt))
            spoke_rings.append(ring)
        for k in range(spoke_steps):
            for s in range(10):
                s1 = (s + 1) % 10
                f = bm.faces.new((spoke_rings[k][s], spoke_rings[k][s1], spoke_rings[k + 1][s1], spoke_rings[k + 1][s]))
                f.material_index = 1

    # 5. FLOATING DRILLED BRAKE ROTORS
    def add_brake_rotor(x_pos, r_out, is_front_floating=True):
        r_mid = r_out * 0.72
        r_in = 0.048
        thick = 0.0055
        # Outer stainless steel braking track (annular ring)
        n_d = 48
        for side_s in (-1, 1):
            pass
        ring_out_l, ring_out_r = [], []
        ring_mid_l, ring_mid_r = [], []
        for i in range(n_d):
            th = 2.0 * math.pi * i / n_d
            cy, cz = math.cos(th), math.sin(th)
            ring_out_l.append(bm.verts.new((x_pos + thick * 0.5, cy * r_out, cz * r_out)))
            ring_out_r.append(bm.verts.new((x_pos - thick * 0.5, cy * r_out, cz * r_out)))
            ring_mid_l.append(bm.verts.new((x_pos + thick * 0.5, cy * r_mid, cz * r_mid)))
            ring_mid_r.append(bm.verts.new((x_pos - thick * 0.5, cy * r_mid, cz * r_mid)))
        for i in range(n_d):
            i1 = (i + 1) % n_d
            for quad in [
                (ring_mid_l[i], ring_out_l[i], ring_out_l[i1], ring_mid_l[i1]),
                (ring_out_r[i], ring_mid_r[i], ring_mid_r[i1], ring_out_r[i1]),
                (ring_out_l[i], ring_out_r[i], ring_out_r[i1], ring_out_l[i1]),
                (ring_mid_r[i], ring_mid_l[i], ring_mid_l[i1], ring_mid_r[i1]),
            ]:
                f = bm.faces.new(quad)
                f.material_index = 2

        # Inner carrier spokes (dark anodized black carrier)
        n_arm = 6 if is_front_floating else 5
        for a in range(n_arm):
            th = 2.0 * math.pi * a / n_arm
            p0 = Vector((x_pos, math.cos(th) * r_in, math.sin(th) * r_in))
            p1 = Vector((x_pos, math.cos(th + 0.16) * (r_mid + 0.004), math.sin(th + 0.16) * (r_mid + 0.004)))
            add_cylinder(bm, p0, p1, 0.011, 0.009, segs=8, cap=True, mat_idx=3)

        # Gold floating bobbins (buttons) around r_mid
        if is_front_floating:
            for b in range(10):
                th = 2.0 * math.pi * b / 10
                by, bz = math.cos(th) * r_mid, math.sin(th) * r_mid
                add_cylinder(bm, (x_pos - 0.005, by, bz), (x_pos + 0.005, by, bz), 0.0075, 0.0075, segs=10, cap=True, mat_idx=4)

        # Simulated dark drilled cooling holes (tiny dark cylinders flush with surface)
        for h_i in range(18):
            th = 2.0 * math.pi * h_i / 18
            for rr_k, dth in [(0.80, 0.0), (0.87, 0.055), (0.93, 0.11)]:
                rr = r_out * rr_k
                hy, hz = math.cos(th + dth) * rr, math.sin(th + dth) * rr
                add_cylinder(bm, (x_pos - thick * 0.55, hy, hz), (x_pos + thick * 0.55, hy, hz),
                             0.0026, 0.0026, segs=6, cap=True, mat_idx=3)

    if dual_disc:
        add_brake_rotor(disc_x, disc_r, True)
        add_brake_rotor(-disc_x, disc_r, True)
    else:
        # Rear single brake disc on RIGHT side (-X)
        add_brake_rotor(-disc_x, disc_r, False)

    # 6. REAR SPROCKET on LEFT side (+X)
    if has_sprocket:
        sx = disc_x + 0.010
        sr = 0.112
        # Sprocket disc
        add_cylinder(bm, (sx - 0.004, 0, 0), (sx + 0.004, 0, 0), sr, sr, segs=40, cap=True, mat_idx=5)
        add_cylinder(bm, (sx - 0.005, 0, 0), (sx + 0.005, 0, 0), sr * 0.58, sr * 0.58, segs=24, cap=True, mat_idx=3)
        # Sprocket teeth
        for t_i in range(38):
            th = 2.0 * math.pi * t_i / 38
            p0 = Vector((sx, math.cos(th) * (sr - 0.002), math.sin(th) * (sr - 0.002)))
            p1 = Vector((sx, math.cos(th) * (sr + 0.009), math.sin(th) * (sr + 0.009)))
            add_cylinder(bm, p0, p1, 0.0045, 0.0022, segs=4, cap=True, mat_idx=5)

    return finish_mesh(bm, name, col, mat=mat_list, smooth=True, auto_smooth_deg=45.0, location=center)


# ==============================================================================
#  USD Front Forks, Triple Clamps & Radial Calipers
# ==============================================================================
def build_front_forks(col, mats):
    bm = bmesh.new()
    # 0: Gold Fork Outer, 1: Chrome Stanchion, 2: Frame Black, 3: Gold Caliper, 4: Alloy Silver
    mat_list = [
        mats['Mat_Fork_Gold'],
        mats['Mat_Chrome'],
        mats['Mat_Frame_Black'],
        mats['Mat_Caliper_Gold'],
        mats['Mat_Alloy_Silver'],
    ]

    rake = math.radians(FORK_RAKE_DEG)
    # Unit direction up along fork from front axle toward top triple clamp
    up_dir = Vector((0.0, math.sin(rake), math.cos(rake)))
    fwd_dir = Vector((0.0, -math.cos(rake), math.sin(rake)))
    axle_c = Vector((0.0, FRONT_Y, FRONT_Z))

    # Front axle shaft
    add_cylinder(bm, (-FORK_HALF_X - 0.018, FRONT_Y, FRONT_Z),
                 (FORK_HALF_X + 0.018, FRONT_Y, FRONT_Z), 0.015, 0.015, segs=20, cap=True, mat_idx=4)

    for s in (-1, 1):
        x = s * FORK_HALF_X
        p_axle = Vector((x, FRONT_Y, FRONT_Z))
        # Black radial axle foot / fork bottom casting
        p_foot_top = p_axle + up_dir * 0.078
        add_cylinder(bm, p_axle - up_dir * 0.025, p_foot_top, 0.026, 0.025, segs=20, cap=True, mat_idx=2)
        # Axle pinch boss
        add_cylinder(bm, (x - 0.018, FRONT_Y, FRONT_Z), (x + 0.018, FRONT_Y, FRONT_Z), 0.026, 0.026, segs=20, cap=True, mat_idx=2)

        # Chrome lower stanchion tube
        p_seal = p_axle + up_dir * 0.225
        add_cylinder(bm, p_foot_top - up_dir * 0.005, p_seal + up_dir * 0.02, 0.0215, 0.0215, segs=24, cap=True, mat_idx=1)

        # Black dust seal ring
        add_cylinder(bm, p_seal - up_dir * 0.010, p_seal + up_dir * 0.014, 0.0275, 0.0265, segs=24, cap=True, mat_idx=2)

        # Anodized Gold Upper USD Fork Tube (signature GSX-R look!)
        p_top = p_axle + up_dir * 0.665
        add_cylinder(bm, p_seal + up_dir * 0.010, p_top, 0.0268, 0.0278, segs=28, cap=True, mat_idx=0)
        # Fork top preload adjuster cap (gold/blue/silver detail)
        add_cylinder(bm, p_top, p_top + up_dir * 0.016, 0.024, 0.020, segs=18, cap=True, mat_idx=4)
        add_cylinder(bm, p_top + up_dir * 0.016, p_top + up_dir * 0.026, 0.010, 0.009, segs=6, cap=True, mat_idx=0)

        # Radial Brake Caliper Mounting Bracket (behind fork bottom)
        p_cal = p_axle - fwd_dir * 0.118 + up_dir * 0.010
        p_cal.x = s * 0.072
        # Two radial mounting struts from fork foot to caliper
        add_cylinder(bm, p_axle + up_dir * 0.015, p_cal - up_dir * 0.032, 0.010, 0.010, segs=10, cap=True, mat_idx=2)
        add_cylinder(bm, p_axle + up_dir * 0.055, p_cal + up_dir * 0.035, 0.010, 0.010, segs=10, cap=True, mat_idx=2)

        # Gold 4-piston radial Tokico-style brake caliper body
        cal_rot = (rake - 0.15, 0.0, 0.0)
        add_box(bm, p_cal, (0.052, 0.068, 0.115), rot_euler=cal_rot, bevel=0.010, mat_idx=3)
        # Caliper piston bosses
        for dz in (-0.028, 0.028):
            pb = p_cal + up_dir * dz
            add_cylinder(bm, pb + Vector((s * 0.024, 0, 0)), pb + Vector((s * 0.030, 0, 0)),
                         0.018, 0.017, segs=16, cap=True, mat_idx=3)

    # Lower & Upper Triple Clamps (bridges between the two fork legs + steering stem)
    p_low_clamp = axle_c + up_dir * 0.435
    p_top_clamp = axle_c + up_dir * 0.642
    p_stem_low = p_low_clamp - fwd_dir * 0.034
    p_stem_top = p_top_clamp - fwd_dir * 0.034

    # Steering stem shaft
    add_cylinder(bm, p_stem_low - up_dir * 0.02, p_stem_top + up_dir * 0.018, 0.022, 0.022, segs=20, cap=True, mat_idx=2)
    # Top steering nut (chrome/silver hex)
    add_cylinder(bm, p_stem_top + up_dir * 0.014, p_stem_top + up_dir * 0.028, 0.018, 0.016, segs=6, cap=True, mat_idx=4)

    for pc, ps, thk, m_id in [(p_low_clamp, p_stem_low, 0.032, 2), (p_top_clamp, p_stem_top, 0.022, 2)]:
        # Bridge bar across fork legs
        add_box(bm, (pc + ps) * 0.5, (FORK_HALF_X * 2.0 + 0.048, 0.064, thk), rot_euler=(rake, 0, 0), bevel=0.006, mat_idx=m_id)
        for s in (-1, 1):
            pf = pc + Vector((s * FORK_HALF_X, 0, 0))
            add_cylinder(bm, pf - up_dir * (thk * 0.6), pf + up_dir * (thk * 0.6), 0.033, 0.033, segs=20, cap=True, mat_idx=m_id)

    return finish_mesh(bm, "Front_Forks_Assembly", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


# ==============================================================================
#  Twin-Spar Perimeter Frame, Subframe, Swingarm & Rear Suspension
# ==============================================================================
def build_frame_and_swingarm(col, mats):
    bm = bmesh.new()
    # 0: Satin Black Frame, 1: Alloy Silver (adjusters/shock/rearsets), 2: Gold (rear caliper), 3: Dark Plastic
    mat_list = [
        mats['Mat_Frame_Black'],
        mats['Mat_Alloy_Silver'],
        mats['Mat_Caliper_Gold'],
        mats['Mat_Plastic_Black'],
    ]

    # 1. STEERING HEAD TUBE
    rake = math.radians(FORK_RAKE_DEG)
    up_dir = Vector((0.0, math.sin(rake), math.cos(rake)))
    fwd_dir = Vector((0.0, -math.cos(rake), math.sin(rake)))
    axle_c = Vector((0.0, FRONT_Y, FRONT_Z))
    head_lo = axle_c + up_dir * 0.455 - fwd_dir * 0.034
    head_hi = axle_c + up_dir * 0.625 - fwd_dir * 0.034
    add_cylinder(bm, head_lo, head_hi, 0.034, 0.034, segs=20, cap=True, mat_idx=0)

    # 2. TWIN-SPAR ALUMINUM PERIMETER FRAME (Satin Black, clearly visible under tank!)
    for s in (-1, 1):
        # Upper main beam sweeping from steering head back & down around tank edge to swingarm pivot
        spar_pts = [
            (s * 0.045, head_hi.y + 0.015, head_hi.z - 0.025),
            (s * 0.125, -0.26, 0.785),
            (s * 0.168, -0.05, 0.725),
            (s * 0.162,  0.12, 0.640),
            (s * 0.148,  0.20, 0.480),
            (s * 0.138,  0.19, 0.375),
        ]
        # Elliptical boxed-beam cross-section (narrow in X, tall in Z)
        spar_rads = [
            (0.022, 0.034),
            (0.022, 0.042),
            (0.022, 0.046),
            (0.024, 0.044),
            (0.026, 0.040),
            (0.028, 0.036),
        ]
        create_tube_along_points(bm, spar_pts, spar_rads, segs=12, cap_start=True, cap_end=True, mat_idx=0)

        # Lower engine cradle / triangulated cast frame gusset behind engine
        gusset_pts = [
            (s * 0.045, head_lo.y + 0.02, head_lo.z),
            (s * 0.135, -0.22, 0.66),
            (s * 0.155,  0.02, 0.56),
            (s * 0.140,  0.17, 0.38),
        ]
        create_tube_along_points(bm, gusset_pts, [(0.016, 0.022)] * 4, segs=10, cap_start=True, cap_end=True, mat_idx=0)

        # Swingarm pivot casting boss
        add_cylinder(bm, (s * 0.115, 0.19, 0.375), (s * 0.168, 0.19, 0.375), 0.032, 0.030, segs=18, cap=True, mat_idx=0)
        add_cylinder(bm, (s * 0.160, 0.19, 0.375), (s * 0.175, 0.19, 0.375), 0.014, 0.014, segs=12, cap=True, mat_idx=1)

        # REAR SUBFRAME TRELLIS (tucked cleanly inside undertray and seat!)
        sub_hi = [
            (s * 0.125, 0.16, 0.650),
            (s * 0.112, 0.38, 0.725),
            (s * 0.092, 0.64, 0.835),
            (s * 0.068, 0.86, 0.945),
        ]
        create_tube_along_points(bm, sub_hi, 0.013, segs=10, cap_start=True, cap_end=True, mat_idx=0)

        sub_lo = [
            (s * 0.122, 0.21, 0.515),
            (s * 0.104, 0.42, 0.675),
            (s * 0.084, 0.66, 0.810),
            (s * 0.066, 0.86, 0.940),
        ]
        create_tube_along_points(bm, sub_lo, 0.010, segs=8, cap_start=True, cap_end=True, mat_idx=0)

        # Diagonal subframe struts
        add_cylinder(bm, (s * 0.112, 0.38, 0.720), (s * 0.104, 0.42, 0.675), 0.008, 0.008, segs=8, mat_idx=0)
        add_cylinder(bm, (s * 0.096, 0.56, 0.800), (s * 0.088, 0.62, 0.795), 0.008, 0.008, segs=8, mat_idx=0)

    # Frame cross-member at pivot & upper shock mount
    add_cylinder(bm, (-0.14, 0.19, 0.375), (0.14, 0.19, 0.375), 0.026, 0.026, segs=16, mat_idx=0)
    add_cylinder(bm, (-0.13, 0.22, 0.610), (0.13, 0.22, 0.610), 0.020, 0.020, segs=14, mat_idx=0)

    # Sculpted Satin-Black Under-Seat Side Infill Panels & Battery Box (sleekly tapered under seat!)
    add_box(bm, (0.0, 0.27, 0.675), (0.215, 0.23, 0.115), rot_euler=(0.24, 0, 0), bevel=0.020, mat_idx=3)
    for s in (-1, 1):
        # Swept triangular side cover between tank rear, seat, and frame spar
        add_box(bm, (s * 0.118, 0.28, 0.700), (0.028, 0.26, 0.072), rot_euler=(0.28, s * 0.14, -s * 0.08), bevel=0.012, mat_idx=3)
        # Solid web gusset inside swingarm truss triangle
        add_box(bm, (s * 0.136, 0.44, 0.382), (0.022, 0.24, 0.068), rot_euler=(-0.18, 0, 0), bevel=0.006, mat_idx=0)

    # 3. BRACED TWIN-BEAM SWINGARM (Satin Black with silver rear axle adjuster blocks!)
    # Front swingarm cross-yoke
    add_box(bm, (0.0, 0.26, 0.365), (0.245, 0.135, 0.072), rot_euler=(-0.10, 0, 0), bevel=0.012, mat_idx=0)

    for s in (-1, 1):
        # Main lower swingarm beam from pivot yoke to rear axle
        arm_pts = [
            (s * 0.118, 0.22, 0.375),
            (s * 0.138, 0.36, 0.355),
            (s * 0.142, 0.52, 0.334),
            (s * 0.134, 0.70, 0.315),
        ]
        arm_rads = [
            (0.018, 0.036),
            (0.017, 0.035),
            (0.016, 0.032),
            (0.017, 0.028),
        ]
        create_tube_along_points(bm, arm_pts, arm_rads, segs=10, cap_start=True, cap_end=True, mat_idx=0)

        # Iconic GSX-R upper triangular/arched bracing truss over swingarm
        brace_pts = [
            (s * 0.125, 0.27, 0.385),
            (s * 0.140, 0.42, 0.445),
            (s * 0.138, 0.57, 0.395),
            (s * 0.133, 0.68, 0.332),
        ]
        create_tube_along_points(bm, brace_pts, [(0.012, 0.016)] * 4, segs=8, cap_start=True, cap_end=True, mat_idx=0)

        # Brushed Silver Rear Axle Chain-Adjuster Block
        add_box(bm, (s * 0.136, REAR_Y, REAR_Z), (0.028, 0.078, 0.044), rot_euler=(-0.08, 0, 0), bevel=0.004, mat_idx=1)

    # Rear axle shaft & nut
    add_cylinder(bm, (-0.165, REAR_Y, REAR_Z), (0.165, REAR_Y, REAR_Z), 0.015, 0.015, segs=20, cap=True, mat_idx=1)

    # Rear brake caliper on RIGHT side (-X), tucked under/above rear disc
    add_box(bm, (-0.100, REAR_Y - 0.035, REAR_Z - 0.088), (0.048, 0.072, 0.056), rot_euler=(0.25, 0, 0), bevel=0.008, mat_idx=2)
    # Rear torque link bar
    add_cylinder(bm, (-0.118, 0.42, 0.33), (-0.112, REAR_Y - 0.04, REAR_Z - 0.085), 0.007, 0.007, segs=8, mat_idx=0)

    # 4. REAR MONOSHOCK + COIL SPRING
    sh_top = Vector((0.0, 0.25, 0.595))
    sh_bot = Vector((0.0, 0.32, 0.325))
    add_cylinder(bm, sh_top, sh_bot, 0.016, 0.016, segs=14, mat_idx=1)
    # Helical coil spring
    spring_pts = []
    n_turns = 7.5
    n_sp = 64
    sh_axis = (sh_bot - sh_top).normalized()
    sh_len = (sh_bot - sh_top).length
    for k in range(n_sp):
        t = k / (n_sp - 1)
        ang = t * n_turns * 2.0 * math.pi
        z_t = 0.04 + t * (sh_len - 0.08)
        c = sh_top + sh_axis * z_t
        pt = c + Vector((math.cos(ang) * 0.034, math.sin(ang) * 0.034, 0.0))
        spring_pts.append(pt)
    create_tube_along_points(bm, spring_pts, 0.0065, segs=8, cap_start=True, cap_end=True, mat_idx=3)

    # 5. REAR TIRE HUGGER (black curved mudguard over front of rear tire)
    hug_pts_y = [0.36, 0.42, 0.50, 0.58, 0.66]
    hug_rings = []
    for y in hug_pts_y:
        dy = y - REAR_Y
        r_hug = REAR_R + 0.022
        if abs(dy) < r_hug:
            z_top = REAR_Z + math.sqrt(max(0.001, r_hug * r_hug - dy * dy))
        else:
            z_top = REAR_Z + 0.05
        ring = []
        for s_i in range(9):
            u = (s_i / 8.0) * 2.0 - 1.0  # -1..1
            x = u * 0.108
            z = z_top - (u * u) * 0.035
            ring.append(bm.verts.new((x, y, z)))
        hug_rings.append(ring)
    for i in range(len(hug_rings) - 1):
        for j in range(8):
            f = bm.faces.new((hug_rings[i][j], hug_rings[i][j + 1], hug_rings[i + 1][j + 1], hug_rings[i + 1][j]))
            f.material_index = 3

    # 6. SILVER CNC RIDER REARSETS (footpegs, triangular heel guards, brake/shift pedals) & PASSENGER PEGS
    for s in (-1, 1):
        # Triangular silver rearset bracket plate (very prominent in side reference!)
        plate_x = s * 0.165
        p_a = Vector((plate_x, 0.18, 0.435))
        p_b = Vector((plate_x, 0.19, 0.345))
        p_c = Vector((plate_x, 0.31, 0.375))
        p_d = Vector((plate_x, 0.25, 0.455))
        # Build thick plate from struts + central heel guard
        add_cylinder(bm, p_a, p_b, 0.011, 0.011, segs=8, mat_idx=1)
        add_cylinder(bm, p_b, p_c, 0.011, 0.011, segs=8, mat_idx=1)
        add_cylinder(bm, p_c, p_d, 0.010, 0.010, segs=8, mat_idx=1)
        add_cylinder(bm, p_d, p_a, 0.010, 0.010, segs=8, mat_idx=1)
        add_box(bm, (plate_x, 0.24, 0.415), (0.008, 0.075, 0.068), rot_euler=(0.15, 0, 0), bevel=0.002, mat_idx=1)

        # Knurled silver rider footpeg
        add_cylinder(bm, (plate_x, 0.285, 0.365), (plate_x + s * 0.082, 0.285, 0.365), 0.011, 0.010, segs=12, mat_idx=1)
        # Toe lever (brake pedal on right -X, shifter on left +X)
        add_cylinder(bm, (plate_x + s * 0.018, 0.27, 0.365), (plate_x + s * 0.025, 0.16, 0.345), 0.006, 0.006, segs=8, mat_idx=1)
        add_cylinder(bm, (plate_x + s * 0.025, 0.16, 0.345), (plate_x + s * 0.062, 0.16, 0.345), 0.008, 0.008, segs=8, mat_idx=3)

        # Brushed Silver Passenger Footpeg V-Bracket (angled down from subframe!)
        px_top = s * 0.115
        px_bot = s * 0.175
        add_cylinder(bm, (px_top, 0.44, 0.695), (px_bot, 0.515, 0.560), 0.009, 0.008, segs=10, mat_idx=1)
        add_cylinder(bm, (px_top, 0.54, 0.725), (px_bot, 0.515, 0.560), 0.009, 0.008, segs=10, mat_idx=1)
        # Folded/extended silver passenger footpeg
        add_cylinder(bm, (px_bot, 0.515, 0.560), (px_bot + s * 0.070, 0.530, 0.570), 0.010, 0.009, segs=10, mat_idx=1)

    return finish_mesh(bm, "Frame_And_Swingarm", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


def build_part1(col_root=None):
    mats = build_materials()
    col_chassis = ensure_collection("Chassis_And_Wheels", col_root)

    wf = build_sport_wheel(
        "Wheel_Front", col_chassis, mats,
        center=(0.0, FRONT_Y, FRONT_Z),
        outer_r=FRONT_R, rim_r=FRONT_RIM_R, width=FRONT_W,
        dual_disc=True, disc_r=0.155, disc_x=0.068, has_sprocket=False
    )
    wr = build_sport_wheel(
        "Wheel_Rear", col_chassis, mats,
        center=(0.0, REAR_Y, REAR_Z),
        outer_r=REAR_R, rim_r=REAR_RIM_R, width=REAR_W,
        dual_disc=False, disc_r=0.114, disc_x=0.102, has_sprocket=True
    )
    forks = build_front_forks(col_chassis, mats)
    frame = build_frame_and_swingarm(col_chassis, mats)
    print("Part 1 built: Wheel_Front, Wheel_Rear, Front_Forks_Assembly, Frame_And_Swingarm")
    return mats, [wf, wr, forks, frame]
