"""
1990s Mercedes-Benz SL R129 Hardtop Coupe (Tuned Pink Aero Edition)
Procedural High-Craft Blender 3.6 Builder — V2 Precision Sculpted Fascia & Proportions
Coordinate convention:
  -Y = Front, +Y = Rear, +X = Right (Passenger), -X = Left (Driver), +Z = Up
Dimensions (lowered stance):
  Length: 4.49 m (Y: -2.245 to +2.245)
  Width:  1.86 m body (2.04 m with mirrors)
  Height: 1.215 m roof peak
  Front axle Y: -1.310 m | Rear axle Y: +1.200 m (Wheelbase: 2.510 m)
  Tire radius: 0.318 m | Rim radius: 0.232 m | Negative camber: -5.0 deg F / -5.8 deg R
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# ──────────────────────────────────────────────────────────────────────────────
# Math / Spline Helpers
# ──────────────────────────────────────────────────────────────────────────────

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
        return 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


# ──────────────────────────────────────────────────────────────────────────────
# Scene / Material / Mesh Helpers
# ──────────────────────────────────────────────────────────────────────────────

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
             specular=0.5, alpha=1.0, emission=None, em_str=0.0, blend='OPAQUE',
             bump_flake=False, ior=1.45):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    set_in(bsdf, 'Base Color', (*color, 1.0))
    set_in(bsdf, 'Metallic', metallic)
    set_in(bsdf, 'Roughness', roughness)
    set_in(bsdf, 'Specular', specular)
    set_in(bsdf, 'IOR', ior)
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
        ns.inputs['Scale'].default_value = 1400.0
        ns.inputs['Detail'].default_value = 2.0
        ns.inputs['Roughness'].default_value = 0.5
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = 0.010
        bp.inputs['Distance'].default_value = 0.0012
        nt.links.new(tc.outputs['Object'], ns.inputs['Vector'])
        nt.links.new(ns.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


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
    if isinstance(mat, (list, tuple)):
        for m in mat:
            ob.data.materials.append(m)
    else:
        ob.data.materials.append(mat)
    if mirror:
        m = ob.modifiers.new("Mirror", 'MIRROR')
        m.use_axis = (True, False, False)
        m.use_clip = True
        m.merge_threshold = 0.0015
    if subsurf > 0:
        s = ob.modifiers.new("Subsurf", 'SUBSURF')
        s.levels = subsurf
        s.render_levels = subsurf
    return ob


def loft_grid(bm, grid, closed_u=False, closed_v=False, mat_idx=0):
    nu = len(grid)
    nv = len(grid[0])
    vgrid = [[bm.verts.new(p) for p in row] for row in grid]
    u_lim = nu if closed_u else nu - 1
    v_lim = nv if closed_v else nv - 1
    for i in range(u_lim):
        ni = (i + 1) % nu
        for j in range(v_lim):
            nj = (j + 1) % nv
            verts = (vgrid[i][j], vgrid[ni][j], vgrid[ni][nj], vgrid[i][nj])
            try:
                f = bm.faces.new(verts)
                f.material_index = mat_idx
            except ValueError:
                pass
    return vgrid


def add_box(bm, center, size, rot_deg=(0.0, 0.0, 0.0), bevel=0.0, bevel_segs=2, mat_idx=0):
    g = bmesh.ops.create_cube(bm, size=1.0)
    verts = g['verts']
    bmesh.ops.scale(bm, vec=size, verts=verts)
    if bevel > 0.0:
        edges = list({e for v in verts for e in v.link_edges})
        res = bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bevel_segs,
                              affect='EDGES', clamp_overlap=True)
        verts = [v for v in (set(verts) | set(res['verts'])) if v.is_valid]
    rot_m = Euler([math.radians(a) for a in rot_deg], 'XYZ').to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rot_m, verts=verts)
    for v in verts:
        for f in v.link_faces:
            f.material_index = mat_idx
    return verts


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


def build_mercedes_star(name_prefix, center_pos, radius, forward_vec, col, ring_mat, disc_mat=None):
    """3D Mercedes-Benz three-pointed star + outer chrome ring."""
    rot_base = Vector((0, 0, 1)).rotation_difference(forward_vec.normalized()).to_matrix().to_4x4()
    mat_t = Matrix.Translation(center_pos) @ rot_base

    if disc_mat is not None:
        bm_d = bmesh.new()
        bmesh.ops.create_cone(bm_d, cap_ends=True, cap_tris=False, segments=36,
                              radius1=radius * 0.94, radius2=radius * 0.94, depth=0.010)
        bmesh.ops.transform(bm_d, matrix=mat_t @ Matrix.Translation((0, 0, -0.005)), verts=bm_d.verts)
        make_obj_bm(f"{name_prefix}_Disc", bm_d, col, disc_mat)

    bm_r = bmesh.new()
    segs, r_segs = 44, 10
    r_maj, r_min = radius * 0.93, radius * 0.092
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        row = []
        for j in range(r_segs):
            b = 2 * math.pi * j / r_segs
            r = r_maj + r_min * math.cos(b)
            z = r_min * math.sin(b) * 0.85 + 0.006
            row.append(bm_r.verts.new(mat_t @ Vector((r * ca, r * sa, z))))
        rvs.append(row)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_r.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    make_obj_bm(f"{name_prefix}_Ring", bm_r, col, ring_mat)

    bm_s = bmesh.new()
    vt = bm_s.verts.new(mat_t @ Vector((0, 0, radius * 0.25)))
    vb = bm_s.verts.new(mat_t @ Vector((0, 0, 0.001)))
    po, pi_ = [], []
    for k in range(3):
        ang = math.radians(90 + k * 120)
        ang_in = ang + math.radians(60)
        po.append(bm_s.verts.new(mat_t @ Vector((radius * 0.89 * math.cos(ang),
                                                 radius * 0.89 * math.sin(ang), 0.006))))
        pi_.append(bm_s.verts.new(mat_t @ Vector((radius * 0.16 * math.cos(ang_in),
                                                  radius * 0.16 * math.sin(ang_in), 0.006))))
    for k in range(3):
        bm_s.faces.new((vt, po[k], pi_[k]))
        bm_s.faces.new((vt, pi_[(k - 1) % 3], po[k]))
        bm_s.faces.new((vb, pi_[k], po[k]))
        bm_s.faces.new((vb, po[k], pi_[(k - 1) % 3]))
    make_obj_bm(f"{name_prefix}_Star", bm_s, col, ring_mat, smooth=False)


# ──────────────────────────────────────────────────────────────────────────────
# Deep-Dish 5-Spoke Split Wheel (OZ Futura / AMG 3-Piece Style)
# ──────────────────────────────────────────────────────────────────────────────

def build_wheel(name, center_x, center_y, z_axle, side_sign, tire_w, r_tire, r_rim,
                camber_deg, col, mats):
    bm_tire = bmesh.new()
    bm_lip = bmesh.new()
    bm_barrel = bmesh.new()
    bm_face = bmesh.new()
    bm_bolts = bmesh.new()
    bm_disc = bmesh.new()
    bm_cal = bmesh.new()

    half_w = tire_w * 0.5
    tire_prof = [
        (-half_w * 0.88, r_rim * 0.98),
        (-half_w * 0.96, r_rim + (r_tire - r_rim) * 0.28),
        (-half_w * 1.02, r_rim + (r_tire - r_rim) * 0.62),
        (-half_w * 0.94, r_tire - 0.010),
        (-half_w * 0.78, r_tire),
        (-half_w * 0.42, r_tire + 0.001),
        (-half_w * 0.36, r_tire - 0.004),
        (-half_w * 0.30, r_tire + 0.001),
        (-half_w * 0.06, r_tire + 0.001),
        (0.0,            r_tire - 0.004),
        (half_w * 0.06,  r_tire + 0.001),
        (half_w * 0.30,  r_tire + 0.001),
        (half_w * 0.36,  r_tire - 0.004),
        (half_w * 0.42,  r_tire + 0.001),
        (half_w * 0.78,  r_tire),
        (half_w * 0.94,  r_tire - 0.010),
        (half_w * 1.02,  r_rim + (r_tire - r_rim) * 0.62),
        (half_w * 0.96,  r_rim + (r_tire - r_rim) * 0.28),
        (half_w * 0.88,  r_rim * 0.98),
    ]
    n_seg = 64
    t_grid = []
    for i in range(n_seg):
        a = 2 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        t_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in tire_prof])
    loft_grid(bm_tire, t_grid, closed_u=True, closed_v=False)

    # Stepped Deep-Dish Polished Outer Lip
    lip_depth = 0.092 if tire_w < 0.268 else 0.112
    face_x = half_w * 0.86 - lip_depth
    lip_prof = [
        (face_x - 0.006, r_rim * 0.855),
        (face_x + 0.014, r_rim * 0.862),
        (face_x + 0.024, r_rim * 0.905),
        (half_w * 0.62,  r_rim * 0.930),
        (half_w * 0.82,  r_rim * 0.972),
        (half_w * 0.91,  r_rim * 1.008),
        (half_w * 0.92,  r_rim * 0.996),
        (half_w * 0.86,  r_rim * 0.970),
    ]
    l_grid = []
    for i in range(n_seg):
        a = 2 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        l_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in lip_prof])
    loft_grid(bm_lip, l_grid, closed_u=True, closed_v=False)

    # Dark Inner Barrel behind spokes (creates crisp visual contrast behind the 5 silver spokes!)
    bar_prof = [
        (-half_w * 0.88, r_rim * 0.98),
        (-half_w * 0.84, r_rim * 0.86),
        (face_x - 0.010, r_rim * 0.855),
        (face_x - 0.012, r_rim * 0.840),
        (-half_w * 0.80, r_rim * 0.840),
    ]
    b_grid = []
    for i in range(48):
        a = 2 * math.pi * i / 48
        ca, sa = math.cos(a), math.sin(a)
        b_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in bar_prof])
    loft_grid(bm_barrel, b_grid, closed_u=True, closed_v=False)

    # 36 Perimeter Split-Rim Assembly Bolts
    r_bolt_ring = r_rim * 0.885
    for i in range(36):
        a = 2 * math.pi * i / 36
        by, bz = r_bolt_ring * math.cos(a), r_bolt_ring * math.sin(a)
        g = bmesh.ops.create_cone(bm_bolts, cap_ends=True, cap_tris=False, segments=6,
                                  radius1=0.0044, radius2=0.0038, depth=0.009)
        bmesh.ops.transform(
            bm_bolts,
            matrix=Matrix.Translation((face_x + 0.016, by, bz)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
            verts=g['verts']
        )

    # Outer ring of center face
    face_outer_r = r_rim * 0.862
    face_inner_r = r_rim * 0.775
    ring_prof = [
        (face_x - 0.014, face_inner_r),
        (face_x + 0.012, face_inner_r),
        (face_x + 0.014, face_outer_r),
        (face_x - 0.014, face_outer_r),
    ]
    r_grid = []
    for i in range(48):
        a = 2 * math.pi * i / 48
        ca, sa = math.cos(a), math.sin(a)
        r_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in ring_prof])
    loft_grid(bm_face, r_grid, closed_u=True, closed_v=True)

    # Sculpted Hub Cap
    hub_r = r_rim * 0.345
    hub_prof = [
        (face_x - 0.016, 0.002),
        (face_x - 0.016, hub_r),
        (face_x + 0.016, hub_r),
        (face_x + 0.023, hub_r * 0.72),
        (face_x + 0.021, hub_r * 0.42),
        (face_x + 0.026, hub_r * 0.36),
        (face_x + 0.026, 0.002),
    ]
    h_grid = []
    for i in range(40):
        a = 2 * math.pi * i / 40
        ca, sa = math.cos(a), math.sin(a)
        h_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in hub_prof])
    loft_grid(bm_face, h_grid, closed_u=True, closed_v=False)

    # 5 Dark Lug Pockets / Bolts
    for k in range(5):
        ang = math.radians(k * 72 + 36)
        ly, lz = hub_r * 0.56 * math.cos(ang), hub_r * 0.56 * math.sin(ang)
        g = bmesh.ops.create_cone(bm_bolts, cap_ends=True, cap_tris=False, segments=6,
                                  radius1=0.0080, radius2=0.0070, depth=0.014)
        bmesh.ops.transform(
            bm_bolts,
            matrix=Matrix.Translation((face_x + 0.018, ly, lz)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
            verts=g['verts']
        )

    # 5 Chunky Flat-Faced OZ/AMG Spokes
    for k in range(5):
        ang = math.radians(k * 72 + 18)
        ca, sa = math.cos(ang), math.sin(ang)
        ty, tz = -sa, ca
        sp_stations = [
            (hub_r * 0.86, 0.037, face_x + 0.016, face_x - 0.014),
            (r_rim * 0.52, 0.034, face_x + 0.016, face_x - 0.013),
            (r_rim * 0.74, 0.030, face_x + 0.014, face_x - 0.012),
            (r_rim * 0.84, 0.033, face_x + 0.011, face_x - 0.012),
        ]
        sp_grid = []
        for rad, hw, xf, xb in sp_stations:
            cy, cz = rad * ca, rad * sa
            be = 0.005
            sp_grid.append([
                Vector((xf,      cy - (hw - be) * ty, cz - (hw - be) * tz)),
                Vector((xf - be, cy - hw * ty,        cz - hw * tz)),
                Vector((xb,      cy - hw * 0.85 * ty, cz - hw * 0.85 * tz)),
                Vector((xb,      cy + hw * 0.85 * ty, cz + hw * 0.85 * tz)),
                Vector((xf - be, cy + hw * ty,        cz + hw * tz)),
                Vector((xf,      cy + (hw - be) * ty, cz + (hw - be) * tz)),
            ])
        loft_grid(bm_face, sp_grid, closed_u=False, closed_v=True)

    # Ventilated Brake Disc
    disc_x = face_x - 0.046
    g = bmesh.ops.create_cone(bm_disc, cap_ends=True, cap_tris=False, segments=40,
                              radius1=r_rim * 0.72, radius2=r_rim * 0.72, depth=0.020)
    bmesh.ops.transform(
        bm_disc,
        matrix=Matrix.Translation((disc_x, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
        verts=g['verts']
    )

    # Brake Caliper
    cal_y = 0.115 if center_y < 0 else -0.115
    add_box(bm_cal, (disc_x + 0.004, cal_y, 0.035), (0.056, 0.068, 0.125),
            rot_deg=(0, 0, 0), bevel=0.008, bevel_segs=2)

    cam_rad = math.radians(abs(camber_deg))
    if side_sign > 0:
        w_rot = Matrix.Rotation(-cam_rad, 4, 'Y')
    else:
        w_rot = Matrix.Rotation(cam_rad, 4, 'Y') @ Matrix.Rotation(math.pi, 4, 'Z')

    z_adj = z_axle - (r_tire * (1.0 - math.cos(cam_rad))) + (half_w * math.sin(cam_rad) * 0.45)
    w_mat = Matrix.Translation((center_x, center_y, z_adj)) @ w_rot

    parts = [
        (f"{name}_Tire",    bm_tire,   mats['tire'],       40),
        (f"{name}_Lip",     bm_lip,    mats['chrome'],     35),
        (f"{name}_Barrel",  bm_barrel, mats['barrel_blk'], 35),
        (f"{name}_Face",    bm_face,   mats['rim_silver'], 35),
        (f"{name}_Bolts",   bm_bolts,  mats['chrome'],     None),
        (f"{name}_Disc",    bm_disc,   mats['brake_disc'], 35),
        (f"{name}_Caliper", bm_cal,    mats['caliper'],    35),
    ]
    objs = []
    for pname, bm, mat, asdeg in parts:
        bmesh.ops.transform(bm, matrix=w_mat, verts=bm.verts)
        objs.append(make_obj_bm(pname, bm, col, mat, mirror=False, subsurf=0, smooth=True, auto_smooth_deg=asdeg))
    return objs


# ──────────────────────────────────────────────────────────────────────────────
# Main R129 SL Hardtop Coupe Builder (V2 — Sculpted 3D Front & Rear Fascias!)
# ──────────────────────────────────────────────────────────────────────────────

def build_sl_r129(save_path=None):
    clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    col_root    = get_col("SL_R129_Pink")
    col_body    = get_col("R129_Body", col_root)
    col_roof    = get_col("R129_Hardtop", col_root)
    col_front   = get_col("R129_Front", col_root)
    col_rear    = get_col("R129_Rear", col_root)
    col_wheels  = get_col("R129_Wheels", col_root)
    col_details = get_col("R129_Details", col_root)
    col_int     = get_col("R129_Interior", col_root)
    col_studio  = get_col("Studio")

    # ── Materials (Rich Glossy Metallic Pearl Pink + Dark Tinted Glass + Crisp Chrome) ──
    mat_pink = make_mat(
        "Mat_PearlPink", (0.76, 0.23, 0.44),
        metallic=0.44, roughness=0.11, clearcoat=1.0, cc_rough=0.02,
        specular=0.72, bump_flake=True
    )
    mat_gloss_blk = make_mat(
        "Mat_GlossBlack", (0.010, 0.011, 0.013),
        metallic=0.15, roughness=0.06, clearcoat=1.0, cc_rough=0.02, specular=0.85
    )
    mat_matte_blk = make_mat(
        "Mat_MatteBlack", (0.014, 0.014, 0.016),
        metallic=0.05, roughness=0.70, specular=0.22
    )
    mat_seam_blk = make_mat(
        "Mat_PanelSeam", (0.010, 0.008, 0.010),
        metallic=0.0, roughness=0.88, specular=0.10
    )
    # Dark smoked coupe glass matching reference turnaround
    mat_glass_tint = make_mat(
        "Mat_GlassTinted", (0.016, 0.019, 0.023),
        metallic=0.15, roughness=0.02, clearcoat=1.0, cc_rough=0.012,
        specular=0.95, alpha=0.80, blend='BLEND'
    )
    mat_glass_clear = make_mat(
        "Mat_HeadlightGlass", (0.88, 0.91, 0.95),
        metallic=0.05, roughness=0.03, clearcoat=1.0, cc_rough=0.015,
        specular=0.98, alpha=0.28, blend='BLEND'
    )
    mat_corner_lens = make_mat(
        "Mat_CornerTurnLens", (0.76, 0.74, 0.72),
        metallic=0.10, roughness=0.07, clearcoat=1.0, cc_rough=0.02,
        specular=0.92, alpha=0.42, blend='BLEND'
    )
    mat_chrome = make_mat(
        "Mat_Chrome", (0.92, 0.93, 0.96),
        metallic=1.0, roughness=0.05, specular=0.95
    )
    mat_reflector = make_mat(
        "Mat_Reflector", (0.85, 0.87, 0.90),
        metallic=0.98, roughness=0.12, specular=0.90
    )
    mat_rim_silver = make_mat(
        "Mat_RimSilver", (0.58, 0.60, 0.63),
        metallic=0.92, roughness=0.18, clearcoat=0.6, cc_rough=0.08
    )
    mat_barrel_blk = make_mat(
        "Mat_BarrelBlack", (0.022, 0.022, 0.026),
        metallic=0.35, roughness=0.45
    )
    mat_tire = make_mat(
        "Mat_TireRubber", (0.020, 0.020, 0.023),
        metallic=0.0, roughness=0.76, specular=0.20
    )
    mat_brake_disc = make_mat(
        "Mat_BrakeDisc", (0.44, 0.46, 0.49),
        metallic=0.92, roughness=0.26
    )
    mat_caliper = make_mat(
        "Mat_BrakeCaliper", (0.16, 0.17, 0.19),
        metallic=0.72, roughness=0.30
    )
    # Smoked lavender-purple ridged taillights matching Rear View!
    mat_tail_purple = make_mat(
        "Mat_TailSmokedPurple", (0.28, 0.13, 0.34),
        metallic=0.22, roughness=0.06, clearcoat=1.0, cc_rough=0.015,
        specular=0.92, alpha=0.74, blend='BLEND'
    )
    mat_tail_backing = make_mat(
        "Mat_TailBacking", (0.14, 0.05, 0.18),
        metallic=0.65, roughness=0.20, specular=0.80
    )
    mat_tail_red_cell = make_mat(
        "Mat_TailRedCell", (0.38, 0.05, 0.16),
        metallic=0.50, roughness=0.16, emission=(0.40, 0.04, 0.12), em_str=0.20
    )
    mat_tail_clear_cell = make_mat(
        "Mat_TailClearCell", (0.56, 0.50, 0.64),
        metallic=0.68, roughness=0.16
    )
    mat_interior = make_mat(
        "Mat_InteriorDark", (0.026, 0.028, 0.032),
        metallic=0.0, roughness=0.68, specular=0.20
    )
    mat_interior_mid = make_mat(
        "Mat_InteriorLeather", (0.050, 0.052, 0.058),
        metallic=0.0, roughness=0.50, specular=0.28
    )
    mat_floor = make_mat(
        "Mat_StudioFloor", (0.96, 0.96, 0.97),
        metallic=0.0, roughness=0.52, specular=0.22
    )

    wheel_mats = {
        'tire': mat_tire,
        'chrome': mat_chrome,
        'barrel_blk': mat_barrel_blk,
        'rim_silver': mat_rim_silver,
        'brake_disc': mat_brake_disc,
        'caliper': mat_caliper,
    }

    # ── Parametric Reference Curves (Calibrated Directly Against Side/Front/Rear Views) ──
    Y_FRONT  = -2.245
    Y_REAR   =  2.245
    Y_F_AXLE = -1.310
    Y_R_AXLE =  1.200
    Z_AXLE   =  0.318
    R_TIRE   =  0.318
    R_RIM    =  0.232
    R_ARCH_F =  0.340
    R_ARCH_R =  0.344

    # Sleeker, lower R129 wedge hood & flat classic rear deck!
    PTS_Z_DECK_CENTER = [
        (-2.145, 0.595), (-2.04, 0.640), (-1.85, 0.695), (-1.58, 0.745),
        (-1.31,  0.785), (-0.92, 0.818), (-0.54, 0.838), (-0.15, 0.838),
        ( 0.80,  0.838), ( 1.44, 0.832), ( 1.75, 0.822), ( 2.02, 0.804),
        ( 2.135, 0.780),
    ]

    # Beltline shoulder height (side top edge of fender/door/quarter)
    PTS_Z_BELT = [
        (-2.145, 0.578), (-2.04, 0.618), (-1.82, 0.668), (-1.55, 0.715),
        (-1.31,  0.752), (-0.92, 0.786), (-0.52, 0.806), ( 0.00, 0.812),
        ( 0.60,  0.820), ( 1.20, 0.824), ( 1.66, 0.814), ( 2.00, 0.794),
        ( 2.135, 0.768),
    ]

    # Beltline shoulder half-width (sleek boxy 90s R129 planform, ends cleanly at nose/tail edges)
    PTS_X_BELT = [
        (-2.145, 0.735), (-2.060, 0.795), (-1.920, 0.840), (-1.640, 0.862),
        (-1.310, 0.870), (-0.920, 0.858), (-0.500, 0.848), ( 0.000, 0.846),
        ( 0.550, 0.852), ( 0.920, 0.866), ( 1.200, 0.876), ( 1.620, 0.864),
        ( 1.940, 0.838), ( 2.075, 0.796), ( 2.135, 0.745),
    ]

    # Maximum body flank half-width
    PTS_HW_MAX = [
        (-2.145, 0.825), (-2.060, 0.872), (-1.920, 0.908), (-1.640, 0.924),
        (-1.310, 0.936), (-0.940, 0.916), (-0.500, 0.905), ( 0.000, 0.904),
        ( 0.550, 0.912), ( 0.900, 0.930), ( 1.200, 0.948), ( 1.620, 0.926),
        ( 1.940, 0.896), ( 2.080, 0.855), ( 2.135, 0.812),
    ]

    # Lower aero body bottom Z
    PTS_Z_BOT = [
        (-2.145, 0.088), (-1.92, 0.085), (-1.64, 0.095), (-1.31, 0.092),
        (-0.96,  0.086), (-0.45, 0.084), ( 0.25, 0.086), ( 0.84, 0.090),
        ( 1.20,  0.104), ( 1.56, 0.112), ( 1.92, 0.122), ( 2.135, 0.138),
    ]

    def arch_cutout(y):
        for ya, ra in ((Y_F_AXLE, R_ARCH_F), (Y_R_AXLE, R_ARCH_R)):
            dy = y - ya
            if abs(dy) < ra:
                return True, Z_AXLE + math.sqrt(max(0.0, ra * ra - dy * dy))
        return False, 0.0

    def arch_brow_flare(y, z):
        fl = 0.0
        for ya, ra in ((Y_F_AXLE, R_ARCH_F), (Y_R_AXLE, R_ARCH_R)):
            d = math.hypot(y - ya, z - Z_AXLE)
            if ra - 0.01 <= d <= ra + 0.082:
                t = 1.0 - abs(d - (ra + 0.024)) / 0.058
                if t > 0:
                    fl = max(fl, 0.026 * (t * t * (3 - 2 * t)))
        return fl

    # ── 1. Main Body Shell (From Front Headlight/Grille Plane -2.145 to Rear Taillight Plane +2.135) ──
    # By stopping the main body loft cleanly at -2.145 and +2.135, we build dedicated sculpted
    # protruding Front & Rear Aero Bumpers + open, crisp Grille/Headlight/Taillight/Plate fascias!
    y_vals = sorted(set(
        [-2.145, -2.115, -2.070, -2.010, -1.920, -1.800, -1.680]
        + [Y_F_AXLE + R_ARCH_F * math.cos(math.radians(a)) for a in range(180, -1, -10)]
        + [-0.94, -0.82, -0.68, -0.54, -0.35, -0.10, 0.15, 0.42, 0.68, 0.82]
        + [Y_R_AXLE + R_ARCH_R * math.cos(math.radians(a)) for a in range(180, -1, -10)]
        + [1.58, 1.72, 1.88, 2.00, 2.075, 2.135]
    ))

    body_grid = []
    for y in y_vals:
        hw = pchip(PTS_HW_MAX, y)
        xb = pchip(PTS_X_BELT, y)
        zb = pchip(PTS_Z_BELT, y)
        zc = pchip(PTS_Z_DECK_CENTER, y)
        z0 = pchip(PTS_Z_BOT, y)

        in_arch, z_arch = arch_cutout(y)

        if in_arch:
            span = max(0.06, zb - z_arch)
            sec_side = [
                (hw * 0.945,         z_arch),
                (hw * 0.988,         z_arch + span * 0.04),
                (hw * 1.008,         z_arch + span * 0.14),
                (hw * 1.004,         z_arch + span * 0.30),
                (hw * 0.996,         z_arch + span * 0.46),
                (lerp(hw, xb, 0.25), z_arch + span * 0.66),
                (lerp(hw, xb, 0.62), z_arch + span * 0.88),
                (xb,                 zb),
            ]
        else:
            skirt_f = 1.015 if (-0.95 <= y <= 0.85) else 1.002
            z_cl = 0.415 if abs(y) > 1.72 else 0.355
            sacco_in = 0.988
            sec_side = [
                (hw * 0.935,             z0),
                (hw * skirt_f,           z0 + 0.024),
                (hw * (skirt_f - 0.008), z0 + 0.086),
                (hw * 0.996,             z_cl - 0.016),
                (hw * sacco_in,          z_cl),
                (hw * 1.000,             lerp(z_cl, zb, 0.44)),
                (lerp(hw, xb, 0.45),     zb - 0.030),
                (xb,                     zb),
            ]

        sec_side_flared = [(sx + arch_brow_flare(y, sz), sz) for (sx, sz) in sec_side]

        in_cabin = smoothstep(-0.56, -0.44, y) * (1.0 - smoothstep(1.38, 1.50, y))
        z_deck_mid = lerp(zc, zb - 0.015, in_cabin * 0.65)
        sec_top = [
            (xb * 0.78, lerp(zb, z_deck_mid, 0.42) + 0.005 * (1.0 - in_cabin)),
            (xb * 0.50, lerp(zb, z_deck_mid, 0.78) + 0.008 * (1.0 - in_cabin)),
            (xb * 0.22, lerp(zb, z_deck_mid, 0.95) + 0.005 * (1.0 - in_cabin)),
            (0.0,       z_deck_mid),
        ]

        # Subtle R129 hood sculpting
        hood_env = smoothstep(-2.08, -1.85, y) * (1.0 - smoothstep(-0.68, -0.52, y))
        if hood_env > 0:
            sec_top[1] = (sec_top[1][0], sec_top[1][1] + 0.005 * hood_env)
            sec_top[2] = (sec_top[2][0], sec_top[2][1] + 0.009 * hood_env)
            sec_top[3] = (sec_top[3][0], sec_top[3][1] + 0.010 * hood_env)

        row = [Vector((sx, y, sz)) for (sx, sz) in (sec_side_flared + sec_top)]
        body_grid.append(row)

    bm_body = bmesh.new()
    loft_grid(bm_body, body_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_BodyShell", bm_body, col_body, mat_pink, mirror=True, subsurf=1, auto_smooth_deg=42)

    # ── 1b. Sculpted Protruding Front Aero Bumper + Chin Lip + Hood Nose Header ──
    # Look at Front & Side views:
    #   - Hood leading edge curves smoothly down at Y = -2.145..-2.175, Z = 0.585..0.605 (above grille/headlights)
    #   - Upper fascia (Z = 0.425..0.595) is recessed at Y ~ -2.135 so Grille & Headlights sit cleanly in it!
    #   - Main front bumper steps FORWARD at Z = 0.425 out to Y = -2.238 (nose peak at Z = 0.34),
    #     wraps cleanly around the corners into the front fenders (Y = -1.68),
    #     has a recessed lower intake cavity (Z = 0.145..0.245), and steps out at bottom into the chin lip (Z = 0.075..0.145)!
    bm_fb = bmesh.new()
    # Build curved front bumper by sweeping X from 0 (center) around the corner to the front wheel arch!
    # Parametric arc stations: (x, y_bump_peak, angle_rad)
    fb_arc = [
        (0.000, -2.240),
        (0.180, -2.238),
        (0.360, -2.230),
        (0.520, -2.216),
        (0.660, -2.192),
        (0.775, -2.152),
        (0.855, -2.085),
        (0.898, -1.985),
        (0.918, -1.840),
        (0.928, -1.665),
    ]
    # Cross-section of the protruding front bumper from top ledge (under headlights) down to chin lip bottom!
    fb_grid = []
    for idx, (ax, ay) in enumerate(fb_arc):
        # Compute outward normal in XY plane for uniform step-back / chin-lip sculpting
        if idx == 0:
            nx, ny = 0.0, -1.0
        elif idx >= len(fb_arc) - 2:
            nx, ny = 1.0, 0.0
        else:
            dx = fb_arc[idx + 1][0] - fb_arc[idx - 1][0]
            dy = fb_arc[idx + 1][1] - fb_arc[idx - 1][1]
            L = math.hypot(dx, dy) + 1e-9
            nx, ny = -dy / L, dx / L  # outward normal (for +X side going back in +Y: dx>0, dy>0 -> -dy<0? Wait check!)
            # Check: dx > 0, dy > 0 -> tangent is (+, +). Outward toward +X, -Y is (+dy, -dx)!
            nx, ny = dy / L, -dx / L

        # Recess depth inside the lower intake/fog zone (X < 0.74)
        in_intake = 1.0 - smoothstep(0.68, 0.80, ax)
        rec_mid = -0.045 * in_intake
        # Slight center chin recess channel in the front lip (matching Front View!)
        chin_dip = 0.015 * (1.0 - smoothstep(0.34, 0.48, ax))
        # Fade bumper thickness smoothly at wheel arch edge
        arch_fade = smoothstep(0.88, 0.925, ax)

        # Bumper vertical profile: (offset_along_normal, z)
        prof = [
            (-0.075, 0.435),                              # tucked under headlights/grille
            (-0.012, 0.428),                              # upper bumper shelf front edge
            ( 0.005, 0.402),                              # top bumper roll
            ( 0.008, 0.345),                              # main bumper nose crest
            (-0.004, 0.285),                              # lower bumper brow above intake
            ( rec_mid - 0.006, 0.262),                    # top of lower intake pocket
            ( rec_mid - 0.010, 0.165),                    # bottom of lower intake pocket
            ( 0.004, 0.148),                              # chin spoiler upper step
            ( 0.016 * (1.0 - arch_fade), 0.112),          # chin lip sharp nose
            ( 0.010 * (1.0 - arch_fade), 0.078 + chin_dip),  # chin lip bottom edge
            (-0.055, 0.082 + chin_dip),                   # under-chin return
        ]
        fb_grid.append([Vector((ax + off * nx, ay + off * ny, pz)) for (off, pz) in prof])

    loft_grid(bm_fb, fb_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_FrontAeroBumper", bm_fb, col_body, mat_pink, mirror=True, subsurf=1, auto_smooth_deg=45)

    # Hood leading-edge nose cap curving neatly over the top of grille & headlights
    bm_hn = bmesh.new()
    hn_arc = [
        (0.000, -2.145, 0.596, -2.178, 0.588),
        (0.220, -2.142, 0.595, -2.174, 0.587),
        (0.420, -2.134, 0.592, -2.164, 0.584),
        (0.580, -2.118, 0.588, -2.142, 0.580),
        (0.715, -2.090, 0.582, -2.112, 0.576),
        (0.785, -2.055, 0.580, -2.075, 0.574),
    ]
    hn_grid = []
    for hx, hy0, hz0, hy1, hz1 in hn_arc:
        hn_grid.append([
            Vector((hx, hy0 + 0.06, hz0 + 0.014)),
            Vector((hx, hy0,        hz0)),
            Vector((hx, hy1,        hz1)),
            Vector((hx, hy1 + 0.015, hz1 - 0.018)),
        ])
    loft_grid(bm_hn, hn_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HoodNoseCap", bm_hn, col_body, mat_pink, mirror=True, subsurf=1)

    # Recessed front radiator/fascia backing wall (matte black behind grille & headlights)
    bm_fbk = bmesh.new()
    add_box(bm_fbk, (0.0, -2.095, 0.505), (1.52, 0.06, 0.24))
    make_obj_bm("R129_FrontFasciaBacking", bm_fbk, col_body, mat_matte_blk)

    # ── 1c. Sculpted Protruding Rear Aero Bumper + Trunk Back Panel (with Plate Recess!) ──
    bm_rb = bmesh.new()
    rb_arc = [
        (0.000, 2.244),
        (0.200, 2.241),
        (0.400, 2.232),
        (0.580, 2.214),
        (0.720, 2.186),
        (0.818, 2.136),
        (0.876, 2.058),
        (0.908, 1.945),
        (0.926, 1.790),
        (0.936, 1.565),
    ]
    rb_grid = []
    for idx, (ax, ay) in enumerate(rb_arc):
        if idx == 0:
            nx, ny = 0.0, 1.0
        elif idx >= len(rb_arc) - 2:
            nx, ny = 1.0, 0.0
        else:
            dx = rb_arc[idx + 1][0] - rb_arc[idx - 1][0]
            dy = rb_arc[idx + 1][1] - rb_arc[idx - 1][1]
            L = math.hypot(dx, dy) + 1e-9
            # Tangent goes (+dx, -dy) since ay decreases as ax increases -> outward (+X, +Y) is (-dy, dx)
            nx, ny = -dy / L, dx / L

        # Exhaust cutout arch at X ~ 0.53
        ex_cut = math.exp(-((ax - 0.53) / 0.095) ** 2) * 0.055
        prof = [
            (-0.088, 0.488),             # tucked neatly beneath taillights & trunk lip
            (-0.010, 0.482),             # classic R129 upper rear bumper shelf!
            ( 0.006, 0.452),             # bumper top radius
            ( 0.008, 0.375),             # main rear bumper fullness
            (-0.006, 0.280),             # lower rear bumper gentle tuck
            (-0.018, 0.205),             # rear aero skirt crease
            (-0.030, 0.135 + ex_cut),    # bottom valance edge (raises cleanly over oval exhaust!)
            (-0.085, 0.138 + ex_cut),    # under-bumper return
        ]
        rb_grid.append([Vector((ax + off * nx, ay + off * ny, pz)) for (off, pz) in prof])

    loft_grid(bm_rb, rb_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_RearAeroBumper", bm_rb, col_body, mat_pink, mirror=True, subsurf=1, auto_smooth_deg=45)

    # Rear Trunk Vertical Tail Panel (sits at Y = 2.145..2.165 between the taillights, with molded plate pocket!)
    bm_tp = bmesh.new()
    tp_xs = [0.00, 0.16, 0.205, 0.225, 0.385, 0.40]
    tp_zs = [0.478, 0.505, 0.525, 0.655, 0.680, 0.745, 0.784]
    tp_grid = []
    for tx in tp_xs:
        row = []
        for tz in tp_zs:
            # Base gentle rear curve
            ty = 2.162 - (tx * tx) * 0.10 - (tz - 0.50) * 0.08
            # Trapezoidal license plate pocket recess: X < 0.21, Z in [0.515, 0.665]
            in_px = 1.0 - smoothstep(0.195, 0.222, tx)
            in_pz = smoothstep(0.500, 0.522, tz) * (1.0 - smoothstep(0.652, 0.676, tz))
            ty -= 0.036 * in_px * in_pz
            row.append(Vector((tx, ty, tz)))
        tp_grid.append(row)
    loft_grid(bm_tp, tp_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TrunkRearPanel", bm_tp, col_body, mat_pink, mirror=True, subsurf=1, auto_smooth_deg=42)

    # Trunk Deck Rear Lip Bridge (closes gap smoothly between body shell Y=2.135 and tail panel)
    bm_tb = bmesh.new()
    tb_xs = [0.0, 0.22, 0.42, 0.62, 0.745]
    tb_grid = []
    for tx in tb_xs:
        zc_t = lerp(0.782, 0.768, (tx / 0.745) ** 2)
        ty_e = 2.140 - (tx * tx) * 0.12
        tb_grid.append([
            Vector((tx, 2.09, zc_t + 0.014)),
            Vector((tx, ty_e, zc_t)),
            Vector((tx, ty_e + 0.012, zc_t - 0.024)),
        ])
    loft_grid(bm_tb, tb_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TrunkRearEdge", bm_tb, col_body, mat_pink, mirror=True, subsurf=1)

    # Recessed Rear Taillight Backing Cavity (matte black behind taillights so corners are sealed)
    bm_rbk = bmesh.new()
    add_box(bm_rbk, (0.0, 2.095, 0.615), (1.58, 0.08, 0.24))
    make_obj_bm("R129_RearFasciaBacking", bm_rbk, col_body, mat_matte_blk)

    # Underbody Floor Pan & Deep Matte-Black Wheelhouse Tubs
    bm_floor = bmesh.new()
    floor_grid = []
    for y_f, x_f, z_f in [
        (-2.14, 0.65, 0.105), (-1.92, 0.80, 0.105), (-1.68, 0.84, 0.105),
        (-1.31, 0.56, 0.140), (-0.94, 0.84, 0.105), ( 0.00, 0.84, 0.105),
        ( 0.84, 0.84, 0.105), ( 1.20, 0.54, 0.140), ( 1.56, 0.84, 0.120),
        ( 1.95, 0.78, 0.130), ( 2.14, 0.62, 0.145),
    ]:
        floor_grid.append([Vector((0.0, y_f, z_f)), Vector((x_f, y_f, z_f))])
    loft_grid(bm_floor, floor_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_Underbody", bm_floor, col_body, mat_matte_blk, mirror=True)

    bm_tubs = bmesh.new()
    for ya, ra, tx_in, tx_out in ((Y_F_AXLE, R_ARCH_F, 0.48, 0.92), (Y_R_AXLE, R_ARCH_R, 0.46, 0.94)):
        t_grid = []
        for i in range(25):
            a = math.radians(190 - i * 8.333)
            py = ya + (ra + 0.016) * math.cos(a)
            pz = max(0.08, Z_AXLE + (ra + 0.016) * math.sin(a))
            t_grid.append([Vector((tx_in, py, pz)), Vector((tx_out, py, pz))])
        loft_grid(bm_tubs, t_grid, closed_u=False, closed_v=False)
        center_v = bm_tubs.verts.new(Vector((tx_in, ya, Z_AXLE)))
        rim_vs = [bm_tubs.verts.new(Vector((tx_in, ya + (ra + 0.016) * math.cos(math.radians(190 - i * 8.333)),
                                            max(0.08, Z_AXLE + (ra + 0.016) * math.sin(math.radians(190 - i * 8.333))))))
                  for i in range(25)]
        for i in range(24):
            try:
                bm_tubs.faces.new((center_v, rim_vs[i], rim_vs[i + 1]))
            except ValueError:
                pass
    make_obj_bm("R129_Wheelhouses", bm_tubs, col_body, mat_matte_blk, mirror=True)

    # Sculpted Side Skirt Blades (clean low rocker extension between arches)
    bm_sk = bmesh.new()
    sk_ys = [-0.955, -0.88, -0.50, 0.00, 0.50, 0.78, 0.845]
    sk_grid = []
    for y in sk_ys:
        hw = pchip(PTS_HW_MAX, y)
        z0 = pchip(PTS_Z_BOT, y)
        sk_grid.append([
            Vector((hw * 0.92,  y, z0 + 0.110)),
            Vector((hw * 1.016, y, z0 + 0.104)),
            Vector((hw * 1.028, y, z0 + 0.032)),
            Vector((hw * 1.022, y, z0 + 0.004)),
            Vector((hw * 0.91,  y, z0)),
        ])
    loft_grid(bm_sk, sk_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_SideSkirts", bm_sk, col_body, mat_pink, mirror=True, subsurf=1)

    # ── 2. Iconic R129 Hardtop Greenhouse (Sleek Lower Roof, A-Pillars, Wide C-Pillars, Dark Glass) ──
    # Peak height calibrated to 1.215 m matching the low coupe profile in Side View!
    bm_roof = bmesh.new()
    roof_stations = [
        (0.02, 0.580, 1.186, 1.202),
        (0.16, 0.582, 1.198, 1.213),
        (0.36, 0.580, 1.202, 1.216),
        (0.56, 0.576, 1.198, 1.212),
        (0.74, 0.570, 1.186, 1.200),
        (0.88, 0.562, 1.168, 1.182),
        (0.95, 0.556, 1.148, 1.162),
    ]
    r_grid = []
    for yr, xr, ze, zc in roof_stations:
        r_grid.append([
            Vector((xr - 0.008, yr, ze - 0.024)),
            Vector((xr + 0.012, yr, ze - 0.004)),
            Vector((xr * 0.94,  yr, ze + 0.006)),
            Vector((xr * 0.65,  yr, lerp(ze, zc, 0.62))),
            Vector((xr * 0.32,  yr, lerp(ze, zc, 0.92))),
            Vector((0.0,        yr, zc)),
        ])
    loft_grid(bm_roof, r_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HardtopRoof", bm_roof, col_roof, mat_pink, mirror=True, subsurf=1)

    # A-Pillars (sleek body-colored pillars overlapping cleanly with roof & windshield)
    bm_ap = bmesh.new()
    ap_stations = [
        (-0.56, 0.778, 0.805, 0.044, 0.056),
        (-0.38, 0.728, 0.922, 0.042, 0.052),
        (-0.20, 0.668, 1.042, 0.040, 0.048),
        (-0.04, 0.610, 1.144, 0.038, 0.046),
        ( 0.06, 0.578, 1.194, 0.040, 0.048),
    ]
    ap_grid = []
    for yp, xp, zp, wx, wy in ap_stations:
        ap_grid.append([
            Vector((xp - wx,       yp - wy * 0.4, zp + 0.006)),
            Vector((xp,            yp - wy * 0.6, zp + 0.008)),
            Vector((xp + 0.016,    yp + wy * 0.2, zp - 0.006)),
            Vector((xp - wx * 0.6, yp + wy * 0.5, zp - 0.018)),
        ])
    loft_grid(bm_ap, ap_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_APillars", bm_ap, col_roof, mat_pink, mirror=True, subsurf=1)

    # Wide Sweeping R129 Hardtop C-Pillars
    bm_cp = bmesh.new()
    cp_stations = [
        (0.00, 0.576, 0.78, 0.560, 0.95, 0.500, 1.178),
        (0.25, 0.624, 0.90, 0.608, 1.10, 0.542, 1.096),
        (0.50, 0.674, 1.02, 0.658, 1.24, 0.588, 1.010),
        (0.75, 0.726, 1.14, 0.712, 1.38, 0.635, 0.922),
        (1.00, 0.778, 1.26, 0.768, 1.52, 0.684, 0.822),
    ]
    cp_grid = []
    for _, xof, yf, xor_, yr, xir, z in cp_stations:
        cp_grid.append([
            Vector((xof - 0.032, yf,        z - 0.012)),
            Vector((xof,         yf,        z)),
            Vector((lerp(xof, xor_, 0.5) + 0.012, lerp(yf, yr, 0.5), z + 0.004)),
            Vector((xor_,        yr,        z)),
            Vector((xir,         yr - 0.03, z - 0.006)),
            Vector((xir - 0.025, yf + 0.04, z - 0.026)),
        ])
    loft_grid(bm_cp, cp_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_CPillars", bm_cp, col_roof, mat_pink, mirror=True, subsurf=1)

    # Hardtop Rear Base Collar beneath rear glass
    bm_hb = bmesh.new()
    hb_grid = []
    for x_t in (0.0, 0.24, 0.48, 0.68, 0.768):
        drop = (x_t / 0.768) ** 2 * 0.016
        hb_grid.append([
            Vector((x_t, 1.38, 0.854 - drop)),
            Vector((x_t, 1.49, 0.850 - drop)),
            Vector((x_t, 1.53, 0.832 - drop)),
            Vector((x_t, 1.53, 0.810 - drop)),
        ])
    loft_grid(bm_hb, hb_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HardtopRearCollar", bm_hb, col_roof, mat_pink, mirror=True, subsurf=1)

    # Windshield Glass (tucked snugly inside A-pillars & roof header — ZERO gaps!)
    bm_ws = bmesh.new()
    ws_rows = [
        (-0.56, 0.768, 0.802, 0.830),
        (-0.36, 0.712, 0.935, 0.960),
        (-0.16, 0.648, 1.066, 1.088),
        ( 0.05, 0.576, 1.182, 1.200),
    ]
    ws_grid = []
    for yw, xw, ze, zc in ws_rows:
        ws_grid.append([
            Vector((0.0,       yw - 0.044, zc)),
            Vector((xw * 0.35, yw - 0.036, lerp(zc, ze, 0.14))),
            Vector((xw * 0.70, yw - 0.016, lerp(zc, ze, 0.50))),
            Vector((xw,        yw + 0.014, ze)),
        ])
    loft_grid(bm_ws, ws_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_Windshield", bm_ws, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Rear Window Glass (dark tinted, wide, tucked inside C-pillars)
    bm_rw = bmesh.new()
    rw_rows = [
        (0.92, 0.530, 1.160, 1.174),
        (1.08, 0.575, 1.066, 1.078),
        (1.25, 0.624, 0.964, 0.976),
        (1.42, 0.674, 0.854, 0.866),
    ]
    rw_grid = []
    for yr, xr, ze, zc in rw_rows:
        rw_grid.append([
            Vector((0.0,       yr + 0.022, zc)),
            Vector((xr * 0.40, yr + 0.016, lerp(zc, ze, 0.18))),
            Vector((xr * 0.75, yr + 0.005, lerp(zc, ze, 0.55))),
            Vector((xr,        yr - 0.012, ze)),
        ])
    loft_grid(bm_rw, rw_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_RearWindow", bm_rw, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Side Window Glass (Door Glass + Rear Quarter Glass)
    bm_sw = bmesh.new()
    sw_cols = [
        (-0.46, 0.790, 0.806, 0.750, 0.882),
        (-0.24, 0.792, 0.810, 0.678, 1.032),
        (-0.02, 0.794, 0.814, 0.606, 1.158),
        ( 0.22, 0.794, 0.818, 0.586, 1.186),
        ( 0.48, 0.796, 0.820, 0.582, 1.184),
        ( 0.74, 0.796, 0.822, 0.588, 1.164),
        ( 0.98, 0.794, 0.824, 0.648, 1.048),
        ( 1.22, 0.788, 0.824, 0.742, 0.888),
    ]
    sw_grid = []
    for ys, xb_, zb_, xt_, zt_ in sw_cols:
        sw_grid.append([
            Vector((xb_,                          ys, zb_)),
            Vector((lerp(xb_, xt_, 0.36) + 0.012, ys, lerp(zb_, zt_, 0.36))),
            Vector((lerp(xb_, xt_, 0.70) + 0.010, ys, lerp(zb_, zt_, 0.70))),
            Vector((xt_,                          ys, zt_)),
        ])
    loft_grid(bm_sw, sw_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_SideWindows", bm_sw, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Crisp Gloss-Black Window Perimeter Trim, Beltline Weatherstrip, and B-Pillar Divider
    trim_pts = [
        (0.796, -0.48, 0.808),
        (0.800,  0.10, 0.816),
        (0.802,  0.70, 0.822),
        (0.796,  1.24, 0.826),
        (0.684,  0.99, 1.032),
        (0.586,  0.76, 1.170),
        (0.582,  0.38, 1.192),
        (0.586,  0.04, 1.184),
        (0.676, -0.22, 1.038),
        (0.772, -0.48, 0.830),
    ]
    build_tube("R129_SideWindowTrim", trim_pts, 0.011, col_roof, mat_gloss_blk, closed=True, mirror=True)

    b_div_pts = [
        (0.798, 0.66, 0.822),
        (0.734, 0.65, 0.952),
        (0.656, 0.64, 1.084),
        (0.586, 0.63, 1.182),
    ]
    build_tube("R129_BPillarDivider", b_div_pts, 0.013, col_roof, mat_gloss_blk, closed=False, mirror=True)

    ws_seal = [
        (0.0, -0.60, 0.832), (0.38, -0.59, 0.824), (0.76, -0.55, 0.806),
        (0.58, 0.05, 1.186), (0.0, 0.01, 1.202),
    ]
    build_tube("R129_WindshieldSeal", ws_seal, 0.010, col_roof, mat_gloss_blk, closed=False, mirror=True)

    rw_seal = [
        (0.0, 0.94, 1.174), (0.53, 0.92, 1.160), (0.68, 1.42, 0.854), (0.0, 1.44, 0.866),
    ]
    build_tube("R129_RearWindowSeal", rw_seal, 0.010, col_roof, mat_gloss_blk, closed=False, mirror=True)

    # ── 3. Front Fascia (100% Unobstructed Classic R129 Grille, Star, Headlights, Fog Lights!) ──
    # 3a. Grille Dark Matte Backing Box (sits at Y = -2.145..-2.170, completely clear of body shell!)
    bm_gr_bg = bmesh.new()
    add_box(bm_gr_bg, (0.0, -2.155, 0.506), (0.77, 0.045, 0.162), rot_deg=(-8, 0, 0), bevel=0.008)
    make_obj_bm("R129_GrilleBacking", bm_gr_bg, col_front, mat_matte_blk)

    # 3b. Bright Chrome Outer Grille Frame
    gr_frame_pts = [
        (0.0,   -2.182, 0.586),
        (0.382, -2.168, 0.584),
        (0.398, -2.176, 0.506),
        (0.380, -2.188, 0.432),
        (0.0,   -2.200, 0.430),
    ]
    build_tube("R129_GrilleFrame", gr_frame_pts, 0.010, col_front, mat_chrome, closed=False, mirror=True)

    # 3c. 5 Horizontal Chrome Grille Slats
    bm_slats = bmesh.new()
    for k in range(5):
        zs = lerp(0.448, 0.568, k / 4.0)
        ys = lerp(-2.192, -2.176, k / 4.0)
        s_grid = []
        for xs in (-0.380, -0.20, 0.0, 0.20, 0.380):
            yc = ys + (xs * xs) * 0.095
            s_grid.append([
                Vector((xs, yc - 0.010, zs + 0.0042)),
                Vector((xs, yc + 0.014, zs + 0.0042)),
                Vector((xs, yc + 0.014, zs - 0.0042)),
                Vector((xs, yc - 0.010, zs - 0.0042)),
            ])
        loft_grid(bm_slats, s_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_GrilleSlats", bm_slats, col_front, mat_chrome)

    # 3d. Iconic Large Front Grille Mercedes-Benz Star
    build_mercedes_star(
        "R129_FrontStar",
        center_pos=Vector((0.0, -2.198, 0.506)),
        radius=0.078,
        forward_vec=Vector((0.0, -1.0, 0.14)),
        col=col_front,
        ring_mat=mat_chrome,
        disc_mat=mat_gloss_blk,
    )

    # 3e. Small Round Hood Emblem just above grille
    bm_hb_em = bmesh.new()
    g = bmesh.ops.create_cone(bm_hb_em, cap_ends=True, cap_tris=False, segments=24,
                              radius1=0.020, radius2=0.019, depth=0.005)
    bmesh.ops.transform(
        bm_hb_em,
        matrix=Matrix.Translation((0.0, -2.110, 0.614)) @ Matrix.Rotation(math.radians(-16), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_HoodEmblem", bm_hb_em, col_front, mat_chrome)

    # 3f. 1990s Rectangular Wrap-Around Headlights + Clear-Smoked Corner Indicators
    # Internal dark housing box
    bm_hl_bg = bmesh.new()
    add_box(bm_hl_bg, (0.565, -2.125, 0.506), (0.315, 0.075, 0.156), rot_deg=(-8, 0, -11), bevel=0.010)
    make_obj_bm("R129_HeadlightHousing", bm_hl_bg, col_front, mat_matte_blk, mirror=True)

    # Chrome internal dual reflector buckets + chrome surround tray
    bm_hl_ref = bmesh.new()
    add_box(bm_hl_ref, (0.562, -2.142, 0.506), (0.285, 0.016, 0.136), rot_deg=(-8, 0, -11), bevel=0.006)
    for rx, ry, rz, rad_w, rad_h in (
        (0.478, -2.154, 0.506, 0.052, 0.052),
        (0.618, -2.128, 0.506, 0.062, 0.058),
    ):
        g = bmesh.ops.create_cone(bm_hl_ref, cap_ends=True, cap_tris=False, segments=28,
                                  radius1=rad_w, radius2=rad_w * 0.45, depth=0.038)
        bmesh.ops.scale(bm_hl_ref, vec=(1.0, rad_h / rad_w, 1.0), verts=g['verts'])
        bmesh.ops.transform(
            bm_hl_ref,
            matrix=Matrix.Translation((rx, ry, rz))
                   @ Matrix.Rotation(math.radians(-11), 4, 'Z')
                   @ Matrix.Rotation(math.radians(90), 4, 'X'),
            verts=g['verts']
        )
    make_obj_bm("R129_HeadlightReflectors", bm_hl_ref, col_front, mat_reflector, mirror=True)

    # Clear rectangular main glass lens (wrapping slightly to X=0.71)
    bm_hl_gl = bmesh.new()
    hl_cols = [
        (0.402, -2.174),
        (0.495, -2.164),
        (0.600, -2.145),
        (0.708, -2.115),
    ]
    hl_grid = []
    for xh, yh in hl_cols:
        hl_grid.append([
            Vector((xh, yh - 0.012, 0.430)),
            Vector((xh, yh - 0.016, 0.476)),
            Vector((xh, yh - 0.012, 0.542)),
            Vector((xh, yh - 0.002, 0.582)),
        ])
    loft_grid(bm_hl_gl, hl_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HeadlightGlass", bm_hl_gl, col_front, mat_glass_clear, mirror=True, subsurf=1)

    # Wrap-around Corner Turn Signal Lens (classic R129 clear/smoked fender corner!)
    bm_turn = bmesh.new()
    turn_cols = [
        (0.706, -2.116),
        (0.778, -2.078),
        (0.832, -2.016),
        (0.862, -1.936),
        (0.876, -1.868),
    ]
    turn_grid = []
    for xt, yt in turn_cols:
        turn_grid.append([
            Vector((xt,         yt, 0.436)),
            Vector((xt + 0.008, yt, 0.482)),
            Vector((xt + 0.008, yt, 0.542)),
            Vector((xt - 0.004, yt, 0.584)),
        ])
    loft_grid(bm_turn, turn_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_CornerTurnLens", bm_turn, col_front, mat_corner_lens, mirror=True, subsurf=1)

    # Gloss-black perimeter seal around headlight & corner turn signal
    hl_trim_pts = [
        (0.400, -2.176, 0.428), (0.708, -2.116, 0.432), (0.874, -1.868, 0.436),
        (0.870, -1.868, 0.584), (0.706, -2.110, 0.582), (0.400, -2.164, 0.582),
    ]
    build_tube("R129_HeadlightTrim", hl_trim_pts, 0.0055, col_front, mat_gloss_blk, closed=True, mirror=True)
    # Thin vertical divider between main headlight and wrap-around corner lens
    build_tube("R129_HeadlightDivider", [(0.708, -2.120, 0.432), (0.706, -2.114, 0.582)],
               0.005, col_front, mat_gloss_blk, closed=False, mirror=True)

    # 3g. Lower Front Bumper Wide Intake Opening + 2 Horizontal Pink Slats + Fog Lights
    # Dark backing inside bumper pocket (sits proud inside the bumper recess, never blocked!)
    bm_intake = bmesh.new()
    in_xs = [-0.54, -0.30, 0.0, 0.30, 0.54]
    in_grid = []
    for xi in in_xs:
        yi = -2.212 + (xi * xi) * 0.075
        in_grid.append([
            Vector((xi, yi, 0.162)),
            Vector((xi, yi, 0.258)),
        ])
    loft_grid(bm_intake, in_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_LowerIntakeRecess", bm_intake, col_front, mat_matte_blk)

    # 2 Crisp Horizontal Pink Slats across the lower front intake (3 black horizontal slots!)
    bm_is = bmesh.new()
    for zs in (0.194, 0.228):
        s_grid = []
        for xs in (-0.54, -0.28, 0.0, 0.28, 0.54):
            yc = -2.230 + (xs * xs) * 0.075
            s_grid.append([
                Vector((xs, yc - 0.008, zs + 0.0075)),
                Vector((xs, yc + 0.016, zs + 0.0075)),
                Vector((xs, yc + 0.016, zs - 0.0075)),
                Vector((xs, yc - 0.008, zs - 0.0075)),
            ])
        loft_grid(bm_is, s_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_LowerIntakeSlats", bm_is, col_front, mat_pink)

    # Rectangular Integrated Fog Lights flanking the lower intake (100% visible!)
    bm_fog_bg = bmesh.new()
    add_box(bm_fog_bg, (0.648, -2.182, 0.212), (0.172, 0.036, 0.072), rot_deg=(0, 0, -14), bevel=0.007)
    make_obj_bm("R129_FogHousing", bm_fog_bg, col_front, mat_matte_blk, mirror=True)

    bm_fog_ref = bmesh.new()
    add_box(bm_fog_ref, (0.652, -2.192, 0.212), (0.146, 0.018, 0.054), rot_deg=(0, 0, -14), bevel=0.005)
    make_obj_bm("R129_FogReflector", bm_fog_ref, col_front, mat_reflector, mirror=True)

    bm_fog_gl = bmesh.new()
    add_box(bm_fog_gl, (0.655, -2.202, 0.212), (0.156, 0.010, 0.060), rot_deg=(0, 0, -14), bevel=0.005)
    make_obj_bm("R129_FogGlass", bm_fog_gl, col_front, mat_glass_clear, mirror=True)

    # ── 4. Rear Fascia (100% Visible Ridged Smoked-Purple Taillights, Star, Keyhole, Dual Exhausts!) ──
    bm_tl_bg = bmesh.new()
    bm_tl_cells = bmesh.new()
    bm_tl_lens = bmesh.new()

    # Taillights wrap from trunk edge (X=0.39, Y=2.148) cleanly around the rear corner (Y=1.94)
    tl_cols = [
        (0.395, 2.156),
        (0.525, 2.146),
        (0.665, 2.126),
        (0.778, 2.088),
        (0.844, 2.025),
        (0.874, 1.948),
    ]
    bg_grid = []
    for xt, yt in tl_cols:
        bg_grid.append([
            Vector((xt, yt - 0.018, 0.502)),
            Vector((xt, yt - 0.018, 0.678)),
        ])
    loft_grid(bm_tl_bg, bg_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TaillightBacking", bm_tl_bg, col_rear, mat_tail_backing, mirror=True)

    # Internal 90s Mercedes segmented grid blocks
    for z0, z1, m_idx in [
        (0.512, 0.560, 0),  # lower red/purple tail band
        (0.566, 0.616, 1),  # middle lighter silver-lavender band
        (0.622, 0.668, 0),  # upper dark smoked band
    ]:
        for seg_idx in range(3):
            x_a = lerp(0.412, 0.762, seg_idx / 3.0) + 0.007
            x_b = lerp(0.412, 0.762, (seg_idx + 1) / 3.0) - 0.007
            xm = 0.5 * (x_a + x_b)
            ym = 2.152 - ((xm - 0.39) ** 2) * 0.42
            add_box(bm_tl_cells, (xm, ym, 0.5 * (z0 + z1)), (x_b - x_a, 0.018, z1 - z0),
                    rot_deg=(0, 0, -10 * seg_idx), bevel=0.003, mat_idx=m_idx)
    make_obj_bm("R129_TaillightCells", bm_tl_cells, col_rear, [mat_tail_red_cell, mat_tail_clear_cell], mirror=True)

    # Smoked lavender-purple corrugated outer lens
    lens_grid = []
    for xt, yt in tl_cols:
        row_pts = []
        for k in range(19):
            fz = k / 18.0
            zz = lerp(0.502, 0.678, fz)
            wave = 0.008 * math.sin(fz * 5.0 * 2.0 * math.pi)
            nx = 0.42 if xt > 0.78 else 0.06
            ny = 0.94 if xt <= 0.78 else 0.52
            row_pts.append(Vector((xt + nx * wave, yt + 0.010 + ny * wave, zz)))
        lens_grid.append(row_pts)
    loft_grid(bm_tl_lens, lens_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TaillightLens", bm_tl_lens, col_rear, mat_tail_purple, mirror=True, auto_smooth_deg=55)

    # Crisp dark horizontal corrugated grooves + perimeter trim on taillights
    for rz in (0.502, 0.537, 0.572, 0.608, 0.643, 0.678):
        pts = [(xt + (0.008 if xt > 0.78 else 0.0), yt + 0.017, rz) for (xt, yt) in tl_cols]
        build_tube(f"R129_TailRidge_{int(rz*1000)}", pts, 0.0036, col_rear, mat_gloss_blk, closed=False, mirror=True)
    tl_border = [
        (0.394, 2.164, 0.501), (0.394, 2.164, 0.679),
        (0.878, 1.948, 0.679), (0.878, 1.948, 0.501),
    ]
    build_tube("R129_TaillightBorder", tl_border, 0.0055, col_rear, mat_gloss_blk, closed=True, mirror=True)

    # Rear Chrome Mercedes-Benz Star + Trunk Keyhole (proud on the trunk tail panel!)
    build_mercedes_star(
        "R129_RearStar",
        center_pos=Vector((0.0, 2.154, 0.728)),
        radius=0.044,
        forward_vec=Vector((0.0, 1.0, 0.08)),
        col=col_rear,
        ring_mat=mat_chrome,
        disc_mat=None,
    )

    bm_kh = bmesh.new()
    g = bmesh.ops.create_cone(bm_kh, cap_ends=True, cap_tris=False, segments=20,
                              radius1=0.014, radius2=0.013, depth=0.012)
    bmesh.ops.transform(
        bm_kh,
        matrix=Matrix.Translation((0.305, 2.148, 0.706)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_TrunkKeyhole", bm_kh, col_rear, mat_gloss_blk)

    # Lower Rear Valance Shadow + Dual Wide Oval Polished Chrome Exhaust Tips
    bm_diff = bmesh.new()
    add_box(bm_diff, (0.0, 2.125, 0.145), (1.38, 0.10, 0.075), bevel=0.012)
    make_obj_bm("R129_RearLowerValance", bm_diff, col_rear, mat_matte_blk)

    bm_ex_chr = bmesh.new()
    bm_ex_in = bmesh.new()
    segs_ex = 32
    rx_ex, rz_ex = 0.074, 0.036
    ex_ring_stations = [
        (2.08, 1.00),
        (2.19, 1.00),
        (2.226, 0.99),
        (2.230, 0.92),
        (2.214, 0.85),
        (2.10, 0.84),
    ]
    ex_grid = []
    for ye, sc in ex_ring_stations:
        row = []
        for i in range(segs_ex):
            a = 2 * math.pi * i / segs_ex
            y_slant = ye - 0.012 * math.cos(a)
            row.append(Vector((0.530 + rx_ex * sc * math.cos(a), y_slant, 0.148 + rz_ex * sc * math.sin(a))))
        ex_grid.append(row)
    loft_grid(bm_ex_chr, ex_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_ExhaustTips", bm_ex_chr, col_rear, mat_chrome, mirror=True, auto_smooth_deg=45)

    g = bmesh.ops.create_cone(bm_ex_in, cap_ends=True, cap_tris=False, segments=24,
                              radius1=rx_ex * 0.84, radius2=rx_ex * 0.84, depth=0.04)
    bmesh.ops.scale(bm_ex_in, vec=(1.0, rz_ex / rx_ex, 1.0), verts=g['verts'])
    bmesh.ops.transform(
        bm_ex_in,
        matrix=Matrix.Translation((0.530, 2.14, 0.148)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_ExhaustInteriors", bm_ex_in, col_rear, mat_matte_blk, mirror=True)

    # ── 5. Sleek Low Rear Pedestal Wing Spoiler (Calibrated to Side & Rear Views!) ──
    bm_wing = bmesh.new()
    w_xs = [0.0, 0.18, 0.36, 0.54, 0.69, 0.742]
    wing_grid = []
    for xw in w_xs:
        drop = (xw / 0.742) ** 2 * 0.010
        y_le = 1.875 + (xw / 0.742) ** 2 * 0.016
        y_te = 2.155 + (xw / 0.742) ** 2 * 0.010
        z_le = 0.952 - drop
        z_te = 0.980 - drop
        wing_grid.append([
            Vector((xw, y_le,                   z_le)),
            Vector((xw, lerp(y_le, y_te, 0.22), z_le + 0.020)),
            Vector((xw, lerp(y_le, y_te, 0.62), lerp(z_le, z_te, 0.62) + 0.016)),
            Vector((xw, y_te,                   z_te + 0.005)),
            Vector((xw, y_te,                   z_te - 0.008)),
            Vector((xw, lerp(y_le, y_te, 0.62), lerp(z_le, z_te, 0.62) - 0.010)),
            Vector((xw, lerp(y_le, y_te, 0.22), z_le - 0.010)),
        ])
    loft_grid(bm_wing, wing_grid, closed_u=False, closed_v=True)

    # Swept sculpted outer uprights/endplates
    ep_stations = [
        (0.790, 1.72, 2.09, 0.695, 0.768),
        (0.855, 1.77, 2.12, 0.702, 0.766),
        (0.925, 1.83, 2.15, 0.710, 0.762),
        (0.978, 1.88, 2.16, 0.716, 0.758),
        (0.996, 1.93, 2.16, 0.720, 0.750),
    ]
    ep_grid = []
    for ze, yf, yr, xi, xo in ep_stations:
        ep_grid.append([
            Vector((xi, yf, ze)),
            Vector((xo, yf + 0.012, ze)),
            Vector((xo, yr, ze)),
            Vector((xi, yr, ze)),
        ])
    loft_grid(bm_wing, ep_grid, closed_u=False, closed_v=True)
    top_ep = ep_stations[-1]
    add_box(bm_wing, (0.5 * (top_ep[3] + top_ep[4]), 0.5 * (top_ep[1] + top_ep[2]), top_ep[0] - 0.005),
            (top_ep[4] - top_ep[3], top_ep[2] - top_ep[1], 0.012), bevel=0.004)

    # Two inner vertical support struts (exact match to Rear View!)
    add_box(bm_wing, (0.375, 1.99, 0.878), (0.044, 0.165, 0.155), rot_deg=(-8, 0, 0), bevel=0.008)

    make_obj_bm("R129_RearWingSpoiler", bm_wing, col_rear, mat_pink, mirror=True, subsurf=1)

    # ── 6. Side Details (Fender Strake Vents, Side Mirrors, Door Handles, Shutlines) ──
    bm_vent_bg = bmesh.new()
    add_box(bm_vent_bg, (0.902, -0.805, 0.288), (0.038, 0.215, 0.068), bevel=0.006)
    make_obj_bm("R129_FenderVentRecess", bm_vent_bg, col_details, mat_matte_blk, mirror=True)

    bm_vent_bar = bmesh.new()
    add_box(bm_vent_bar, (0.916, -0.805, 0.288), (0.022, 0.215, 0.017), bevel=0.004)
    make_obj_bm("R129_FenderVentStrake", bm_vent_bar, col_details, mat_pink, mirror=True)

    bm_badge = bmesh.new()
    add_box(bm_badge, (0.918, -0.925, 0.415), (0.012, 0.088, 0.024), bevel=0.003)
    make_obj_bm("R129_SideBadge", bm_badge, col_details, mat_chrome, mirror=True)

    # Classic 90s Rectangular Aerodynamic Side Mirrors
    bm_mir_stalk = bmesh.new()
    add_box(bm_mir_stalk, (0.815, -0.375, 0.838), (0.075, 0.095, 0.065), rot_deg=(0, 8, -15), bevel=0.008)
    make_obj_bm("R129_MirrorBase", bm_mir_stalk, col_details, mat_gloss_blk, mirror=True)

    bm_mir_cap = bmesh.new()
    m_stations = [
        (0.840, -0.385, 0.848, 0.056, 0.044),
        (0.912, -0.370, 0.862, 0.064, 0.054),
        (0.988, -0.348, 0.872, 0.060, 0.052),
        (1.036, -0.328, 0.874, 0.042, 0.036),
    ]
    m_grid = []
    for xm, ym, zm, wy, wz in m_stations:
        m_grid.append([
            Vector((xm, ym - wy,       zm)),
            Vector((xm, ym - wy * 0.5, zm + wz)),
            Vector((xm, ym + wy * 0.8, zm + wz * 0.85)),
            Vector((xm, ym + wy * 0.9, zm - wz * 0.85)),
            Vector((xm, ym - wy * 0.5, zm - wz)),
        ])
    loft_grid(bm_mir_cap, m_grid, closed_u=False, closed_v=True)
    add_box(bm_mir_cap, (1.032, -0.328, 0.874), (0.016, 0.065, 0.062), bevel=0.008)
    make_obj_bm("R129_SideMirrors", bm_mir_cap, col_details, mat_pink, mirror=True, subsurf=1)

    bm_mir_gl = bmesh.new()
    add_box(bm_mir_gl, (0.946, -0.312, 0.866), (0.146, 0.008, 0.082), rot_deg=(0, 0, -14), bevel=0.003)
    make_obj_bm("R129_MirrorGlass", bm_mir_gl, col_details, mat_chrome, mirror=True)

    # Flush 90s Door Handles
    bm_dh_rec = bmesh.new()
    add_box(bm_dh_rec, (0.874, 0.455, 0.715), (0.022, 0.165, 0.044), bevel=0.006)
    make_obj_bm("R129_DoorHandleRecess", bm_dh_rec, col_details, mat_matte_blk, mirror=True)

    bm_dh_bar = bmesh.new()
    add_box(bm_dh_bar, (0.892, 0.455, 0.715), (0.024, 0.155, 0.030), bevel=0.006)
    make_obj_bm("R129_DoorHandles", bm_dh_bar, col_details, mat_pink, mirror=True)

    # Crisp Subtle Panel Shutlines
    door_seam_pts = [
        (0.856, -0.56, 0.804), (0.908, -0.56, 0.590), (0.906, -0.56, 0.355), (0.904, -0.56, 0.162),
        (0.908,  0.64, 0.162), (0.912,  0.64, 0.355), (0.908,  0.64, 0.590), (0.854,  0.64, 0.820),
    ]
    build_tube("R129_DoorShutline", door_seam_pts, 0.0030, col_details, mat_seam_blk, closed=False, mirror=True)

    hood_seam = [
        (0.75, -0.56, 0.812), (0.76, -1.00, 0.785), (0.75, -1.45, 0.738),
        (0.72, -1.85, 0.678), (0.66, -2.10, 0.610), (0.40, -2.16, 0.592),
    ]
    build_tube("R129_HoodShutline", hood_seam, 0.0030, col_details, mat_seam_blk, closed=False, mirror=True)

    sacco_seam = [
        (0.914, -0.94, 0.355), (0.905, -0.50, 0.355),
        (0.904,  0.10, 0.355), (0.914,  0.64, 0.355), (0.922, 0.84, 0.355),
    ]
    build_tube("R129_SaccoMoldingLine", sacco_seam, 0.0034, col_details, mat_seam_blk, closed=False, mirror=True)

    trunk_seam = [
        (0.68, 1.50, 0.822), (0.66, 1.85, 0.812), (0.62, 2.11, 0.782),
        (0.39, 2.16, 0.680), (0.39, 2.16, 0.495), (0.0, 2.17, 0.492),
    ]
    build_tube("R129_TrunkShutline", trunk_seam, 0.0030, col_details, mat_seam_blk, closed=False, mirror=True)

    # Classic Mercedes Single Mono-Wiper
    wiper_pts = [(0.0, -0.58, 0.842), (-0.18, -0.56, 0.852), (-0.42, -0.52, 0.868)]
    build_tube("R129_MonoWiper", wiper_pts, 0.008, col_details, mat_gloss_blk, closed=False, mirror=False)

    # ── 7. Four Deep-Dish 5-Spoke Wheels with Flush Lowered Negative Camber Stance ──
    X_TRACK_F = 0.820
    X_TRACK_R = 0.824
    build_wheel("Wheel_FL", -X_TRACK_F, Y_F_AXLE, Z_AXLE, -1, 0.256, R_TIRE, R_RIM, 5.2, col_wheels, wheel_mats)
    build_wheel("Wheel_FR", +X_TRACK_F, Y_F_AXLE, Z_AXLE, +1, 0.256, R_TIRE, R_RIM, 5.2, col_wheels, wheel_mats)
    build_wheel("Wheel_RL", -X_TRACK_R, Y_R_AXLE, Z_AXLE, -1, 0.286, R_TIRE, R_RIM, 6.0, col_wheels, wheel_mats)
    build_wheel("Wheel_RR", +X_TRACK_R, Y_R_AXLE, Z_AXLE, +1, 0.286, R_TIRE, R_RIM, 6.0, col_wheels, wheel_mats)

    # ── 8. Cabin Interior ──
    bm_itub = bmesh.new()
    add_box(bm_itub, (0.0, 0.25, 0.22), (1.36, 1.55, 0.08))
    add_box(bm_itub, (0.0, 0.10, 0.40), (0.28, 1.35, 0.34), bevel=0.025)
    add_box(bm_itub, (0.0, -0.42, 0.70), (1.42, 0.44, 0.22), bevel=0.035)
    add_box(bm_itub, (-0.34, -0.34, 0.80), (0.38, 0.24, 0.14), bevel=0.025)
    add_box(bm_itub, (0.0, 1.02, 0.68), (1.32, 0.45, 0.22), bevel=0.025)
    make_obj_bm("R129_InteriorCabin", bm_itub, col_int, mat_interior)

    bm_seats = bmesh.new()
    for sz, loc, rx in (
        ((0.46, 0.48, 0.12), (0.36, 0.26, 0.38),   4),
        ((0.44, 0.13, 0.54), (0.36, 0.52, 0.68), -20),
        ((0.24, 0.10, 0.20), (0.36, 0.62, 0.98), -12),
    ):
        add_box(bm_seats, loc, sz, rot_deg=(rx, 0, 0), bevel=0.025, bevel_segs=2)
    make_obj_bm("R129_Seats", bm_seats, col_int, mat_interior_mid, mirror=True, subsurf=1)

    bm_sw = bmesh.new()
    sw_mt = Matrix.Translation((-0.34, -0.14, 0.76)) @ Matrix.Rotation(math.radians(66), 4, 'X')
    segs, r_segs = 32, 10
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        row = []
        for j in range(r_segs):
            b = 2 * math.pi * j / r_segs
            rr = 0.168 + 0.018 * math.cos(b)
            row.append(bm_sw.verts.new(sw_mt @ Vector((rr * ca, rr * sa, 0.018 * math.sin(b)))))
        rvs.append(row)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_sw.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    g = bmesh.ops.create_cube(bm_sw, size=1.0)
    bmesh.ops.scale(bm_sw, vec=(0.14, 0.11, 0.05), verts=g['verts'])
    bmesh.ops.transform(bm_sw, matrix=sw_mt, verts=g['verts'])
    make_obj_bm("R129_SteeringWheel", bm_sw, col_int, mat_interior_mid)

    bm_irm = bmesh.new()
    add_box(bm_irm, (0.0, -0.06, 1.105), (0.21, 0.032, 0.052), bevel=0.008)
    make_obj_bm("R129_InteriorMirror", bm_irm, col_int, mat_gloss_blk)

    # ── 9. High-Contrast Automotive Studio Lighting & Safe Blender 3.6 EEVEE Setup ──
    bm_f = bmesh.new()
    bmesh.ops.create_grid(bm_f, x_segments=1, y_segments=1, size=32.0)
    make_obj_bm("Studio_Floor", bm_f, col_studio, mat_floor, mirror=False, subsurf=0, smooth=True)

    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.98, 0.98, 0.99, 1.0)
    bg.inputs['Strength'].default_value = 0.55  # Lower ambient = crisp automotive specular highlights!

    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    ev = scene.eevee
    if hasattr(ev, 'use_gtao'):
        ev.use_gtao = True
        ev.gtao_distance = 0.70
    if hasattr(ev, 'use_ssr'):
        ev.use_ssr = False
    if hasattr(ev, 'use_bloom'):
        ev.use_bloom = True
        ev.bloom_threshold = 1.8
        ev.bloom_intensity = 0.025
    if hasattr(ev, 'taa_render_samples'):
        ev.taa_render_samples = 24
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

    add_area("Key_TopLongStrip",   (0.0,  0.0, 4.0),  (0.0,  0.0, 0.60), 720, 2.0, 6.2, (1.0, 0.99, 0.99))
    add_area("Key_FrontLeftSoft",  (-4.2, -4.6, 2.1), (0.0, -0.5, 0.55), 520, 3.2, 1.6, (1.0, 0.99, 1.0))
    add_area("Fill_FrontRight",    ( 4.4, -4.2, 1.9), (0.0, -0.5, 0.55), 420, 3.0, 1.5, (1.0, 0.99, 0.98))
    add_area("Side_RightFill",     ( 5.0,  0.0, 1.4), (0.0,  0.0, 0.55), 320, 5.0, 1.2, (1.0, 0.99, 1.0))
    add_area("Rim_RearRight",      ( 3.8,  4.5, 2.1), (0.0,  0.6, 0.58), 480, 3.2, 1.5, (0.99, 0.99, 1.0))
    add_area("Rim_RearLeft",       (-3.8,  4.5, 2.1), (0.0,  0.6, 0.58), 440, 3.2, 1.5, (1.0, 0.99, 1.0))

    cam_d = bpy.data.cameras.new("Camera")
    cam_d.lens = 68
    cam = bpy.data.objects.new("Camera", cam_d)
    col_studio.objects.link(cam)
    scene.camera = cam
    cam_pos = Vector((-4.6, -4.6, 1.18))
    cam_tgt = Vector((0.0, -0.05, 0.54))
    cam.location = cam_pos
    cam.rotation_euler = (cam_tgt - cam_pos).to_track_quat('-Z', 'Y').to_euler()

    if save_path:
        os.makedirs(os.path.dirname(save_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_path)
    print(f"SL R129 V2 built! Total objects: {len(bpy.data.objects)}")


if __name__ == "__main__":
    out_blend = r"c:\Users\GABI\Documents\Gta casabo\assets\models\mercedes_sl_r129.blend"
    build_sl_r129(out_blend)
