"""
Mercedes-AMG CLE 53 Coupe (C236) — Procedural High-Craft Blender 3.6 Builder
Built directly from orthographic blueprint measurements:
  Length: 4.85 m | Body width: 1.95 m (2.11 m w/ mirrors) | Height: 1.49 m
  Front axle Y: -1.570 m | Rear axle Y: +1.385 m | Tire radius: 0.370 m | Rim: 0.284 m
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix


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
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def clear_scene():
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


def get_col(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def set_in(node, name, val):
    if name in node.inputs:
        node.inputs[name].default_value = val


def make_mat(name, color, metallic=0.0, roughness=0.4, clearcoat=0.0, cc_rough=0.1,
             specular=0.5, alpha=1.0, emission=None, em_str=0.0, blend='OPAQUE', bump_flake=False):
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
    if bump_flake:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        ns = nt.nodes.new('ShaderNodeTexNoise')
        ns.inputs['Scale'].default_value = 900.0
        ns.inputs['Detail'].default_value = 2.0
        ns.inputs['Roughness'].default_value = 0.5
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = 0.016
        bp.inputs['Distance'].default_value = 0.002
        nt.links.new(tc.outputs['Object'], ns.inputs['Vector'])
        nt.links.new(ns.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    mat.diffuse_color = (*color, alpha)
    return mat


def make_mesh_obj(name, verts, faces, col, mat, mirror=True, subsurf=2, smooth=True):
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


def make_obj_bm(name, bm, col, mat, mirror=False, subsurf=0, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.data.materials.append(mat)
    if mirror:
        m = ob.modifiers.new("Mirror", 'MIRROR')
        m.use_axis = (True, False, False)
        m.use_clip = True
    if subsurf > 0:
        s = ob.modifiers.new("Subsurf", 'SUBSURF')
        s.levels = subsurf
        s.render_levels = subsurf
    return ob


def build_tube(name, pts, rad, col, mat, closed=False, mirror=True, bev_res=4):
    cd = bpy.data.curves.new(name + "_c", type='CURVE')
    cd.dimensions = '3D'
    cd.resolution_u = 8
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


def build_mercedes_star(name_prefix, center_pos, radius, forward_vec, col, ring_mat, disc_mat):
    rot_base = Vector((0, 0, 1)).rotation_difference(forward_vec.normalized()).to_matrix().to_4x4()
    mat_t = Matrix.Translation(center_pos) @ rot_base

    bm_d = bmesh.new()
    bmesh.ops.create_cone(bm_d, cap_ends=True, cap_tris=False, segments=36,
                          radius1=radius * 0.96, radius2=radius * 0.96, depth=0.016)
    bmesh.ops.transform(bm_d, matrix=mat_t @ Matrix.Translation((0, 0, -0.004)), verts=bm_d.verts)
    make_obj_bm(f"{name_prefix}_Disc", bm_d, col, disc_mat)

    bm_r = bmesh.new()
    segs, r_segs = 40, 10
    r_maj, r_min = radius * 0.93, radius * 0.095
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        row = []
        for j in range(r_segs):
            b = 2 * math.pi * j / r_segs
            r = r_maj + r_min * math.cos(b)
            z = r_min * math.sin(b) * 0.85 + 0.007
            row.append(bm_r.verts.new(mat_t @ Vector((r * ca, r * sa, z))))
        rvs.append(row)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_r.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    make_obj_bm(f"{name_prefix}_Ring", bm_r, col, ring_mat)

    bm_s = bmesh.new()
    vt = bm_s.verts.new(mat_t @ Vector((0, 0, 0.024)))
    vb = bm_s.verts.new(mat_t @ Vector((0, 0, 0.003)))
    po, pi_ = [], []
    for k in range(3):
        ang = math.radians(90 + k * 120)
        ang_in = ang + math.radians(60)
        po.append(bm_s.verts.new(mat_t @ Vector((radius * 0.87 * math.cos(ang), radius * 0.87 * math.sin(ang), 0.010))))
        pi_.append(bm_s.verts.new(mat_t @ Vector((radius * 0.18 * math.cos(ang_in), radius * 0.18 * math.sin(ang_in), 0.010))))
    for k in range(3):
        bm_s.faces.new((vt, po[k], pi_[k]))
        bm_s.faces.new((vt, pi_[(k - 1) % 3], po[k]))
        bm_s.faces.new((vb, pi_[k], po[k]))
        bm_s.faces.new((vb, po[k], pi_[(k - 1) % 3]))
    make_obj_bm(f"{name_prefix}_Star", bm_s, col, ring_mat, smooth=False)


def build_cle53_coupe(save_path=None):
    clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    col_root = get_col("CLE53_Coupe")
    col_body = get_col("CLE53_Body", col_root)
    col_front = get_col("CLE53_Front", col_root)
    col_rear = get_col("CLE53_Rear", col_root)
    col_wheels = get_col("CLE53_Wheels", col_root)
    col_details = get_col("CLE53_Details", col_root)
    col_studio = get_col("Studio")

    # ── Materials ──
    mat_paint = make_mat("Mat_SatinGraphite", (0.095, 0.100, 0.108), metallic=0.76, roughness=0.33,
                         clearcoat=0.25, cc_rough=0.30, specular=0.6, bump_flake=True)
    mat_gloss_blk = make_mat("Mat_GlossBlack", (0.012, 0.013, 0.016), metallic=0.10, roughness=0.07,
                             clearcoat=1.0, cc_rough=0.04, specular=0.8)
    mat_matte_blk = make_mat("Mat_MatteBlack", (0.012, 0.013, 0.015), metallic=0.05, roughness=0.62,
                             specular=0.30)
    mat_glass_tint = make_mat("Mat_GlassTinted", (0.030, 0.038, 0.046), metallic=0.14, roughness=0.03,
                              clearcoat=1.0, cc_rough=0.02, specular=0.95, alpha=0.62, blend='BLEND')
    mat_glass_roof = make_mat("Mat_GlassRoof", (0.005, 0.006, 0.008), metallic=0.12, roughness=0.03,
                              clearcoat=1.0, cc_rough=0.02, specular=0.95)
    mat_glass_clear = make_mat("Mat_GlassClear", (0.85, 0.90, 0.95), metallic=0.0, roughness=0.02,
                               clearcoat=1.0, cc_rough=0.01, specular=1.0, alpha=0.18, blend='BLEND')
    mat_chrome = make_mat("Mat_Chrome", (0.87, 0.89, 0.92), metallic=1.0, roughness=0.08, specular=0.8)
    mat_dark_chrome = make_mat("Mat_DarkChrome", (0.30, 0.32, 0.35), metallic=1.0, roughness=0.17)
    mat_tire = make_mat("Mat_TireRubber", (0.022, 0.022, 0.025), metallic=0.0, roughness=0.72, specular=0.25)
    mat_rim_blk = make_mat("Mat_RimBlack", (0.025, 0.026, 0.030), metallic=0.75, roughness=0.28,
                           clearcoat=0.40, cc_rough=0.20)
    mat_brake_disc = make_mat("Mat_BrakeDisc", (0.45, 0.46, 0.49), metallic=0.92, roughness=0.26)
    mat_brake_red = make_mat("Mat_BrakeRed", (0.70, 0.022, 0.022), metallic=0.35, roughness=0.20,
                             clearcoat=0.95, cc_rough=0.05)
    mat_tail_red = make_mat("Mat_TailRed", (0.28, 0.012, 0.015), metallic=0.10, roughness=0.06,
                            clearcoat=1.0, cc_rough=0.03, emission=(0.70, 0.02, 0.02), em_str=0.45)
    mat_tail_led = make_mat("Mat_TailLED", (1.0, 0.04, 0.02), metallic=0.0, roughness=0.10,
                            emission=(1.0, 0.06, 0.02), em_str=4.5)
    mat_head_drl = make_mat("Mat_HeadDRL", (0.95, 0.98, 1.0), metallic=0.0, roughness=0.08,
                            emission=(0.95, 0.98, 1.0), em_str=5.0)
    mat_interior = make_mat("Mat_Interior", (0.045, 0.046, 0.052), metallic=0.0, roughness=0.68, specular=0.2)
    mat_interior_mid = make_mat("Mat_InteriorMid", (0.085, 0.088, 0.095), metallic=0.0, roughness=0.55, specular=0.25)
    mat_floor = make_mat("Mat_StudioFloor", (0.86, 0.87, 0.88), metallic=0.0, roughness=0.62, specular=0.25)

    # ── Blueprint Parametric Curves (exact body width ~1.95 m ex mirrors!) ──
    X_SCALE = 0.955
    Y_F_AXLE = -1.570
    Y_R_AXLE =  1.385
    Z_AXLE   =  0.370
    R_TIRE   =  0.370
    R_RIM    =  0.284
    R_ARCH   =  0.412

    PTS_Z_CENTER = [
        (-2.425, 0.720), (-2.34, 0.790), (-2.18, 0.875), (-1.92, 0.948),
        (-1.55, 1.005),  (-1.15, 1.050), (-0.82, 1.088), (-0.72, 1.125),
        (-0.50, 1.262),  (-0.24, 1.395), (0.04, 1.468),  (0.32, 1.490),
        (0.62, 1.472),   (0.95, 1.410),  (1.28, 1.318),  (1.58, 1.225),
        (1.86, 1.142),   (2.08, 1.105),  (2.24, 1.082),  (2.33, 1.000),
        (2.39, 0.860),
    ]
    PTS_HW_MAX = [
        (-2.425, 0.000), (-2.39, 0.440), (-2.31, 0.690), (-2.18, 0.845),
        (-2.00, 0.928),  (-1.80, 0.962), (-1.57, 0.975), (-1.28, 0.960),
        (-0.98, 0.928),  (-0.62, 0.918), (0.00, 0.916),  (0.65, 0.924),
        (1.02, 0.960),   (1.385, 0.986), (1.72, 0.965),  (1.96, 0.918),
        (2.14, 0.845),   (2.29, 0.720),  (2.38, 0.500),  (2.425, 0.000),
    ]
    PTS_Z_BELT = [
        (-2.425, 0.700), (-2.32, 0.742), (-2.15, 0.790), (-1.90, 0.855),
        (-1.57, 0.912),  (-1.15, 0.935), (-0.75, 0.946), (-0.25, 0.956),
        (0.35, 0.982),   (0.95, 1.028),  (1.385, 1.056), (1.76, 1.046),
        (2.08, 1.005),   (2.26, 0.945),  (2.38, 0.858),
    ]
    PTS_X_BELT = [
        (-2.425, 0.000), (-2.38, 0.400), (-2.28, 0.640), (-2.12, 0.780),
        (-1.90, 0.852),  (-1.57, 0.880), (-1.15, 0.868), (-0.75, 0.848),
        (-0.25, 0.838),  (0.35, 0.838),  (0.95, 0.862),  (1.385, 0.882),
        (1.76, 0.858),   (2.08, 0.792),  (2.26, 0.675),  (2.38, 0.460),
    ]
    PTS_Z_BOT = [
        (-2.42, 0.195), (-2.26, 0.172), (-1.95, 0.165), (-1.10, 0.165),
        (0.00, 0.172),  (0.95, 0.178),  (1.80, 0.195),  (2.10, 0.220),
        (2.28, 0.255),  (2.40, 0.305),
    ]
    PTS_X_ROOF_EDGE = [
        (-0.82, 0.748), (-0.55, 0.658), (-0.25, 0.592), (0.05, 0.562),
        (0.35, 0.556),  (0.70, 0.560),  (1.05, 0.580),  (1.38, 0.610),
        (1.70, 0.642),  (1.98, 0.668),
    ]
    PTS_Z_ROOF_EDGE = [
        (-0.82, 1.045), (-0.55, 1.205), (-0.25, 1.335), (0.05, 1.405),
        (0.35, 1.425),  (0.70, 1.408),  (1.05, 1.345),  (1.38, 1.258),
        (1.70, 1.158),  (1.98, 1.078),
    ]

    def wheel_arch_info(y):
        for ya in (Y_F_AXLE, Y_R_AXLE):
            dy = y - ya
            if abs(dy) <= R_ARCH:
                return True, Z_AXLE + math.sqrt(max(0.0, R_ARCH * R_ARCH - dy * dy))
        return False, 0.0

    def arch_flare(y, z):
        flare = 0.0
        for ya, amp in ((Y_F_AXLE, 0.044), (Y_R_AXLE, 0.060)):
            d = math.hypot(y - ya, z - Z_AXLE)
            w_r = math.exp(-((d - (R_ARCH + 0.032)) / 0.145) ** 2)
            if z >= Z_AXLE - 0.05:
                flare = max(flare, amp * w_r)
        return flare

    def arch_stations(ya, r, n=22):
        return [ya - r * math.cos(math.pi * i / n) for i in range(n + 1)]

    def front_belt_pt(f):
        x = 0.880 * math.sin(f * math.pi * 0.5)
        y = -2.405 + 0.345 * (f ** 2.95)
        z = 0.720 + (pchip(PTS_Z_BELT, -2.06) - 0.720) * (f ** 1.55)
        return x, y, z

    def rear_belt_pt(f):
        t = 1.0 - f
        x = 0.815 * math.sin(t * math.pi * 0.5)
        y = 2.385 - 0.325 * (t ** 2.75)
        z = 0.865 + (pchip(PTS_Z_BELT, 2.06) - 0.865) * (t ** 1.45)
        return x, y, z

    def side_section(y):
        in_a, z_a = wheel_arch_info(y)
        zb = max(pchip(PTS_Z_BOT, y), z_a) if in_a else pchip(PTS_Z_BOT, y)
        zt = pchip(PTS_Z_BELT, y)
        xw = pchip(PTS_HW_MAX, y)
        xb = pchip(PTS_X_BELT, y)
        mid_w = smoothstep(-1.22, -0.82, y) * (1.0 - smoothstep(0.65, 1.12, y))
        haunch = 0.036 * math.exp(-((y - 1.48) / 0.44) ** 2)
        if in_a:
            fl = arch_flare(y, zb)
            return [
                (xw + fl * 0.62 - 0.070, y, zb - 0.010),
                (xw + fl * 0.72,         y, zb),
                (xw + fl * 0.86,         y, zb + (zt - zb) * 0.15),
                (xw + fl * 0.65 - 0.015 * mid_w, y, zb + (zt - zb) * 0.36),
                (xw + 0.010 + haunch * 0.55, y, zb + (zt - zb) * 0.60),
                ((xw * 0.52 + xb * 0.48) + 0.014 + haunch * 0.45, y, zb + (zt - zb) * 0.80),
                (xb + haunch * 0.10,     y, zt),
            ]
        fl_r = arch_flare(y, zb + 0.08)
        skirt = 0.018 * mid_w
        return [
            (xw - 0.095,                     y, zb - 0.010),
            (xw - 0.018 + skirt + fl_r * 0.25, y, zb + 0.008),
            (xw - 0.002 + skirt + fl_r * 0.45, y, zb + (zt - zb) * 0.12),
            (xw - 0.052 * mid_w + fl_r * 0.18, y, zb + (zt - zb) * 0.32),
            (xw - 0.012 * mid_w + haunch * 0.52, y, zb + (zt - zb) * 0.56),
            ((xw * 0.52 + xb * 0.48) + 0.015 + haunch * 0.42, y, zb + (zt - zb) * 0.80),
            (xb + haunch * 0.10,             y, zt),
        ]

    # ── 1. Main Sculpted Body Shell ──
    y_side = [-2.06, -2.02] + arch_stations(Y_F_AXLE, R_ARCH, 22)
    y_side += [-1.11, -1.03, -0.90, -0.72, -0.50, -0.25, 0.00, 0.25, 0.50, 0.72, 0.88, 0.94]
    y_side += arch_stations(Y_R_AXLE, R_ARCH, 22) + [1.84, 1.94, 2.01, 2.06]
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
                zk = 0.175 + 0.015 * (1.0 - f)
                yk = yt + 0.065 * (1.0 - f)
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.185 + 0.010 * (1.0 - f)
                zk = z_lo + (zt - z_lo) * (zf ** 0.96)
                shark = -0.048 * (1.0 - f) * math.sin(zf * math.pi * 0.88)
                spl = -0.025 * (1.0 - f) * max(0.0, 1.0 - zf * 3.8)
                yk = yt + shark + spl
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
                zk = 0.255 * f + rz * t
                yk = yt - 0.105 * f
                xk = rx * cs
            elif k == 6:
                zk, yk, xk = zt, yt, rx * cs
            else:
                zf = k / 5.5
                z_lo = 0.275 * f + ref_r[1][2] * t
                zk = z_lo + (zt - z_lo) * (zf ** 0.95)
                tuck = -0.085 * f * ((1.0 - zf) ** 1.6)
                bulge = 0.028 * f * math.sin(zf * math.pi)
                yk = yt + bulge + tuck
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

    bs = make_mesh_obj("CLE_BodyShell", verts, faces, col_body, mat_paint, mirror=True, subsurf=2)
    # Apply exact X width scale + corner smoothing
    for v in bs.data.vertices:
        v.co.x *= X_SCALE
        if v.co.y > 1.88 and v.co.x > 0.65:
            ty = min(1.0, (v.co.y - 1.88) / 0.36)
            tz = max(0.0, min(1.0, (0.85 - v.co.z) / 0.55))
            v.co.x -= 0.028 * (ty ** 1.4) * (0.4 + 0.6 * tz)
            v.co.y -= 0.032 * (ty ** 1.6) * tz
        if v.co.y < -1.94 and v.co.x > 0.68:
            ty = min(1.0, (-1.94 - v.co.y) / 0.30)
            v.co.x -= 0.018 * (ty ** 1.3)
    bs.data.update()

    # ── 2. Seamless Hood Deck (twin AMG power domes!) ──
    ny_h, nx_h = 24, 14
    vh, fh = [], []
    for i in range(ny_h + 1):
        ty = i / ny_h
        for j in range(nx_h + 1):
            tx = j / nx_h
            fx, fy, fz = front_belt_pt(tx)
            y_back = -0.77
            y = fy + (y_back - fy) * (ty ** 0.92)
            xb = pchip(PTS_X_BELT, y)
            zb = pchip(PTS_Z_BELT, y)
            zc = pchip(PTS_Z_CENTER, y)
            if i == 0:
                x, y, z = fx, fy, fz
            else:
                x = tx * xb
                cw = smoothstep(0.0, 0.14, ty)
                z = zb + (zc - zb) * (1.0 - tx ** 2.1) * cw
                dome_y = smoothstep(-2.14, -1.78, y) * (1.0 - smoothstep(-1.02, -0.78, y))
                z += dome_y * (0.025 * math.exp(-((x - 0.28) / 0.085) ** 2)
                               - 0.008 * math.exp(-((x - 0.45) / 0.055) ** 2))
                z += 0.022 * math.exp(-((y - Y_F_AXLE) / 0.40) ** 2) * math.exp(-((tx - 0.80) / 0.16) ** 2) * cw
                if j == nx_h:
                    z = zb
            vh.append((x * X_SCALE, y, z))
    for i in range(ny_h):
        for j in range(nx_h):
            a = i * (nx_h + 1) + j
            fh.append((a, a + 1, a + nx_h + 2, a + nx_h + 1))
    make_mesh_obj("CLE_HoodDeck", vh, fh, col_body, mat_paint, mirror=True, subsurf=2)

    # ── 3. Trunk Deck + Rear Haunch ──
    ny_r, nx_r = 22, 14
    vr, fr = [], []
    for i in range(ny_r + 1):
        ty = i / ny_r
        for j in range(nx_r + 1):
            tx = j / nx_r
            rx_e, ry_e, rz_e = rear_belt_pt(1.0 - tx)
            y = 1.72 + (ry_e - 1.72) * ty
            xb = pchip(PTS_X_BELT, y)
            zb = pchip(PTS_Z_BELT, y)
            zc = pchip(PTS_Z_CENTER, y)
            if i == ny_r:
                x, y, z = rx_e, ry_e, rz_e
            else:
                x = tx * xb
                cw = 1.0 - smoothstep(0.84, 1.0, ty)
                z = zb + (zc - zb) * (1.0 - tx ** 2.2) * (0.15 + 0.85 * cw)
                z += 0.024 * math.exp(-((y - 2.21) / 0.08) ** 2) * (1.0 - tx ** 2.4) * cw
                if j == nx_r:
                    z = zb
            vr.append((x * X_SCALE, y, z))
    for i in range(ny_r):
        for j in range(nx_r):
            a = i * (nx_r + 1) + j
            fr.append((a, a + 1, a + nx_r + 2, a + nx_r + 1))
    make_mesh_obj("CLE_TrunkDeck", vr, fr, col_body, mat_paint, mirror=True, subsurf=2)

    ny_rh, nx_rh = 18, 7
    vrh, frh = [], []
    for i in range(ny_rh + 1):
        ty = i / ny_rh
        y = 0.90 + ty * (2.06 - 0.90)
        xr = pchip(PTS_X_ROOF_EDGE, min(y, 1.98))
        zr = pchip(PTS_Z_ROOF_EDGE, min(y, 1.98))
        if y > 1.76:
            tt = smoothstep(1.76, 2.06, y)
            zc_y = pchip(PTS_Z_CENTER, y)
            zb_y = pchip(PTS_Z_BELT, y)
            xr = xr * (1.0 - tt * 0.45)
            zr = zr * (1.0 - tt) + (zb_y + (zc_y - zb_y) * 0.55) * tt
        xb = pchip(PTS_X_BELT, y)
        zb = pchip(PTS_Z_BELT, y)
        for j in range(nx_rh + 1):
            tx = j / nx_rh
            x = (xr + tx * (xb - xr)) * X_SCALE
            z = zr + (zb - zr) * (tx ** 1.15) + 0.016 * math.sin(tx * math.pi)
            if j == nx_rh:
                z = zb
            if 1.15 < y < 1.55:
                w = math.exp(-((y - 1.35) / 0.16) ** 2)
                z -= 0.012 * w
                x += 0.008 * w
            vrh.append((x, y, z))
    for i in range(ny_rh):
        for j in range(nx_rh):
            a = i * (nx_rh + 1) + j
            frh.append((a, a + 1, a + nx_rh + 2, a + nx_rh + 1))
    make_mesh_obj("CLE_RearHaunch", vrh, frh, col_body, mat_paint, mirror=True, subsurf=2)

    # ── 4. Roof Rails, Panoramic Glass Roof & Greenhouse Glass ──
    x_green_scale = 1.0 - (1.0 - X_SCALE) * 0.65
    ny_rc = 30
    rail_w = 0.068
    vrc, frc = [], []
    for i in range(ny_rc + 1):
        y = -0.82 + (i / ny_rc) * (1.92 - (-0.82))
        xr = pchip(PTS_X_ROOF_EDGE, y)
        zr = pchip(PTS_Z_ROOF_EDGE, y)
        wh = rail_w * (1.0 + 0.48 * smoothstep(1.15, 1.80, y) - 0.14 * smoothstep(-0.82, -0.28, y))
        for px, pz in (
            (xr - wh, zr + 0.015),
            (xr - wh * 0.32, zr + 0.022),
            (xr + 0.015, zr - 0.008),
            (xr + 0.006, zr - 0.036),
            (xr - wh, zr - 0.026),
        ):
            vrc.append((px * x_green_scale, y, pz))
    for i in range(ny_rc):
        for j in range(4):
            a = i * 5 + j
            frc.append((a, a + 1, a + 6, a + 5))
    make_mesh_obj("CLE_RoofRail", vrc, frc, col_body, mat_paint, mirror=True, subsurf=2)

    def build_roof_band(name, y0, y1, ny, nx, mat, z_off=0.0, x_boost=1.0):
        vs, fs = [], []
        for i in range(ny + 1):
            y = y0 + (i / ny) * (y1 - y0)
            xr = (pchip(PTS_X_ROOF_EDGE, y) - rail_w * 0.85) * x_green_scale * x_boost
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF_EDGE, y) + 0.015 + z_off
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y, zr + (zc - zr) * (1.0 - tx ** 2.0)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=2)

    build_roof_band("CLE_PanoRoof", -0.22, 0.78, 12, 8, mat_glass_roof, z_off=0.002, x_boost=1.07)
    build_roof_band("CLE_RoofRearCap", 0.77, 1.07, 6, 8, mat_paint, z_off=0.001)

    def build_glass_sweep(name, y0, y1, ny, nx, mat, inset=0.046, z_off=-0.008, bow_y=0.0):
        vs, fs = [], []
        for i in range(ny + 1):
            ty = i / ny
            y = y0 + ty * (y1 - y0)
            xr = (pchip(PTS_X_ROOF_EDGE, y) - inset) * x_green_scale
            zc = pchip(PTS_Z_CENTER, y) + z_off
            zr = pchip(PTS_Z_ROOF_EDGE, y) + 0.012 + z_off
            bow = bow_y * (1.0 - 0.35 * ty)
            for j in range(nx + 1):
                tx = j / nx
                vs.append((tx * xr, y + bow * (tx ** 2.0), zr + (zc - zr) * (1.0 - tx ** 1.95)))
        for i in range(ny):
            for j in range(nx):
                a = i * (nx + 1) + j
                fs.append((a, a + 1, a + nx + 2, a + nx + 1))
        return make_mesh_obj(name, vs, fs, col_body, mat, mirror=True, subsurf=2)

    build_glass_sweep("CLE_Windshield", -0.80, -0.20, 10, 10, mat_glass_tint, inset=0.046, z_off=-0.008, bow_y=0.08)
    build_glass_sweep("CLE_RearGlass", 1.05, 1.80, 12, 10, mat_glass_tint, inset=0.068, z_off=-0.010, bow_y=-0.08)

    ny_sw = 26
    vsw, fsw = [], []
    for i in range(ny_sw + 1):
        y = -0.68 + (i / ny_sw) * (1.36 - (-0.68))
        zb = pchip(PTS_Z_BELT, y) + 0.016
        xb = pchip(PTS_X_BELT, y) - 0.018
        zr = pchip(PTS_Z_ROOF_EDGE, y) - 0.025
        xr = pchip(PTS_X_ROOF_EDGE, y) - 0.008
        if y > 0.90:
            tt = smoothstep(0.90, 1.36, y)
            zb = zb + (zr - zb) * (0.48 * tt ** 1.35)
            zr = zr - (zr - zb) * (0.50 * tt ** 1.8)
        for j in range(4):
            tv = j / 3.0
            bow = 0.020 * math.sin(tv * math.pi)
            vsw.append(((xb + (xr - xb) * tv + bow) * x_green_scale, y, zb + (zr - zb) * tv))
    for i in range(ny_sw):
        for j in range(3):
            a = i * 4 + j
            fsw.append((a, a + 1, a + 5, a + 4))
    make_mesh_obj("CLE_SideGlass", vsw, fsw, col_body, mat_glass_tint, mirror=True, subsurf=2)

    # Underbody & wheel arch liners
    vub = [(x * X_SCALE, y, z) for x, y, z in (
        (0.0, -2.28, 0.19), (0.68, -2.10, 0.19), (0.86, -1.95, 0.20),
        (0.86, 1.95, 0.22), (0.68, 2.12, 0.25), (0.0, 2.28, 0.26),
    )]
    make_mesh_obj("CLE_Underbody", vub, [(0, 1, 2, 3, 4, 5)], col_body, mat_matte_blk, mirror=True, subsurf=0, smooth=False)

    for label, ya in (("F", Y_F_AXLE), ("R", Y_R_AXLE)):
        vs, fs = [], []
        n_seg = 24
        r_in = R_ARCH - 0.008
        for i in range(n_seg + 1):
            ang = -0.18 + (math.pi + 0.36) * (i / n_seg)
            y = ya - r_in * math.cos(ang)
            z = Z_AXLE + r_in * math.sin(ang)
            vs.append((0.60 * X_SCALE, y, z))
            vs.append((0.94 * X_SCALE, y, z))
        for i in range(n_seg):
            a = i * 2
            fs.append((a, a + 1, a + 3, a + 2))
        cx_i = len(vs)
        vs.append((0.60 * X_SCALE, ya, Z_AXLE))
        for i in range(n_seg):
            fs.append((cx_i, i * 2, (i + 1) * 2))
        make_mesh_obj(f"CLE_WheelWell_{label}", vs, fs, col_body, mat_matte_blk, mirror=True, subsurf=0)

    # Update depsgraph for exact raycasting onto CLE_BodyShell & CLE_TrunkDeck!
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    body_eval = bs.evaluated_get(deps)
    body_mw = body_eval.matrix_world
    body_mwi = body_mw.inverted()
    trunk_eval = bpy.data.objects["CLE_TrunkDeck"].evaluated_get(deps)
    trunk_mw = trunk_eval.matrix_world
    trunk_mwi = trunk_mw.inverted()

    def cast_obj(ev, mw, mwi, orig, d, dist=1.8):
        ok, loc, norm, _ = ev.ray_cast(mwi @ orig, (mwi.to_3x3() @ d).normalized(), distance=dist)
        if ok:
            return mw @ loc, (mw.to_3x3() @ norm).normalized(), True
        return None, None, False

    def front_hit(x, z):
        dx = -0.52 * max(0.0, (x - 0.42) / 0.42)
        orig = Vector((x + 0.12 * max(0.0, (x - 0.48) / 0.35), -3.2, z))
        d = Vector((dx, 1.0, 0.0)).normalized()
        p, n, ok = cast_obj(body_eval, body_mw, body_mwi, orig, d, 1.8)
        if ok:
            return p, n
        return Vector((min(0.76, x), -2.35 + 0.32 * (x / 0.82) ** 2, z)), Vector((0.35 * x, -1.0, 0.0)).normalized()

    def rear_hit(x, z):
        dx = -0.50 * max(0.0, (x - 0.42) / 0.38)
        orig = Vector((x + 0.10 * max(0.0, (x - 0.45) / 0.35), 3.2, z))
        d = Vector((dx, -1.0, 0.0)).normalized()
        p, n, ok = cast_obj(body_eval, body_mw, body_mwi, orig, d, 1.8)
        if ok:
            return p, n
        return Vector((min(0.75, x), 2.34 - 0.28 * (x / 0.80) ** 2, z)), Vector((0.35 * x, 1.0, 0.0)).normalized()

    def build_patch(name, hit_fn, nx, nz, fn_xz, d_out, thick, col, mat, subsurf=1):
        bm = bmesh.new()
        fg, bg = [], []
        for iz in range(nz + 1):
            tz = iz / nz
            fr, br = [], []
            for ix in range(nx + 1):
                p, n = hit_fn(*fn_xz(ix / nx, tz))
                fr.append(bm.verts.new(p + n * d_out))
                br.append(bm.verts.new(p + n * (d_out - thick)))
            fg.append(fr)
            bg.append(br)
        for iz in range(nz):
            for ix in range(nx):
                bm.faces.new((fg[iz][ix], fg[iz][ix + 1], fg[iz + 1][ix + 1], fg[iz + 1][ix]))
                bm.faces.new((bg[iz][ix], bg[iz + 1][ix], bg[iz + 1][ix + 1], bg[iz][ix + 1]))
        for ix in range(nx):
            bm.faces.new((fg[0][ix], bg[0][ix], bg[0][ix + 1], fg[0][ix + 1]))
            bm.faces.new((fg[nz][ix], fg[nz][ix + 1], bg[nz][ix + 1], bg[nz][ix]))
        for iz in range(nz):
            bm.faces.new((fg[iz][0], fg[iz + 1][0], bg[iz + 1][0], bg[iz][0]))
            bm.faces.new((fg[iz][nx], bg[iz][nx], bg[iz + 1][nx], fg[iz + 1][nx]))
        return make_obj_bm(name, bm, col, mat, mirror=True, subsurf=subsurf)

    # ── 5. Front Fascia (Panamericana Grille, Star, Headlights, Intakes, Splitter) ──
    def grille_xz(tx, tz):
        hw = 0.465 - 0.072 * (tz ** 1.15) - 0.025 * ((1.0 - tz) ** 3.0)
        z_bot = 0.415 + 0.018 * (tx ** 2.0)
        z_top = 0.675 - 0.032 * (tx ** 1.8)
        return tx * hw, z_bot + (z_top - z_bot) * tz

    build_patch("Grille_Backing", front_hit, 10, 6, grille_xz, 0.014, 0.045, col_front, mat_matte_blk)
    g_loop = [front_hit(*grille_xz(i / 10.0, 0.0))[0] + front_hit(*grille_xz(i / 10.0, 0.0))[1] * 0.024 for i in range(11)]
    g_loop += [front_hit(*grille_xz(1.0, i / 8.0))[0] + front_hit(*grille_xz(1.0, i / 8.0))[1] * 0.024 for i in range(1, 9)]
    g_loop += [front_hit(*grille_xz(i / 10.0, 1.0))[0] + front_hit(*grille_xz(i / 10.0, 1.0))[1] * 0.024 for i in range(9, -1, -1)]
    build_tube("Grille_Frame", g_loop, 0.019, col_front, mat_gloss_blk)

    bm_sc, bm_sb = bmesh.new(), bmesh.new()
    for s_i in range(8):
        tx = s_i / 7.65
        pts_seg = []
        for k in range(9):
            x, z = grille_xz(tx, k / 8.0)
            if math.hypot(x, z - 0.548) < 0.088:
                continue
            p, n = front_hit(x, z)
            pts_seg.append((p + n * 0.032, p + n * 0.004, z))
        if len(pts_seg) >= 2:
            segs, cur = [], [pts_seg[0]]
            for it in pts_seg[1:]:
                if abs(it[2] - cur[-1][2]) < 0.06:
                    cur.append(it)
                else:
                    if len(cur) >= 2:
                        segs.append(cur)
                    cur = [it]
            if len(cur) >= 2:
                segs.append(cur)
            dx = Vector((0.0065, 0, 0))
            for seg in segs:
                for k in range(len(seg) - 1):
                    pf0, pb0, _ = seg[k]
                    pf1, pb1, _ = seg[k + 1]
                    bm_sc.faces.new((bm_sc.verts.new(pf0 - dx), bm_sc.verts.new(pf0 + dx),
                                     bm_sc.verts.new(pf1 + dx), bm_sc.verts.new(pf1 - dx)))
                    f0, f1 = bm_sb.verts.new(pf0 - dx), bm_sb.verts.new(pf0 + dx)
                    f2, f3 = bm_sb.verts.new(pf1 + dx), bm_sb.verts.new(pf1 - dx)
                    b0, b1 = bm_sb.verts.new(pb0 - dx), bm_sb.verts.new(pb0 + dx)
                    b2, b3 = bm_sb.verts.new(pb1 + dx), bm_sb.verts.new(pb1 - dx)
                    bm_sb.faces.new((f0, b0, b3, f3))
                    bm_sb.faces.new((f1, f2, b2, b1))
    make_obj_bm("Grille_Slats_Chrome", bm_sc, col_front, mat_chrome, mirror=True, smooth=False)
    make_obj_bm("Grille_Slats_Black", bm_sb, col_front, mat_gloss_blk, mirror=True, smooth=False)

    bar_pts = [front_hit(grille_xz((i / 10.0) * 0.96, 0.5)[0], 0.548)[0]
               + front_hit(grille_xz((i / 10.0) * 0.96, 0.5)[0], 0.548)[1] * 0.025 for i in range(11)]
    build_tube("Grille_CenterBar", bar_pts, 0.010, col_front, mat_gloss_blk)

    p_star, n_star = front_hit(0.0, 0.548)
    build_mercedes_star("FrontStar", p_star + n_star * 0.036, 0.104, Vector((0, -1, 0.08)),
                        col_front, mat_chrome, mat_gloss_blk)

    bm_hb = bmesh.new()
    bmesh.ops.create_cone(bm_hb, cap_ends=True, cap_tris=False, segments=24, radius1=0.026, radius2=0.026, depth=0.006)
    bmesh.ops.transform(bm_hb, matrix=Matrix.Translation((0.0, -2.315, 0.785)) @ Matrix.Rotation(math.radians(-68), 4, 'X'),
                        verts=bm_hb.verts)
    make_obj_bm("Hood_Badge", bm_hb, col_front, mat_chrome)

    # Lower central intake & side air-curtain intakes + splitter
    def low_center_xz(tx, tz):
        return tx * (0.445 - 0.035 * tz), 0.215 + 0.135 * tz

    build_patch("Intake_Center_Back", front_hit, 8, 4, low_center_xz, 0.014, 0.045, col_front, mat_matte_blk)
    lc_bar = [front_hit(*low_center_xz(i / 8.0, 0.46))[0] + front_hit(*low_center_xz(i / 8.0, 0.46))[1] * 0.028 for i in range(9)]
    build_tube("Intake_Center_Bar", lc_bar, 0.011, col_front, mat_gloss_blk)
    for sx in (0.18, 0.36):
        p0, n0 = front_hit(sx, 0.22)
        p1, n1 = front_hit(sx - 0.02, 0.345)
        build_tube(f"Intake_Center_Strut_{int(sx * 100)}", [p0 + n0 * 0.027, p1 + n1 * 0.027], 0.009, col_front, mat_gloss_blk)

    def side_intake_xz(tx, tz):
        x_lo = 0.465 + 0.045 * tz
        x_hi = 0.765 - 0.030 * (tz ** 1.2)
        return x_lo + (x_hi - x_lo) * tx, (0.215 + 0.018 * tx) + ((0.405 + 0.055 * tx ** 1.2) - (0.215 + 0.018 * tx)) * tz

    build_patch("Intake_Side_Back", front_hit, 6, 4, side_intake_xz, 0.014, 0.045, col_front, mat_matte_blk)
    si_loop = [front_hit(*side_intake_xz(i / 6.0, 0.0))[0] + front_hit(*side_intake_xz(i / 6.0, 0.0))[1] * 0.022 for i in range(7)]
    si_loop += [front_hit(*side_intake_xz(1.0, i / 4.0))[0] + front_hit(*side_intake_xz(1.0, i / 4.0))[1] * 0.022 for i in range(1, 5)]
    si_loop += [front_hit(*side_intake_xz(i / 6.0, 1.0))[0] + front_hit(*side_intake_xz(i / 6.0, 1.0))[1] * 0.022 for i in range(5, -1, -1)]
    si_loop += [front_hit(*side_intake_xz(0.0, i / 4.0))[0] + front_hit(*side_intake_xz(0.0, i / 4.0))[1] * 0.022 for i in range(3, -1, -1)]
    build_tube("Intake_Side_Frame", si_loop, 0.012, col_front, mat_gloss_blk, closed=True)
    for flic_tz in (0.38, 0.68):
        fp = [front_hit(*side_intake_xz(i / 5.0, flic_tz + 0.14 * i / 5.0))[0]
              + front_hit(*side_intake_xz(i / 5.0, flic_tz + 0.14 * i / 5.0))[1] * 0.027 for i in range(6)]
        build_tube(f"Intake_Side_Flic_{int(flic_tz * 10)}", fp, 0.010, col_front, mat_gloss_blk)

    spl_pts = []
    for i in range(15):
        tx = i / 14.0
        p, n = front_hit(tx * 0.785, 0.205)
        pt = p + n * (0.032 * (1.0 - 0.35 * tx) + 0.008)
        pt.z = 0.174 + 0.010 * tx
        spl_pts.append(pt)
    build_tube("Front_Splitter", spl_pts, 0.017, col_front, mat_gloss_blk)

    # Continuous fierce swept CLE 53 LED Headlights
    def hl_xz(tx, tz):
        x = 0.415 + 0.365 * (tx ** 0.92)
        z_bot = 0.600 + 0.095 * (tx ** 1.15)
        z_top = 0.720 + 0.080 * (tx ** 0.85) - 0.008 * math.sin(tx * math.pi)
        taper = math.sin(tx * math.pi) ** 0.30
        zm = 0.5 * (z_bot + z_top)
        zh = 0.5 * (z_top - z_bot) * (0.28 + 0.72 * taper)
        return x, zm + zh * (tz * 2.0 - 1.0)

    bm_hl_b, bm_hl_g = bmesh.new(), bmesh.new()
    gb, gg = [], []
    for iz in range(6):
        tz = iz / 5.0
        rb, rg = [], []
        for ix in range(13):
            p, n = front_hit(*hl_xz(ix / 12.0, tz))
            rb.append(bm_hl_b.verts.new(p + n * 0.022))
            rg.append(bm_hl_g.verts.new(p + n * 0.036))
        gb.append(rb)
        gg.append(rg)
    for iz in range(5):
        for ix in range(12):
            bm_hl_b.faces.new((gb[iz][ix], gb[iz][ix + 1], gb[iz + 1][ix + 1], gb[iz + 1][ix]))
            bm_hl_g.faces.new((gg[iz][ix], gg[iz][ix + 1], gg[iz + 1][ix + 1], gg[iz + 1][ix]))
    make_obj_bm("Headlight_Housing", bm_hl_b, col_front, mat_gloss_blk, mirror=True, subsurf=1)
    make_obj_bm("Headlight_Lens", bm_hl_g, col_front, mat_glass_clear, mirror=True, subsurf=1)

    hlt = [front_hit(*hl_xz(i / 12.0, 1.0))[0] + front_hit(*hl_xz(i / 12.0, 1.0))[1] * 0.030 for i in range(13)]
    hlt += [front_hit(*hl_xz(i / 12.0, 0.0))[0] + front_hit(*hl_xz(i / 12.0, 0.0))[1] * 0.030 for i in range(12, -1, -1)]
    build_tube("Headlight_Bezel", hlt, 0.008, col_front, mat_gloss_blk, closed=True)

    drl = []
    for i in range(12):
        tx = 0.07 + 0.85 * (i / 11.0)
        p, n = front_hit(*hl_xz(tx, 0.80 - 0.12 * (tx ** 2.2)))
        drl.append(p + n * 0.030)
    build_tube("Headlight_DRL_Brow", drl, 0.0075, col_front, mat_head_drl)

    for tx_p in (0.30, 0.58):
        p, n = front_hit(*hl_xz(tx_p, 0.44))
        bm_pr = bmesh.new()
        bmesh.ops.create_icosphere(bm_pr, subdivisions=2, radius=0.022)
        bmesh.ops.transform(bm_pr, matrix=Matrix.Translation(p + n * 0.027), verts=bm_pr.verts)
        make_obj_bm(f"Headlight_Proj_{int(tx_p * 100)}", bm_pr, col_front, mat_head_drl, mirror=True)
        p0, n0 = front_hit(*hl_xz(tx_p - 0.07, 0.18))
        p1, n1 = front_hit(*hl_xz(tx_p + 0.07, 0.22))
        build_tube(f"Headlight_DRL_Tick_{int(tx_p * 100)}", [p0 + n0 * 0.029, p1 + n1 * 0.029], 0.0052, col_front, mat_head_drl)

    # ── 6. Rear Fascia (Spoiler, Taillights, Star, Plate, Reflectors, Diffuser, Quad Exhausts) ──
    bm_sp = bmesh.new()
    sp_loops = []
    for i in range(15):
        tx = i / 14.0
        x = tx * 0.62
        y_q = 2.255 - 0.14 * (tx ** 2.2)
        p, _, ok = cast_obj(trunk_eval, trunk_mw, trunk_mwi, Vector((x, y_q, 1.5)), Vector((0, 0, -1)), 1.0)
        z_base = p.z if ok else (1.075 - 0.055 * tx ** 2.0)
        y_base = p.y if ok else y_q
        h_sp = 0.036 * (1.0 - 0.65 * tx ** 2.6)
        sp_loops.append([
            bm_sp.verts.new((x, y_base - 0.075, z_base + 0.002)),
            bm_sp.verts.new((x, y_base + 0.032, z_base + h_sp)),
            bm_sp.verts.new((x, y_base + 0.045, z_base + h_sp - 0.012)),
            bm_sp.verts.new((x, y_base + 0.010, z_base - 0.006)),
        ])
    for i in range(14):
        l0, l1 = sp_loops[i], sp_loops[i + 1]
        for j in range(4):
            nj = (j + 1) % 4
            bm_sp.faces.new((l0[j], l1[j], l1[nj], l0[nj]))
    bm_sp.faces.new(sp_loops[-1])
    make_obj_bm("Rear_Spoiler", bm_sp, col_rear, mat_gloss_blk, mirror=True, subsurf=1)

    def tl_xz(tx, tz):
        x = 0.220 + 0.525 * (tx ** 0.90)
        z_bot = 0.778 + 0.064 * (tx ** 1.15) - 0.012 * math.sin(tx * math.pi)
        z_top = 0.854 + 0.060 * (tx ** 0.95)
        taper = math.sin(tx * math.pi) ** 0.34
        zm = 0.5 * (z_bot + z_top)
        zh = 0.5 * (z_top - z_bot) * (0.30 + 0.70 * taper)
        return x, zm + zh * (tz * 2.0 - 1.0)

    bm_tl = bmesh.new()
    fg = []
    for iz in range(5):
        tz = iz / 4.0
        row = []
        for ix in range(11):
            p, n = rear_hit(*tl_xz(ix / 10.0, tz))
            row.append(bm_tl.verts.new(p + n * 0.022))
        fg.append(row)
    for iz in range(4):
        for ix in range(10):
            bm_tl.faces.new((fg[iz][ix], fg[iz][ix + 1], fg[iz + 1][ix + 1], fg[iz + 1][ix]))
    make_obj_bm("Taillight_Housing", bm_tl, col_rear, mat_tail_red, mirror=True, subsurf=1)

    tlt = [rear_hit(*tl_xz(i / 10.0, 1.0))[0] + rear_hit(*tl_xz(i / 10.0, 1.0))[1] * 0.024 for i in range(11)]
    tlt += [rear_hit(*tl_xz(i / 10.0, 0.0))[0] + rear_hit(*tl_xz(i / 10.0, 0.0))[1] * 0.024 for i in range(10, -1, -1)]
    build_tube("Taillight_Bezel", tlt, 0.0068, col_rear, mat_gloss_blk, closed=True)
    bridge = [rear_hit(i / 6.0 * 0.23, 0.812 + 0.005 * i / 6.0)[0]
              + rear_hit(i / 6.0 * 0.23, 0.812)[1] * 0.016 for i in range(7)]
    build_tube("Taillight_CenterBridge", bridge, 0.009, col_rear, mat_gloss_blk)

    for label, tz_c in (("Upper", 0.68), ("Lower", 0.34)):
        lp = []
        for i in range(10):
            tx = 0.08 + 0.84 * (i / 9.0)
            p, n = rear_hit(*tl_xz(tx, tz_c + 0.08 * (1.0 - tx if label == "Upper" else tx)))
            lp.append(p + n * 0.027)
        build_tube(f"Taillight_LED_{label}", lp, 0.0072, col_rear, mat_tail_led)

    pr_s, nr_s = rear_hit(0.0, 0.745)
    build_mercedes_star("RearStar", pr_s + nr_s * 0.016, 0.056, nr_s, col_rear, mat_chrome, mat_gloss_blk)

    build_patch("Rear_PlateRecess", rear_hit, 6, 3, lambda tx, tz: (tx * 0.275, 0.505 + 0.115 * tz), 0.008, 0.025, col_rear, mat_matte_blk)
    build_patch("Rear_PlateFrame", rear_hit, 6, 2, lambda tx, tz: (tx * 0.235, 0.525 + 0.088 * tz), 0.015, 0.012, col_rear, mat_gloss_blk, subsurf=0)

    ref_pts = [rear_hit(0.42 + 0.23 * (i / 8.0), 0.440)[0] + rear_hit(0.42 + 0.23 * (i / 8.0), 0.440)[1] * 0.022 for i in range(9)]
    build_tube("Rear_Reflector", ref_pts, 0.0085, col_rear, mat_tail_led)

    bm_rv = bmesh.new()
    fg = []
    for iz in range(5):
        tz = iz / 4.0
        row = []
        for ix in range(4):
            tx = ix / 3.0
            p, n = rear_hit(0.655 + 0.052 * tx - 0.018 * tz, 0.432 + 0.185 * tz)
            row.append(bm_rv.verts.new(p + n * 0.022))
        fg.append(row)
    for iz in range(4):
        for ix in range(3):
            bm_rv.faces.new((fg[iz][ix], fg[iz][ix + 1], fg[iz + 1][ix + 1], fg[iz + 1][ix]))
    make_obj_bm("Rear_SideVent", bm_rv, col_rear, mat_matte_blk, mirror=True, subsurf=1)

    def diff_xz(tx, tz):
        return tx * (0.685 - 0.055 * tz), 0.255 + 0.135 * tz

    build_patch("Rear_Diffuser", rear_hit, 10, 4, diff_xz, 0.018, 0.040, col_rear, mat_gloss_blk)
    df_top = [rear_hit(*diff_xz(i / 10.0, 1.0))[0] + rear_hit(*diff_xz(i / 10.0, 1.0))[1] * 0.024 for i in range(11)]
    build_tube("Rear_Diffuser_TopLip", df_top, 0.012, col_rear, mat_gloss_blk)
    for fx in (0.115, 0.295):
        p0, n0 = rear_hit(fx, 0.255)
        p1, n1 = rear_hit(fx, 0.382)
        bm_f = bmesh.new()
        dx = Vector((0.010, 0, 0))
        v0, v1 = bm_f.verts.new(p0 + n0 * 0.048 - dx), bm_f.verts.new(p0 + n0 * 0.048 + dx)
        v2, v3 = bm_f.verts.new(p1 + n1 * 0.036 + dx), bm_f.verts.new(p1 + n1 * 0.036 - dx)
        b0, b1 = bm_f.verts.new(p0 + n0 * 0.004 - dx), bm_f.verts.new(p0 + n0 * 0.004 + dx)
        b2, b3 = bm_f.verts.new(p1 + n1 * 0.004 + dx), bm_f.verts.new(p1 + n1 * 0.004 - dx)
        bm_f.faces.new((v0, v1, v2, v3))
        bm_f.faces.new((v0, b0, b3, v3))
        bm_f.faces.new((v1, v2, b2, b1))
        bm_f.faces.new((v0, v1, b1, b0))
        make_obj_bm(f"Rear_DiffuserFin_{int(fx * 100)}", bm_f, col_rear, mat_gloss_blk, mirror=True, smooth=False)

    for idx, ex in enumerate((0.465, 0.595)):
        pe, ne = rear_hit(ex, 0.320)
        rot_m = Vector((0, 0, 1)).rotation_difference(Vector((0.12, 1.0, -0.02)).normalized()).to_matrix().to_4x4()
        mt = Matrix.Translation(pe + ne * 0.028) @ rot_m
        bm_ex = bmesh.new()
        segs, r_o, r_i, depth = 28, 0.045, 0.037, 0.095
        rof, rob, rif, rib = [], [], [], []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            rof.append(bm_ex.verts.new(mt @ Vector((r_o * ca, r_o * sa, 0.032))))
            rob.append(bm_ex.verts.new(mt @ Vector((r_o * ca, r_o * sa, -depth))))
            rif.append(bm_ex.verts.new(mt @ Vector((r_i * ca, r_i * sa, 0.032))))
            rib.append(bm_ex.verts.new(mt @ Vector((r_i * ca, r_i * sa, -depth))))
        for i in range(segs):
            ni = (i + 1) % segs
            bm_ex.faces.new((rof[i], rof[ni], rob[ni], rob[i]))
            bm_ex.faces.new((rof[i], rif[i], rif[ni], rof[ni]))
            bm_ex.faces.new((rif[i], rib[i], rib[ni], rif[ni]))
        make_obj_bm(f"Rear_Exhaust_Tip_{idx}", bm_ex, col_rear, mat_dark_chrome, mirror=True)
        bm_bp = bmesh.new()
        bmesh.ops.create_cone(bm_bp, cap_ends=True, segments=24, radius1=r_i * 0.98, radius2=r_i * 0.98, depth=0.015)
        bmesh.ops.transform(bm_bp, matrix=mt @ Matrix.Translation((0, 0, -0.042)), verts=bm_bp.verts)
        make_obj_bm(f"Rear_Exhaust_Bore_{idx}", bm_bp, col_rear, mat_matte_blk, mirror=True)

    # ── 7. 4x Staggered 20" Forged AMG Cross-Spoke Wheels + Brakes ──
    for tag, s, xc, yp, wd, r_disc, cal_dir in (
        ("FL", -1, 0.800, Y_F_AXLE, 0.268, 0.206,  1),
        ("FR",  1, 0.800, Y_F_AXLE, 0.268, 0.206,  1),
        ("RL", -1, 0.790, Y_R_AXLE, 0.296, 0.194, -1),
        ("RR",  1, 0.790, Y_R_AXLE, 0.296, 0.194, -1),
    ):
        cx, hw, n_seg = s * xc, wd * 0.5, 48

        def lathe(name, prof, mat):
            bm = bmesh.new()
            rings = []
            for i in range(n_seg):
                a = 2 * math.pi * i / n_seg
                ca, sa = math.cos(a), math.sin(a)
                rings.append([bm.verts.new((cx + s * px, yp + pr * ca, Z_AXLE + pr * sa)) for px, pr in prof])
            for i in range(n_seg):
                ni = (i + 1) % n_seg
                for j in range(len(prof)):
                    nj = (j + 1) % len(prof)
                    bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
            return make_obj_bm(name, bm, col_wheels, mat)

        lathe(f"Wheel_Tire_{tag}", [
            (-hw * 0.90, R_RIM - 0.008), (-hw * 0.99, R_RIM + 0.032), (-hw * 1.01, R_RIM + 0.062),
            (-hw * 0.92, R_TIRE - 0.008), (-hw * 0.65, R_TIRE), (-hw * 0.34, R_TIRE),
            (-hw * 0.30, R_TIRE - 0.008), (-hw * 0.25, R_TIRE), (hw * 0.25, R_TIRE),
            (hw * 0.30, R_TIRE - 0.008), (hw * 0.34, R_TIRE), (hw * 0.65, R_TIRE),
            (hw * 0.92, R_TIRE - 0.008), (hw * 1.01, R_RIM + 0.062), (hw * 0.99, R_RIM + 0.032),
            (hw * 0.90, R_RIM - 0.008),
        ], mat_tire)
        lathe(f"Wheel_Lip_{tag}", [
            (hw * 0.72, R_RIM - 0.013), (hw * 0.89, R_RIM - 0.013), (hw * 0.94, R_RIM - 0.004),
            (hw * 0.95, R_RIM + 0.006), (hw * 0.87, R_RIM + 0.007), (hw * 0.72, R_RIM - 0.002),
        ], mat_chrome)
        lathe(f"Wheel_Barrel_{tag}", [
            (-hw * 0.88, R_RIM - 0.008), (-hw * 0.88, R_RIM - 0.022),
            (hw * 0.74, R_RIM - 0.022), (hw * 0.74, R_RIM - 0.010),
        ], mat_rim_blk)

        bm_sp = bmesh.new()
        x_hub, x_out = hw * 0.56, hw * 0.80
        for p_i in range(10):
            base_a = 2 * math.pi * p_i / 10
            for sub_s in (-1.0, 1.0):
                st = [
                    (0.068, base_a + sub_s * math.radians(5.2), x_hub, 0.010),
                    (0.145, base_a + sub_s * math.radians(9.0), x_hub * 0.45 + x_out * 0.55, 0.0085),
                    (R_RIM - 0.016, base_a + sub_s * math.radians(10.6), x_out, 0.0075),
                ]
                loops = []
                for rr, ang, xf, ws in st:
                    ca, sa = math.cos(ang), math.sin(ang)
                    tyv, tzv = -sa * ws, ca * ws
                    loops.append((
                        bm_sp.verts.new((cx + s * xf, yp + rr * ca + tyv, Z_AXLE + rr * sa + tzv)),
                        bm_sp.verts.new((cx + s * xf, yp + rr * ca - tyv, Z_AXLE + rr * sa - tzv)),
                        bm_sp.verts.new((cx + s * (xf - 0.018), yp + rr * ca - tyv, Z_AXLE + rr * sa - tzv)),
                        bm_sp.verts.new((cx + s * (xf - 0.018), yp + rr * ca + tyv, Z_AXLE + rr * sa + tzv)),
                    ))
                for k in range(2):
                    for j in range(4):
                        nj = (j + 1) % 4
                        bm_sp.faces.new((loops[k][j], loops[k + 1][j], loops[k + 1][nj], loops[k][nj]))
                bm_sp.faces.new(loops[0])
                bm_sp.faces.new(loops[-1])
        make_obj_bm(f"Wheel_Spokes_{tag}", bm_sp, col_wheels, mat_rim_blk, smooth=False)

        bm_h = bmesh.new()
        bmesh.ops.create_cone(bm_h, cap_ends=True, segments=28, radius1=0.078, radius2=0.068, depth=0.052)
        bmesh.ops.transform(bm_h, matrix=Matrix.Translation((cx + s * (x_hub - 0.010), yp, Z_AXLE)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'), verts=bm_h.verts)
        make_obj_bm(f"Wheel_Hub_{tag}", bm_h, col_wheels, mat_rim_blk)

        bm_cap = bmesh.new()
        bmesh.ops.create_cone(bm_cap, cap_ends=True, segments=24, radius1=0.032, radius2=0.032, depth=0.012)
        bmesh.ops.transform(bm_cap, matrix=Matrix.Translation((cx + s * (x_hub + 0.015), yp, Z_AXLE)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'), verts=bm_cap.verts)
        make_obj_bm(f"Wheel_Cap_{tag}", bm_cap, col_wheels, mat_chrome)

        bm_lugs = bmesh.new()
        for li in range(5):
            la = 2 * math.pi * li / 5.0
            bm_t = bmesh.new()
            bmesh.ops.create_cone(bm_t, cap_ends=True, segments=8, radius1=0.0085, radius2=0.0085, depth=0.016)
            bmesh.ops.transform(bm_t, matrix=Matrix.Translation((cx + s * (x_hub + 0.010), yp + 0.052 * math.cos(la), Z_AXLE + 0.052 * math.sin(la))) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'), verts=bm_t.verts)
            mt_ = bpy.data.meshes.new("_tmp")
            bm_t.to_mesh(mt_)
            bm_t.free()
            bm_lugs.from_mesh(mt_)
            bpy.data.meshes.remove(mt_)
        make_obj_bm(f"Wheel_Lugs_{tag}", bm_lugs, col_wheels, mat_dark_chrome, smooth=False)

        bm_d = bmesh.new()
        bmesh.ops.create_cone(bm_d, cap_ends=True, segments=36, radius1=r_disc, radius2=r_disc, depth=0.026)
        bmesh.ops.transform(bm_d, matrix=Matrix.Translation((cx + s * hw * 0.14, yp, Z_AXLE)) @ Matrix.Rotation(math.radians(90 * s), 4, 'Y'), verts=bm_d.verts)
        make_obj_bm(f"Wheel_Disc_{tag}", bm_d, col_wheels, mat_brake_disc)

        bm_c = bmesh.new()
        r_ic, r_oc = r_disc - 0.022, r_disc + 0.028
        a_mid = math.radians(15) if cal_dir > 0 else math.radians(165)
        lc = []
        for k in range(9):
            ang = a_mid - math.radians(29) + math.radians(58) * (k / 8.0)
            ca, sa = math.cos(ang), math.sin(ang)
            xl, xh = cx + s * hw * 0.02, cx + s * hw * 0.42
            lc.append([
                bm_c.verts.new((xl, yp + r_ic * ca, Z_AXLE + r_ic * sa)),
                bm_c.verts.new((xh, yp + r_ic * ca, Z_AXLE + r_ic * sa)),
                bm_c.verts.new((xh, yp + r_oc * ca, Z_AXLE + r_oc * sa)),
                bm_c.verts.new((xl, yp + r_oc * ca, Z_AXLE + r_oc * sa)),
            ])
        for k in range(8):
            for j in range(4):
                nj = (j + 1) % 4
                bm_c.faces.new((lc[k][j], lc[k + 1][j], lc[k + 1][nj], lc[k][nj]))
        bm_c.faces.new(lc[0])
        bm_c.faces.new(lc[-1])
        make_obj_bm(f"Wheel_Caliper_{tag}", bm_c, col_wheels, mat_brake_red, subsurf=1)

    # ── 8. Side Details & Shutlines & Window Trim ──
    hood_seam = []
    for i in range(20):
        y = -2.28 + (i / 19.0) * (-0.79 - (-2.28))
        xb = pchip(PTS_X_BELT, y)
        x = (0.46 + (xb - 0.46) * (0.18 + 0.82 * smoothstep(-2.22, -1.78, y)) * 0.90) * X_SCALE
        tx = min(1.0, (x / X_SCALE) / max(0.01, xb))
        z = pchip(PTS_Z_BELT, y) + (pchip(PTS_Z_CENTER, y) - pchip(PTS_Z_BELT, y)) * (1.0 - tx ** 2.1) + 0.002
        hood_seam.append((x, y, z))
    build_tube("CLE_HoodSeam", hood_seam, 0.0032, col_details, mat_matte_blk)

    for nm, y0 in (("CLE_DoorSeam_F", -0.78), ("CLE_DoorSeam_R", 0.62)):
        pts = []
        for k in range(10):
            t = k / 9.0
            y = y0 - (0.02 * math.sin(t * math.pi) if "F" in nm else (0.04 * t - 0.08 * t ** 2.2))
            plo, phi = pchip(PTS_Z_BOT, y) + 0.02, pchip(PTS_Z_BELT, y)
            xw, xb = pchip(PTS_HW_MAX, y), pchip(PTS_X_BELT, y)
            x = (xw * (1.0 - t * 0.94) + xb * (t * 0.94) + 0.004 - 0.022 * (1.0 - abs(t - 0.35))) * X_SCALE
            pts.append((x, y, plo + (phi - plo) * t))
        build_tube(nm, pts, 0.0028, col_details, mat_matte_blk)

    sw_top, sw_bot = [], []
    for i in range(26):
        y = -0.70 + (i / 25.0) * (1.37 - (-0.70))
        zb = pchip(PTS_Z_BELT, y) + 0.012
        xb = pchip(PTS_X_BELT, y) - 0.010
        zr = pchip(PTS_Z_ROOF_EDGE, y) - 0.018
        xr = pchip(PTS_X_ROOF_EDGE, y) + 0.002
        if y > 0.90:
            tt = smoothstep(0.90, 1.37, y)
            zb = zb + (zr - zb) * (0.48 * tt ** 1.35)
            zr = zr - (zr - zb) * (0.50 * tt ** 1.8)
        sw_bot.append(((xb + 0.004) * x_green_scale, y, zb))
        sw_top.append(((xr + 0.004) * x_green_scale, y, zr))
    build_tube("CLE_WindowTrim_Bot", sw_bot, 0.012, col_details, mat_gloss_blk)
    build_tube("CLE_WindowTrim_Top", sw_top, 0.014, col_details, mat_gloss_blk)
    build_tube("CLE_BPillar", [
        ((pchip(PTS_X_BELT, 0.25) - 0.014) * x_green_scale, 0.24, pchip(PTS_Z_BELT, 0.25) + 0.015),
        ((pchip(PTS_X_BELT, 0.25) * 0.5 + pchip(PTS_X_ROOF_EDGE, 0.29) * 0.5 - 0.002) * x_green_scale, 0.28,
         0.5 * (pchip(PTS_Z_BELT, 0.25) + pchip(PTS_Z_ROOF_EDGE, 0.29))),
        ((pchip(PTS_X_ROOF_EDGE, 0.32) - 0.008) * x_green_scale, 0.32, pchip(PTS_Z_ROOF_EDGE, 0.32) - 0.020),
    ], 0.013, col_details, mat_gloss_blk)

    # Mirrors (bolder match to blueprint)
    bm_st = bmesh.new()
    bmesh.ops.create_cube(bm_st, size=1.0)
    bmesh.ops.scale(bm_st, vec=(0.095, 0.085, 0.032), verts=bm_st.verts)
    bmesh.ops.transform(bm_st, matrix=Matrix.Translation((0.847, -0.54, 0.965)) @ Matrix.Rotation(math.radians(22), 4, 'Y') @ Matrix.Rotation(math.radians(-18), 4, 'Z'), verts=bm_st.verts)
    make_obj_bm("Mirror_Stalk", bm_st, col_details, mat_gloss_blk, mirror=True, subsurf=1)

    bm_mc = bmesh.new()
    bmesh.ops.create_icosphere(bm_mc, subdivisions=3, radius=1.0)
    for v in bm_mc.verts:
        v.co.x *= 0.130
        v.co.y *= 0.072 * (0.75 + 0.35 * (v.co.x / 0.130))
        v.co.z *= 0.062
        if v.co.y > 0.02:
            v.co.y *= 0.55
    bmesh.ops.transform(bm_mc, matrix=Matrix.Translation((0.973, -0.505, 1.005)) @ Matrix.Rotation(math.radians(-12), 4, 'Z'), verts=bm_mc.verts)
    make_obj_bm("Mirror_Cap", bm_mc, col_details, mat_paint, mirror=True)
    build_tube("Mirror_LED", [(0.905, -0.556, 1.002), (0.990, -0.562, 1.000), (1.067, -0.535, 1.004)], 0.0045, col_details, mat_head_drl)

    bm_mg = bmesh.new()
    bmesh.ops.create_cone(bm_mg, cap_ends=True, segments=20, radius1=0.055, radius2=0.055, depth=0.008)
    for v in bm_mg.verts:
        v.co.x *= 1.65
        v.co.y *= 0.85
    bmesh.ops.transform(bm_mg, matrix=Matrix.Translation((0.970, -0.478, 1.003)) @ Matrix.Rotation(math.radians(90), 4, 'X') @ Matrix.Rotation(math.radians(-12), 4, 'Z'), verts=bm_mg.verts)
    make_obj_bm("Mirror_Glass", bm_mg, col_details, mat_chrome, mirror=True)

    # Door handle, pocket, side skirt, fender vent
    bm_dp = bmesh.new()
    bmesh.ops.create_cube(bm_dp, size=1.0)
    bmesh.ops.scale(bm_dp, vec=(0.018, 0.165, 0.042), verts=bm_dp.verts)
    bmesh.ops.transform(bm_dp, matrix=Matrix.Translation((0.850, 0.25, 0.885)), verts=bm_dp.verts)
    make_obj_bm("Door_Pocket", bm_dp, col_details, mat_matte_blk, mirror=True, subsurf=1)
    build_tube("Door_Handle", [(0.854, 0.165, 0.886), (0.872, 0.22, 0.886), (0.874, 0.28, 0.885), (0.854, 0.34, 0.884)], 0.0135, col_details, mat_paint)
    build_tube("Side_Skirt", [(0.888 + 0.008 * math.sin(i / 11.0 * math.pi), -1.14 + (i / 11.0) * 2.09, 0.174 + 0.008 * i / 11.0) for i in range(12)], 0.022, col_details, mat_gloss_blk)

    bm_fv = bmesh.new()
    bmesh.ops.create_cube(bm_fv, size=1.0)
    bmesh.ops.scale(bm_fv, vec=(0.016, 0.135, 0.026), verts=bm_fv.verts)
    bmesh.ops.transform(bm_fv, matrix=Matrix.Translation((0.885, -1.03, 0.780)) @ Matrix.Rotation(math.radians(-6), 4, 'X'), verts=bm_fv.verts)
    make_obj_bm("Fender_Vent", bm_fv, col_details, mat_gloss_blk, mirror=True, subsurf=1)

    # ── 9. Interior Cabin Silhouette ──
    for name, sz, loc, rot, mat, sub in (
        ("Int_Floor", (1.42, 2.05, 0.08), (0.0, 0.25, 0.34), (0, 0, 0), mat_interior, 0),
        ("Int_Dashboard", (1.38, 0.48, 0.24), (0.0, -0.58, 0.87), (-10, 0, 0), mat_interior, 1),
        ("Int_MBUX", (0.24, 0.022, 0.20), (0.0, -0.35, 0.88), (-22, 0, 0), mat_gloss_blk, 1),
        ("Int_Console", (0.24, 1.05, 0.26), (0.0, 0.16, 0.62), (0, 0, 0), mat_interior, 1),
        ("Int_ParcelShelf", (1.22, 0.56, 0.06), (0.0, 1.44, 0.99), (0, 0, 0), mat_interior, 0),
        ("Int_Mirror", (0.18, 0.04, 0.055), (0.0, -0.34, 1.29), (0, 0, 0), mat_matte_blk, 1),
    ):
        bm_i = bmesh.new()
        bmesh.ops.create_cube(bm_i, size=1.0)
        bmesh.ops.scale(bm_i, vec=sz, verts=bm_i.verts)
        bmesh.ops.transform(bm_i, matrix=Matrix.Translation(loc) @ Matrix.Rotation(math.radians(rot[0]), 4, 'X'), verts=bm_i.verts)
        make_obj_bm(name, bm_i, col_details, mat, subsurf=sub)

    sw_mt = Matrix.Translation((-0.35, -0.32, 0.90)) @ Matrix.Rotation(math.radians(68), 4, 'X')
    bm_sw = bmesh.new()
    segs, r_segs = 32, 8
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rr = 0.165 * (0.88 if sa < -0.78 else 1.0)
        rvs.append([bm_sw.verts.new(sw_mt @ Vector(((rr + 0.020 * math.cos(2 * math.pi * j / r_segs)) * ca,
                                                    (rr + 0.020 * math.cos(2 * math.pi * j / r_segs)) * sa,
                                                    0.020 * math.sin(2 * math.pi * j / r_segs)))) for j in range(r_segs)])
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_sw.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    make_obj_bm("Int_Steering", bm_sw, col_details, mat_interior_mid)

    bm_sf = bmesh.new()
    for sz, loc, rx in (
        ((0.44, 0.48, 0.12), (0.35, 0.12, 0.56), 0),
        ((0.42, 0.14, 0.62), (0.35, 0.36, 0.88), -18),
        ((0.24, 0.12, 0.24), (0.35, 0.46, 1.18), -12),
    ):
        g = bmesh.ops.create_cube(bm_sf, size=1.0)
        bmesh.ops.scale(bm_sf, vec=sz, verts=g['verts'])
        bmesh.ops.transform(bm_sf, matrix=Matrix.Translation(loc) @ Matrix.Rotation(math.radians(rx), 4, 'X'), verts=g['verts'])
    make_obj_bm("Int_Seat_F", bm_sf, col_details, mat_interior_mid, mirror=True, subsurf=1)

    bm_sr = bmesh.new()
    g = bmesh.ops.create_cube(bm_sr, size=1.0)
    bmesh.ops.scale(bm_sr, vec=(0.56, 0.14, 0.48), verts=g['verts'])
    bmesh.ops.transform(bm_sr, matrix=Matrix.Translation((0.28, 1.06, 0.82)) @ Matrix.Rotation(math.radians(-24), 4, 'X'), verts=g['verts'])
    make_obj_bm("Int_Seat_R", bm_sr, col_details, mat_interior_mid, mirror=True, subsurf=1)

    # ── 10. Crash-Safe Studio Cyclorama, Softboxes & Hero Camera ──
    bm_f = bmesh.new()
    bmesh.ops.create_grid(bm_f, x_segments=1, y_segments=1, size=24.0)
    make_obj_bm("Studio_Floor", bm_f, col_studio, mat_floor, mirror=False, subsurf=0, smooth=True)

    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.88, 0.89, 0.90, 1.0)
    bg.inputs['Strength'].default_value = 0.80

    # Safe Blender 3.6 EEVEE defaults (avoiding SSR refraction crash on Windows drivers)
    scene.render.engine = 'BLENDER_EEVEE'
    ev = scene.eevee
    if hasattr(ev, 'use_gtao'):
        ev.use_gtao = True
        ev.gtao_distance = 0.8
    if hasattr(ev, 'use_ssr'):
        ev.use_ssr = False
    if hasattr(ev, 'use_bloom'):
        ev.use_bloom = True
        ev.bloom_threshold = 1.6
        ev.bloom_intensity = 0.03
    if hasattr(ev, 'taa_render_samples'):
        ev.taa_render_samples = 16
    if hasattr(ev, 'shadow_cube_size'):
        ev.shadow_cube_size = '1024'
    if hasattr(ev, 'shadow_cascade_size'):
        ev.shadow_cascade_size = '1024'
    try:
        scene.view_settings.view_transform = 'Filmic'
        scene.view_settings.look = 'Medium High Contrast'
        scene.view_settings.exposure = 0.15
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

    add_area("Key_TopLongStrip",  (0.0, -0.1, 4.4), (0.0, 0.0, 0.8), 540, 1.8, 6.2, (1.0, 0.99, 0.97))
    add_area("Key_FrontLeftSoft", (-4.2, -4.6, 2.5), (0.0, -0.5, 0.7), 440, 3.2, 1.8, (0.97, 0.98, 1.0))
    add_area("Fill_FrontRight",   (4.6, -3.6, 2.0), (0.0, -0.6, 0.6), 280, 3.0, 1.5, (1.0, 0.99, 0.97))
    add_area("Rim_RearRight",     (4.2,  4.4, 2.4), (0.0, 0.8, 0.7), 380, 3.2, 1.6, (0.96, 0.98, 1.0))

    cam_d = bpy.data.cameras.new("Camera")
    cam_d.lens = 58
    cam = bpy.data.objects.new("Camera", cam_d)
    col_studio.objects.link(cam)
    scene.camera = cam
    cam_pos = Vector((-4.85, -4.85, 1.38))
    cam_tgt = Vector((0.0, -0.12, 0.68))
    cam.location = cam_pos
    cam.rotation_euler = (cam_tgt - cam_pos).to_track_quat('-Z', 'Y').to_euler()

    if save_path:
        os.makedirs(os.path.dirname(save_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_path)
    print(f"CLE 53 Coupe built! Total objects: {len(bpy.data.objects)}")


if __name__ == "__main__":
    out_blend = r"c:\Users\GABI\Documents\Gta casabo\assets\mercedes_cle53\mercedes_cle53_coupe.blend"
    build_cle53_coupe(out_blend)
