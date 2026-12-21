"""
BMW M1 (E26) Custom Baroque Damask Edition — Procedural High-Craft Blender 3.6 Builder
Compatible with GTA Casabo (Three.js GLB) & Reuses Project Wheels from pagani_zonda.blend

Coordinate & Game Compatibility Conventions:
  - Blender Forward: -Y  -> glTF/Three.js Forward: +Z (Y-up export)
  - Blender Up:      +Z  -> glTF/Three.js Up:      +Y (tires rest on Z = 0.0)
  - Blender Left:    +X  -> glTF/Three.js Left:    +X (LHD driver seat at +X = 0.35 m)
  - Dimensions: Length ~4.36 m (4.46 m w/ wing) | Width 1.84 m (1.98 m w/ mirrors) | Roof Height 1.145 m (Wing 1.21 m)
  - Front Axle: Y = -1.250 m, Z = 0.315 m | Rear Axle: Y = +1.310 m, Z = 0.325 m (Wheelbase 2.56 m)
  - Reused Wheel Objects: Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR + Wheel_Caliper_FL/FR/RL/RR
    appended from assets/models/pagani_zonda.blend and rescaled to BMW M1 specs with silver alloy rims.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree


# ==============================================================================
#  Math & Mesh Utilities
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
    for cv in list(bpy.data.curves):
        bpy.data.curves.remove(cv)
    for lt in list(bpy.data.lights):
        bpy.data.lights.remove(lt)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam)
    for arm in list(bpy.data.armatures):
        bpy.data.armatures.remove(arm)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)


def get_col(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def set_in(node, name, val):
    if name in node.inputs:
        node.inputs[name].default_value = val


def make_mat(name, color, metallic=0.0, roughness=0.4, clearcoat=0.0, cc_rough=0.08,
             specular=0.5, alpha=1.0, emission=None, em_str=0.0, blend='OPAQUE'):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    set_in(bsdf, 'Base Color', (*color, 1.0))
    set_in(bsdf, 'Metallic', metallic)
    set_in(bsdf, 'Roughness', roughness)
    set_in(bsdf, 'Specular', specular)
    set_in(bsdf, 'Clearcoat', clearcoat)
    set_in(bsdf, 'Clearcoat Roughness', cc_rough)
    set_in(bsdf, 'Alpha', alpha)
    if emission is not None:
        set_in(bsdf, 'Emission', (*emission, 1.0))
        set_in(bsdf, 'Emission Strength', em_str)
    if alpha < 1.0:
        mat.blend_method = blend
        if hasattr(mat, 'shadow_method'):
            mat.shadow_method = 'NONE'
    mat.diffuse_color = (*color, alpha)
    return mat


def make_damask_mat(name, tex_path):
    """Glossy automotive black metallic-flake paint with rose-pink baroque damask livery."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    set_in(bsdf, 'Metallic', 0.34)
    set_in(bsdf, 'Roughness', 0.22)
    set_in(bsdf, 'Specular', 0.78)
    set_in(bsdf, 'Clearcoat', 1.0)
    set_in(bsdf, 'Clearcoat Roughness', 0.045)

    if tex_path and os.path.exists(tex_path):
        img = bpy.data.images.load(tex_path, check_existing=True)
        try:
            img.colorspace_settings.name = 'sRGB'
        except Exception:
            pass
        try:
            img.pack()
        except Exception:
            pass

        tc = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (1.0, 1.0, 1.0)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.extension = 'REPEAT'
        tex.interpolation = 'Linear'

        nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])
        nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])

        # Subtle metallic micro-flake clearcoat sparkle (non-invasive normal bump)
        ns = nt.nodes.new('ShaderNodeTexNoise')
        ns.inputs['Scale'].default_value = 950.0
        ns.inputs['Detail'].default_value = 2.0
        ns.inputs['Roughness'].default_value = 0.55
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = 0.018
        bp.inputs['Distance'].default_value = 0.0015
        nt.links.new(tc.outputs['Object'], ns.inputs['Vector'])
        nt.links.new(ns.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    else:
        set_in(bsdf, 'Base Color', (0.14, 0.04, 0.08, 1.0))

    mat.diffuse_color = (0.18, 0.06, 0.11, 1.0)
    return mat


def apply_box_uv(bm, scale=0.82):
    """Assign clean, distortion-free box-projected UVs in meters -> UV tiles."""
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                # Top / bottom (hood, roof, deck, wing plane)
                u, v = co.x * scale + 0.5, co.y * scale
            elif ax >= ay and ax >= az:
                # Left / right sides (doors, fenders, endplates)
                u, v = co.y * scale, co.z * scale
            else:
                # Front / rear fascias
                u, v = co.x * scale + 0.5, co.z * scale
            loop[uv_layer].uv = (u, v)


def make_mesh_obj(name, verts, faces, col, mat, mirror=True, subsurf=1, smooth=True,
                  auto_smooth_deg=None, uv_scale=0.82):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    apply_box_uv(bm, scale=uv_scale)
    bm.to_mesh(me)
    bm.free()
    if auto_smooth_deg is not None and hasattr(me, 'use_auto_smooth'):
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(auto_smooth_deg)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.data.materials.append(mat)
    if mirror:
        m = ob.modifiers.new("Mirror", 'MIRROR')
        m.use_axis = (True, False, False)
        m.use_clip = True
        m.merge_threshold = 0.002
    if subsurf > 0:
        s = ob.modifiers.new("Subsurf", 'SUBSURF')
        s.levels = subsurf
        s.render_levels = subsurf
    return ob


def make_obj_bm(name, bm, col, mat, mirror=False, subsurf=0, smooth=True,
                auto_smooth_deg=None, uv_scale=0.82):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    apply_box_uv(bm, scale=uv_scale)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if auto_smooth_deg is not None and hasattr(me, 'use_auto_smooth'):
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(auto_smooth_deg)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.data.materials.append(mat)
    if mirror:
        m = ob.modifiers.new("Mirror", 'MIRROR')
        m.use_axis = (True, False, False)
        m.use_clip = True
        m.merge_threshold = 0.002
    if subsurf > 0:
        s = ob.modifiers.new("Subsurf", 'SUBSURF')
        s.levels = subsurf
        s.render_levels = subsurf
    return ob


def build_tube(name, pts, rad, col, mat, closed=False, mirror=True, bev_res=3, res_u=6):
    cd = bpy.data.curves.new(name + "_c", type='CURVE')
    cd.dimensions = '3D'
    cd.resolution_u = res_u
    cd.bevel_depth = rad
    cd.bevel_resolution = bev_res
    sp = cd.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1.0)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cd)
    col.objects.link(ob)
    ob.data.materials.append(mat)
    if mirror:
        m = ob.modifiers.new("Mirror", 'MIRROR')
        m.use_axis = (True, False, False)
    return ob


def add_box_oriented(bm, center, size, rot_euler=(0.0, 0.0, 0.0)):
    g = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=g['verts'])
    rot = (
        Matrix.Rotation(math.radians(rot_euler[2]), 4, 'Z')
        @ Matrix.Rotation(math.radians(rot_euler[1]), 4, 'Y')
        @ Matrix.Rotation(math.radians(rot_euler[0]), 4, 'X')
    )
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rot, verts=g['verts'])
    return g['verts']


def add_prism_extrude(bm, pts_2d, x0, x1):
    """Extrude a 2D (y, z) polygon along X from x0 to x1."""
    n = len(pts_2d)
    va = [bm.verts.new((x0, y, z)) for (y, z) in pts_2d]
    vb = [bm.verts.new((x1, y, z)) for (y, z) in pts_2d]
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((va[i], va[ni], vb[ni], vb[i]))
    bm.faces.new(va)
    bm.faces.new(list(reversed(vb)))


def build_bmw_roundel(name, center, normal_dir, radius, col, mat_chrome, mat_black, mat_blue, mat_white):
    """Build a crisp multi-material 3D circular BMW roundel badge."""
    bm = bmesh.new()
    segs = 24
    thick = 0.0045
    r_outer = radius
    r_black = radius * 0.88
    r_inner = radius * 0.62

    # Outer chrome ring + black ring + 4 quadrant pie slices (blue/white)
    # Build in local XY plane (+Z normal), then orient to normal_dir
    ring_o_b = [bm.verts.new((r_outer * math.cos(2 * math.pi * i / segs), r_outer * math.sin(2 * math.pi * i / segs), 0.0)) for i in range(segs)]
    ring_o_t = [bm.verts.new((r_outer * math.cos(2 * math.pi * i / segs), r_outer * math.sin(2 * math.pi * i / segs), thick)) for i in range(segs)]
    ring_b_t = [bm.verts.new((r_black * math.cos(2 * math.pi * i / segs), r_black * math.sin(2 * math.pi * i / segs), thick + 0.0008)) for i in range(segs)]
    ring_i_t = [bm.verts.new((r_inner * math.cos(2 * math.pi * i / segs), r_inner * math.sin(2 * math.pi * i / segs), thick + 0.0014)) for i in range(segs)]
    v_ctr = bm.verts.new((0.0, 0.0, thick + 0.0018))

    for i in range(segs):
        ni = (i + 1) % segs
        f_side = bm.faces.new((ring_o_b[i], ring_o_b[ni], ring_o_t[ni], ring_o_t[i]))
        f_side.material_index = 0
        f_chr = bm.faces.new((ring_o_t[i], ring_o_t[ni], ring_b_t[ni], ring_b_t[i]))
        f_chr.material_index = 0
        f_blk = bm.faces.new((ring_b_t[i], ring_b_t[ni], ring_i_t[ni], ring_i_t[i]))
        f_blk.material_index = 1
        f_q = bm.faces.new((ring_i_t[i], ring_i_t[ni], v_ctr))
        quad = (i * 4) // segs
        f_q.material_index = 2 if (quad % 2 == 0) else 3

    nvec = Vector(normal_dir).normalized()
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(nvec)
    xf = Matrix.Translation(Vector(center)) @ q.to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=xf, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    for m in (mat_chrome, mat_black, mat_blue, mat_white):
        ob.data.materials.append(m)
    return ob


# ==============================================================================
#  Main BMW M1 (E26) Baroque Damask Builder
# ==============================================================================
def build_bmw_m1(
    damask_tex_path=r"c:\Users\GABI\Documents\Gta casabo\assets\bmw_m1\bmw_m1_damask_albedo.png",
    donor_wheel_blend=r"c:\Users\GABI\Documents\Gta casabo\assets\models\pagani_zonda.blend",
    save_blend_path=None,
    export_glb_path=None,
):
    clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    col_root = get_col("BMW_M1_Baroque")
    col_body = get_col("M1_Body", col_root)
    col_front = get_col("M1_Front", col_root)
    col_rear = get_col("M1_Rear", col_root)
    col_wing = get_col("M1_Wing", col_root)
    col_wheels = get_col("M1_Wheels", col_root)
    col_details = get_col("M1_Details", col_root)
    col_studio = get_col("Studio")

    # ── Materials ──
    mat_damask = make_damask_mat("Mat_M1_DamaskPaint", damask_tex_path)
    mat_gloss_blk = make_mat(
        "Mat_M1_GlossBlack", (0.015, 0.016, 0.019),
        metallic=0.14, roughness=0.09, clearcoat=1.0, cc_rough=0.04, specular=0.82
    )
    mat_matte_blk = make_mat(
        "Mat_M1_MatteBlack", (0.016, 0.017, 0.020),
        metallic=0.04, roughness=0.68, specular=0.26
    )
    mat_rubber = make_mat(
        "Mat_M1_RubberTrim", (0.018, 0.019, 0.021),
        metallic=0.02, roughness=0.72, specular=0.22
    )
    mat_grille = make_mat(
        "Mat_M1_Grille", (0.010, 0.011, 0.014),
        metallic=0.18, roughness=0.48, specular=0.35
    )
    mat_chrome = make_mat(
        "Mat_M1_Chrome", (0.88, 0.90, 0.94),
        metallic=1.0, roughness=0.08, specular=0.95
    )
    mat_alloy = make_mat(
        "Mat_M1_SilverAlloy", (0.76, 0.78, 0.81),
        metallic=0.92, roughness=0.18, clearcoat=0.45, cc_rough=0.08, specular=0.90
    )
    mat_glass = make_mat(
        "Mat_M1_GlassTinted", (0.10, 0.14, 0.15),
        metallic=0.08, roughness=0.03, clearcoat=1.0, cc_rough=0.02,
        specular=0.96, alpha=0.46, blend='BLEND'
    )
    mat_fog_glow = make_mat(
        "Mat_M1_FrontFogLight", (1.0, 0.78, 0.42),
        metallic=0.0, roughness=0.08, emission=(1.0, 0.76, 0.36), em_str=5.5
    )
    mat_amber_lens = make_mat(
        "Mat_M1_AmberSignal", (0.95, 0.36, 0.02),
        metallic=0.05, roughness=0.08, clearcoat=1.0, cc_rough=0.03,
        emission=(0.95, 0.35, 0.02), em_str=1.6
    )
    mat_tail_red = make_mat(
        "Mat_M1_TailRed", (0.72, 0.025, 0.02),
        metallic=0.08, roughness=0.08, clearcoat=1.0, cc_rough=0.03,
        emission=(0.85, 0.04, 0.02), em_str=1.4
    )
    mat_tail_white = make_mat(
        "Mat_M1_TailReverse", (0.82, 0.84, 0.86),
        metallic=0.05, roughness=0.10, clearcoat=1.0, cc_rough=0.03,
        emission=(0.75, 0.78, 0.80), em_str=0.4
    )
    mat_lens_clear = make_mat(
        "Mat_M1_ClearLens", (0.90, 0.93, 0.96),
        metallic=0.0, roughness=0.03, clearcoat=1.0, cc_rough=0.02,
        specular=1.0, alpha=0.22, blend='BLEND'
    )
    mat_bmw_blue = make_mat("Mat_M1_BMWBlue", (0.04, 0.34, 0.76), metallic=0.15, roughness=0.18, clearcoat=1.0)
    mat_bmw_white = make_mat("Mat_M1_BMWWhite", (0.94, 0.95, 0.96), metallic=0.05, roughness=0.16, clearcoat=1.0)
    mat_int_dark = make_mat("Mat_M1_InteriorDark", (0.045, 0.046, 0.050), metallic=0.0, roughness=0.68, specular=0.18)
    mat_int_seat = make_mat("Mat_M1_InteriorSeat", (0.075, 0.070, 0.075), metallic=0.0, roughness=0.58, specular=0.22)
    mat_floor = make_mat("Mat_StudioFloor", (0.92, 0.92, 0.93), metallic=0.0, roughness=0.55, specular=0.20)

    # ── Master Dimensions & Axle Specs (BMW M1 E26) ──
    Y_F_AXLE = -1.250
    Y_R_AXLE =  1.310
    R_TIRE_F =  0.315
    R_ARCH_F =  0.354
    R_TIRE_R =  0.325
    R_ARCH_R =  0.366

    # ── Parametric Giugiaro Wedge Curves (Crisp Straight M1 Proportions) ──
    # Centerline top profile: sharp wedge nose -> flat long hood -> steep windshield -> flat roof -> louvered rear deck
    PTS_Z_CENTER = [
        (-2.18, 0.430), (-2.12, 0.482), (-1.92, 0.542), (-1.62, 0.618),
        (-1.25, 0.706), (-0.98, 0.762), (-0.84, 0.790), (-0.54, 0.968),
        (-0.22, 1.135), (0.14, 1.148),  (0.56, 1.144),  (0.84, 1.095),
        (1.22, 1.018),  (1.60, 0.942),  (1.94, 0.884),  (2.14, 0.858),
    ]
    # Max body half-width (sleek 1.84m classic supercar width, very straight slab sides with subtle arch flare)
    PTS_HW_MAX = [
        (-2.18, 0.000), (-2.16, 0.520), (-2.10, 0.770), (-1.98, 0.865),
        (-1.76, 0.896), (-1.52, 0.912), (-1.25, 0.918), (-0.92, 0.902),
        (-0.45, 0.896), (0.15, 0.898),  (0.68, 0.908),  (1.02, 0.922),
        (1.31, 0.930),  (1.66, 0.918),  (1.94, 0.898),  (2.08, 0.862),
        (2.14, 0.765),  (2.17, 0.520),  (2.18, 0.000),
    ]
    # Crisp upper shoulder / beltline Z (very straight linear wedge rising nose -> tail!)
    PTS_Z_BELT = [
        (-2.18, 0.430), (-2.10, 0.480), (-1.88, 0.545), (-1.58, 0.625),
        (-1.25, 0.702), (-0.94, 0.742), (-0.55, 0.752), (0.00, 0.762),
        (0.50, 0.778),  (0.95, 0.808),  (1.31, 0.842),  (1.72, 0.856),
        (2.00, 0.858),  (2.14, 0.852),
    ]
    # Upper shoulder half-width
    PTS_X_BELT = [
        (-2.18, 0.000), (-2.15, 0.495), (-2.06, 0.735), (-1.90, 0.835),
        (-1.62, 0.864), (-1.25, 0.874), (-0.88, 0.858), (-0.30, 0.852),
        (0.30, 0.856),  (0.88, 0.872),  (1.31, 0.884),  (1.72, 0.878),
        (1.98, 0.864),  (2.10, 0.822),  (2.15, 0.560),
    ]
    # Bottom rocker sill Z
    PTS_Z_BOT = [
        (-2.18, 0.235), (-2.04, 0.195), (-1.80, 0.165), (-1.58, 0.155),
        (-0.88, 0.150), (0.00, 0.150),  (0.90, 0.154),  (1.70, 0.168),
        (1.96, 0.192),  (2.12, 0.228),  (2.17, 0.255),
    ]
    # Cabin roof rail half-width & height
    PTS_X_ROOF = [
        (-0.86, 0.705), (-0.56, 0.628), (-0.22, 0.566), (0.16, 0.564),
        (0.56, 0.578),  (0.88, 0.616),  (1.26, 0.662),  (1.66, 0.706),
        (2.00, 0.742),
    ]
    PTS_Z_ROOF = [
        (-0.86, 0.778), (-0.56, 0.948), (-0.22, 1.124), (0.16, 1.136),
        (0.56, 1.130),  (0.88, 1.078),  (1.26, 1.004),  (1.66, 0.930),
        (2.00, 0.872),
    ]

    def wheel_arch_info(y):
        for ya, za, ra in ((Y_F_AXLE, R_TIRE_F, R_ARCH_F), (Y_R_AXLE, R_TIRE_R, R_ARCH_R)):
            dy = y - ya
            if abs(dy) <= ra:
                return True, za + math.sqrt(max(0.0, ra * ra - dy * dy))
        return False, 0.0

    def arch_stations(ya, r, n=22):
        return [ya - r * math.cos(math.pi * i / n) for i in range(n + 1)]

    def front_belt_pt(f):
        # Classic squared-off Giugiaro front planform (much wider corners than a pointy Lambo!)
        x = 0.835 * math.sin(f * math.pi * 0.5)
        y = -2.175 + 0.275 * (f ** 3.2)
        z = 0.435 + (pchip(PTS_Z_BELT, -1.90) - 0.435) * (f ** 1.65)
        return x, y, z

    def rear_belt_pt(f):
        t = 1.0 - f
        x = 0.862 * math.sin(t * math.pi * 0.5)
        y = 2.155 - 0.175 * (t ** 3.6)
        z = 0.854 + (pchip(PTS_Z_BELT, 1.98) - 0.854) * (t ** 1.4)
        return x, y, z

    def side_section(y):
        in_a, z_a = wheel_arch_info(y)
        zb = max(pchip(PTS_Z_BOT, y), z_a) if in_a else pchip(PTS_Z_BOT, y)
        zt = pchip(PTS_Z_BELT, y)
        xw = pchip(PTS_HW_MAX, y)
        xb = pchip(PTS_X_BELT, y)
        # Signature M1 sharp mid-body crease around Z = 0.48 m (bumper line)
        z_mid = min(zt - 0.04, max(zb + 0.04, 0.475 + 0.010 * ((y + 2.1) / 4.2)))
        if in_a:
            return [
                (xw - 0.070, y, zb - 0.008),
                (xw + 0.008, y, zb),
                (xw + 0.012, y, zb + (zt - zb) * 0.22),
                (xw + 0.010, y, zb + (zt - zb) * 0.48),
                (xw + 0.004, y, zb + (zt - zb) * 0.72),
                (xw * 0.45 + xb * 0.55 + 0.006, y, zb + (zt - zb) * 0.88),
                (xb, y, zt),
            ]
        # Crisp Giugiaro lower tumblehome (tucks inward below Z_mid)
        z1 = zb + 0.012
        z2 = zb + (z_mid - zb) * 0.45
        z3 = z_mid
        z4 = z_mid + (zt - z_mid) * 0.42
        z5 = z_mid + (zt - z_mid) * 0.78
        return [
            (xw - 0.110, y, zb - 0.006),
            (xw - 0.048, y, z1),
            (xw - 0.022, y, z2),
            (xw + 0.008, y, z3),  # crisp horizontal character/bumper peak!
            (xw - 0.004, y, z4),
            (xw * 0.45 + xb * 0.55 + 0.004, y, z5),
            (xb, y, zt),
        ]

    # ==========================================================================
    #  1. MAIN BODY SHELL
    # ==========================================================================
    y_side = [-1.90, -1.82, -1.72, -1.64] + arch_stations(Y_F_AXLE, R_ARCH_F, 22)
    y_side += [-0.82, -0.64, -0.40, -0.14, 0.14, 0.42, 0.68, 0.86]
    y_side += arch_stations(Y_R_AXLE, R_ARCH_R, 22) + [1.74, 1.84, 1.92, 1.98]
    y_side = sorted(set(round(y, 4) for y in y_side))

    cols = []
    ref_f = side_section(y_side[0])
    for i in range(10):
        f = i / 10.0
        _, yt, zt = front_belt_pt(f)
        cs = math.sin(f * math.pi * 0.5)
        col = []
        for k in range(7):
            rx, _, _ = ref_f[k]
            if k == 0:
                zk = 0.215
                yk = yt + 0.165 * (1.0 - f * 0.55)
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.220
                zk = z_lo + (zt - z_lo) * (zf ** 0.96)
                # Classic sharp protruding M1 nose tip around zf=0.80, tucking sharply back below!
                nose_tuck = 0.145 * (1.0 - f * 0.45) * ((1.0 - zf) ** 1.35)
                nose_tip = -0.024 * (1.0 - f * 0.5) * math.exp(-((zf - 0.84) / 0.18) ** 2)
                yk = yt + nose_tuck + nose_tip
                xk = rx * cs
                if i == 0:
                    xk = 0.0
            col.append((xk, yk, zk))
        cols.append(col)

    for y in y_side:
        cols.append(side_section(y))

    ref_r = side_section(y_side[-1])
    for i in range(1, 11):
        f = i / 10.0
        _, yt, zt = rear_belt_pt(f)
        t = 1.0 - f
        cs = math.sin(t * math.pi * 0.5)
        col = []
        for k in range(7):
            rx, _, rz = ref_r[k]
            if k == 0:
                zk = 0.238 * f + rz * t
                yk = yt - 0.075 * f
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.242 * f + ref_r[1][2] * t
                zk = z_lo + (zt - z_lo) * (zf ** 0.98)
                # Squared vertical Kamm tail with lower valence tuck below bumper
                tuck = -0.055 * f * ((1.0 - zf) ** 1.5)
                yk = yt + tuck
                xk = rx * cs
                if i == 10:
                    xk = 0.0
            col.append((xk, yk, zk))
        cols.append(col)

    verts, faces = [], []
    nrows = 7
    for c in cols:
        verts.extend(c)
    for i in range(len(cols) - 1):
        for j in range(nrows - 1):
            a = i * nrows + j
            faces.append((a, a + nrows, a + nrows + 1, a + 1))

    bs = make_mesh_obj("M1_BodyShell", verts, faces, col_body, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=34)

    # ==========================================================================
    #  2. HOOD DECK (Long Flat Wedge Nose + Subtle Center Vent Recess)
    # ==========================================================================
    ny_h, nx_h = 22, 16
    vh, fh = [], []
    for i in range(ny_h + 1):
        ty = i / ny_h
        for j in range(nx_h + 1):
            tx = j / nx_h
            fx, fy, fz = front_belt_pt(tx)
            y_back = -0.84
            y = fy + (y_back - fy) * (ty ** 0.96)
            xb = pchip(PTS_X_BELT, y)
            zb = pchip(PTS_Z_BELT, y)
            zc = pchip(PTS_Z_CENTER, y)
            if i == 0:
                x, y, z = fx, fy, fz
            else:
                x = tx * xb
                cw = smoothstep(0.0, 0.14, ty)
                z = zb + (zc - zb) * (1.0 - tx ** 2.4) * cw
                # Subtle M1 hood panel lines & slight fender ridge
                fender_ridge = 0.010 * math.exp(-((y - Y_F_AXLE) / 0.42) ** 2) * math.exp(-((tx - 0.84) / 0.14) ** 2) * cw
                # Shallow recess for center hood radiator exhaust vent (x < 0.25, y in [-1.62, -1.16])
                vent_m = (
                    smoothstep(-1.66, -1.56, y) * (1.0 - smoothstep(-1.24, -1.14, y))
                    * (1.0 - smoothstep(0.20, 0.27, x))
                )
                z = z + fender_ridge - 0.018 * vent_m
                if j == nx_h:
                    z = zb
            vh.append((x, y, z))
    for i in range(ny_h):
        for j in range(nx_h):
            a = i * (nx_h + 1) + j
            fh.append((a, a + 1, a + nx_h + 2, a + nx_h + 1))
    hood_obj = make_mesh_obj("M1_HoodDeck", vh, fh, col_body, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=32)

    # ==========================================================================
    #  3. REAR FLYING BUTTRESSES & UPPER REAR DECK TAIL
    # ==========================================================================
    ny_rh, nx_rh = 20, 8
    vrh, frh = [], []
    for i in range(ny_rh + 1):
        ty = i / ny_rh
        y = 0.56 + ty * (2.00 - 0.56)
        xr = pchip(PTS_X_ROOF, min(y, 2.00))
        zr = pchip(PTS_Z_ROOF, min(y, 2.00))
        xb = pchip(PTS_X_BELT, y)
        zb = pchip(PTS_Z_BELT, y)
        tuck_f = 1.0 - smoothstep(0.56, 0.82, y)
        for j in range(nx_rh + 1):
            tx = j / nx_rh
            x = xr + tx * (xb - xr) - 0.012 * tuck_f * (1.0 - tx)
            # Crisp Giugiaro faceted buttress shoulder
            z = zr + (zb - zr) * (tx ** 1.12) + 0.008 * math.sin(tx * math.pi) * (1.0 - 0.5 * tuck_f)
            if j == nx_rh:
                z = zb
            vrh.append((x, y, z))
    for i in range(ny_rh):
        for j in range(nx_rh):
            a = i * (nx_rh + 1) + j
            frh.append((a, a + 1, a + nx_rh + 2, a + nx_rh + 1))
    make_mesh_obj("M1_RearButtress", vrh, frh, col_body, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=32)

    # Rear top deck tail strip behind louvers (Y = 1.80 -> 2.155)
    ny_rt, nx_rt = 8, 12
    vrt, frt = [], []
    for i in range(ny_rt + 1):
        ty = i / ny_rt
        for j in range(nx_rt + 1):
            tx = j / nx_rt
            rx_e, ry_e, rz_e = rear_belt_pt(1.0 - tx)
            y = 1.78 + (ry_e - 1.78) * ty
            xb = pchip(PTS_X_BELT, y)
            zb = pchip(PTS_Z_BELT, y)
            zc = pchip(PTS_Z_CENTER, y)
            if i == ny_rt:
                x, y, z = rx_e, ry_e, rz_e
            else:
                x = tx * xb
                z = zb + (zc - zb) * (1.0 - tx ** 2.2) * (1.0 - 0.45 * ty)
                if j == nx_rt:
                    z = zb
            vrt.append((x, y, z))
    for i in range(ny_rt):
        for j in range(nx_rt):
            a = i * (nx_rt + 1) + j
            frt.append((a, a + 1, a + nx_rt + 2, a + nx_rt + 1))
    make_mesh_obj("M1_RearDeckTail", vrt, frt, col_body, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=32)

    # ==========================================================================
    #  4. ROOF, A-PILLARS, WINDSHIELD, TRAPEZOIDAL SIDE & QUARTER WINDOWS
    # ==========================================================================
    ny_rc = 28
    rail_w = 0.056
    vrc, frc = [], []
    for i in range(ny_rc + 1):
        y = -0.86 + (i / ny_rc) * (2.00 - (-0.86))
        xr = pchip(PTS_X_ROOF, y)
        zr = pchip(PTS_Z_ROOF, y)
        wh = rail_w * (1.0 + 0.55 * smoothstep(0.62, 1.55, y) - 0.14 * smoothstep(-0.86, -0.28, y))
        for px, pz in (
            (xr - wh, zr + 0.012),
            (xr - wh * 0.25, zr + 0.016),
            (xr + 0.012, zr - 0.006),
            (xr + 0.004, zr - 0.030),
            (xr - wh, zr - 0.022),
        ):
            vrc.append((px, y, pz))
    for i in range(ny_rc):
        for j in range(4):
            a = i * 5 + j
            frc.append((a, a + 1, a + 6, a + 5))
    make_mesh_obj("M1_RoofRail", vrc, frc, col_body, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=32)

    def build_roof_band(name, y0, y1, ny, nx, mat, z_off=0.0, inset=0.042, subsurf=1):
        vs, fs = [], []
        for i in range(ny + 1):
            y = y0 + (i / ny) * (y1 - y0)
            xr = pchip(PTS_X_ROOF, y) - inset
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF, y) + 0.012 + z_off
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y, zr + (zc - zr) * (1.0 - tx ** 2.2)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=subsurf)

    build_roof_band("M1_RoofPanel", -0.24, 0.62, 10, 8, mat_damask, z_off=0.002, inset=0.038)

    def build_glass_sweep(name, y0, y1, ny, nx, mat, inset=0.038, z_off=-0.005, bow_y=0.045):
        vs, fs = [], []
        for i in range(ny + 1):
            ty = i / ny
            y = y0 + ty * (y1 - y0)
            xr = pchip(PTS_X_ROOF, y) - inset
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF, y) + 0.010 + z_off
            bow = bow_y * (1.0 - 0.30 * ty)
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y + bow * (tx ** 2.0), zr + (zc - zr) * (1.0 - tx ** 2.0)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=1)

    build_glass_sweep("M1_Windshield", -0.84, -0.22, 10, 10, mat_glass, inset=0.036, z_off=-0.005, bow_y=0.045)

    # Black windshield rubber gasket / cowl
    cowl_pts = []
    for i in range(11):
        tx = i / 10.0
        xr = pchip(PTS_X_ROOF, -0.84) - 0.016
        x = tx * xr
        y = -0.85 + 0.045 * (tx ** 2.0)
        z = pchip(PTS_Z_CENTER, -0.84) - 0.008 - 0.020 * (tx ** 1.8)
        cowl_pts.append((x, y, z))
    build_tube("M1_WindshieldCowl", cowl_pts, 0.014, col_details, mat_rubber, mirror=True)

    # Top windshield black trim
    top_ws_pts = []
    for i in range(11):
        tx = i / 10.0
        xr = pchip(PTS_X_ROOF, -0.22) - 0.016
        x = tx * xr
        y = -0.22 + 0.030 * (tx ** 2.0)
        z = pchip(PTS_Z_CENTER, -0.22) + 0.002 - 0.014 * (tx ** 2.0)
        top_ws_pts.append((x, y, z))
    build_tube("M1_WindshieldTopTrim", top_ws_pts, 0.011, col_details, mat_rubber, mirror=True)

    # Side window glass (main door glass + iconic M1 polygonal rear quarter window: -0.78 to +0.86)
    ny_sw = 26
    vsw, fsw = [], []
    for i in range(ny_sw + 1):
        ty = i / ny_sw
        y = -0.78 + ty * (0.86 - (-0.78))
        zb = pchip(PTS_Z_BELT, y) + 0.006
        xb = pchip(PTS_X_BELT, y) - 0.016
        zr = pchip(PTS_Z_ROOF, y) - 0.014
        xr = pchip(PTS_X_ROOF, y) - 0.004
        if y > 0.42:
            # Iconic M1 rear quarter window kicks UP at the rear to a pointed corner!
            tt = smoothstep(0.42, 0.86, y)
            zb = zb + (zr - zb) * (0.64 * tt ** 1.15)
            zr = zr - (zr - zb) * (0.36 * tt ** 1.40)
        if y < -0.60:
            tt = smoothstep(-0.60, -0.78, y)
            zr = zr - (zr - zb) * (0.82 * tt ** 1.12)
        for k in range(5):
            tz = k / 4.0
            z = zb + (zr - zb) * tz
            x = xb + (xr - xb) * tz + 0.006 * math.sin(tz * math.pi)
            vsw.append((x, y, z))
    for i in range(ny_sw):
        for k in range(4):
            a = i * 5 + k
            fsw.append((a, a + 5, a + 6, a + 1))
    make_mesh_obj("M1_SideWindow", vsw, fsw, col_body, mat_glass, mirror=True, subsurf=1)

    # Crisp black window frames + B-pillar divider between main door glass and rear quarter glass
    sw_top, sw_bot = [], []
    for i in range(27):
        y = -0.78 + (i / 26.0) * (0.86 - (-0.78))
        zb = pchip(PTS_Z_BELT, y) + 0.006
        xb = pchip(PTS_X_BELT, y) - 0.012
        zr = pchip(PTS_Z_ROOF, y) - 0.014
        xr = pchip(PTS_X_ROOF, y) + 0.002
        if y > 0.42:
            tt = smoothstep(0.42, 0.86, y)
            zb = zb + (zr - zb) * (0.64 * tt ** 1.15)
            zr = zr - (zr - zb) * (0.36 * tt ** 1.40)
        if y < -0.60:
            tt = smoothstep(-0.60, -0.78, y)
            zr = zr - (zr - zb) * (0.82 * tt ** 1.12)
        sw_bot.append((xb + 0.004, y, zb))
        sw_top.append((xr + 0.004, y, zr))
    build_tube("M1_WinTrim_Bot", sw_bot, 0.011, col_details, mat_rubber)
    build_tube("M1_WinTrim_Top", sw_top, 0.012, col_details, mat_rubber)

    # Angled B-pillar separating main door glass from rear quarter glass (clearly seen in side view!)
    build_tube("M1_BPillar", [
        (pchip(PTS_X_BELT, 0.36) - 0.008, 0.36, pchip(PTS_Z_BELT, 0.36) + 0.008),
        (0.5 * (pchip(PTS_X_BELT, 0.40) + pchip(PTS_X_ROOF, 0.42)) + 0.004, 0.41,
         0.5 * (pchip(PTS_Z_BELT, 0.40) + pchip(PTS_Z_ROOF, 0.42))),
        (pchip(PTS_X_ROOF, 0.45) + 0.002, 0.45, pchip(PTS_Z_ROOF, 0.45) - 0.014),
    ], 0.020, col_details, mat_gloss_blk)

    # Rear quarter glass back edge trim
    build_tube("M1_CPillarTrim", [
        sw_bot[-1],
        sw_top[-1],
    ], 0.012, col_details, mat_rubber)

    # ==========================================================================
    #  5. REAR WINDOW BLACK VENETIAN LOUVERS & SIDE BUTTRESS LOUVERS
    # ==========================================================================
    # Recessed dark rear glass/engine cover beneath louvers
    build_roof_band("M1_RearWindowBacking", 0.58, 1.80, 12, 8, mat_matte_blk, z_off=-0.048, inset=0.052, subsurf=0)

    # 6 crisp matte-black horizontal rear window louvers (classic BMW M1 feature!)
    n_louvers = 6
    y_lv_start, y_lv_end = 0.64, 1.72
    step_lv = (y_lv_end - y_lv_start) / n_louvers
    for idx in range(n_louvers):
        y0 = y_lv_start + idx * step_lv
        y1 = y0 + step_lv * 0.78
        bm_lv = bmesh.new()
        nx_l = 8
        top_f, top_b, bot_f, bot_b = [], [], [], []
        for j in range(nx_l + 1):
            tx = j / nx_l
            xr0 = pchip(PTS_X_ROOF, y0) - 0.056
            xr1 = pchip(PTS_X_ROOF, y1) - 0.058
            x0, x1 = tx * xr0, tx * xr1
            zc0, zr0 = pchip(PTS_Z_CENTER, y0), pchip(PTS_Z_ROOF, y0) + 0.006
            zc1, zr1 = pchip(PTS_Z_CENTER, y1), pchip(PTS_Z_ROOF, y1) + 0.006
            z0 = zr0 + (zc0 - zr0) * (1.0 - tx ** 2.2) - 0.006
            z1 = zr1 + (zc1 - zr1) * (1.0 - tx ** 2.2) + 0.012  # stepped up rear lip for crisp louver shadow!
            thick = 0.014
            top_f.append(bm_lv.verts.new((x0, y0, z0)))
            top_b.append(bm_lv.verts.new((x1, y1, z1)))
            bot_f.append(bm_lv.verts.new((x0, y0 + 0.008, z0 - thick)))
            bot_b.append(bm_lv.verts.new((x1, y1 - 0.004, z1 - thick)))
        for j in range(nx_l):
            bm_lv.faces.new((top_f[j], top_f[j + 1], top_b[j + 1], top_b[j]))
            bm_lv.faces.new((bot_f[j], bot_b[j], bot_b[j + 1], bot_f[j + 1]))
            bm_lv.faces.new((top_f[j], bot_f[j], bot_f[j + 1], top_f[j + 1]))
            bm_lv.faces.new((top_b[j], top_b[j + 1], bot_b[j + 1], bot_b[j]))
        bm_lv.faces.new((top_f[-1], top_b[-1], bot_b[-1], bot_f[-1]))
        make_obj_bm(f"M1_RearLouver_{idx}", bm_lv, col_rear, mat_matte_blk, mirror=True, subsurf=0, smooth=False)

    # Side buttress black slatted intake vents behind rear quarter window (visible in side view!)
    bm_sv = bmesh.new()
    for k in range(7):
        ys = 0.94 + k * 0.115
        xr_s = pchip(PTS_X_ROOF, ys)
        xb_s = pchip(PTS_X_BELT, ys)
        zr_s = pchip(PTS_Z_ROOF, ys)
        zb_s = pchip(PTS_Z_BELT, ys)
        x_mid = xr_s + 0.56 * (xb_s - xr_s) + 0.006
        z_mid = zr_s + 0.54 * (zb_s - zr_s) + 0.004
        add_box_oriented(bm_sv, (x_mid, ys, z_mid), (0.040, 0.055, 0.018), rot_euler=(-12.0, 26.0, 0.0))
    make_obj_bm("M1_SideButtressVents", bm_sv, col_rear, mat_matte_blk, mirror=True, subsurf=0, smooth=False)

    # ==========================================================================
    #  6. BVH RAYCAST HELPERS (BodyShell + HoodDeck)
    # ==========================================================================
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    bvh_body = BVHTree.FromObject(bs, deps)
    bvh_hood = BVHTree.FromObject(hood_obj, deps)

    def hood_ray(x, y):
        loc, norm, _, _ = bvh_hood.ray_cast(Vector((x, y, 2.0)), Vector((0, 0, -1)))
        if loc is not None:
            return loc, norm.normalized()
        return Vector((x, y, pchip(PTS_Z_CENTER, y))), Vector((0, 0, 1))

    # ==========================================================================
    #  7. FRONT FASCIA: ICONIC MINI BMW KIDNEYS, RECESSED GRILLE, FOGS, CHIN SPOILER & HOOD VENT
    # ==========================================================================
    # Recessed black full-width front bumper grille housing (Z = 0.245..0.385)
    bm_fg = bmesh.new()
    add_box_oriented(bm_fg, (0.0, -2.075, 0.315), (1.64, 0.14, 0.128))
    make_obj_bm("M1_FrontGrilleBack", bm_fg, col_front, mat_grille, mirror=False, smooth=False)

    # Black horizontal bumper trim bar above grille & side wrap-around black rub strip
    rub_pts = []
    # Front wrap
    for i in range(9):
        f = i / 8.0
        x = 0.865 * math.sin(f * math.pi * 0.5)
        y = -2.172 + 0.255 * (f ** 3.1)
        z = 0.422 + 0.048 * (f ** 1.4)
        rub_pts.append((x, y, z))
    # Side run (ahead of front wheel)
    rub_pts.append((0.916, -1.63, 0.472))
    build_tube("M1_RubStrip_Front", rub_pts, 0.015, col_details, mat_rubber, mirror=True, bev_res=2)

    # Side horizontal black rub strip between front & rear wheel arches (super prominent in side view!)
    side_rub_pts = []
    for i in range(11):
        y = -0.87 + (i / 10.0) * (0.91 - (-0.87))
        xw = pchip(PTS_HW_MAX, y) + 0.008
        z = 0.476 + 0.008 * ((y + 0.87) / 1.78)
        side_rub_pts.append((xw, y, z))
    build_tube("M1_RubStrip_Side", side_rub_pts, 0.016, col_details, mat_rubber, mirror=True, bev_res=2)

    # Rear wrap-around black bumper rub strip (behind rear wheel -> across rear fascia!)
    rear_rub_pts = [(0.922, 1.69, 0.486), (0.908, 1.94, 0.488)]
    for i in range(9):
        t = 1.0 - i / 8.0
        x = 0.880 * math.sin(t * math.pi * 0.5)
        y = 2.162 - 0.180 * (t ** 3.5)
        rear_rub_pts.append((x, y, 0.490))
    build_tube("M1_RubStrip_Rear", rear_rub_pts, 0.018, col_details, mat_rubber, mirror=True, bev_res=2)

    # Horizontal black slats inside front grille (flanking kidneys)
    bm_fsl = bmesh.new()
    for zk in (0.282, 0.315, 0.348):
        add_box_oriented(bm_fsl, (0.48, -2.125, zk), (0.64, 0.045, 0.012))
    make_obj_bm("M1_FrontGrilleSlats", bm_fsl, col_front, mat_matte_blk, mirror=True, smooth=False)

    # Iconic Mini BMW Twin Kidney Grilles (Center X = ±0.068 m, Z = 0.252..0.382 m!)
    for side_x in (0.068,):
        # Chrome outer kidney bezel frame
        kd_pts = [
            (side_x - 0.046, -2.148, 0.258),
            (side_x + 0.046, -2.146, 0.258),
            (side_x + 0.052, -2.148, 0.278),
            (side_x + 0.052, -2.154, 0.362),
            (side_x + 0.042, -2.156, 0.382),
            (side_x - 0.042, -2.158, 0.382),
            (side_x - 0.050, -2.156, 0.362),
            (side_x - 0.050, -2.150, 0.278),
        ]
        build_tube("M1_KidneyFrame", kd_pts, 0.0085, col_front, mat_chrome, closed=True, mirror=True, bev_res=3)

        # Black vertical kidney slats inside each kidney
        bm_ks = bmesh.new()
        add_box_oriented(bm_ks, (side_x, -2.138, 0.320), (0.094, 0.025, 0.120))
        make_obj_bm("M1_KidneyBack", bm_ks, col_front, mat_grille, mirror=True, smooth=False)

        bm_kv = bmesh.new()
        for kx in (-0.030, -0.015, 0.0, 0.015, 0.030):
            add_box_oriented(bm_kv, (side_x + kx, -2.148, 0.320), (0.005, 0.022, 0.114))
        make_obj_bm("M1_KidneySlats", bm_kv, col_front, mat_matte_blk, mirror=True, smooth=False)

    # Glowing Rectangular Front Fog / Driving Lights inside bumper grille (X = 0.47..0.69 m)
    bm_fog = bmesh.new()
    add_box_oriented(bm_fog, (0.575, -2.112, 0.314), (0.210, 0.042, 0.078), rot_euler=(0.0, 0.0, -7.0))
    make_obj_bm("M1_FrontFogLights", bm_fog, col_front, mat_fog_glow, mirror=True, smooth=False)

    # Clear glass cover over fog lights
    bm_fogl = bmesh.new()
    add_box_oriented(bm_fogl, (0.575, -2.132, 0.314), (0.216, 0.010, 0.084), rot_euler=(0.0, 0.0, -7.0))
    make_obj_bm("M1_FrontFogLens", bm_fogl, col_front, mat_lens_clear, mirror=True, smooth=False)

    # Outer Amber Corner Turn Signals in front bumper (X = 0.70..0.81 m)
    bm_fsig = bmesh.new()
    add_box_oriented(bm_fsig, (0.745, -2.082, 0.314), (0.115, 0.045, 0.074), rot_euler=(0.0, 0.0, -16.0))
    make_obj_bm("M1_FrontTurnSignals", bm_fsig, col_front, mat_amber_lens, mirror=True, smooth=False)

    # Prominent Matte-Black Front Chin Spoiler / Air Dam (Z = 0.132..0.228 m, classic M1 front lip!)
    bm_ch = bmesh.new()
    nx_c = 12
    c_tf, c_bf, c_tb, c_bb = [], [], [], []
    for j in range(nx_c + 1):
        tx = j / nx_c
        x = 0.855 * math.sin(tx * math.pi * 0.5)
        y_f = -2.075 + 0.255 * (tx ** 2.6)
        y_b = y_f + 0.14
        z_t = 0.226 + 0.008 * tx
        z_b = 0.132 + 0.016 * (tx ** 1.5)
        c_tf.append(bm_ch.verts.new((x, y_f - 0.015, z_t)))
        c_bf.append(bm_ch.verts.new((x, y_f - 0.032, z_b)))
        c_tb.append(bm_ch.verts.new((x, y_b, z_t)))
        c_bb.append(bm_ch.verts.new((x, y_b, z_b + 0.012)))
    for j in range(nx_c):
        bm_ch.faces.new((c_tf[j], c_tf[j + 1], c_bf[j + 1], c_bf[j]))
        bm_ch.faces.new((c_bf[j], c_bf[j + 1], c_bb[j + 1], c_bb[j]))
        bm_ch.faces.new((c_tb[j], c_tf[j], c_tf[j + 1], c_tb[j + 1]))
        bm_ch.faces.new((c_tb[j], c_bb[j], c_bb[j + 1], c_tb[j + 1]))
    bm_ch.faces.new((c_tf[-1], c_tb[-1], c_bb[-1], c_bf[-1]))
    make_obj_bm("M1_FrontChinSpoiler", bm_ch, col_front, mat_matte_blk, mirror=True, subsurf=1)

    # Center Hood Radiator Exit Vent with Horizontal Black Louvers (Y = -1.62..-1.20, X = ±0.23)
    bm_hv = bmesh.new()
    for k in range(6):
        yh = -1.58 + k * 0.072
        p_c, _ = hood_ray(0.0, yh)
        add_box_oriented(bm_hv, (0.0, yh, p_c.z + 0.008), (0.42, 0.032, 0.010), rot_euler=(-12.0, 0.0, 0.0))
    # Dark backing plate inside hood vent
    p_hv0, _ = hood_ray(0.0, -1.40)
    add_box_oriented(bm_hv, (0.0, -1.40, p_hv0.z - 0.002), (0.44, 0.42, 0.008), rot_euler=(-12.5, 0.0, 0.0))
    make_obj_bm("M1_HoodCenterVent", bm_hv, col_front, mat_matte_blk, mirror=False, smooth=False)

    # Subtle Closed Pop-Up Headlight Door Seams on Hood (X = 0.44..0.76, Y = -2.02..-1.68)
    hl_seam = []
    for (hx, hy) in [
        (0.45, -2.00), (0.76, -1.96), (0.77, -1.68), (0.46, -1.69), (0.45, -2.00)
    ]:
        p, n = hood_ray(hx, hy)
        hl_seam.append(tuple(p + n * 0.0025))
    build_tube("M1_PopUpHeadlightSeam", hl_seam, 0.0032, col_front, mat_matte_blk, closed=False, mirror=True, bev_res=2)

    # Front BMW Roundel on Nose (centered at X = 0, Y = -2.04)
    p_fb, n_fb = hood_ray(0.0, -2.04)
    build_bmw_roundel(
        "M1_Badge_Front", p_fb + n_fb * 0.004, n_fb, 0.042,
        col_details, mat_chrome, mat_gloss_blk, mat_bmw_blue, mat_bmw_white
    )

    # ==========================================================================
    #  8. REAR FASCIA: CLASSIC M1 TAILLIGHTS, LICENSE BAY, DIFFUSER, DUAL EXHAUST & TWIN ROUNDELS
    # ==========================================================================
    # Recessed black rear tail panel spanning full rear width (Z = 0.545..0.735)
    bm_rp = bmesh.new()
    add_box_oriented(bm_rp, (0.0, 2.132, 0.640), (1.70, 0.065, 0.175))
    make_obj_bm("M1_RearTailPanel", bm_rp, col_rear, mat_matte_blk, mirror=False, smooth=False)

    # Classic BMW M1 Multi-Chamber Rectangular Taillights (X = 0.34..0.84 m, Z = 0.562..0.718 m)
    # 1) Outer Amber Turn Signal (X = 0.70..0.835)
    bm_ta = bmesh.new()
    add_box_oriented(bm_ta, (0.768, 2.148, 0.640), (0.132, 0.048, 0.144))
    make_obj_bm("M1_Tail_Amber", bm_ta, col_rear, mat_amber_lens, mirror=True, smooth=False)

    # 2) Inner-Upper Red Brake/Tail Light (X = 0.35..0.695, Z = 0.630..0.712) + Red outer lower
    bm_tr = bmesh.new()
    add_box_oriented(bm_tr, (0.522, 2.152, 0.674), (0.346, 0.044, 0.076))
    add_box_oriented(bm_tr, (0.618, 2.152, 0.602), (0.156, 0.044, 0.068))
    make_obj_bm("M1_Tail_Red", bm_tr, col_rear, mat_tail_red, mirror=True, smooth=False)

    # 3) Inner-Lower White Reverse Light (X = 0.35..0.535, Z = 0.568..0.634)
    bm_tw = bmesh.new()
    add_box_oriented(bm_tw, (0.442, 2.152, 0.602), (0.184, 0.044, 0.068))
    make_obj_bm("M1_Tail_Reverse", bm_tw, col_rear, mat_tail_white, mirror=True, smooth=False)

    # Crisp black divider grid ribs on taillights (classic BMW E26 / 6-series style!)
    bm_td = bmesh.new()
    for rx in (0.348, 0.538, 0.698, 0.836):
        add_box_oriented(bm_td, (rx, 2.168, 0.640), (0.010, 0.022, 0.152))
    add_box_oriented(bm_td, (0.592, 2.168, 0.636), (0.492, 0.022, 0.010))
    add_box_oriented(bm_td, (0.592, 2.168, 0.716), (0.494, 0.024, 0.012))
    add_box_oriented(bm_td, (0.592, 2.168, 0.564), (0.494, 0.024, 0.012))
    make_obj_bm("M1_Tail_Dividers", bm_td, col_rear, mat_matte_blk, mirror=True, smooth=False)

    # Center black license plate recess surround
    bm_lp = bmesh.new()
    add_box_oriented(bm_lp, (0.0, 2.156, 0.640), (0.62, 0.014, 0.145))
    make_obj_bm("M1_LicenseBay", bm_lp, col_rear, mat_gloss_blk, mirror=False, smooth=False)

    # Lower Rear Black Diffuser / Center Cutout (Z = 0.215..0.385, X = ±0.46)
    bm_rd = bmesh.new()
    add_box_oriented(bm_rd, (0.0, 2.105, 0.285), (0.86, 0.12, 0.145), rot_euler=(14.0, 0.0, 0.0))
    make_obj_bm("M1_RearLowerDiffuser", bm_rd, col_rear, mat_matte_blk, mirror=False, smooth=False)

    # Twin Chrome Exhaust Tips on the LEFT side (+X = 0.56 & 0.65, clearly visible in rear & side views!)
    bm_ex = bmesh.new()
    for ex_x in (0.565, 0.648):
        g_o = bmesh.ops.create_cone(
            bm_ex, cap_ends=True, cap_tris=False, segments=20,
            radius1=0.034, radius2=0.034, depth=0.19
        )
        bmesh.ops.transform(
            bm_ex,
            matrix=Matrix.Translation((ex_x, 2.155, 0.295)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
            verts=g_o['verts']
        )
    make_obj_bm("M1_DualExhaust", bm_ex, col_rear, mat_chrome, mirror=False, smooth=True)

    # Dark inner bores of twin exhaust tips
    bm_exi = bmesh.new()
    for ex_x in (0.565, 0.648):
        g_i = bmesh.ops.create_cone(
            bm_exi, cap_ends=True, cap_tris=False, segments=16,
            radius1=0.026, radius2=0.026, depth=0.05
        )
        bmesh.ops.transform(
            bm_exi,
            matrix=Matrix.Translation((ex_x, 2.238, 0.295)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
            verts=g_i['verts']
        )
    make_obj_bm("M1_DualExhaustBores", bm_exi, col_rear, mat_matte_blk, mirror=False, smooth=True)

    # Signature Twin Rear BMW Roundels on BOTH Left & Right Upper Rear Corners (iconic M1 detail!)
    for sx in (1.0, -1.0):
        side_tag = "L" if sx > 0 else "R"
        build_bmw_roundel(
            f"M1_Badge_Rear_{side_tag}",
            Vector((sx * 0.745, 2.095, 0.865)),
            Vector((0.0, 0.42, 0.90)),
            0.038,
            col_details, mat_chrome, mat_gloss_blk, mat_bmw_blue, mat_bmw_white
        )

    # ==========================================================================
    #  9. LARGE SWEPT-BACK REAR WING (M1 PROCAR / CUSTOM STYLE IN DAMASK LIVERY!)
    # ==========================================================================
    # Main wide airfoil wing blade spanning X = -0.845 to +0.845, Z = 1.155..1.215
    # Swept slightly back with clean airfoil cross-section and rear gurney lip
    wing_chord_pts = [
        (1.860, 1.168),  # Leading edge
        (1.945, 1.192),  # Upper front camber
        (2.090, 1.198),  # Upper mid
        (2.240, 1.210),  # Raised trailing edge (gurney upturn!)
        (2.275, 1.216),  # Trailing tip
        (2.275, 1.192),  # Trailing underside
        (2.140, 1.165),  # Lower mid
        (1.970, 1.148),  # Lower front
        (1.868, 1.154),  # Leading lower
    ]
    bm_wp = bmesh.new()
    nx_w = 14
    w_rings = []
    for i in range(nx_w + 1):
        tx = i / nx_w
        x = tx * 0.838
        # Slight upward arch in center for dynamic sports look, flat at tips
        dz = 0.008 * (1.0 - tx * tx)
        ring = [bm_wp.verts.new((x, y, z + dz)) for (y, z) in wing_chord_pts]
        w_rings.append(ring)
    np_w = len(wing_chord_pts)
    for i in range(nx_w):
        for j in range(np_w):
            nj = (j + 1) % np_w
            bm_wp.faces.new((w_rings[i][j], w_rings[i + 1][j], w_rings[i + 1][nj], w_rings[i][nj]))
    bm_wp.faces.new(w_rings[-1])
    make_obj_bm("M1_Wing_MainPlane", bm_wp, col_wing, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=35)

    # Swept-back Dual-Strut Wing Endplates / Side Pylons (matching the exact open-window pylon in the side view!)
    # Outer vertical endplate flange + swept front strut + swept rear strut + top cap
    # Front angled pylon strut (leans back from Y=1.42..1.64 at deck Z=0.87 up to Y=1.80..1.98 at Z=1.22)
    front_strut_2d = [
        (1.44, 0.875),
        (1.62, 0.865),
        (1.96, 1.210),
        (1.82, 1.215),
    ]
    bm_ws1 = bmesh.new()
    add_prism_extrude(bm_ws1, front_strut_2d, 0.775, 0.850)
    make_obj_bm("M1_Wing_FrontPylon", bm_ws1, col_wing, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=30)

    # Rear swept pylon strut (leans back from Y=1.74..1.98 at deck Z=0.85 up to Y=2.12..2.31 at Z=1.22)
    rear_strut_2d = [
        (1.74, 0.855),
        (1.98, 0.850),
        (2.31, 1.218),
        (2.12, 1.218),
    ]
    bm_ws2 = bmesh.new()
    add_prism_extrude(bm_ws2, rear_strut_2d, 0.775, 0.850)
    make_obj_bm("M1_Wing_RearPylon", bm_ws2, col_wing, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=30)

    # Upper Endplate Rail connecting front & rear struts cleanly along wing tip
    top_endplate_2d = [
        (1.79, 1.145),
        (2.29, 1.155),
        (2.32, 1.228),
        (1.81, 1.225),
    ]
    bm_wep = bmesh.new()
    add_prism_extrude(bm_wep, top_endplate_2d, 0.818, 0.862)
    make_obj_bm("M1_Wing_EndplateCap", bm_wep, col_wing, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=30)

    # Lower wing base plinth sitting cleanly on the rear fender shoulder
    base_plinth_2d = [
        (1.42, 0.840),
        (2.00, 0.835),
        (1.98, 0.895),
        (1.46, 0.905),
    ]
    bm_wbp = bmesh.new()
    add_prism_extrude(bm_wbp, base_plinth_2d, 0.768, 0.854)
    make_obj_bm("M1_Wing_BasePlinth", bm_wbp, col_wing, mat_damask, mirror=True, subsurf=1, auto_smooth_deg=30)

    # ==========================================================================
    #  10. EXTERIOR DETAILS: SIDE MIRRORS, DOOR HANDLES, WIPER, ROOF ANTENNA
    # ==========================================================================
    # Classic 1980s Blocky Black BMW Flag Mirrors (clearly seen in front & side views!)
    bm_mr = bmesh.new()
    # Stalk from front door corner
    add_box_oriented(bm_mr, (0.870, -0.60, 0.790), (0.080, 0.055, 0.042), rot_euler=(0.0, -24.0, 0.0))
    # Rectangular mirror housing
    add_box_oriented(bm_mr, (0.945, -0.585, 0.842), (0.140, 0.072, 0.088), rot_euler=(0.0, 0.0, 8.0))
    make_obj_bm("M1_SideMirrors", bm_mr, col_details, mat_matte_blk, mirror=True, subsurf=1)

    # Mirror reflective glass face
    bm_mrg = bmesh.new()
    add_box_oriented(bm_mrg, (0.945, -0.548, 0.842), (0.122, 0.008, 0.072), rot_euler=(0.0, 0.0, 8.0))
    make_obj_bm("M1_SideMirrorGlass", bm_mrg, col_details, mat_chrome, mirror=True, smooth=False)

    # Classic recessed black horizontal door handle (right below window line near B-pillar)
    bm_dh = bmesh.new()
    add_box_oriented(bm_dh, (0.868, 0.14, 0.715), (0.022, 0.135, 0.032))
    make_obj_bm("M1_DoorHandles", bm_dh, col_details, mat_matte_blk, mirror=True, smooth=False)

    # Single Windshield Wiper (parked across bottom of windshield, visible in front view!)
    wiper_pts = [
        (-0.08, -0.845, 0.795),
        (-0.34, -0.805, 0.818),
        (-0.56, -0.770, 0.824),
    ]
    build_tube("M1_WiperArm", wiper_pts, 0.008, col_details, mat_matte_blk, mirror=False, bev_res=2)

    # Angled Roof Antenna (center front of roof, swept back ~35 deg, clearly seen in front & side views!)
    ant_pts = [
        (0.0, -0.16, 1.148),
        (0.0,  0.14, 1.355),
    ]
    build_tube("M1_RoofAntenna", ant_pts, 0.0045, col_details, mat_matte_blk, mirror=False, bev_res=2)
    bm_ab = bmesh.new()
    add_box_oriented(bm_ab, (0.0, -0.16, 1.150), (0.024, 0.042, 0.016))
    make_obj_bm("M1_AntennaBase", bm_ab, col_details, mat_matte_blk, mirror=False, smooth=False)

    # ==========================================================================
    #  11. CABIN INTERIOR, WHEEL WELL LINERS & UNDERBODY PAN
    # ==========================================================================
    # Dark interior cabin floor & rear firewall (prevents seeing daylight through cabin)
    bm_in = bmesh.new()
    add_box_oriented(bm_in, (0.0, -0.12, 0.25), (1.36, 1.48, 0.08))   # cabin floor
    add_box_oriented(bm_in, (0.0, 0.56, 0.62), (1.34, 0.10, 0.68))    # rear engine bulkhead
    add_box_oriented(bm_in, (0.0, -0.78, 0.64), (1.36, 0.34, 0.24))   # dashboard
    add_box_oriented(bm_in, (0.34, -0.68, 0.77), (0.42, 0.20, 0.10))  # instrument binnacle (LHD +X)
    add_box_oriented(bm_in, (0.0, -0.05, 0.44), (0.24, 1.25, 0.26))   # center tunnel console
    make_obj_bm("M1_InteriorTub", bm_in, col_details, mat_int_dark, mirror=False, smooth=False)

    # Twin Bucket Sports Seats (LHD +X & Passenger -X)
    bm_st = bmesh.new()
    for sx in (0.35, -0.35):
        add_box_oriented(bm_st, (sx, 0.02, 0.36), (0.44, 0.48, 0.11), rot_euler=(6.0, 0.0, 0.0))
        add_box_oriented(bm_st, (sx, 0.28, 0.64), (0.44, 0.11, 0.54), rot_euler=(-20.0, 0.0, 0.0))
        add_box_oriented(bm_st, (sx, 0.37, 0.94), (0.24, 0.09, 0.17), rot_euler=(-12.0, 0.0, 0.0))
    make_obj_bm("M1_Seats", bm_st, col_details, mat_int_seat, mirror=False, subsurf=1)

    # Classic 3-spoke Steering Wheel on LHD (+X = 0.35)
    sw_pts = []
    for i in range(20):
        ang = 2 * math.pi * i / 20
        sw_pts.append((0.35 + 0.16 * math.cos(ang), -0.44 + 0.05 * math.sin(ang), 0.72 + 0.15 * math.sin(ang)))
    build_tube("M1_SteeringWheel", sw_pts, 0.016, col_details, mat_int_dark, closed=True, mirror=False, bev_res=2)

    # Wheel Well Dark Inner Liners (4 arched drums tucked behind the tires)
    bm_ww = bmesh.new()
    for (ya, za, ra, x_in) in (
        (Y_F_AXLE, R_TIRE_F, R_ARCH_F - 0.008, 0.72),
        (Y_R_AXLE, R_TIRE_R, R_ARCH_R - 0.008, 0.70),
    ):
        g_c = bmesh.ops.create_cone(
            bm_ww, cap_ends=True, cap_tris=False, segments=24,
            radius1=ra, radius2=ra, depth=0.34
        )
        bmesh.ops.transform(
            bm_ww,
            matrix=Matrix.Translation((x_in, ya, za)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
            verts=g_c['verts']
        )
    make_obj_bm("M1_WheelWells", bm_ww, col_body, mat_matte_blk, mirror=True, smooth=True)

    # Flat Underbody Pan
    bm_ub = bmesh.new()
    add_box_oriented(bm_ub, (0.0, 0.02, 0.165), (1.46, 3.80, 0.04))
    make_obj_bm("M1_UnderbodyPan", bm_ub, col_body, mat_matte_blk, mirror=False, smooth=False)

    # ==========================================================================
    #  12. REUSE PROJECT WHEELS (Appended from pagani_zonda.blend!)
    # ==========================================================================
    wheel_specs = {
        "Wheel_FL":         ((+0.778, Y_F_AXLE, R_TIRE_F), 0.242, R_TIRE_F * 2.0),
        "Wheel_FR":         ((-0.778, Y_F_AXLE, R_TIRE_F), 0.242, R_TIRE_F * 2.0),
        "Wheel_RL":         ((+0.772, Y_R_AXLE, R_TIRE_R), 0.285, R_TIRE_R * 2.0),
        "Wheel_RR":         ((-0.772, Y_R_AXLE, R_TIRE_R), 0.285, R_TIRE_R * 2.0),
        "Wheel_Caliper_FL": ((+0.778, Y_F_AXLE, R_TIRE_F), 0.242, R_TIRE_F * 2.0),
        "Wheel_Caliper_FR": ((-0.778, Y_F_AXLE, R_TIRE_F), 0.242, R_TIRE_F * 2.0),
        "Wheel_Caliper_RL": ((+0.772, Y_R_AXLE, R_TIRE_R), 0.285, R_TIRE_R * 2.0),
        "Wheel_Caliper_RR": ((-0.772, Y_R_AXLE, R_TIRE_R), 0.285, R_TIRE_R * 2.0),
    }

    if donor_wheel_blend and os.path.exists(donor_wheel_blend):
        with bpy.data.libraries.load(donor_wheel_blend) as (df, dt):
            dt.objects = [n for n in wheel_specs.keys() if n in df.objects]

        # Measure front/rear donor scale ratios from the wheel meshes so calipers scale identically
        donor_ratios = {}
        loaded_objs = [o for o in dt.objects if o is not None]
        for ob in loaded_objs:
            col_wheels.objects.link(ob)

        for ob in loaded_objs:
            if not ob.name.startswith("Wheel_Caliper"):
                bb = [Vector(v) for v in ob.bound_box]
                sx_cur = max(v.x for v in bb) - min(v.x for v in bb)
                sy_cur = max(v.y for v in bb) - min(v.y for v in bb)
                sz_cur = max(v.z for v in bb) - min(v.z for v in bb)
                diam_cur = max(sy_cur, sz_cur, 0.01)
                tgt_loc, tgt_w, tgt_d = wheel_specs[ob.name]
                donor_ratios[ob.name[-2:]] = (tgt_w / max(sx_cur, 0.01), tgt_d / diam_cur)

        for ob in loaded_objs:
            tgt_loc, _, _ = wheel_specs[ob.name]
            quad = ob.name[-2:]
            rw, rd = donor_ratios.get(quad, (0.90, 0.90))
            ob.location = Vector(tgt_loc)
            ob.rotation_euler = (0.0, 0.0, 0.0)
            ob.scale = Vector((rw, rd, rd))
            # Apply scale directly into mesh vertices so object scale stays (1,1,1) with origin at hub center!
            if ob.type == 'MESH' and ob.data:
                me = ob.data
                if me.users > 1:
                    me = me.copy()
                    ob.data = me
                sm = Matrix.Diagonal((rw, rd, rd, 1.0))
                me.transform(sm)
                me.update()
                ob.scale = Vector((1.0, 1.0, 1.0))

                # Restyle the reused wheel's dark spokes to classic BMW M1 metallic silver alloy!
                for idx_m, m in enumerate(me.materials):
                    if m and ("rimblack" in m.name.lower() or "darkchrome" in m.name.lower()):
                        me.materials[idx_m] = mat_alloy
        print(f"Reused {len(loaded_objs)} wheel/caliper objects from {os.path.basename(donor_wheel_blend)}")
    else:
        print(f"WARNING: donor wheel blend not found: {donor_wheel_blend}")

    # ==========================================================================
    #  13. STUDIO LIGHTING & CAMERA (Clean White Cyclorama Matching Reference!)
    # ==========================================================================
    bm_fl = bmesh.new()
    bmesh.ops.create_grid(bm_fl, x_segments=1, y_segments=1, size=26.0)
    make_obj_bm("Studio_Floor", bm_fl, col_studio, mat_floor, mirror=False, subsurf=0, smooth=True)

    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.92, 0.93, 0.95, 1.0)
    bg.inputs['Strength'].default_value = 0.85

    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    ev = scene.eevee
    if hasattr(ev, 'use_gtao'):
        ev.use_gtao = True
        ev.gtao_distance = 0.70
    if hasattr(ev, 'use_bloom'):
        ev.use_bloom = True
        ev.bloom_threshold = 1.8
        ev.bloom_intensity = 0.04
    if hasattr(ev, 'taa_render_samples'):
        ev.taa_render_samples = 24
    try:
        scene.view_settings.view_transform = 'Filmic'
        scene.view_settings.look = 'Medium High Contrast'
        scene.view_settings.exposure = 0.08
    except Exception:
        pass

    def add_area(name, loc, tgt, energy, sx, sy, color=(1.0, 1.0, 1.0)):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = energy
        ld.shape = 'RECTANGLE'
        ld.size = sx
        ld.size_y = sy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        col_studio.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

    add_area("Key_TopStrip",      (0.0,  0.0, 4.4), (0.0,  0.0, 0.6), 460, 2.4, 6.0, (1.0, 0.99, 0.99))
    add_area("Key_FrontLeftSoft", (4.2, -4.4, 2.2), (0.0, -0.3, 0.5), 340, 3.2, 1.8, (0.99, 0.99, 1.0))
    add_area("Fill_FrontRight",   (-4.4, -3.5, 1.9), (0.0, -0.3, 0.5), 250, 3.0, 1.6, (1.0, 0.99, 0.98))
    add_area("Rim_Rear",          (-3.4,  4.4, 2.2), (0.0,  0.8, 0.6), 340, 3.4, 1.8, (0.98, 0.99, 1.0))

    cam_d = bpy.data.cameras.new("Hero_Camera")
    cam_d.lens = 58
    cam = bpy.data.objects.new("Hero_Camera", cam_d)
    col_studio.objects.link(cam)
    scene.camera = cam
    cam_pos = Vector((4.3, -4.2, 1.12))
    cam_tgt = Vector((0.0, 0.0, 0.55))
    cam.location = cam_pos
    cam.rotation_euler = (cam_tgt - cam_pos).to_track_quat('-Z', 'Y').to_euler()

    bpy.context.view_layer.update()

    # Compute car bounding box & evaluated triangle count (excluding Studio)
    car_objs = [o for o in col_root.all_objects if o.type in {'MESH', 'CURVE'}]
    deps_final = bpy.context.evaluated_depsgraph_get()
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    total_tris = 0
    for o in car_objs:
        ev_o = o.evaluated_get(deps_final)
        me_tmp = ev_o.to_mesh()
        if me_tmp:
            me_tmp.calc_loop_triangles()
            total_tris += len(me_tmp.loop_triangles)
            ev_o.to_mesh_clear()
        for corner in ev_o.bound_box:
            wc = ev_o.matrix_world @ Vector(corner)
            min_co.x = min(min_co.x, wc.x)
            min_co.y = min(min_co.y, wc.y)
            min_co.z = min(min_co.z, wc.z)
            max_co.x = max(max_co.x, wc.x)
            max_co.y = max(max_co.y, wc.y)
            max_co.z = max(max_co.z, wc.z)
    sz = max_co - min_co
    print(
        f"BMW M1 Baroque built! Car objects: {len(car_objs)} | Tris: {total_tris:,} | "
        f"BBox W(X)={sz.x:.3f}m L(Y)={sz.y:.3f}m H(Z)={sz.z:.3f}m | "
        f"Z=[{min_co.z:.4f}, {max_co.z:.4f}]"
    )

    if save_blend_path:
        os.makedirs(os.path.dirname(save_blend_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_blend_path)
        print(f"Saved .blend -> {save_blend_path}")

    if export_glb_path:
        os.makedirs(os.path.dirname(export_glb_path), exist_ok=True)
        bpy.ops.object.select_all(action='DESELECT')
        for o in car_objs:
            o.select_set(True)
        if car_objs:
            bpy.context.view_layer.objects.active = car_objs[0]
        bpy.ops.export_scene.gltf(
            filepath=export_glb_path,
            export_format='GLB',
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_materials='EXPORT',
            export_normals=True,
            export_texcoords=True,
        )
        print(f"Exported game-ready .glb -> {export_glb_path}")


if __name__ == "__main__":
    build_bmw_m1(
        save_blend_path=r"c:\Users\GABI\Documents\Gta casabo\assets\models\bmw_m1.blend",
        export_glb_path=r"c:\Users\GABI\Documents\Gta casabo\assets\models\bmw_m1.glb",
    )
