"""
Lamborghini Huracan Liberty Walk Widebody (White + Gold Details + White Multi-Spoke Rims)
Procedural High-Craft Blender 3.6 Builder — Compatible with GTA Casabo (Three.js GLB)

Coordinate & Game Compatibility Conventions:
  - Blender Forward: -Y  -> glTF/Three.js Forward: +Z (Y-up export)
  - Blender Up:      +Z  -> glTF/Three.js Up:      +Y (tires rest on Z = 0.0)
  - Blender Left:    +X  -> glTF/Three.js Left:    +X (LHD driver seat at +X = 0.36 m)
  - Dimensions: Length 4.46 m | Widebody Width 2.08 m | Height 1.165 m
  - Front Axle: Y = -1.335 m, Z = 0.335 m | Rear Axle: Y = +1.285 m, Z = 0.350 m
  - Wheel Objects: Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR (single multi-mat mesh per wheel,
    origin at hub center) + Wheel_Caliper_FL/FR/RL/RR (separate non-spinning gold calipers)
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


def make_mesh_obj(name, verts, faces, col, mat, mirror=True, subsurf=1, smooth=True,
                  auto_smooth_deg=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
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


def make_obj_bm(name, bm, col, mat, mirror=False, subsurf=0, smooth=True, auto_smooth_deg=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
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


def add_prism_strip(bm, profile_pts, depth_vec, flip=False):
    """Extrude a 2D-like closed loop of 3D points along depth_vec into a closed solid."""
    n = len(profile_pts)
    vf = [bm.verts.new(Vector(p)) for p in profile_pts]
    vb = [bm.verts.new(Vector(p) + Vector(depth_vec)) for p in profile_pts]
    if flip:
        vf, vb = vb, vf
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((vf[i], vf[ni], vb[ni], vb[i]))
    bm.faces.new(vf)
    bm.faces.new(list(reversed(vb)))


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


def build_surf_patch(name, hit_fn, nu, nv, uv_fn, out_off, depth, col, mat,
                     mirror=True, subsurf=1, smooth=True):
    bm = bmesh.new()
    fg, bg = [], []
    for iv in range(nv + 1):
        tv = iv / nv
        rf, rb = [], []
        for iu in range(nu + 1):
            tu = iu / nu
            u, v = uv_fn(tu, tv)
            p, n = hit_fn(u, v)
            rf.append(bm.verts.new(p + n * out_off))
            rb.append(bm.verts.new(p - n * depth))
        fg.append(rf)
        bg.append(rb)
    for iv in range(nv):
        for iu in range(nu):
            bm.faces.new((fg[iv][iu], fg[iv][iu + 1], fg[iv + 1][iu + 1], fg[iv + 1][iu]))
            bm.faces.new((bg[iv][iu], bg[iv + 1][iu], bg[iv + 1][iu + 1], bg[iv][iu + 1]))
    for iu in range(nu):
        bm.faces.new((fg[0][iu], bg[0][iu], bg[0][iu + 1], fg[0][iu + 1]))
        bm.faces.new((fg[nv][iu], fg[nv][iu + 1], bg[nv][iu + 1], bg[nv][iu]))
    for iv in range(nv):
        bm.faces.new((fg[iv][0], fg[iv + 1][0], bg[iv + 1][0], bg[iv][0]))
        bm.faces.new((fg[iv][nu], bg[iv][nu], bg[iv + 1][nu], fg[iv + 1][nu]))
    return make_obj_bm(name, bm, col, mat, mirror=mirror, subsurf=subsurf, smooth=smooth)


# ==============================================================================
#  Main Huracan Widebody Builder
# ==============================================================================
def build_huracan_wb(save_blend_path=None, export_glb_path=None):
    clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    col_root = get_col("Huracan_Widebody")
    col_body = get_col("Huracan_Body", col_root)
    col_wide = get_col("Huracan_WidebodyKit", col_root)
    col_front = get_col("Huracan_Front", col_root)
    col_rear = get_col("Huracan_Rear", col_root)
    col_wheels = get_col("Huracan_Wheels", col_root)
    col_details = get_col("Huracan_Details", col_root)
    col_studio = get_col("Studio")

    # ── Materials (Semantic Names for Game & PBR Clarity) ──
    mat_white = make_mat(
        "Mat_Huracan_WhitePaint", (0.93, 0.94, 0.96),
        metallic=0.08, roughness=0.14, clearcoat=1.0, cc_rough=0.04, specular=0.65
    )
    mat_white_rim = make_mat(
        "Mat_Huracan_WhiteRim", (0.95, 0.96, 0.97),
        metallic=0.10, roughness=0.12, clearcoat=1.0, cc_rough=0.04, specular=0.72
    )
    mat_gold = make_mat(
        "Mat_Huracan_Gold", (0.85, 0.64, 0.20),
        metallic=0.96, roughness=0.18, clearcoat=0.45, cc_rough=0.08, specular=0.90
    )
    mat_gold_caliper = make_mat(
        "Mat_Huracan_GoldCaliper", (0.78, 0.58, 0.16),
        metallic=0.82, roughness=0.22, clearcoat=0.85, cc_rough=0.06, specular=0.80
    )
    mat_chrome = make_mat(
        "Mat_Huracan_Chrome", (0.88, 0.90, 0.93),
        metallic=1.0, roughness=0.08, specular=0.90
    )
    mat_gloss_blk = make_mat(
        "Mat_Huracan_GlossBlack", (0.015, 0.016, 0.020),
        metallic=0.12, roughness=0.08, clearcoat=1.0, cc_rough=0.04, specular=0.80
    )
    mat_matte_blk = make_mat(
        "Mat_Huracan_MatteBlack", (0.018, 0.019, 0.022),
        metallic=0.05, roughness=0.65, specular=0.28
    )
    mat_grille = make_mat(
        "Mat_Huracan_Grille", (0.012, 0.013, 0.016),
        metallic=0.18, roughness=0.48, specular=0.35
    )
    mat_glass_tint = make_mat(
        "Mat_Huracan_GlassTinted", (0.10, 0.15, 0.16),
        metallic=0.08, roughness=0.03, clearcoat=1.0, cc_rough=0.02,
        specular=0.95, alpha=0.42, blend='BLEND'
    )
    mat_head_lens = make_mat(
        "Mat_Huracan_HeadLens", (0.88, 0.93, 0.98),
        metallic=0.0, roughness=0.02, clearcoat=1.0, cc_rough=0.01,
        specular=1.0, alpha=0.18, blend='BLEND'
    )
    mat_tail_lens = make_mat(
        "Mat_Huracan_TailLens", (0.14, 0.012, 0.015),
        metallic=0.10, roughness=0.04, clearcoat=1.0, cc_rough=0.02,
        specular=0.95, alpha=0.42, blend='BLEND'
    )
    mat_head_drl = make_mat(
        "Mat_Huracan_HeadDRL", (0.96, 0.99, 1.0),
        metallic=0.0, roughness=0.08, emission=(0.96, 0.99, 1.0), em_str=5.5
    )
    mat_tail_led = make_mat(
        "Mat_Huracan_TailLED", (1.0, 0.06, 0.02),
        metallic=0.0, roughness=0.08, emission=(1.0, 0.08, 0.02), em_str=5.2
    )
    mat_tire = make_mat(
        "Mat_Huracan_Tire", (0.024, 0.025, 0.028),
        metallic=0.0, roughness=0.76, specular=0.22
    )
    mat_brake_disc = make_mat(
        "Mat_Huracan_BrakeDisc", (0.48, 0.50, 0.54),
        metallic=0.92, roughness=0.26
    )
    mat_int_dark = make_mat(
        "Mat_Huracan_InteriorDark", (0.045, 0.047, 0.052),
        metallic=0.0, roughness=0.65, specular=0.20
    )
    mat_int_light = make_mat(
        "Mat_Huracan_InteriorLight", (0.64, 0.65, 0.63),
        metallic=0.0, roughness=0.55, specular=0.24
    )
    mat_floor = make_mat(
        "Mat_StudioFloor", (0.87, 0.88, 0.89),
        metallic=0.0, roughness=0.58, specular=0.25
    )

    # ── Master Dimensions & Axle Specs ──
    Y_F_AXLE = -1.335
    Y_R_AXLE =  1.285
    R_TIRE_F =  0.335
    R_RIM_F  =  0.258
    R_ARCH_F =  0.368
    R_TIRE_R =  0.350
    R_RIM_R  =  0.268
    R_ARCH_R =  0.384

    # ── Blueprint Parametric Curves (Huracan Low Wedge Silhouette) ──
    # Centerline height along Y (front = -2.20, rear = +2.16)
    PTS_Z_CENTER = [
        (-2.20, 0.315), (-2.12, 0.435), (-1.95, 0.535), (-1.70, 0.635),
        (-1.35, 0.725), (-1.02, 0.790), (-0.88, 0.835), (-0.58, 0.975),
        (-0.24, 1.112), (0.04, 1.164),  (0.36, 1.160),  (0.68, 1.118),
        (1.04, 1.052),  (1.42, 0.978),  (1.78, 0.912),  (2.02, 0.872),
        (2.14, 0.835),
    ]
    # Body base half-width (before bolt-on Liberty Walk flares!)
    PTS_HW_MAX = [
        (-2.20, 0.000), (-2.16, 0.420), (-2.08, 0.675), (-1.94, 0.840),
        (-1.74, 0.925), (-1.52, 0.955), (-1.335, 0.968), (-1.05, 0.952),
        (-0.72, 0.938), (-0.25, 0.935), (0.30, 0.942),  (0.75, 0.960),
        (1.05, 0.978),  (1.285, 0.986), (1.62, 0.972),  (1.88, 0.938),
        (2.04, 0.875),  (2.13, 0.765),  (2.18, 0.520),  (2.20, 0.000),
    ]
    # Shoulder / Beltline height
    PTS_Z_BELT = [
        (-2.20, 0.310), (-2.10, 0.415), (-1.92, 0.520), (-1.65, 0.635),
        (-1.335, 0.712), (-1.02, 0.742), (-0.70, 0.752), (-0.20, 0.772),
        (0.35, 0.808),  (0.85, 0.862),  (1.285, 0.908), (1.66, 0.904),
        (1.94, 0.880),  (2.09, 0.848),  (2.16, 0.818),
    ]
    # Beltline half-width (tumblehome from HW_MAX)
    PTS_X_BELT = [
        (-2.20, 0.000), (-2.15, 0.390), (-2.04, 0.640), (-1.88, 0.785),
        (-1.62, 0.858), (-1.335, 0.880), (-1.00, 0.866), (-0.60, 0.848),
        (-0.10, 0.842), (0.45, 0.855),  (0.95, 0.882),  (1.285, 0.896),
        (1.64, 0.884),  (1.92, 0.848),  (2.08, 0.780),  (2.16, 0.520),
    ]
    # Rocker / underbody bottom Z
    PTS_Z_BOT = [
        (-2.20, 0.115), (-2.00, 0.105), (-1.65, 0.108), (-1.00, 0.110),
        (0.00, 0.112),  (0.88, 0.116),  (1.66, 0.130),  (1.96, 0.148),
        (2.12, 0.178),  (2.18, 0.220),
    ]
    # Roof / greenhouse outer edge
    PTS_X_ROOF = [
        (-0.96, 0.715), (-0.68, 0.638), (-0.34, 0.562), (-0.05, 0.530),
        (0.28, 0.528),  (0.62, 0.552),  (0.96, 0.600),  (1.32, 0.658),
        (1.68, 0.708),  (1.98, 0.742),
    ]
    PTS_Z_ROOF = [
        (-0.96, 0.778), (-0.68, 0.918), (-0.34, 1.058), (-0.05, 1.132),
        (0.28, 1.138),  (0.62, 1.098),  (0.96, 1.036),  (1.32, 0.968),
        (1.68, 0.905),  (1.98, 0.865),
    ]

    def wheel_arch_info(y):
        for ya, za, ra in ((Y_F_AXLE, R_TIRE_F, R_ARCH_F), (Y_R_AXLE, R_TIRE_R, R_ARCH_R)):
            dy = y - ya
            if abs(dy) <= ra:
                return True, za + math.sqrt(max(0.0, ra * ra - dy * dy))
        return False, 0.0

    def arch_stations(ya, r, n=20):
        return [ya - r * math.cos(math.pi * i / n) for i in range(n + 1)]

    def front_belt_pt(f):
        # Sharp Lamborghini arrowhead nose (slight V point at center)
        x = 0.835 * math.sin(f * math.pi * 0.5)
        y = -2.195 + 0.355 * (f ** 2.15)
        z = 0.345 + (pchip(PTS_Z_BELT, -1.84) - 0.345) * (f ** 1.35)
        return x, y, z

    def rear_belt_pt(f):
        t = 1.0 - f
        x = 0.848 * math.sin(t * math.pi * 0.5)
        y = 2.145 - 0.225 * (t ** 2.60)
        z = 0.855 + (pchip(PTS_Z_BELT, 1.92) - 0.855) * (t ** 1.35)
        return x, y, z

    def side_section(y):
        in_a, z_a = wheel_arch_info(y)
        zb = max(pchip(PTS_Z_BOT, y), z_a) if in_a else pchip(PTS_Z_BOT, y)
        zt = pchip(PTS_Z_BELT, y)
        xw = pchip(PTS_HW_MAX, y)
        xb = pchip(PTS_X_BELT, y)
        mid_w = smoothstep(-0.96, -0.58, y) * (1.0 - smoothstep(0.55, 0.92, y))
        haunch = 0.030 * math.exp(-((y - 1.32) / 0.42) ** 2)
        if in_a:
            return [
                (xw - 0.075,                      y, zb - 0.010),
                (xw + 0.008,                      y, zb),
                (xw + 0.016,                      y, zb + (zt - zb) * 0.18),
                (xw + 0.012 - 0.012 * mid_w,      y, zb + (zt - zb) * 0.42),
                (xw + 0.006 + haunch * 0.55,      y, zb + (zt - zb) * 0.66),
                ((xw * 0.48 + xb * 0.52) + 0.012 + haunch * 0.35, y, zb + (zt - zb) * 0.85),
                (xb + haunch * 0.08,              y, zt),
            ]
        # Crisp angular Lamborghini side sculpture (tucked lower door + sharp shoulder ridge)
        return [
            (xw - 0.105,                          y, zb - 0.008),
            (xw - 0.010,                          y, zb + 0.010),
            (xw + 0.008 - 0.025 * mid_w,          y, zb + (zt - zb) * 0.18),
            (xw - 0.056 * mid_w,                  y, zb + (zt - zb) * 0.40),
            (xw + 0.014 * mid_w + haunch * 0.50,  y, zb + (zt - zb) * 0.66),
            ((xw * 0.46 + xb * 0.54) + 0.018 + haunch * 0.35, y, zb + (zt - zb) * 0.85),
            (xb + haunch * 0.08,                  y, zt),
        ]

    # ==========================================================================
    #  1. MAIN BODY SHELL
    # ==========================================================================
    y_side = [-1.84, -1.78, -1.73] + arch_stations(Y_F_AXLE, R_ARCH_F, 20)
    y_side += [-0.90, -0.78, -0.58, -0.35, -0.10, 0.15, 0.40, 0.62, 0.78, 0.86]
    y_side += arch_stations(Y_R_AXLE, R_ARCH_R, 20) + [1.72, 1.82, 1.88, 1.92]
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
                zk = 0.108 + 0.012 * (1.0 - f)
                yk = yt + 0.045 * (1.0 - f)
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.115 + 0.010 * (1.0 - f)
                zk = z_lo + (zt - z_lo) * (zf ** 0.94)
                # Aggressive forward-jutting Huracan nose wedge
                wedge = -0.058 * (1.0 - f) * math.sin(zf * math.pi * 0.85)
                chin = -0.032 * (1.0 - f) * max(0.0, 1.0 - zf * 3.0)
                yk = yt + wedge + chin
                xk = rx * cs * (1.0 + 0.035 * (1.0 - f) * (1.0 - zf))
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
                zk = 0.155 * f + rz * t
                yk = yt - 0.085 * f
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.175 * f + ref_r[1][2] * t
                zk = z_lo + (zt - z_lo) * (zf ** 0.96)
                # Flat/slight undercut rear Huracan fascia
                tuck = -0.048 * f * ((1.0 - zf) ** 1.3)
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

    bs = make_mesh_obj("Huracan_BodyShell", verts, faces, col_body, mat_white, mirror=True, subsurf=1, auto_smooth_deg=38)

    # ==========================================================================
    #  2. HOOD (FRUNK) DECK — Signature Huracan Twin Creases
    # ==========================================================================
    ny_h, nx_h = 20, 14
    vh, fh = [], []
    for i in range(ny_h + 1):
        ty = i / ny_h
        for j in range(nx_h + 1):
            tx = j / nx_h
            fx, fy, fz = front_belt_pt(tx)
            y_back = -0.94
            y = fy + (y_back - fy) * (ty ** 0.94)
            xb = pchip(PTS_X_BELT, y)
            zb = pchip(PTS_Z_BELT, y)
            zc = pchip(PTS_Z_CENTER, y)
            if i == 0:
                x, y, z = fx, fy, fz
            else:
                x = tx * xb
                cw = smoothstep(0.0, 0.12, ty)
                z = zb + (zc - zb) * (1.0 - tx ** 2.2) * cw
                # Signature Huracan central twin-V hood creases (seen clearly in Image 3!)
                crease_y = smoothstep(-2.05, -1.78, y) * (1.0 - smoothstep(-1.05, -0.92, y))
                crease_x = 0.10 + 0.16 * smoothstep(-2.05, -0.95, y)
                z += crease_y * (
                    0.020 * math.exp(-((x - crease_x) / 0.055) ** 2)
                    - 0.012 * math.exp(-((x - 0.0) / 0.075) ** 2)
                )
                # Subtle fender crown over front axle
                z += 0.024 * math.exp(-((y - Y_F_AXLE) / 0.36) ** 2) * math.exp(-((tx - 0.80) / 0.16) ** 2) * cw
                if j == nx_h:
                    z = zb
            vh.append((x, y, z))
    for i in range(ny_h):
        for j in range(nx_h):
            a = i * (nx_h + 1) + j
            fh.append((a, a + 1, a + nx_h + 2, a + nx_h + 1))
    make_mesh_obj("Huracan_HoodDeck", vh, fh, col_body, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # ==========================================================================
    #  3. REAR DECK, FLYING BUTTRESSES & FASTBACK HAUNCHES
    # ==========================================================================
    # Outer rear haunch blending from roof edge to beltline
    ny_rh, nx_rh = 18, 7
    vrh, frh = [], []
    for i in range(ny_rh + 1):
        ty = i / ny_rh
        y = 0.62 + ty * (1.94 - 0.62)
        xr = pchip(PTS_X_ROOF, min(y, 1.98))
        zr = pchip(PTS_Z_ROOF, min(y, 1.98))
        xb = pchip(PTS_X_BELT, y)
        zb = pchip(PTS_Z_BELT, y)
        for j in range(nx_rh + 1):
            tx = j / nx_rh
            x = xr + tx * (xb - xr)
            # Crisp Lamborghini flying buttress shoulder
            z = zr + (zb - zr) * (tx ** 1.18) + 0.014 * math.sin(tx * math.pi)
            if j == nx_rh:
                z = zb
            vrh.append((x, y, z))
    for i in range(ny_rh):
        for j in range(nx_rh):
            a = i * (nx_rh + 1) + j
            frh.append((a, a + 1, a + nx_rh + 2, a + nx_rh + 1))
    make_mesh_obj("Huracan_RearButtress", vrh, frh, col_body, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # Rear top strip between louvers and rear edge (where golden Lamborghini script sits!)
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
                z = zb + (zc - zb) * (1.0 - tx ** 2.2) * (1.0 - 0.55 * ty)
                if j == nx_rt:
                    z = zb
            vrt.append((x, y, z))
    for i in range(ny_rt):
        for j in range(nx_rt):
            a = i * (nx_rt + 1) + j
            frt.append((a, a + 1, a + nx_rt + 2, a + nx_rt + 1))
    make_mesh_obj("Huracan_RearDeckTail", vrt, frt, col_body, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # ==========================================================================
    #  4. ROOF, A-PILLARS, WINDSHIELD & HEXAGONAL SIDE WINDOWS
    # ==========================================================================
    # Sculpted A-pillar / roof rails
    ny_rc = 28
    rail_w = 0.058
    vrc, frc = [], []
    for i in range(ny_rc + 1):
        y = -0.96 + (i / ny_rc) * (1.90 - (-0.96))
        xr = pchip(PTS_X_ROOF, y)
        zr = pchip(PTS_Z_ROOF, y)
        wh = rail_w * (1.0 + 0.55 * smoothstep(0.65, 1.50, y) - 0.16 * smoothstep(-0.96, -0.35, y))
        for px, pz in (
            (xr - wh, zr + 0.012),
            (xr - wh * 0.30, zr + 0.018),
            (xr + 0.014, zr - 0.006),
            (xr + 0.005, zr - 0.032),
            (xr - wh, zr - 0.022),
        ):
            vrc.append((px, y, pz))
    for i in range(ny_rc):
        for j in range(4):
            a = i * 5 + j
            frc.append((a, a + 1, a + 6, a + 5))
    make_mesh_obj("Huracan_RoofRail", vrc, frc, col_body, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # Solid painted white roof panel (-0.24 to +0.66)
    def build_roof_band(name, y0, y1, ny, nx, mat, z_off=0.0, inset=0.045):
        vs, fs = [], []
        for i in range(ny + 1):
            y = y0 + (i / ny) * (y1 - y0)
            xr = pchip(PTS_X_ROOF, y) - inset
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF, y) + 0.012 + z_off
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y, zr + (zc - zr) * (1.0 - tx ** 2.1)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=1)

    build_roof_band("Huracan_RoofPanel", -0.25, 0.68, 10, 8, mat_white, z_off=0.002, inset=0.040)

    # Steeply raked windshield (light greenish-smoke tint so white/gold interior shows clearly!)
    def build_glass_sweep(name, y0, y1, ny, nx, mat, inset=0.042, z_off=-0.006, bow_y=0.0):
        vs, fs = [], []
        for i in range(ny + 1):
            ty = i / ny
            y = y0 + ty * (y1 - y0)
            xr = pchip(PTS_X_ROOF, y) - inset
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF, y) + 0.010 + z_off
            bow = bow_y * (1.0 - 0.35 * ty)
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y + bow * (tx ** 2.0), zr + (zc - zr) * (1.0 - tx ** 1.9)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=1)

    build_glass_sweep("Huracan_Windshield", -0.94, -0.23, 10, 10, mat_glass_tint, inset=0.040, z_off=-0.006, bow_y=0.075)

    # Windshield wiper & cowl strip (black)
    cowl_pts = []
    for i in range(11):
        tx = i / 10.0
        xr = pchip(PTS_X_ROOF, -0.94) - 0.02
        x = tx * xr
        y = -0.95 + 0.075 * (tx ** 2.0)
        z = pchip(PTS_Z_CENTER, -0.94) - 0.012 - 0.032 * (tx ** 1.8)
        cowl_pts.append((x, y, z))
    build_tube("Huracan_WindshieldCowl", cowl_pts, 0.014, col_details, mat_matte_blk, mirror=True)

    # Iconic hexagonal side window glass (-0.88 to +0.80)
    ny_sw = 24
    vsw, fsw = [], []
    for i in range(ny_sw + 1):
        ty = i / ny_sw
        y = -0.88 + ty * (0.80 - (-0.88))
        zb = pchip(PTS_Z_BELT, y) + 0.008
        xb = pchip(PTS_X_BELT, y) - 0.018
        zr = pchip(PTS_Z_ROOF, y) - 0.014
        xr = pchip(PTS_X_ROOF, y) - 0.004
        # Pointed hexagonal rear quarter taper
        if y > 0.36:
            tt = smoothstep(0.36, 0.80, y)
            zb = zb + (zr - zb) * (0.52 * tt ** 1.25)
            zr = zr - (zr - zb) * (0.45 * tt ** 1.45)
        if y < -0.68:
            tt = smoothstep(-0.68, -0.88, y)
            zr = zr - (zr - zb) * (0.82 * tt ** 1.15)
        for k in range(5):
            tz = k / 4.0
            z = zb + (zr - zb) * tz
            x = xb + (xr - xb) * tz + 0.010 * math.sin(tz * math.pi)
            vsw.append((x, y, z))
    for i in range(ny_sw):
        for k in range(4):
            a = i * 5 + k
            fsw.append((a, a + 5, a + 6, a + 1))
    make_mesh_obj("Huracan_SideWindow", vsw, fsw, col_body, mat_glass_tint, mirror=True, subsurf=1)

    # Side window black trim frame & angled B-pillar
    sw_top, sw_bot = [], []
    for i in range(25):
        y = -0.88 + (i / 24.0) * (0.80 - (-0.88))
        zb = pchip(PTS_Z_BELT, y) + 0.008
        xb = pchip(PTS_X_BELT, y) - 0.012
        zr = pchip(PTS_Z_ROOF, y) - 0.014
        xr = pchip(PTS_X_ROOF, y) + 0.002
        if y > 0.36:
            tt = smoothstep(0.36, 0.80, y)
            zb = zb + (zr - zb) * (0.52 * tt ** 1.25)
            zr = zr - (zr - zb) * (0.45 * tt ** 1.45)
        if y < -0.68:
            tt = smoothstep(-0.68, -0.88, y)
            zr = zr - (zr - zb) * (0.82 * tt ** 1.15)
        sw_bot.append((xb + 0.004, y, zb))
        sw_top.append((xr + 0.004, y, zr))
    build_tube("Huracan_WinTrim_Bot", sw_bot, 0.010, col_details, mat_gloss_blk)
    build_tube("Huracan_WinTrim_Top", sw_top, 0.012, col_details, mat_gloss_blk)
    build_tube("Huracan_BPillar", [
        (pchip(PTS_X_BELT, 0.34) - 0.010, 0.34, pchip(PTS_Z_BELT, 0.34) + 0.010),
        (0.5 * (pchip(PTS_X_BELT, 0.30) + pchip(PTS_X_ROOF, 0.25)) + 0.004, 0.29,
         0.5 * (pchip(PTS_Z_BELT, 0.30) + pchip(PTS_Z_ROOF, 0.25))),
        (pchip(PTS_X_ROOF, 0.22) + 0.002, 0.22, pchip(PTS_Z_ROOF, 0.22) - 0.014),
    ], 0.015, col_details, mat_gloss_blk)

    # Dark inner engine-bay backing deck under the louvers (0.65 to 1.80)
    build_roof_band("Huracan_EngineBayBase", 0.65, 1.80, 12, 8, mat_matte_blk, z_off=-0.042, inset=0.055)

    # ==========================================================================
    #  5. REAR ENGINE LOUVERS (4 Stacked White Stepped Slats — Image 1!)
    # ==========================================================================
    louver_specs = [
        (0.68, 0.94),
        (0.96, 1.22),
        (1.24, 1.48),
        (1.50, 1.72),
    ]
    for idx, (y0, y1) in enumerate(louver_specs):
        bm_lv = bmesh.new()
        nx_l = 10
        # Curved white blade with lifted front/back bevel and side tabs
        top_f, top_b, bot_f, bot_b = [], [], [], []
        for j in range(nx_l + 1):
            tx = j / nx_l
            xr0 = pchip(PTS_X_ROOF, y0) - 0.058
            xr1 = pchip(PTS_X_ROOF, y1) - 0.062
            x0, x1 = tx * xr0, tx * xr1
            zc0, zr0 = pchip(PTS_Z_CENTER, y0), pchip(PTS_Z_ROOF, y0) + 0.008
            zc1, zr1 = pchip(PTS_Z_CENTER, y1), pchip(PTS_Z_ROOF, y1) + 0.008
            # Slight center rib dip/step like authentic Huracan louvers
            rib = 0.008 * math.exp(-((tx - 0.55) / 0.14) ** 2)
            z0 = zr0 + (zc0 - zr0) * (1.0 - tx ** 2.2) + 0.012 + rib
            z1 = zr1 + (zc1 - zr1) * (1.0 - tx ** 2.2) - 0.014 + rib
            thick = 0.016
            top_f.append(bm_lv.verts.new((x0, y0, z0)))
            top_b.append(bm_lv.verts.new((x1, y1, z1)))
            bot_f.append(bm_lv.verts.new((x0, y0 + 0.012, z0 - thick)))
            bot_b.append(bm_lv.verts.new((x1, y1 - 0.008, z1 - thick)))
        for j in range(nx_l):
            bm_lv.faces.new((top_f[j], top_f[j + 1], top_b[j + 1], top_b[j]))
            bm_lv.faces.new((bot_f[j], bot_b[j], bot_b[j + 1], bot_f[j + 1]))
            bm_lv.faces.new((top_f[j], bot_f[j], bot_f[j + 1], top_f[j + 1]))
            bm_lv.faces.new((top_b[j], top_b[j + 1], bot_b[j + 1], bot_b[j]))
        bm_lv.faces.new((top_f[-1], top_b[-1], bot_b[-1], bot_f[-1]))
        make_obj_bm(f"Huracan_EngineLouver_{idx}", bm_lv, col_rear, mat_white, mirror=True, subsurf=1)

    # Dark lower engine heat-extraction vent at rear of louvers (y = 1.72..1.84)
    build_roof_band("Huracan_RearHeatVent", 1.70, 1.84, 4, 8, mat_grille, z_off=-0.018, inset=0.14)

    # ==========================================================================
    #  6. BVH RAYCAST HELPER ON BASE BODY SHELL (for Flush Trim / Lights / Grilles)
    # ==========================================================================
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    bs_ev = bs.evaluated_get(deps)
    me_ev = bs_ev.to_mesh()
    bvh = BVHTree.FromMesh(me_ev)
    bs_ev.to_mesh_clear()

    def front_hit(x, z):
        loc, norm, _, _ = bvh.ray_cast(Vector((x, -3.5, z)), Vector((0, 1, 0)))
        if loc is not None:
            return loc, norm.normalized()
        return Vector((x, -2.14, z)), Vector((0, -1, 0))

    def rear_hit(x, z):
        loc, norm, _, _ = bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)))
        if loc is not None:
            return loc, norm.normalized()
        return Vector((x, 2.13, z)), Vector((0, 1, 0))

    def hood_hit(x, y):
        # Analytical hood height near nose for badge / panel details
        xb = max(0.01, pchip(PTS_X_BELT, y))
        tx = min(1.0, abs(x) / xb)
        zb = pchip(PTS_Z_BELT, y)
        zc = pchip(PTS_Z_CENTER, y)
        z = zb + (zc - zb) * (1.0 - tx ** 2.2)
        return Vector((x, y, z))

    # ==========================================================================
    #  7. LIBERTY WALK WIDEBODY KIT (Bolted Overfenders, Front Splitter, Canards, Side Skirts)
    # ==========================================================================
    def build_widebody_flare(name, ya, za, r_arch, flare_extra_x, ang_start_deg, ang_end_deg,
                             n_arc=26, rivet_count=8, y_skew=0.0):
        """Sculpted bolt-on Liberty Walk overfender flare with recessed rivet bolts."""
        bm_f = bmesh.new()
        r_inner = r_arch - 0.008
        r_outer = r_arch + 0.145
        rings = []
        for i in range(n_arc + 1):
            t = i / n_arc
            ang = math.radians(ang_start_deg + t * (ang_end_deg - ang_start_deg))
            ca, sa = math.cos(ang), math.sin(ang)
            # Smooth taper of flare width near bottom ends
            end_fade = math.sin(t * math.pi) ** 0.45
            fl_x = flare_extra_x * (0.45 + 0.55 * end_fade)
            y_in = ya + r_inner * ca
            z_in = max(0.115, za + r_inner * sa)
            y_out = ya + r_outer * ca + y_skew * (1.0 - t)
            z_out = max(0.125, za + r_outer * sa)

            xw_in = pchip(PTS_HW_MAX, max(-2.12, min(2.12, y_in)))
            xw_out = pchip(PTS_HW_MAX, max(-2.12, min(2.12, y_out)))
            xb_out = pchip(PTS_X_BELT, max(-2.12, min(2.12, y_out)))
            zt_out = pchip(PTS_Z_BELT, max(-2.12, min(2.12, y_out)))
            # Blend base body x at outer edge height
            tz_o = max(0.0, min(1.0, (z_out - 0.14) / max(0.15, zt_out - 0.14)))
            base_x_out = xw_out * (1.0 - 0.65 * tz_o) + xb_out * (0.65 * tz_o)
            # Outer lip of overfender
            lip_x = xw_in + fl_x
            # 5-point cross section: inner wheel-well return -> arch lip -> mid dome -> outer flange -> tucked body edge
            pts_sec = [
                (lip_x - 0.075, y_in, z_in - 0.006),
                (lip_x,         y_in, z_in + 0.004),
                (lip_x + 0.012 * end_fade, y_in * 0.65 + y_out * 0.35, z_in * 0.65 + z_out * 0.35),
                (base_x_out + fl_x * 0.52, y_in * 0.25 + y_out * 0.75, z_in * 0.25 + z_out * 0.75),
                (base_x_out - 0.012,       y_out, z_out),
            ]
            rings.append([bm_f.verts.new(p) for p in pts_sec])

        for i in range(n_arc):
            for k in range(4):
                bm_f.faces.new((rings[i][k], rings[i + 1][k], rings[i + 1][k + 1], rings[i][k + 1]))
        # Cap ends
        bm_f.faces.new(rings[0])
        bm_f.faces.new(list(reversed(rings[-1])))
        make_obj_bm(name, bm_f, col_wide, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

        # Rivet bolt pockets along the outer flange of the Liberty Walk flare (distinctive detail!)
        bm_rv = bmesh.new()
        for r_i in range(rivet_count):
            tr = 0.08 + 0.84 * (r_i / max(1, rivet_count - 1))
            ang = math.radians(ang_start_deg + tr * (ang_end_deg - ang_start_deg))
            ca, sa = math.cos(ang), math.sin(ang)
            end_fade = math.sin(tr * math.pi) ** 0.45
            fl_x = flare_extra_x * (0.45 + 0.55 * end_fade)
            r_riv = r_arch + 0.108
            yr = ya + r_riv * ca + y_skew * (1.0 - tr) * 0.75
            zr = max(0.145, za + r_riv * sa)
            xw = pchip(PTS_HW_MAX, max(-2.12, min(2.12, yr)))
            xb = pchip(PTS_X_BELT, max(-2.12, min(2.12, yr)))
            zt = pchip(PTS_Z_BELT, max(-2.12, min(2.12, yr)))
            tz = max(0.0, min(1.0, (zr - 0.14) / max(0.15, zt - 0.14)))
            base_x = xw * (1.0 - 0.65 * tz) + xb * (0.65 * tz)
            xr = base_x + fl_x * 0.58
            g = bmesh.ops.create_cone(bm_rv, cap_ends=True, segments=8, radius1=0.0085, radius2=0.0065, depth=0.012)
            bmesh.ops.transform(
                bm_rv,
                matrix=Matrix.Translation((xr, yr, zr)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
                verts=g['verts'],
            )
        make_obj_bm(name + "_Rivets", bm_rv, col_wide, mat_matte_blk, mirror=True, smooth=False)

    # Front & Rear Liberty Walk Overfenders (extending body width out to ~2.08 m!)
    build_widebody_flare("WB_Flare_Front", Y_F_AXLE, R_TIRE_F, R_ARCH_F, 0.068, 198, -14, n_arc=24, rivet_count=7)
    build_widebody_flare("WB_Flare_Rear",  Y_R_AXLE, R_TIRE_R, R_ARCH_R, 0.064, 196, -18, n_arc=26, rivet_count=9, y_skew=-0.04)

    # Aggressive White Front Chin Splitter + Upturned Corner Endplates (Images 2 & 3!)
    bm_sp = bmesh.new()
    n_sp = 16
    sp_rings = []
    for i in range(n_sp + 1):
        t = i / n_sp
        # Sweep from center nose (x=0, y=-2.24) out and back around front bumper corner to wheel arch (y=-1.68)
        ang = t * math.pi * 0.5
        x_out = 1.032 * math.sin(ang) ** 0.85
        y_out = -2.238 + 0.565 * (1.0 - math.cos(ang)) ** 1.38
        # Slight upward rise at front center mouth, flat blade underneath
        z_bot = 0.088 + 0.010 * (t ** 1.6)
        z_top = z_bot + 0.026
        x_in = x_out * 0.72
        y_in = y_out + 0.165 * (1.0 - 0.5 * t)
        sp_rings.append([
            bm_sp.verts.new((x_in,  y_in,  z_bot)),
            bm_sp.verts.new((x_out, y_out, z_bot)),
            bm_sp.verts.new((x_out, y_out + 0.010, z_top)),
            bm_sp.verts.new((x_in,  y_in,  z_top)),
        ])
    for i in range(n_sp):
        for k in range(4):
            nk = (k + 1) % 4
            bm_sp.faces.new((sp_rings[i][k], sp_rings[i + 1][k], sp_rings[i + 1][nk], sp_rings[i][nk]))
    bm_sp.faces.new(sp_rings[-1])
    make_obj_bm("WB_FrontSplitter", bm_sp, col_wide, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # Front splitter upturned side winglet fins (seen on both corners in Images 2 & 3!)
    bm_fw = bmesh.new()
    add_prism_strip(bm_fw, [
        (1.015, -1.96, 0.092),
        (1.028, -1.68, 0.100),
        (1.026, -1.70, 0.255),
        (1.010, -1.86, 0.185),
    ], (0.018, 0.0, 0.0))
    make_obj_bm("WB_FrontSplitterWinglet", bm_fw, col_wide, mat_white, mirror=True, subsurf=1)

    # Front bumper corner aerodynamic canards / dive planes (clearly visible in Image 2 & 3!)
    bm_cn = bmesh.new()
    add_prism_strip(bm_cn, [
        (0.955, -2.01, 0.255),
        (1.032, -1.96, 0.268),
        (1.038, -1.74, 0.365),
        (0.968, -1.76, 0.352),
    ], (0.0, 0.0, -0.016))
    make_obj_bm("WB_FrontCanard", bm_cn, col_wide, mat_white, mirror=True, subsurf=1)

    # Widebody White Side Skirts + Rear Upturned Winglet Blade (Image 2!)
    bm_sk = bmesh.new()
    sk_y = [-0.96, -0.60, -0.15, 0.30, 0.72, 0.90]
    sk_rings = []
    for y in sk_y:
        xw = pchip(PTS_HW_MAX, y) + 0.068
        zb = 0.096 + 0.008 * smoothstep(-0.96, 0.90, y)
        sk_rings.append([
            bm_sk.verts.new((xw - 0.145, y, zb)),
            bm_sk.verts.new((xw,         y, zb)),
            bm_sk.verts.new((xw - 0.008, y, zb + 0.032)),
            bm_sk.verts.new((xw - 0.140, y, zb + 0.036)),
        ])
    for i in range(len(sk_y) - 1):
        for k in range(4):
            nk = (k + 1) % 4
            bm_sk.faces.new((sk_rings[i][k], sk_rings[i + 1][k], sk_rings[i + 1][nk], sk_rings[i][nk]))
    bm_sk.faces.new(sk_rings[0])
    bm_sk.faces.new(list(reversed(sk_rings[-1])))
    # Upturned rear side-skirt winglet just ahead of rear tire
    add_prism_strip(bm_sk, [
        (1.010, 0.62, 0.104),
        (1.032, 0.90, 0.106),
        (1.028, 0.90, 0.268),
        (1.012, 0.76, 0.185),
    ], (-0.018, 0.0, 0.0))
    make_obj_bm("WB_SideSkirt", bm_sk, col_wide, mat_white, mirror=True, subsurf=1)

    # ==========================================================================
    #  8. FRONT FASCIA — Huracan M/Y Intakes, Honeycomb Mesh, Headlights & GOLD Badge
    # ==========================================================================
    # Central wide lower intake dark cavity
    build_surf_patch(
        "Front_CenterIntake_Mesh", front_hit, 10, 4,
        lambda tu, tv: (tu * (0.44 - 0.06 * tv), 0.135 + 0.145 * tv),
        0.006, 0.065, col_front, mat_grille, subsurf=0
    )
    # Outer aggressive hexagonal/angular side intakes (Image 3!)
    build_surf_patch(
        "Front_SideIntake_Mesh", front_hit, 8, 5,
        lambda tu, tv: (0.48 + tu * (0.37 - 0.07 * tv), 0.155 + 0.195 * tv - 0.035 * tu),
        0.005, 0.070, col_front, mat_grille, subsurf=0
    )

    # White sculpted horizontal intake bridge + central vertical splitter pillar (Image 3!)
    bridge_pts = []
    for i in range(11):
        tu = i / 10.0
        x = tu * 0.45
        p, n = front_hit(x, 0.205)
        bridge_pts.append(p + n * 0.022)
    build_tube("Front_IntakeBridge", bridge_pts, 0.016, col_front, mat_white, mirror=True)

    # Angled diagonal white intake fangs framing the outer & center vents (iconic Huracan front!)
    for idx, (x0, z0, x1, z1) in enumerate((
        (0.41, 0.130, 0.56, 0.305),
        (0.57, 0.305, 0.84, 0.335),
        (0.84, 0.335, 0.90, 0.165),
        (0.36, 0.125, 0.48, 0.210),
    )):
        pts = []
        for k in range(6):
            t = k / 5.0
            p, n = front_hit(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)
            pts.append(p + n * 0.024)
        build_tube(f"Front_IntakeStrake_{idx}", pts, 0.017, col_front, mat_white, mirror=True)

    # Center lower splitter nose strut
    bm_cs = bmesh.new()
    p0, n0 = front_hit(0.0, 0.115)
    p1, n1 = front_hit(0.0, 0.205)
    add_box_oriented(bm_cs, (0.0, p0.y - 0.018, 0.158), (0.068, 0.085, 0.090), (8, 0, 0))
    make_obj_bm("Front_CenterStrut", bm_cs, col_front, mat_white, mirror=False, subsurf=1)

    # Huracan Sharp Angular Headlights (Dark Housing + Twin White Y-DRL LEDs + Clear Lens)
    def hl_uv(tu, tv):
        # Swept back aggressive angular Huracan lamp (inner corner lower/forward, outer higher/back)
        x = 0.52 + 0.36 * tu
        z_bot = 0.405 + 0.125 * (tu ** 1.15)
        z_top = 0.485 + 0.135 * (tu ** 1.05) - 0.032 * (tu ** 2.2)
        return x, z_bot + (z_top - z_bot) * tv

    # Use direct analytical hood/fender projection for ultra-clean headlight placement
    def hl_pt(tu, tv, out=0.0):
        x, z = hl_uv(tu, tv)
        p, n = front_hit(x, z)
        return p + n * out, n

    bm_hlc = bmesh.new()
    bm_hll = bmesh.new()
    nu_h, nv_h = 8, 4
    cg, lg = [], []
    for iv in range(nv_h + 1):
        rc, rl = [], []
        for iu in range(nu_h + 1):
            p, n = hl_pt(iu / nu_h, iv / nv_h, 0.0)
            rc.append(bm_hlc.verts.new(p - n * 0.014))
            rl.append(bm_hll.verts.new(p + n * 0.010))
        cg.append(rc)
        lg.append(rl)
    for iv in range(nv_h):
        for iu in range(nu_h):
            bm_hlc.faces.new((cg[iv][iu], cg[iv][iu + 1], cg[iv + 1][iu + 1], cg[iv + 1][iu]))
            bm_hll.faces.new((lg[iv][iu], lg[iv][iu + 1], lg[iv + 1][iu + 1], lg[iv + 1][iu]))
    make_obj_bm("Front_Headlight_Cavity", bm_hlc, col_front, mat_gloss_blk, mirror=True, subsurf=1)
    make_obj_bm("Front_Headlight_Lens", bm_hll, col_front, mat_head_lens, mirror=True, subsurf=1)

    # Signature Twin "Double-Y / W" White LED DRLs inside each headlight (Image 3!)
    for idx, seg in enumerate((
        [(0.06, 0.25), (0.32, 0.14), (0.44, 0.72)],
        [(0.32, 0.14), (0.24, 0.72)],
        [(0.50, 0.25), (0.76, 0.16), (0.94, 0.80)],
        [(0.76, 0.16), (0.64, 0.78)],
    )):
        pts = [hl_pt(u, v, 0.002)[0] for u, v in seg]
        build_tube(f"Front_HeadDRL_{idx}", pts, 0.0072, col_front, mat_head_drl, mirror=True, bev_res=2)

    # GOLDEN Lamborghini Shield Emblem on Front Nose (Image 3!)
    p_em = hood_hit(0.0, -2.075)
    em_rot = Matrix.Rotation(math.radians(-62), 4, 'X')
    em_mt = Matrix.Translation((0.0, p_em.y - 0.010, p_em.z + 0.012)) @ em_rot
    # Gold outer shield border
    bm_em_g = bmesh.new()
    shield_pts = [
        (0.0, 0.036, 0.0), (0.028, 0.032, 0.0), (0.024, -0.006, 0.0),
        (0.0, -0.036, 0.0), (-0.024, -0.006, 0.0), (-0.028, 0.032, 0.0),
    ]
    add_prism_strip(bm_em_g, shield_pts, (0.0, 0.0, 0.008))
    bmesh.ops.transform(bm_em_g, matrix=em_mt, verts=bm_em_g.verts)
    make_obj_bm("Front_Emblem_GoldShield", bm_em_g, col_front, mat_gold, mirror=False, smooth=False)

    # Dark inner shield recess + golden charging bull crest inside
    bm_em_b = bmesh.new()
    inner_pts = [(px * 0.80, py * 0.80, 0.004) for px, py, _ in shield_pts]
    add_prism_strip(bm_em_b, inner_pts, (0.0, 0.0, 0.006))
    bmesh.ops.transform(bm_em_b, matrix=em_mt, verts=bm_em_b.verts)
    make_obj_bm("Front_Emblem_Inner", bm_em_b, col_front, mat_gloss_blk, mirror=False, smooth=False)

    bm_bull = bmesh.new()
    add_box_oriented(bm_bull, (0.0, -0.002, 0.012), (0.022, 0.016, 0.004), (0, 0, -12))
    add_box_oriented(bm_bull, (0.0, 0.017, 0.012), (0.030, 0.005, 0.003), (0, 0, 0))
    bmesh.ops.transform(bm_bull, matrix=em_mt, verts=bm_bull.verts)
    make_obj_bm("Front_Emblem_GoldBull", bm_bull, col_front, mat_gold, mirror=False, smooth=False)

    # ==========================================================================
    #  9. REAR FASCIA — Taillights, Full-Width Grille, GOLD Script, Diffuser & QUAD GOLD EXHAUST
    # ==========================================================================
    # Full-width iconic Huracan rear black honeycomb grille (Image 1!)
    build_surf_patch(
        "Rear_FullGrille_Back", rear_hit, 16, 4,
        lambda tu, tv: (tu * (0.805 - 0.035 * tv), 0.625 + 0.095 * tv + 0.025 * smoothstep(0.45, 0.95, tu)),
        0.006, 0.048, col_rear, mat_grille, subsurf=0
    )
    # Chrome/dark subtle horizontal mesh bars across rear grille for realistic honeycomb texture read
    for r_k in range(3):
        z_bar = 0.645 + r_k * 0.030
        pts = []
        for i in range(15):
            tu = i / 14.0
            p, n = rear_hit(tu * 0.785, z_bar + 0.022 * smoothstep(0.45, 0.95, tu))
            pts.append(p + n * 0.010)
        build_tube(f"Rear_GrilleBar_{r_k}", pts, 0.0045, col_rear, mat_matte_blk, mirror=True, bev_res=2)

    # Huracan Sharp Smoked Taillights + Iconic Red Horizontal Y-LED Bars (Image 1!)
    def tl_uv(tu, tv):
        x = 0.42 + 0.44 * tu
        z_bot = 0.715 + 0.028 * smoothstep(0.2, 1.0, tu)
        z_top = 0.788 + 0.018 * (1.0 - tu * 0.4) - 0.024 * (tu ** 2.2)
        return x, z_bot + (z_top - z_bot) * tv

    build_surf_patch("Rear_Taillight_Housing", rear_hit, 8, 3, tl_uv, 0.008, 0.032, col_rear, mat_gloss_blk, subsurf=1)
    build_surf_patch("Rear_Taillight_Lens", rear_hit, 8, 3, tl_uv, 0.016, 0.005, col_rear, mat_tail_lens, subsurf=1)

    # Red glowing Y-shaped LED signature (horizontal bar splitting into Y fork at outer edge!)
    for idx, seg in enumerate((
        [(0.04, 0.56), (0.68, 0.54), (0.94, 0.82)],
        [(0.68, 0.54), (0.86, 0.16)],
        [(0.04, 0.56), (0.14, 0.28)],
    )):
        pts = []
        for u, v in seg:
            p, n = rear_hit(*tl_uv(u, v))
            pts.append(p + n * 0.014)
        build_tube(f"Rear_TailLED_{idx}", pts, 0.0085, col_rear, mat_tail_led, mirror=True, bev_res=2)

    # High-mounted slim 3rd brake light strip right above the gold Lamborghini badge
    pts_3rd = []
    for i in range(9):
        x = (i / 8.0) * 0.24
        p, n = rear_hit(x, 0.838)
        pts_3rd.append(p + n * 0.014)
    build_tube("Rear_ThirdBrakeLight", pts_3rd, 0.0055, col_rear, mat_tail_led, mirror=True, bev_res=2)

    # GOLDEN "Lamborghini" Rear Emblem Script (centered at Z ~ 0.782, Image 1!)
    bm_scr = bmesh.new()
    # Sculpted stylized italic script strokes spelling "Lamborghini" silhouette in metallic gold
    p_sc, n_sc = rear_hit(0.0, 0.782)
    sc_y = p_sc.y + 0.015
    # 11 delicate upright/italic gold letter bars + continuous cursive baseline sweep
    letter_xs = [-0.115, -0.094, -0.072, -0.048, -0.026, -0.006, 0.016, 0.038, 0.060, 0.084, 0.106]
    letter_hs = [0.026,  0.015,  0.016,  0.024,  0.015,  0.016,  0.021, 0.024, 0.016, 0.016, 0.022]
    for lx, lh in zip(letter_xs, letter_hs):
        add_box_oriented(bm_scr, (lx, sc_y, 0.782 + (lh - 0.016) * 0.3), (0.011, 0.009, lh), (0, -14, 0))
    # Connecting cursive script spine
    add_box_oriented(bm_scr, (-0.005, sc_y, 0.775), (0.232, 0.008, 0.006), (0, 0, 0))
    make_obj_bm("Rear_Emblem_GoldScript", bm_scr, col_rear, mat_gold, mirror=False, smooth=False)

    # Rear License Plate Recess + Clean White Plate + Flanking Small Honeycomb Vents (Image 1!)
    build_surf_patch(
        "Rear_PlateRecess", rear_hit, 6, 3,
        lambda tu, tv: (tu * 0.22, 0.255 + 0.165 * tv),
        0.004, 0.032, col_rear, mat_white, subsurf=0
    )
    bm_pl = bmesh.new()
    p_pl, n_pl = rear_hit(0.0, 0.335)
    add_box_oriented(bm_pl, (0.0, p_pl.y + 0.010, 0.335), (0.315, 0.012, 0.155), (-4, 0, 0))
    make_obj_bm("Rear_LicensePlate", bm_pl, col_rear, mat_white, mirror=False, subsurf=1)

    # Small flanking black honeycomb vents beside license plate
    build_surf_patch(
        "Rear_LowerSideVent", rear_hit, 6, 3,
        lambda tu, tv: (0.275 + tu * 0.165, 0.280 + 0.075 * tv),
        0.006, 0.038, col_rear, mat_grille, subsurf=0
    )

    # Aggressive White Lower Rear Diffuser & 6 Vertical White Aero Fins (Image 1!)
    bm_df = bmesh.new()
    # Sculpted white lower tray wrapping across the bottom rear
    df_xs = [0.0, 0.18, 0.36, 0.56, 0.78, 0.92]
    df_rings = []
    for x in df_xs:
        p, n = rear_hit(x, 0.215)
        z_d = 0.135 + 0.025 * smoothstep(0.55, 0.92, x)
        df_rings.append([
            bm_df.verts.new((x, p.y - 0.18, z_d)),
            bm_df.verts.new((x, p.y + 0.045, z_d)),
            bm_df.verts.new((x, p.y + 0.030, z_d + 0.068)),
            bm_df.verts.new((x, p.y - 0.16, z_d + 0.075)),
        ])
    for i in range(len(df_xs) - 1):
        for k in range(4):
            nk = (k + 1) % 4
            bm_df.faces.new((df_rings[i][k], df_rings[i + 1][k], df_rings[i + 1][nk], df_rings[i][nk]))
    bm_df.faces.new(df_rings[-1])
    make_obj_bm("Rear_DiffuserTray", bm_df, col_rear, mat_white, mirror=True, subsurf=1)

    # 6 sharp vertical white aero fins (3 mirrored pairs at x = 0.145, 0.355, 0.610 — Image 1!)
    for idx, fx in enumerate((0.145, 0.355, 0.610)):
        p, _ = rear_hit(fx, 0.220)
        bm_fin = bmesh.new()
        add_prism_strip(bm_fin, [
            (fx - 0.011, p.y - 0.16, 0.118),
            (fx - 0.011, p.y + 0.068, 0.116),
            (fx - 0.011, p.y + 0.032, 0.255),
            (fx - 0.011, p.y - 0.15, 0.240),
        ], (0.022, 0.0, 0.0))
        make_obj_bm(f"Rear_DiffuserFin_{idx}", bm_fin, col_rear, mat_white, mirror=True, subsurf=0, smooth=False)

    # Dark exhaust recesses (left & right ovals)
    build_surf_patch(
        "Rear_ExhaustCavity", rear_hit, 6, 4,
        lambda tu, tv: (0.485 + tu * 0.335, 0.270 + 0.140 * tv),
        0.005, 0.075, col_rear, mat_matte_blk, subsurf=1
    )

    # QUAD GOLDEN EXHAUST TIPS (2 pairs — glossy metallic gold rings + black inner bores, Image 1!)
    for idx, ex in enumerate((0.570, 0.708)):
        pe, _ = rear_hit(ex, 0.338)
        rot_ex = Matrix.Rotation(math.radians(90), 4, 'X') @ Matrix.Rotation(math.radians(6), 4, 'Y')
        mt_ex = Matrix.Translation((ex, pe.y + 0.022, 0.338)) @ rot_ex
        bm_ex = bmesh.new()
        segs, r_o, r_i, depth = 24, 0.056, 0.046, 0.110
        rof, rob, rif, rib = [], [], [], []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            rof.append(bm_ex.verts.new(mt_ex @ Vector((r_o * ca, r_o * sa, -0.028))))
            rob.append(bm_ex.verts.new(mt_ex @ Vector((r_o * ca, r_o * sa, depth))))
            rif.append(bm_ex.verts.new(mt_ex @ Vector((r_i * ca, r_i * sa, -0.028))))
            rib.append(bm_ex.verts.new(mt_ex @ Vector((r_i * ca, r_i * sa, depth))))
        for i in range(segs):
            ni = (i + 1) % segs
            bm_ex.faces.new((rof[i], rof[ni], rob[ni], rob[i]))
            bm_ex.faces.new((rof[i], rif[i], rif[ni], rof[ni]))
            bm_ex.faces.new((rif[i], rib[i], rib[ni], rif[ni]))
        make_obj_bm(f"Rear_GoldExhaustTip_{idx}", bm_ex, col_rear, mat_gold, mirror=True)

        bm_bp = bmesh.new()
        bmesh.ops.create_cone(bm_bp, cap_ends=True, segments=20, radius1=r_i * 0.96, radius2=r_i * 0.96, depth=0.020)
        bmesh.ops.transform(bm_bp, matrix=mt_ex @ Matrix.Translation((0, 0, 0.045)), verts=bm_bp.verts)
        make_obj_bm(f"Rear_ExhaustBore_{idx}", bm_bp, col_rear, mat_matte_blk, mirror=True)

    # ==========================================================================
    #  10. SIGNATURE WHITE GT REAR WING (Outboard Swept Supports + Tall Angled Endplates — Images 1 & 2!)
    # ==========================================================================
    # Main airfoil wing blade (gently arched across X = 0..0.995, Y = 1.98..2.28, Z = 1.08..1.14)
    bm_wg = bmesh.new()
    nx_w = 14
    w_rings = []
    for i in range(nx_w + 1):
        tx = i / nx_w
        x = tx * 0.995
        # Gentle upward arch in center, dipping slightly toward outboard endplates (matches Image 1!)
        z_arch = 1.118 - 0.026 * (tx ** 1.8)
        y_le = 1.975 + 0.045 * (tx ** 1.4)
        chord = 0.255 - 0.015 * tx
        # Airfoil cross section (sleek cambered wing)
        prof = [
            (x, y_le,               z_arch - 0.008),
            (x, y_le + chord * 0.28, z_arch + 0.018),
            (x, y_le + chord * 0.72, z_arch + 0.024),
            (x, y_le + chord,        z_arch + 0.032),
            (x, y_le + chord * 0.70, z_arch - 0.012),
            (x, y_le + chord * 0.25, z_arch - 0.022),
        ]
        w_rings.append([bm_wg.verts.new(p) for p in prof])
    for i in range(nx_w):
        for k in range(6):
            nk = (k + 1) % 6
            bm_wg.faces.new((w_rings[i][k], w_rings[i + 1][k], w_rings[i + 1][nk], w_rings[i][nk]))
    bm_wg.faces.new(w_rings[-1])
    make_obj_bm("Rear_Wing_Blade", bm_wg, col_rear, mat_white, mirror=True, subsurf=1, auto_smooth_deg=35)

    # Swept outboard wing mounts rising from rear fender shoulders into the endplates (Image 1!)
    bm_ws = bmesh.new()
    st_sec = [
        (0.755, 1.860, 0.875, 0.175),
        (0.865, 1.930, 0.935, 0.185),
        (0.985, 2.000, 1.005, 0.205),
        (1.015, 2.025, 1.095, 0.245),
    ]
    ws_rings = []
    for sx, sy, sz, ch in st_sec:
        th = 0.024
        ws_rings.append([
            bm_ws.verts.new((sx - th, sy,      sz)),
            bm_ws.verts.new((sx + th, sy,      sz)),
            bm_ws.verts.new((sx + th, sy + ch, sz + 0.015)),
            bm_ws.verts.new((sx - th, sy + ch, sz + 0.015)),
        ])
    for i in range(len(st_sec) - 1):
        for k in range(4):
            nk = (k + 1) % 4
            bm_ws.faces.new((ws_rings[i][k], ws_rings[i + 1][k], ws_rings[i + 1][nk], ws_rings[i][nk]))
    bm_ws.faces.new(ws_rings[0])
    bm_ws.faces.new(list(reversed(ws_rings[-1])))
    make_obj_bm("Rear_Wing_Support", bm_ws, col_rear, mat_white, mirror=True, subsurf=1)

    # Tall sharp angular white endplates canted slightly inward at top (Images 1 & 2!)
    bm_ep = bmesh.new()
    ep_pts = [
        (1.028, 1.945, 0.995),
        (1.032, 2.265, 1.008),
        (0.982, 2.310, 1.182),
        (0.985, 1.985, 1.160),
    ]
    add_prism_strip(bm_ep, ep_pts, (-0.020, 0.0, 0.0))
    make_obj_bm("Rear_Wing_Endplate", bm_ep, col_rear, mat_white, mirror=True, subsurf=0, smooth=False)

    # ==========================================================================
    #  11. SIDE DETAILS — Intakes, Door Handles, Mirrors, Panel Shutlines
    # ==========================================================================
    # Lower side rocker air intake scoop ahead of rear wheel (black trapezoidal mesh — Image 2!)
    bm_li = bmesh.new()
    add_prism_strip(bm_li, [
        (0.935, 0.44, 0.148),
        (0.962, 0.72, 0.155),
        (0.942, 0.68, 0.305),
        (0.932, 0.52, 0.258),
    ], (-0.075, 0.0, 0.0))
    make_obj_bm("Side_LowerIntake", bm_li, col_details, mat_grille, mirror=True, subsurf=0, smooth=False)

    # Upper C-pillar side air intake vent behind rear quarter window (Image 2!)
    bm_ui = bmesh.new()
    add_prism_strip(bm_ui, [
        (0.822, 0.62, 0.855),
        (0.848, 0.96, 0.875),
        (0.755, 0.98, 0.962),
        (0.742, 0.72, 0.942),
    ], (-0.075, 0.0, 0.0))
    make_obj_bm("Side_UpperIntake", bm_ui, col_details, mat_gloss_blk, mirror=True, subsurf=0, smooth=False)

    # Aerodynamic White Side Mirrors (swept forward stalk + sleek angular Huracan housing!)
    bm_ms = bmesh.new()
    add_box_oriented(bm_ms, (0.895, -0.585, 0.785), (0.115, 0.078, 0.026), (0, -20, 16))
    make_obj_bm("Mirror_Stalk", bm_ms, col_details, mat_white, mirror=True, subsurf=1)

    bm_mc = bmesh.new()
    bmesh.ops.create_icosphere(bm_mc, subdivisions=2, radius=1.0)
    for v in bm_mc.verts:
        v.co.x *= 0.125
        v.co.y *= 0.068 * (0.72 + 0.36 * (v.co.x / 0.125))
        v.co.z *= 0.048
        if v.co.y > 0.015:
            v.co.y *= 0.52
    bmesh.ops.transform(
        bm_mc,
        matrix=Matrix.Translation((1.015, -0.560, 0.822)) @ Matrix.Rotation(math.radians(10), 4, 'Z'),
        verts=bm_mc.verts,
    )
    make_obj_bm("Mirror_Cap", bm_mc, col_details, mat_white, mirror=True)

    bm_mg = bmesh.new()
    add_box_oriented(bm_mg, (1.015, -0.526, 0.822), (0.175, 0.010, 0.062), (0, 0, 10))
    make_obj_bm("Mirror_Glass", bm_mg, col_details, mat_chrome, mirror=True, subsurf=0, smooth=False)

    # Flush Door Handle + Subtle Recessed Pocket (Image 2!)
    bm_dh = bmesh.new()
    add_box_oriented(bm_dh, (0.875, 0.24, 0.730), (0.024, 0.155, 0.034), (0, 0, 0))
    make_obj_bm("Door_Handle", bm_dh, col_details, mat_white, mirror=True, subsurf=1)

    # Crisp Door & Hood Shutlines
    for nm, y0 in (("Seam_Door_F", -0.84), ("Seam_Door_R", 0.44)):
        pts = []
        for k in range(10):
            t = k / 9.0
            y = y0 - (0.03 * math.sin(t * math.pi) if "F" in nm else (-0.06 * t + 0.10 * t ** 2.0))
            plo, phi = pchip(PTS_Z_BOT, y) + 0.03, pchip(PTS_Z_BELT, y)
            xw, xb = pchip(PTS_HW_MAX, y), pchip(PTS_X_BELT, y)
            x = xw * (1.0 - t * 0.90) + xb * (t * 0.90) + 0.004 - 0.022 * (1.0 - abs(t - 0.35))
            pts.append((x, y, plo + (phi - plo) * t))
        build_tube(nm, pts, 0.0028, col_details, mat_matte_blk, mirror=True, bev_res=2)

    # ==========================================================================
    #  12. 4x STAGGERED WHITE DEEP-DISH MULTI-SPOKE RIMS + GOLD CAPS + GOLD CALIPERS
    #      CRITICAL GAME COMPATIBILITY:
    #      - Wheel_FL (+X, -Y), Wheel_FR (-X, -Y), Wheel_RL (+X, +Y), Wheel_RR (-X, +Y)
    #      - Each Wheel_* is ONE multi-material mesh with object origin at exact hub center!
    #      - Wheel_Caliper_* is a separate non-spinning gold caliper object!
    # ==========================================================================
    def build_wheel_assembly(tag, side_sign, x_center, y_axle, z_axle, r_tire, r_rim, width, r_disc, cal_front_side):
        """
        side_sign: +1 for Left (+X, outward faces +X), -1 for Right (-X, outward faces -X).
        Built in LOCAL wheel space around (0, 0, 0) and placed at (side_sign * x_center, y_axle, z_axle),
        so the mesh origin is literally the wheel rotation axis!
        """
        s = side_sign
        hw = width * 0.5
        n_seg = 40

        me = bpy.data.meshes.new(f"Wheel_{tag}_Mesh")
        ob = bpy.data.objects.new(f"Wheel_{tag}", me)
        col_wheels.objects.link(ob)
        ob.location = Vector((s * x_center, y_axle, z_axle))

        # Assign material slots on the unified wheel mesh
        wheel_mats = [mat_tire, mat_white_rim, mat_chrome, mat_gold, mat_brake_disc, mat_matte_blk]
        for mt in wheel_mats:
            ob.data.materials.append(mt)
        IDX_TIRE, IDX_WHITE, IDX_CHROME, IDX_GOLD, IDX_DISC, IDX_DARK = 0, 1, 2, 3, 4, 5

        bm = bmesh.new()

        def add_lathe(prof, mat_idx, smooth_f=True):
            rings = []
            for i in range(n_seg):
                a = 2 * math.pi * i / n_seg
                ca, sa = math.cos(a), math.sin(a)
                rings.append([bm.verts.new((s * px, pr * ca, pr * sa)) for px, pr in prof])
            for i in range(n_seg):
                ni = (i + 1) % n_seg
                for j in range(len(prof)):
                    nj = (j + 1) % len(prof)
                    f = bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
                    f.material_index = mat_idx
                    f.smooth = smooth_f

        # 1) Low-profile Performance Tire (with tread grooves)
        add_lathe([
            (-hw * 0.92, r_rim - 0.008), (-hw * 1.00, r_rim + 0.025), (-hw * 1.02, r_rim + 0.048),
            (-hw * 0.92, r_tire - 0.006), (-hw * 0.62, r_tire), (-hw * 0.34, r_tire),
            (-hw * 0.30, r_tire - 0.007), (-hw * 0.26, r_tire), (hw * 0.26, r_tire),
            (hw * 0.30, r_tire - 0.007), (hw * 0.34, r_tire), (hw * 0.62, r_tire),
            (hw * 0.92, r_tire - 0.006), (hw * 1.02, r_rim + 0.048), (hw * 1.00, r_rim + 0.025),
            (hw * 0.92, r_rim - 0.008),
        ], IDX_TIRE, True)

        # 2) Gloss WHITE Deep-Dish Stepped Outer Lip / Rim Barrel (Iconic Image 2 look!)
        add_lathe([
            (hw * 0.44, r_rim - 0.030),
            (hw * 0.56, r_rim - 0.026),
            (hw * 0.62, r_rim - 0.016),
            (hw * 0.90, r_rim - 0.014),
            (hw * 0.97, r_rim - 0.003),
            (hw * 0.98, r_rim + 0.006),
            (hw * 0.88, r_rim + 0.008),
            (hw * 0.44, r_rim - 0.014),
        ], IDX_WHITE, True)

        # Inner dark barrel behind spokes
        add_lathe([
            (-hw * 0.90, r_rim - 0.008),
            (-hw * 0.90, r_rim - 0.026),
            (hw * 0.46, r_rim - 0.028),
            (hw * 0.46, r_rim - 0.012),
        ], IDX_DARK, True)

        # 3) 10-Pair (20-Spoke) Gloss WHITE Y-Spoke Mesh Face (BBS LM / Forgiato style, Image 2!)
        x_hub = hw * 0.46
        x_mid = hw * 0.52
        x_out = hw * 0.56
        r_mesh_out = r_rim - 0.022
        for p_i in range(10):
            base_a = 2 * math.pi * p_i / 10.0
            for sub_s in (-1.0, 1.0):
                # Y-branch: starts paired near hub, flares outward cleanly to barrel
                stations = [
                    (0.068,         base_a + sub_s * math.radians(4.8),  x_hub, 0.0105),
                    (0.140,         base_a + sub_s * math.radians(7.6),  x_mid, 0.0092),
                    (r_mesh_out,    base_a + sub_s * math.radians(11.4), x_out, 0.0082),
                ]
                loops = []
                for rr, ang, xf, ws in stations:
                    ca, sa = math.cos(ang), math.sin(ang)
                    tyv, tzv = -sa * ws, ca * ws
                    loops.append((
                        bm.verts.new((s * xf,           rr * ca + tyv, rr * sa + tzv)),
                        bm.verts.new((s * xf,           rr * ca - tyv, rr * sa - tzv)),
                        bm.verts.new((s * (xf - 0.020), rr * ca - tyv, rr * sa - tzv)),
                        bm.verts.new((s * (xf - 0.020), rr * ca + tyv, rr * sa + tzv)),
                    ))
                for k in range(2):
                    for j in range(4):
                        nj = (j + 1) % 4
                        f = bm.faces.new((loops[k][j], loops[k + 1][j], loops[k + 1][nj], loops[k][nj]))
                        f.material_index = IDX_WHITE
                        f.smooth = False
                for cap in (loops[0], list(reversed(loops[-1]))):
                    f = bm.faces.new(cap)
                    f.material_index = IDX_WHITE
                    f.smooth = False

        # White center hub ring around center cap
        g_hub = bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.078, radius2=0.070, depth=0.038)
        bmesh.ops.transform(
            bm,
            matrix=Matrix.Translation((s * (x_hub - 0.010), 0.0, 0.0)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'),
            verts=g_hub['verts'],
        )
        for f in set(fc for v in g_hub['verts'] for fc in v.link_faces):
            f.material_index = IDX_WHITE
            f.smooth = True

        # 4) 24 Chrome/Silver Multi-Piece Assembly Rivets around the White Stepped Lip!
        r_riv_ring = r_rim - 0.021
        for ri in range(24):
            ra = 2 * math.pi * ri / 24.0
            g_r = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.0058, radius2=0.0048, depth=0.010)
            bmesh.ops.transform(
                bm,
                matrix=Matrix.Translation((s * (x_out + 0.007), r_riv_ring * math.cos(ra), r_riv_ring * math.sin(ra)))
                @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'),
                verts=g_r['verts'],
            )
            for f in set(fc for v in g_r['verts'] for fc in v.link_faces):
                f.material_index = IDX_CHROME
                f.smooth = False

        # 5) Prominent GOLD Center Cap + 5 Gold Lug Accents (Image 2!)
        g_cap = bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.044, radius2=0.040, depth=0.018)
        bmesh.ops.transform(
            bm,
            matrix=Matrix.Translation((s * (x_hub + 0.010), 0.0, 0.0)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'),
            verts=g_cap['verts'],
        )
        for f in set(fc for v in g_cap['verts'] for fc in v.link_faces):
            f.material_index = IDX_GOLD
            f.smooth = True

        for li in range(5):
            la = 2 * math.pi * li / 5.0
            g_l = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.0075, radius2=0.0075, depth=0.014)
            bmesh.ops.transform(
                bm,
                matrix=Matrix.Translation((s * (x_hub + 0.008), 0.056 * math.cos(la), 0.056 * math.sin(la)))
                @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'),
                verts=g_l['verts'],
            )
            for f in set(fc for v in g_l['verts'] for fc in v.link_faces):
                f.material_index = IDX_GOLD
                f.smooth = False

        # 6) Metallic Brake Rotor Disc (spins with wheel!)
        g_d = bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=r_disc, radius2=r_disc, depth=0.024)
        bmesh.ops.transform(
            bm,
            matrix=Matrix.Translation((s * (hw * 0.10), 0.0, 0.0)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'),
            verts=g_d['verts'],
        )
        for f in set(fc for v in g_d['verts'] for fc in v.link_faces):
            f.material_index = IDX_DISC
            f.smooth = True

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        if hasattr(me, 'use_auto_smooth'):
            me.use_auto_smooth = True
            me.auto_smooth_angle = math.radians(40)

        # 7) Separate Non-Spinning GOLD Brake Caliper (visible right through white spokes — Image 2!)
        bm_c = bmesh.new()
        r_ic, r_oc = r_disc - 0.032, r_disc + 0.026
        # In Image 2: front caliper sits toward the REAR (+Y, ~0 deg) of front disc;
        # rear caliper sits toward the FRONT (-Y, ~180 deg) of rear disc!
        a_mid = math.radians(12) if cal_front_side > 0 else math.radians(168)
        lc = []
        for k in range(9):
            ang = a_mid - math.radians(32) + math.radians(64) * (k / 8.0)
            ca, sa = math.cos(ang), math.sin(ang)
            xl, xh = s * (x_center + hw * 0.00), s * (x_center + hw * 0.34)
            if xl > xh:
                xl, xh = xh, xl
            lc.append([
                bm_c.verts.new((xl, y_axle + r_ic * ca, z_axle + r_ic * sa)),
                bm_c.verts.new((xh, y_axle + r_ic * ca, z_axle + r_ic * sa)),
                bm_c.verts.new((xh, y_axle + r_oc * ca, z_axle + r_oc * sa)),
                bm_c.verts.new((xl, y_axle + r_oc * ca, z_axle + r_oc * sa)),
            ])
        for k in range(8):
            for j in range(4):
                nj = (j + 1) % 4
                bm_c.faces.new((lc[k][j], lc[k + 1][j], lc[k + 1][nj], lc[k][nj]))
        bm_c.faces.new(lc[0])
        bm_c.faces.new(list(reversed(lc[-1])))
        make_obj_bm(f"Wheel_Caliper_{tag}", bm_c, col_wheels, mat_gold_caliper, subsurf=1)

    # Note: +X is Left (FL/RL), -X is Right (FR/RR) when front is -Y!
    build_wheel_assembly("FL",  1, 0.878, Y_F_AXLE, R_TIRE_F, R_TIRE_F, R_RIM_F, 0.270, 0.196,  1)
    build_wheel_assembly("FR", -1, 0.878, Y_F_AXLE, R_TIRE_F, R_TIRE_F, R_RIM_F, 0.270, 0.196,  1)
    build_wheel_assembly("RL",  1, 0.868, Y_R_AXLE, R_TIRE_R, R_TIRE_R, R_RIM_R, 0.315, 0.198, -1)
    build_wheel_assembly("RR", -1, 0.868, Y_R_AXLE, R_TIRE_R, R_TIRE_R, R_RIM_R, 0.315, 0.198, -1)

    # ==========================================================================
    #  13. INTERIOR CABIN — White/Light-Grey Bucket Seats + GOLD Accents + LHD Steering Wheel
    # ==========================================================================
    for nm, sz, loc, rot, mat, sub in (
        ("Int_Floor",     (1.40, 1.85, 0.07), (0.0, -0.05, 0.21), (0, 0, 0),   mat_int_dark, 0),
        ("Int_Firewall",  (1.36, 0.08, 0.62), (0.0,  0.65, 0.60), (14, 0, 0),  mat_int_dark, 0),
        ("Int_Dashboard", (1.36, 0.42, 0.20), (0.0, -0.68, 0.72), (-10, 0, 0), mat_int_dark, 1),
        ("Int_Console",   (0.24, 1.15, 0.24), (0.0, -0.05, 0.44), (0, 0, 0),   mat_int_dark, 1),
        ("Int_RearMirror",(0.17, 0.035, 0.045),(0.0, -0.45, 1.00),(0, 0, 0),   mat_matte_blk, 1),
    ):
        bm_i = bmesh.new()
        add_box_oriented(bm_i, loc, sz, rot)
        make_obj_bm(nm, bm_i, col_details, mat, subsurf=sub)

    # Sport Bucket Seats (Light Grey/White Leather — clearly visible in Image 3!)
    bm_st = bmesh.new()
    for sz, loc, rx in (
        ((0.44, 0.48, 0.11), (0.36, -0.04, 0.35), 0),
        ((0.44, 0.13, 0.56), (0.36,  0.22, 0.68), -20),
        ((0.26, 0.11, 0.22), (0.36,  0.34, 0.96), -14),
    ):
        add_box_oriented(bm_st, loc, sz, (rx, 0, 0))
    make_obj_bm("Int_Seats", bm_st, col_details, mat_int_light, mirror=True, subsurf=1)

    # Gold contrast trim / crest accents on headrests & bolsters (Image 3!)
    bm_sg = bmesh.new()
    add_box_oriented(bm_sg, (0.36, 0.28, 0.95), (0.065, 0.014, 0.065), (-14, 0, 0))
    add_box_oriented(bm_sg, (0.55, 0.20, 0.68), (0.018, 0.090, 0.42), (-20, 0, 0))
    add_box_oriented(bm_sg, (0.17, 0.20, 0.68), (0.018, 0.090, 0.42), (-20, 0, 0))
    make_obj_bm("Int_Seats_GoldAccent", bm_sg, col_details, mat_gold, mirror=True, subsurf=0, smooth=False)

    # Flat-Bottom White Steering Wheel on Driver's Left (+X = +0.36 m, matching LHD & Game Seat Spec!)
    sw_mt = Matrix.Translation((0.36, -0.44, 0.72)) @ Matrix.Rotation(math.radians(66), 4, 'X')
    bm_sw = bmesh.new()
    segs_sw, r_segs_sw = 28, 8
    rvs = []
    for i in range(segs_sw):
        a = 2 * math.pi * i / segs_sw
        ca, sa = math.cos(a), math.sin(a)
        rr = 0.155 * (0.86 if sa < -0.75 else 1.0)
        rvs.append([
            bm_sw.verts.new(sw_mt @ Vector((
                (rr + 0.019 * math.cos(2 * math.pi * j / r_segs_sw)) * ca,
                (rr + 0.019 * math.cos(2 * math.pi * j / r_segs_sw)) * sa,
                0.019 * math.sin(2 * math.pi * j / r_segs_sw),
            )))
            for j in range(r_segs_sw)
        ])
    for i in range(segs_sw):
        ni = (i + 1) % segs_sw
        for j in range(r_segs_sw):
            nj = (j + 1) % r_segs_sw
            bm_sw.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    make_obj_bm("Int_SteeringWheel", bm_sw, col_details, mat_int_light)

    # Gold 12-o'clock top ring + center emblem on steering wheel
    bm_swg = bmesh.new()
    add_box_oriented(bm_swg, (0.0, 0.155, 0.0), (0.022, 0.044, 0.044))
    add_box_oriented(bm_swg, (0.0, 0.0, 0.010), (0.042, 0.042, 0.018))
    bmesh.ops.transform(bm_swg, matrix=sw_mt, verts=bm_swg.verts)
    make_obj_bm("Int_Steering_Gold", bm_swg, col_details, mat_gold, smooth=False)

    # Underbody dark flat floor pan (prevents seeing through underside of car)
    bm_ub = bmesh.new()
    add_box_oriented(bm_ub, (0.0, 0.0, 0.125), (1.68, 3.92, 0.040))
    make_obj_bm("Huracan_UnderbodyPan", bm_ub, col_body, mat_matte_blk, mirror=False, subsurf=0, smooth=False)

    # ==========================================================================
    #  14. STUDIO LIGHTING & CAMERA (Separate 'Studio' Collection — Excluded from GLB!)
    # ==========================================================================
    bm_fl = bmesh.new()
    bmesh.ops.create_grid(bm_fl, x_segments=1, y_segments=1, size=24.0)
    make_obj_bm("Studio_Floor", bm_fl, col_studio, mat_floor, mirror=False, subsurf=0, smooth=True)

    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.90, 0.91, 0.92, 1.0)
    bg.inputs['Strength'].default_value = 0.85

    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    ev = scene.eevee
    if hasattr(ev, 'use_gtao'):
        ev.use_gtao = True
        ev.gtao_distance = 0.75
    if hasattr(ev, 'use_ssr'):
        ev.use_ssr = False
    if hasattr(ev, 'use_bloom'):
        ev.use_bloom = True
        ev.bloom_threshold = 1.6
        ev.bloom_intensity = 0.035
    if hasattr(ev, 'taa_render_samples'):
        ev.taa_render_samples = 16
    try:
        scene.view_settings.view_transform = 'Filmic'
        scene.view_settings.look = 'Medium High Contrast'
        scene.view_settings.exposure = 0.10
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

    add_area("Key_TopStrip",      (0.0,  0.0, 4.2), (0.0,  0.0, 0.6), 460, 2.0, 5.8, (1.0, 0.99, 0.98))
    add_area("Key_FrontLeftSoft", (4.0, -4.4, 2.2), (0.0, -0.4, 0.5), 360, 3.0, 1.8, (0.98, 0.99, 1.0))
    add_area("Fill_FrontRight",   (-4.4, -3.5, 1.9), (0.0, -0.4, 0.5), 250, 3.0, 1.5, (1.0, 0.99, 0.97))
    add_area("Rim_Rear",          (-3.6,  4.2, 2.2), (0.0,  0.8, 0.6), 340, 3.2, 1.6, (0.97, 0.99, 1.0))

    cam_d = bpy.data.cameras.new("Hero_Camera")
    cam_d.lens = 58
    cam = bpy.data.objects.new("Hero_Camera", cam_d)
    col_studio.objects.link(cam)
    scene.camera = cam
    cam_pos = Vector((4.4, -4.4, 1.15))
    cam_tgt = Vector((0.0, 0.0, 0.55))
    cam.location = cam_pos
    cam.rotation_euler = (cam_tgt - cam_pos).to_track_quat('-Z', 'Y').to_euler()

    bpy.context.view_layer.update()

    # Compute car bounding box (excluding Studio)
    car_objs = [o for o in col_root.all_objects if o.type in {'MESH', 'CURVE'}]
    min_co = Vector((1e9, 1e9, 1e9))
    max_co = Vector((-1e9, -1e9, -1e9))
    for o in car_objs:
        ev_o = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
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
        f"Huracan Widebody built! Car objects: {len(car_objs)} | "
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
    build_huracan_wb(
        save_blend_path=r"c:\Users\GABI\Documents\Gta casabo\assets\models\lamborghini_huracan.blend",
        export_glb_path=r"c:\Users\GABI\Documents\Gta casabo\assets\models\lamborghini_huracan.glb",
    )
