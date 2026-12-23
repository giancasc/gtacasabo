"""
1990s Mercedes-Benz SL R129 Hardtop Coupe (Tuned Pink Aero Edition)
Procedural High-Craft Blender 3.6 Builder
Coordinate convention:
  -Y = Front, +Y = Rear, +X = Right (Passenger), -X = Left (Driver), +Z = Up
Dimensions (lowered stance):
  Length: 4.49 m (Y: -2.245 to +2.245)
  Width:  1.86 m body (2.04 m with mirrors)
  Height: 1.245 m roof peak
  Front axle Y: -1.310 m | Rear axle Y: +1.200 m (Wheelbase: 2.510 m)
  Tire radius: 0.318 m | Rim radius: 0.232 m | Negative camber: -4.5 deg F / -5.0 deg R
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
        ns.inputs['Scale'].default_value = 1200.0
        ns.inputs['Detail'].default_value = 2.0
        ns.inputs['Roughness'].default_value = 0.5
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = 0.012
        bp.inputs['Distance'].default_value = 0.0015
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
    """Create quads from a 2D list of Vector points [u][v]."""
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
            # Avoid degenerate zero-area faces
            if len({v.index for v in verts}) == 4 or True:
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
                              radius1=radius * 0.96, radius2=radius * 0.96, depth=0.010)
        bmesh.ops.transform(bm_d, matrix=mat_t @ Matrix.Translation((0, 0, -0.004)), verts=bm_d.verts)
        make_obj_bm(f"{name_prefix}_Disc", bm_d, col, disc_mat)

    bm_r = bmesh.new()
    segs, r_segs = 44, 10
    r_maj, r_min = radius * 0.94, radius * 0.088
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        row = []
        for j in range(r_segs):
            b = 2 * math.pi * j / r_segs
            r = r_maj + r_min * math.cos(b)
            z = r_min * math.sin(b) * 0.85 + 0.005
            row.append(bm_r.verts.new(mat_t @ Vector((r * ca, r * sa, z))))
        rvs.append(row)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_r.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    make_obj_bm(f"{name_prefix}_Ring", bm_r, col, ring_mat)

    bm_s = bmesh.new()
    vt = bm_s.verts.new(mat_t @ Vector((0, 0, radius * 0.24)))
    vb = bm_s.verts.new(mat_t @ Vector((0, 0, 0.001)))
    po, pi_ = [], []
    for k in range(3):
        ang = math.radians(90 + k * 120)
        ang_in = ang + math.radians(60)
        po.append(bm_s.verts.new(mat_t @ Vector((radius * 0.90 * math.cos(ang),
                                                 radius * 0.90 * math.sin(ang), 0.006))))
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
    """
    side_sign: +1 for Right (+X), -1 for Left (-X)
    Local wheel coords before transform:
      X = outward from car (+X points out from wheel face)
      Y, Z = wheel plane
    """
    bm_tire = bmesh.new()
    bm_lip = bmesh.new()
    bm_face = bmesh.new()
    bm_bolts = bmesh.new()
    bm_disc = bmesh.new()
    bm_cal = bmesh.new()

    half_w = tire_w * 0.5
    # Tire cross-section profile (x_local, r) — outward is +x_local
    tire_prof = [
        (-half_w * 0.88, r_rim * 0.98),
        (-half_w * 0.96, r_rim + (r_tire - r_rim) * 0.28),
        (-half_w * 1.01, r_rim + (r_tire - r_rim) * 0.62),
        (-half_w * 0.94, r_tire - 0.010),
        (-half_w * 0.78, r_tire),
        (-half_w * 0.42, r_tire + 0.001),
        (-half_w * 0.36, r_tire - 0.004),  # tread groove 1
        (-half_w * 0.30, r_tire + 0.001),
        (-half_w * 0.06, r_tire + 0.001),
        (0.0,            r_tire - 0.004),  # center groove
        (half_w * 0.06,  r_tire + 0.001),
        (half_w * 0.30,  r_tire + 0.001),
        (half_w * 0.36,  r_tire - 0.004),  # tread groove 2
        (half_w * 0.42,  r_tire + 0.001),
        (half_w * 0.78,  r_tire),
        (half_w * 0.94,  r_tire - 0.010),
        (half_w * 1.01,  r_rim + (r_tire - r_rim) * 0.62),
        (half_w * 0.96,  r_rim + (r_tire - r_rim) * 0.28),
        (half_w * 0.88,  r_rim * 0.98),
    ]
    n_seg = 64
    t_grid = []
    for i in range(n_seg):
        a = 2 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        row = [Vector((px, pr * ca, pr * sa)) for (px, pr) in tire_prof]
        t_grid.append(row)
    loft_grid(bm_tire, t_grid, closed_u=True, closed_v=False)

    # Stepped Deep-Dish Polished Outer Lip & Inner Barrel
    lip_depth = 0.088 if tire_w < 0.265 else 0.106
    face_x = half_w * 0.86 - lip_depth
    lip_prof = [
        (-half_w * 0.88, r_rim * 0.99),
        (-half_w * 0.84, r_rim * 0.92),
        (face_x - 0.025, r_rim * 0.88),
        (face_x - 0.005, r_rim * 0.855),   # inner flange where center face bolts on
        (face_x + 0.012, r_rim * 0.865),   # bolt step flat
        (face_x + 0.022, r_rim * 0.905),   # step 1 rise
        (half_w * 0.62,  r_rim * 0.925),   # deep mirror dish
        (half_w * 0.82,  r_rim * 0.965),   # outer step
        (half_w * 0.90,  r_rim * 1.005),   # bead lip edge
        (half_w * 0.91,  r_rim * 0.995),
        (half_w * 0.86,  r_rim * 0.970),
    ]
    l_grid = []
    for i in range(n_seg):
        a = 2 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        row = [Vector((px, pr * ca, pr * sa)) for (px, pr) in lip_prof]
        l_grid.append(row)
    loft_grid(bm_lip, l_grid, closed_u=True, closed_v=False)

    # 36 Perimeter Split-Rim Assembly Bolts
    r_bolt_ring = r_rim * 0.885
    for i in range(36):
        a = 2 * math.pi * i / 36
        by = r_bolt_ring * math.cos(a)
        bz = r_bolt_ring * math.sin(a)
        g = bmesh.ops.create_cone(bm_bolts, cap_ends=True, cap_tris=False, segments=6,
                                  radius1=0.0042, radius2=0.0038, depth=0.008)
        bmesh.ops.transform(
            bm_bolts,
            matrix=Matrix.Translation((face_x + 0.015, by, bz)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
            verts=g['verts']
        )

    # 5-Spoke Flat-Faced Star Center (OZ Futura / AMG Aero III Look)
    # Outer ring of center face
    face_outer_r = r_rim * 0.86
    face_inner_r = r_rim * 0.78
    ring_prof = [
        (face_x - 0.014, face_inner_r),
        (face_x + 0.010, face_inner_r),
        (face_x + 0.012, face_outer_r),
        (face_x - 0.014, face_outer_r),
    ]
    r_grid = []
    for i in range(48):
        a = 2 * math.pi * i / 48
        ca, sa = math.cos(a), math.sin(a)
        r_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in ring_prof])
    loft_grid(bm_face, r_grid, closed_u=True, closed_v=True)

    # Center hub cap (chunky circular dish with subtle stepped center)
    hub_r = r_rim * 0.34
    hub_prof = [
        (face_x - 0.016, 0.002),
        (face_x - 0.016, hub_r),
        (face_x + 0.016, hub_r),
        (face_x + 0.022, hub_r * 0.72),
        (face_x + 0.020, hub_r * 0.42),
        (face_x + 0.024, hub_r * 0.36),
        (face_x + 0.024, 0.002),
    ]
    h_grid = []
    for i in range(40):
        a = 2 * math.pi * i / 40
        ca, sa = math.cos(a), math.sin(a)
        h_grid.append([Vector((px, pr * ca, pr * sa)) for (px, pr) in hub_prof])
    loft_grid(bm_face, h_grid, closed_u=True, closed_v=False)

    # 5 Lug Bolts around hub
    for k in range(5):
        ang = math.radians(k * 72 + 36)
        ly = hub_r * 0.56 * math.cos(ang)
        lz = hub_r * 0.56 * math.sin(ang)
        g = bmesh.ops.create_cone(bm_bolts, cap_ends=True, cap_tris=False, segments=6,
                                  radius1=0.0075, radius2=0.0068, depth=0.014)
        bmesh.ops.transform(
            bm_bolts,
            matrix=Matrix.Translation((face_x + 0.018, ly, lz)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
            verts=g['verts']
        )

    # 5 Chunky Tapered Flat Spokes
    for k in range(5):
        ang = math.radians(k * 72 + 18)
        ca, sa = math.cos(ang), math.sin(ang)
        ty, tz = -sa, ca  # tangent in YZ plane
        # Build spoke loft along radial stations
        sp_stations = [
            (hub_r * 0.88, 0.036, face_x + 0.015, face_x - 0.014),
            (r_rim * 0.52, 0.033, face_x + 0.015, face_x - 0.013),
            (r_rim * 0.74, 0.029, face_x + 0.013, face_x - 0.012),
            (r_rim * 0.84, 0.032, face_x + 0.010, face_x - 0.012),
        ]
        sp_grid = []
        for rad, hw, xf, xb in sp_stations:
            cy, cz = rad * ca, rad * sa
            be = 0.005
            ring = [
                Vector((xf,      cy - (hw - be) * ty, cz - (hw - be) * tz)),
                Vector((xf - be, cy - hw * ty,        cz - hw * tz)),
                Vector((xb,      cy - hw * 0.85 * ty, cz - hw * 0.85 * tz)),
                Vector((xb,      cy + hw * 0.85 * ty, cz + hw * 0.85 * tz)),
                Vector((xf - be, cy + hw * ty,        cz + hw * tz)),
                Vector((xf,      cy + (hw - be) * ty, cz + (hw - be) * tz)),
            ]
            sp_grid.append(ring)
        loft_grid(bm_face, sp_grid, closed_u=False, closed_v=True)

    # Ventilated Brake Disc
    disc_x = face_x - 0.045
    g = bmesh.ops.create_cone(bm_disc, cap_ends=True, cap_tris=False, segments=40,
                              radius1=r_rim * 0.72, radius2=r_rim * 0.72, depth=0.020)
    bmesh.ops.transform(
        bm_disc,
        matrix=Matrix.Translation((disc_x, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, 'Y'),
        verts=g['verts']
    )

    # Brake Caliper (dark metallic, mounted towards rear/front inner side)
    cal_y = 0.115 if center_y < 0 else -0.115
    add_box(bm_cal, (disc_x + 0.004, cal_y, 0.035), (0.056, 0.068, 0.125),
            rot_deg=(0, 0, 0), bevel=0.008, bevel_segs=2)

    # World Transform for the wheel assembly
    # Negative camber tilts top of wheel INWARD toward X=0:
    # For Right wheel (+X, side_sign=+1): rotate around Y by -camber_deg?
    # Check: vector (0, 0, +1) rotated around +Y by +theta goes to (+sin(theta), 0, cos(theta)).
    # So to move top INWARD (-X) on Right side (+X), rotate around Y by -abs(camber_deg)!
    # On Left side (-X, side_sign=-1): we mirror local X (rotate 180 around Z so +X_local points to -X_world),
    # and tilt top inward (+X_world) -> rotate around Y by +abs(camber_deg)!
    cam_rad = math.radians(abs(camber_deg))
    if side_sign > 0:
        w_rot = Matrix.Rotation(-cam_rad, 4, 'Y')
    else:
        w_rot = Matrix.Rotation(cam_rad, 4, 'Y') @ Matrix.Rotation(math.pi, 4, 'Z')

    # Compensate z_axle slightly for camber tilt so tire bottom touches Z=0 cleanly
    z_adj = z_axle - (r_tire * (1.0 - math.cos(cam_rad))) + (half_w * math.sin(cam_rad) * 0.45)
    w_mat = Matrix.Translation((center_x, center_y, z_adj)) @ w_rot

    parts = [
        (f"{name}_Tire",    bm_tire,  mats['tire'],  40),
        (f"{name}_Lip",     bm_lip,   mats['chrome'], 35),
        (f"{name}_Face",    bm_face,  mats['rim_silver'], 35),
        (f"{name}_Bolts",   bm_bolts, mats['chrome'], None),
        (f"{name}_Disc",    bm_disc,  mats['brake_disc'], 35),
        (f"{name}_Caliper", bm_cal,   mats['caliper'], 35),
    ]
    objs = []
    for pname, bm, mat, asdeg in parts:
        bmesh.ops.transform(bm, matrix=w_mat, verts=bm.verts)
        ob = make_obj_bm(pname, bm, col, mat, mirror=False, subsurf=0, smooth=True, auto_smooth_deg=asdeg)
        objs.append(ob)
    return objs


# ──────────────────────────────────────────────────────────────────────────────
# Main R129 SL Hardtop Coupe Builder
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

    # ── Materials (calibrated for Blender 3.6 Filmic) ──
    # Glossy Metallic Bubblegum / Pearl Pink matching reference turnaround
    mat_pink = make_mat(
        "Mat_PearlPink", (0.78, 0.28, 0.48),
        metallic=0.38, roughness=0.14, clearcoat=1.0, cc_rough=0.025,
        specular=0.65, bump_flake=True
    )
    mat_gloss_blk = make_mat(
        "Mat_GlossBlack", (0.012, 0.013, 0.015),
        metallic=0.12, roughness=0.07, clearcoat=1.0, cc_rough=0.03, specular=0.8
    )
    mat_matte_blk = make_mat(
        "Mat_MatteBlack", (0.015, 0.015, 0.018),
        metallic=0.05, roughness=0.68, specular=0.25
    )
    mat_seam_blk = make_mat(
        "Mat_PanelSeam", (0.010, 0.008, 0.010),
        metallic=0.0, roughness=0.85, specular=0.10
    )
    mat_glass_tint = make_mat(
        "Mat_GlassTinted", (0.040, 0.044, 0.050),
        metallic=0.10, roughness=0.02, clearcoat=1.0, cc_rough=0.015,
        specular=0.95, alpha=0.68, blend='BLEND'
    )
    mat_glass_clear = make_mat(
        "Mat_HeadlightGlass", (0.86, 0.89, 0.92),
        metallic=0.05, roughness=0.04, clearcoat=1.0, cc_rough=0.02,
        specular=0.95, alpha=0.30, blend='BLEND'
    )
    mat_corner_lens = make_mat(
        "Mat_CornerTurnLens", (0.78, 0.77, 0.75),
        metallic=0.08, roughness=0.08, clearcoat=1.0, cc_rough=0.02,
        specular=0.90, alpha=0.45, blend='BLEND'
    )
    mat_chrome = make_mat(
        "Mat_Chrome", (0.90, 0.91, 0.94),
        metallic=1.0, roughness=0.06, specular=0.9
    )
    mat_reflector = make_mat(
        "Mat_Reflector", (0.82, 0.84, 0.88),
        metallic=0.96, roughness=0.14, specular=0.85
    )
    mat_rim_silver = make_mat(
        "Mat_RimSilver", (0.56, 0.58, 0.61),
        metallic=0.90, roughness=0.20, clearcoat=0.6, cc_rough=0.10
    )
    mat_tire = make_mat(
        "Mat_TireRubber", (0.022, 0.022, 0.025),
        metallic=0.0, roughness=0.74, specular=0.22
    )
    mat_brake_disc = make_mat(
        "Mat_BrakeDisc", (0.42, 0.44, 0.47),
        metallic=0.92, roughness=0.28
    )
    mat_caliper = make_mat(
        "Mat_BrakeCaliper", (0.18, 0.19, 0.21),
        metallic=0.70, roughness=0.32
    )
    # Smoked lavender-purple ridged taillights matching rear view!
    mat_tail_purple = make_mat(
        "Mat_TailSmokedPurple", (0.26, 0.14, 0.30),
        metallic=0.18, roughness=0.08, clearcoat=1.0, cc_rough=0.02,
        specular=0.90, alpha=0.72, blend='BLEND'
    )
    mat_tail_backing = make_mat(
        "Mat_TailBacking", (0.16, 0.06, 0.18),
        metallic=0.65, roughness=0.22, specular=0.8
    )
    mat_tail_red_cell = make_mat(
        "Mat_TailRedCell", (0.34, 0.05, 0.12),
        metallic=0.45, roughness=0.18, emission=(0.45, 0.04, 0.08), em_str=0.25
    )
    mat_tail_clear_cell = make_mat(
        "Mat_TailClearCell", (0.52, 0.48, 0.58),
        metallic=0.65, roughness=0.18
    )
    mat_interior = make_mat(
        "Mat_InteriorDark", (0.032, 0.034, 0.038),
        metallic=0.0, roughness=0.68, specular=0.20
    )
    mat_interior_mid = make_mat(
        "Mat_InteriorLeather", (0.058, 0.060, 0.066),
        metallic=0.0, roughness=0.52, specular=0.28
    )
    mat_floor = make_mat(
        "Mat_StudioFloor", (0.94, 0.94, 0.95),
        metallic=0.0, roughness=0.55, specular=0.25
    )

    wheel_mats = {
        'tire': mat_tire,
        'chrome': mat_chrome,
        'rim_silver': mat_rim_silver,
        'brake_disc': mat_brake_disc,
        'caliper': mat_caliper,
    }

    # ── Parametric Reference Curves (1990s Mercedes SL R129) ──
    Y_FRONT  = -2.245
    Y_REAR   =  2.245
    Y_F_AXLE = -1.310
    Y_R_AXLE =  1.200
    Z_AXLE   =  0.318
    R_TIRE   =  0.318
    R_RIM    =  0.232
    R_ARCH_F =  0.342
    R_ARCH_R =  0.346

    # Centerline hood -> cowl -> (under hardtop) -> trunk deck -> tail
    PTS_Z_DECK_CENTER = [
        (-2.245, 0.655), (-2.18, 0.688), (-2.04, 0.722), (-1.75, 0.768),
        (-1.31,  0.818), (-0.90, 0.852), (-0.54, 0.875), (-0.20, 0.875),
        ( 0.80,  0.875), ( 1.44, 0.882), ( 1.75, 0.876), ( 2.04, 0.862),
        ( 2.18,  0.840), ( 2.245, 0.810),
    ]

    # Beltline shoulder height (side top edge of fender/door/quarter)
    PTS_Z_BELT = [
        (-2.245, 0.628), (-2.18, 0.655), (-2.02, 0.692), (-1.70, 0.736),
        (-1.31,  0.778), (-0.90, 0.812), (-0.52, 0.838), ( 0.00, 0.848),
        ( 0.60,  0.858), ( 1.20, 0.868), ( 1.68, 0.862), ( 2.04, 0.842),
        ( 2.18,  0.815), ( 2.245, 0.785),
    ]

    # Beltline shoulder half-width (sleek boxy 90s R129 planform)
    PTS_X_BELT = [
        (-2.245, 0.000), (-2.230, 0.440), (-2.185, 0.695), (-2.090, 0.795),
        (-1.920, 0.842), (-1.620, 0.865), (-1.310, 0.872), (-0.920, 0.862),
        (-0.500, 0.852), ( 0.000, 0.850), ( 0.550, 0.856), ( 0.920, 0.868),
        ( 1.200, 0.876), ( 1.620, 0.866), ( 1.940, 0.840), ( 2.110, 0.790),
        ( 2.200, 0.680), ( 2.235, 0.440), ( 2.245, 0.000),
    ]

    # Maximum body flank half-width (at mid-body / fender arches)
    PTS_HW_MAX = [
        (-2.245, 0.000), (-2.235, 0.480), (-2.195, 0.755), (-2.100, 0.862),
        (-1.920, 0.908), (-1.640, 0.924), (-1.310, 0.934), (-0.940, 0.916),
        (-0.500, 0.906), ( 0.000, 0.905), ( 0.550, 0.912), ( 0.900, 0.928),
        ( 1.200, 0.944), ( 1.620, 0.926), ( 1.940, 0.896), ( 2.120, 0.842),
        ( 2.205, 0.735), ( 2.238, 0.480), ( 2.245, 0.000),
    ]

    # Lower aero body bottom Z (ultra-low stance matching side profile!)
    PTS_Z_BOT = [
        (-2.245, 0.088), (-2.16, 0.075), (-1.92, 0.078), (-1.64, 0.095),
        (-1.31,  0.092), (-0.96, 0.086), (-0.45, 0.085), ( 0.25, 0.086),
        ( 0.84,  0.090), ( 1.20, 0.105), ( 1.56, 0.112), ( 1.92, 0.118),
        ( 2.14,  0.125), ( 2.245, 0.145),
    ]

    def arch_cutout(y):
        for ya, ra in ((Y_F_AXLE, R_ARCH_F), (Y_R_AXLE, R_ARCH_R)):
            dy = y - ya
            if abs(dy) < ra:
                return True, Z_AXLE + math.sqrt(max(0.0, ra * ra - dy * dy))
        return False, 0.0

    def arch_brow_flare(y, z):
        """Subtle crisp R129 circular wheel-arch brow flare."""
        fl = 0.0
        for ya, ra in ((Y_F_AXLE, R_ARCH_F), (Y_R_AXLE, R_ARCH_R)):
            d = math.hypot(y - ya, z - Z_AXLE)
            if ra - 0.01 <= d <= ra + 0.085:
                t = 1.0 - abs(d - (ra + 0.025)) / 0.060
                if t > 0:
                    fl = max(fl, 0.024 * (t * t * (3 - 2 * t)))
        return fl

    # ── 1. Main Lower Body Shell (Hood, Fenders, Doors, Quarters, Bumpers) ──
    # Carefully spaced Y stations with extra resolution near arches & corners
    y_vals = sorted(set(
        [Y_FRONT, -2.238, -2.222, -2.195, -2.155, -2.10, -2.02, -1.92, -1.80, -1.68]
        + [Y_F_AXLE + R_ARCH_F * math.cos(math.radians(a)) for a in range(180, -1, -10)]
        + [-0.94, -0.82, -0.68, -0.54, -0.35, -0.10, 0.15, 0.42, 0.68, 0.82]
        + [Y_R_AXLE + R_ARCH_R * math.cos(math.radians(a)) for a in range(180, -1, -10)]
        + [1.58, 1.72, 1.88, 2.02, 2.12, 2.185, 2.218, 2.236, Y_REAR]
    ))

    # For each Y station, generate a 15-point cross-section from bottom inward edge up the flank
    # across the shoulder crease and over the hood/trunk deck to X=0
    body_grid = []
    for y in y_vals:
        hw = pchip(PTS_HW_MAX, y)
        xb = pchip(PTS_X_BELT, y)
        zb = pchip(PTS_Z_BELT, y)
        zc = pchip(PTS_Z_DECK_CENTER, y)
        z0 = pchip(PTS_Z_BOT, y)

        in_arch, z_arch = arch_cutout(y)
        z_low = max(z0, z_arch) if in_arch else z0

        # Front/rear corner rounding factor
        end_t = max(smoothstep(-2.06, Y_FRONT, y), smoothstep(2.06, Y_REAR, y))

        # Sacco lower cladding & bumper height reference
        z_skirt = lerp(z_low, z_low + 0.068, 1.0 - end_t * 0.5)
        z_sacco = max(z_low + 0.04, 0.365)
        z_mid   = lerp(z_sacco, zb, 0.52)

        # In the arch cutout, compress lower stations neatly along the arch lip
        if in_arch:
            # Make sure all lower stations stay >= z_arch and flare cleanly into the brow
            z_pts = [
                z_arch,
                z_arch + 0.015,
                z_arch + 0.040,
                lerp(z_arch + 0.040, zb, 0.35),
                lerp(z_arch + 0.040, zb, 0.68),
                zb - 0.022,
                zb,
            ]
            x_ratios = [0.975, 0.995, 1.006, 1.002, 0.985, 0.955, 1.0]
        else:
            # Crisp aero side skirt + bumper lip + Sacco lower panel + flat upper door flank
            skirt_out = 1.012 if (-0.96 <= y <= 0.86) else 1.000
            # Front chin lip flare at very front
            if y < -2.00:
                skirt_out = 1.018
            z_pts = [
                z0,
                z0 + 0.022,
                z0 + 0.072,
                z_sacco - 0.015,
                z_sacco + 0.012,
                z_mid,
                zb - 0.024,
                zb,
            ]
            # Wait: keep exact same number of cross-section points for ALL Y stations! (8 side + 4 deck = 12)
        # Re-build unified 13-point section for both arch and non-arch
        if in_arch:
            span = max(0.06, zb - z_arch)
            sec_side = [
                (hw * 0.950,                    z_arch),
                (hw * 0.988,                    z_arch + span * 0.04),
                (hw * 1.005,                    z_arch + span * 0.14),
                (hw * 1.002,                    z_arch + span * 0.30),
                (hw * 0.996,                    z_arch + span * 0.45),
                (lerp(hw, xb, 0.25),            z_arch + span * 0.66),
                (lerp(hw, xb, 0.62),            z_arch + span * 0.88),
                (xb,                            zb),
            ]
        else:
            skirt_f = 1.014 if (-0.95 <= y <= 0.85 or y < -2.02) else 1.000
            # Subtle horizontal Sacco bumper/cladding recess groove at z ~ 0.37 (sides) / 0.44 (bumpers)
            z_cl = 0.43 if abs(y) > 1.72 else 0.375
            sacco_in = 0.988 if abs(y) < 1.98 else 0.982
            sec_side = [
                (hw * 0.935,                    z0),                     # under-skirt tuck
                (hw * skirt_f,                  z0 + 0.026),             # bottom aero lip crisp edge
                (hw * (skirt_f - 0.008),        z0 + 0.088),             # aero skirt upper step
                (hw * 0.996,                    z_cl - 0.018),           # below Sacco groove
                (hw * sacco_in,                 z_cl),                   # Sacco body molding crease
                (hw * 1.000,                    lerp(z_cl, zb, 0.42)),   # mid door/fender slab
                (lerp(hw, xb, 0.45),            zb - 0.032),             # upper shoulder roll
                (xb,                            zb),                     # crisp beltline shoulder
            ]

        # Apply subtle wheel-arch brow flare to side points
        sec_side_flared = []
        for sx, sz in sec_side:
            fl = arch_brow_flare(y, sz) * (1.0 - end_t)
            sec_side_flared.append((sx + fl, sz))

        # Top deck points (from shoulder xb,zb across to centerline 0,zc)
        # In the cabin zone (-0.52 < y < 1.44), tuck top deck slightly inward under the greenhouse
        in_cabin = smoothstep(-0.56, -0.44, y) * (1.0 - smoothstep(1.38, 1.50, y))
        z_deck_mid = lerp(zc, zb - 0.015, in_cabin * 0.65)
        sec_top = [
            (xb * 0.78, lerp(zb, z_deck_mid, 0.42) + 0.006 * (1.0 - in_cabin)),
            (xb * 0.50, lerp(zb, z_deck_mid, 0.78) + 0.009 * (1.0 - in_cabin)),
            (xb * 0.22, lerp(zb, z_deck_mid, 0.95) + 0.006 * (1.0 - in_cabin)),
            (0.0,       z_deck_mid),
        ]

        # Subtle sculpted hood power-dome slight rise on the R129 hood (-2.05 < y < -0.60)
        hood_env = smoothstep(-2.12, -1.92, y) * (1.0 - smoothstep(-0.68, -0.52, y))
        if hood_env > 0:
            sec_top[1] = (sec_top[1][0], sec_top[1][1] + 0.006 * hood_env)
            sec_top[2] = (sec_top[2][0], sec_top[2][1] + 0.010 * hood_env)
            sec_top[3] = (sec_top[3][0], sec_top[3][1] + 0.011 * hood_env)

        row = [Vector((sx, y, sz)) for (sx, sz) in (sec_side_flared + sec_top)]
        body_grid.append(row)

    bm_body = bmesh.new()
    loft_grid(bm_body, body_grid, closed_u=False, closed_v=False)

    # Underbody floor pan closing the bottom cleanly
    bm_floor = bmesh.new()
    f_pts = [
        (0.0, -2.16, 0.105), (0.68, -2.14, 0.105), (0.82, -1.72, 0.105),
        (0.84, -0.92, 0.105), (0.84,  0.82, 0.105), (0.82,  1.62, 0.125),
        (0.68,  2.14, 0.145), (0.0,   2.16, 0.145),
    ]
    # Build quad strip from X=0 to outer floor edge
    floor_grid = []
    for y_f, x_f, z_f in [
        (-2.18, 0.65, 0.105), (-1.92, 0.80, 0.105), (-1.68, 0.84, 0.105),
        (-1.31, 0.56, 0.140), (-0.94, 0.84, 0.105), ( 0.00, 0.84, 0.105),
        ( 0.84, 0.84, 0.105), ( 1.20, 0.54, 0.140), ( 1.56, 0.84, 0.120),
        ( 1.95, 0.78, 0.130), ( 2.18, 0.62, 0.150),
    ]:
        floor_grid.append([Vector((0.0, y_f, z_f)), Vector((x_f, y_f, z_f))])
    loft_grid(bm_floor, floor_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_Underbody", bm_floor, col_body, mat_matte_blk, mirror=True, subsurf=0)

    # Wheelhouse inner tubs (matte black so arches look deep and solid)
    bm_tubs = bmesh.new()
    for ya, ra, tx_in, tx_out in ((Y_F_AXLE, R_ARCH_F, 0.50, 0.92), (Y_R_AXLE, R_ARCH_R, 0.48, 0.93)):
        t_grid = []
        for i in range(25):
            a = math.radians(190 - i * 8.333)
            py = ya + (ra + 0.015) * math.cos(a)
            pz = Z_AXLE + (ra + 0.015) * math.sin(a)
            if pz < 0.08:
                pz = 0.08
            t_grid.append([Vector((tx_in, py, pz)), Vector((tx_out, py, pz))])
        loft_grid(bm_tubs, t_grid, closed_u=False, closed_v=False)
        # Inner flat wall of wheelhouse
        center_v = bm_tubs.verts.new(Vector((tx_in, ya, Z_AXLE)))
        rim_vs = [bm_tubs.verts.new(Vector((tx_in, ya + (ra + 0.015) * math.cos(math.radians(190 - i * 8.333)),
                                            max(0.08, Z_AXLE + (ra + 0.015) * math.sin(math.radians(190 - i * 8.333))))))
                  for i in range(25)]
        for i in range(24):
            try:
                bm_tubs.faces.new((center_v, rim_vs[i], rim_vs[i + 1]))
            except ValueError:
                pass
    make_obj_bm("R129_Wheelhouses", bm_tubs, col_body, mat_matte_blk, mirror=True, subsurf=0)

    make_obj_bm("R129_BodyShell", bm_body, col_body, mat_pink, mirror=True, subsurf=1, auto_smooth_deg=42)

    # ── 1b. Sculpted Aero Front Lip & Side Skirt Lower Extensions ──
    # Distinct lower front chin spoiler with slight center dip as seen in Front View
    bm_lip = bmesh.new()
    lip_ys = [-2.248, -2.230, -2.185, -2.100, -1.960, -1.720]
    lip_grid = []
    for y in lip_ys:
        hw = pchip(PTS_HW_MAX, y)
        # Center channel dip on the chin spoiler
        t_front = smoothstep(-1.90, -2.24, y)
        z_chin_mid = 0.086 if y < -2.12 else 0.082
        z_chin_out = 0.072 if y < -2.05 else 0.082
        sec = [
            Vector((0.0,       y, z_chin_mid + 0.048)),
            Vector((hw * 0.42, y, z_chin_mid + 0.048)),
            Vector((hw * 0.56, y, z_chin_out + 0.056)),
            Vector((hw * 0.92, y, z_chin_out + 0.058)),
            Vector((hw * 1.018, y, z_chin_out + 0.036)),
            Vector((hw * 1.022, y, z_chin_out + 0.008)),
            Vector((hw * 0.96, y, z_chin_out)),
            Vector((hw * 0.52, y, z_chin_out)),
            Vector((hw * 0.42, y, z_chin_mid)),
            Vector((0.0,       y, z_chin_mid)),
        ]
        lip_grid.append(sec)
    loft_grid(bm_lip, lip_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_FrontChinLip", bm_lip, col_body, mat_pink, mirror=True, subsurf=1)

    # Sculpted Side Skirt Blades (clean low rocker extension between arches)
    bm_sk = bmesh.new()
    sk_ys = [-0.95, -0.88, -0.50, 0.00, 0.50, 0.78, 0.84]
    sk_grid = []
    for y in sk_ys:
        hw = pchip(PTS_HW_MAX, y)
        z0 = pchip(PTS_Z_BOT, y)
        sk_grid.append([
            Vector((hw * 0.92,  y, z0 + 0.115)),
            Vector((hw * 1.015, y, z0 + 0.110)),
            Vector((hw * 1.028, y, z0 + 0.036)),
            Vector((hw * 1.022, y, z0 + 0.005)),
            Vector((hw * 0.91,  y, z0)),
        ])
    loft_grid(bm_sk, sk_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_SideSkirts", bm_sk, col_body, mat_pink, mirror=True, subsurf=1)

    # ── 2. Iconic R129 Hardtop Greenhouse (Roof, A-Pillars, Wide C-Pillars, Glass) ──
    # Roof centerline & edge splines matching the sleek R129 hardtop profile
    # Side profile key points:
    #   Windshield base: Y = -0.54, Z = 0.855
    #   Windshield top:  Y = +0.04, Z = 1.235
    #   Roof peak:       Y = +0.42, Z = 1.248
    #   Roof rear edge:  Y = +0.84, Z = 1.225
    #   C-pillar base:   Y = +1.49, Z = 0.870

    # Roof panel (outer skin + slight thickness)
    bm_roof = bmesh.new()
    roof_stations = [
        (0.02, 0.575, 1.218, 1.236),
        (0.14, 0.578, 1.230, 1.246),
        (0.32, 0.576, 1.234, 1.250),
        (0.52, 0.572, 1.230, 1.246),
        (0.70, 0.566, 1.220, 1.236),
        (0.84, 0.558, 1.202, 1.220),
        (0.92, 0.550, 1.178, 1.196),
    ]
    r_grid = []
    for yr, xr, ze, zc in roof_stations:
        r_grid.append([
            Vector((xr,        yr, ze - 0.022)),
            Vector((xr + 0.012, yr, ze - 0.004)),
            Vector((xr * 0.94, yr, ze + 0.006)),
            Vector((xr * 0.65, yr, lerp(ze, zc, 0.62))),
            Vector((xr * 0.32, yr, lerp(ze, zc, 0.92))),
            Vector((0.0,       yr, zc)),
        ])
    loft_grid(bm_roof, r_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HardtopRoof", bm_roof, col_roof, mat_pink, mirror=True, subsurf=1)

    # A-Pillars (raked, slender body-color pillars)
    bm_ap = bmesh.new()
    ap_stations = [
        (-0.56, 0.775, 0.842, 0.042, 0.055),
        (-0.40, 0.728, 0.955, 0.040, 0.052),
        (-0.22, 0.668, 1.078, 0.038, 0.048),
        (-0.06, 0.610, 1.178, 0.036, 0.046),
        ( 0.05, 0.575, 1.226, 0.038, 0.048),
    ]
    ap_grid = []
    for yp, xp, zp, wx, wy in ap_stations:
        ap_grid.append([
            Vector((xp - wx, yp - wy * 0.4, zp + 0.006)),
            Vector((xp,      yp - wy * 0.6, zp + 0.008)),
            Vector((xp + 0.014, yp + wy * 0.2, zp - 0.006)),
            Vector((xp - wx * 0.6, yp + wy * 0.5, zp - 0.016)),
        ])
    loft_grid(bm_ap, ap_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_APillars", bm_ap, col_roof, mat_pink, mirror=True, subsurf=1)

    # Signature R129 Wide C-Pillars / Buttress Sail Panels (sweeping from roof to trunk deck)
    bm_cp = bmesh.new()
    # Notice in side profile: C-pillar front edge goes from (Y=0.76, Z=1.20) down to (Y=1.24, Z=0.86),
    # rear edge goes from (Y=0.92, Z=1.18) down to (Y=1.51, Z=0.87).
    cp_stations = [
        # (t, x_outer_front, y_front, x_outer_rear, y_rear, x_inner_rear, z)
        (0.00, 0.572, 0.75, 0.556, 0.92, 0.495, 1.210),
        (0.25, 0.618, 0.87, 0.602, 1.07, 0.535, 1.128),
        (0.50, 0.668, 0.99, 0.652, 1.22, 0.578, 1.042),
        (0.75, 0.720, 1.12, 0.706, 1.37, 0.625, 0.955),
        (1.00, 0.772, 1.24, 0.762, 1.51, 0.675, 0.862),
    ]
    cp_grid = []
    for _, xof, yf, xor_, yr, xir, z in cp_stations:
        cp_grid.append([
            Vector((xof - 0.030, yf,        z - 0.010)),  # inside front edge
            Vector((xof,         yf,        z)),          # outer front crease
            Vector((lerp(xof, xor_, 0.5) + 0.012, lerp(yf, yr, 0.5), z + 0.004)),  # outer sail convexity
            Vector((xor_,        yr,        z)),          # outer rear crease
            Vector((xir,         yr - 0.03, z - 0.005)),  # inner recess toward rear glass
            Vector((xir - 0.02,  yf + 0.04, z - 0.025)),  # inner cavity close
        ])
    loft_grid(bm_cp, cp_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_CPillars", bm_cp, col_roof, mat_pink, mirror=True, subsurf=1)

    # Hardtop Rear Base Deck Strip (connecting the two C-pillars beneath the rear glass)
    bm_hb = bmesh.new()
    hb_grid = []
    for x_t in (0.0, 0.24, 0.48, 0.68, 0.76):
        drop = (x_t / 0.76) ** 2 * 0.016
        hb_grid.append([
            Vector((x_t, 1.38, 0.892 - drop)),
            Vector((x_t, 1.48, 0.890 - drop)),
            Vector((x_t, 1.52, 0.872 - drop)),
            Vector((x_t, 1.52, 0.850 - drop)),
        ])
    loft_grid(bm_hb, hb_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HardtopRearCollar", bm_hb, col_roof, mat_pink, mirror=True, subsurf=1)

    # Windshield Glass
    bm_ws = bmesh.new()
    ws_rows = [
        (-0.56, 0.745, 0.838, 0.865),
        (-0.36, 0.695, 0.972, 0.996),
        (-0.16, 0.635, 1.102, 1.124),
        ( 0.04, 0.565, 1.215, 1.232),
    ]
    ws_grid = []
    for yw, xw, ze, zc in ws_rows:
        ws_grid.append([
            Vector((0.0,      yw - 0.045, zc)),
            Vector((xw * 0.35, yw - 0.038, lerp(zc, ze, 0.14))),
            Vector((xw * 0.70, yw - 0.018, lerp(zc, ze, 0.50))),
            Vector((xw,       yw + 0.012, ze)),
        ])
    loft_grid(bm_ws, ws_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_Windshield", bm_ws, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Rear Window Glass (recessed cleanly between the C-pillars)
    bm_rw = bmesh.new()
    rw_rows = [
        (0.90, 0.515, 1.192, 1.204),
        (1.06, 0.558, 1.100, 1.112),
        (1.23, 0.605, 1.000, 1.012),
        (1.41, 0.655, 0.892, 0.904),
    ]
    rw_grid = []
    for yr, xr, ze, zc in rw_rows:
        rw_grid.append([
            Vector((0.0,      yr + 0.020, zc)),
            Vector((xr * 0.40, yr + 0.015, lerp(zc, ze, 0.18))),
            Vector((xr * 0.75, yr + 0.004, lerp(zc, ze, 0.55))),
            Vector((xr,       yr - 0.010, ze)),
        ])
    loft_grid(bm_rw, rw_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_RearWindow", bm_rw, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Side Window Glass (Door Glass + Small Dark Quarter Glass)
    bm_sw = bmesh.new()
    # Profile stations along Y from A-pillar base to C-pillar front edge
    sw_cols = [
        (-0.46, 0.785, 0.840, 0.745, 0.915),
        (-0.24, 0.788, 0.844, 0.675, 1.062),
        (-0.02, 0.790, 0.848, 0.602, 1.190),
        ( 0.22, 0.790, 0.852, 0.582, 1.216),
        ( 0.48, 0.792, 0.856, 0.578, 1.212),
        ( 0.72, 0.794, 0.860, 0.584, 1.192),
        ( 0.94, 0.792, 0.862, 0.642, 1.080),
        ( 1.18, 0.786, 0.864, 0.735, 0.925),
    ]
    sw_grid = []
    for ys, xb_, zb_, xt_, zt_ in sw_cols:
        sw_grid.append([
            Vector((xb_,                   ys, zb_)),
            Vector((lerp(xb_, xt_, 0.36) + 0.012, ys, lerp(zb_, zt_, 0.36))),
            Vector((lerp(xb_, xt_, 0.70) + 0.010, ys, lerp(zb_, zt_, 0.70))),
            Vector((xt_,                   ys, zt_)),
        ])
    loft_grid(bm_sw, sw_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_SideWindows", bm_sw, col_roof, mat_glass_tint, mirror=True, subsurf=1)

    # Gloss-Black Window Perimeter Trim, Beltline Weatherstrip, and B-Pillar Divider
    trim_pts = [
        (0.792, -0.48, 0.842),
        (0.796,  0.10, 0.852),
        (0.798,  0.70, 0.860),
        (0.792,  1.22, 0.866),
        (0.678,  0.96, 1.065),
        (0.582,  0.74, 1.202),
        (0.576,  0.38, 1.222),
        (0.582,  0.04, 1.216),
        (0.672, -0.22, 1.072),
        (0.768, -0.48, 0.865),
    ]
    build_tube("R129_SideWindowTrim", trim_pts, 0.011, col_roof, mat_gloss_blk, closed=True, mirror=True)

    # Thin vertical B-pillar divider between door glass and rear quarter glass (at Y ~ 0.64)
    b_div_pts = [
        (0.794, 0.65, 0.860),
        (0.730, 0.64, 0.985),
        (0.652, 0.63, 1.115),
        (0.584, 0.62, 1.212),
    ]
    build_tube("R129_BPillarDivider", b_div_pts, 0.013, col_roof, mat_gloss_blk, closed=False, mirror=True)

    # Windshield & Rear glass rubber seals
    ws_seal = [
        (0.0, -0.60, 0.868), (0.38, -0.59, 0.860), (0.74, -0.55, 0.842),
        (0.57, 0.04, 1.218), (0.0, 0.00, 1.236),
    ]
    build_tube("R129_WindshieldSeal", ws_seal, 0.010, col_roof, mat_gloss_blk, closed=False, mirror=True)

    rw_seal = [
        (0.0, 0.92, 1.205), (0.52, 0.90, 1.192), (0.66, 1.40, 0.892), (0.0, 1.43, 0.904),
    ]
    build_tube("R129_RearWindowSeal", rw_seal, 0.010, col_roof, mat_gloss_blk, closed=False, mirror=True)

    # ── 3. Front Fascia (Classic R129 Grille, Star, Rectangular Headlights, Fog Lights) ──
    # 3a. Grille recess backing
    bm_gr_bg = bmesh.new()
    add_box(bm_gr_bg, (0.0, -2.192, 0.562), (0.81, 0.055, 0.188), rot_deg=(-8, 0, 0), bevel=0.008)
    make_obj_bm("R129_GrilleBacking", bm_gr_bg, col_front, mat_matte_blk)

    # 3b. Chrome outer grille frame
    gr_frame_pts = [
        (0.0,   -2.214, 0.656),
        (0.395, -2.202, 0.654),
        (0.412, -2.208, 0.562),
        (0.392, -2.216, 0.472),
        (0.0,   -2.228, 0.470),
    ]
    build_tube("R129_GrilleFrame", gr_frame_pts, 0.011, col_front, mat_chrome, closed=False, mirror=True)

    # 3c. 5 Horizontal Chrome Grille Slats
    bm_slats = bmesh.new()
    for k in range(5):
        zs = lerp(0.492, 0.634, k / 4.0)
        ys = lerp(-2.222, -2.208, k / 4.0)
        # Slightly curved slat following nose planform
        s_grid = []
        for xs in (-0.395, -0.22, 0.0, 0.22, 0.395):
            y_curve = ys + (xs * xs) * 0.085
            s_grid.append([
                Vector((xs, y_curve - 0.010, zs + 0.0045)),
                Vector((xs, y_curve + 0.012, zs + 0.0045)),
                Vector((xs, y_curve + 0.012, zs - 0.0045)),
                Vector((xs, y_curve - 0.010, zs - 0.0045)),
            ])
        loft_grid(bm_slats, s_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_GrilleSlats", bm_slats, col_front, mat_chrome)

    # 3d. Iconic Large Front Grille Mercedes-Benz Star
    build_mercedes_star(
        "R129_FrontStar",
        center_pos=Vector((0.0, -2.230, 0.562)),
        radius=0.084,
        forward_vec=Vector((0.0, -1.0, 0.12)),
        col=col_front,
        ring_mat=mat_chrome,
        disc_mat=mat_gloss_blk,
    )

    # 3e. Small Hood Emblem above grille
    bm_hb_em = bmesh.new()
    g = bmesh.ops.create_cone(bm_hb_em, cap_ends=True, cap_tris=False, segments=24,
                              radius1=0.022, radius2=0.021, depth=0.006)
    bmesh.ops.transform(
        bm_hb_em,
        matrix=Matrix.Translation((0.0, -2.145, 0.695)) @ Matrix.Rotation(math.radians(-16), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_HoodEmblem", bm_hb_em, col_front, mat_chrome)

    # 3f. 1990s Rectangular Wrap-Around Headlights + Clear-Smoked Corner Indicators
    # Housing backing
    bm_hl_bg = bmesh.new()
    add_box(bm_hl_bg, (0.585, -2.155, 0.564), (0.315, 0.085, 0.174), rot_deg=(-8, 0, -10), bevel=0.012)
    make_obj_bm("R129_HeadlightHousing", bm_hl_bg, col_front, mat_matte_blk, mirror=True)

    # Dual chrome internal reflector bowls (inner fog/high-beam + outer main beam)
    bm_hl_ref = bmesh.new()
    for rx, ry, rz, rad_w, rad_h in (
        (0.495, -2.180, 0.564, 0.058, 0.058),
        (0.635, -2.155, 0.564, 0.068, 0.064),
    ):
        g = bmesh.ops.create_cone(bm_hl_ref, cap_ends=True, cap_tris=False, segments=28,
                                  radius1=rad_w, radius2=rad_w * 0.48, depth=0.045)
        bmesh.ops.scale(bm_hl_ref, vec=(1.0, rad_h / rad_w, 1.0), verts=g['verts'])
        bmesh.ops.transform(
            bm_hl_ref,
            matrix=Matrix.Translation((rx, ry, rz))
                   @ Matrix.Rotation(math.radians(-10), 4, 'Z')
                   @ Matrix.Rotation(math.radians(90), 4, 'X'),
            verts=g['verts']
        )
    # Chrome reflector bezel frame around bowls
    add_box(bm_hl_ref, (0.575, -2.170, 0.564), (0.285, 0.016, 0.148), rot_deg=(-8, 0, -10), bevel=0.008)
    make_obj_bm("R129_HeadlightReflectors", bm_hl_ref, col_front, mat_reflector, mirror=True)

    # Clear rectangular main glass lens (wrapping slightly)
    bm_hl_gl = bmesh.new()
    hl_cols = [
        (0.422, -2.208),
        (0.515, -2.200),
        (0.620, -2.182),
        (0.715, -2.152),
    ]
    hl_grid = []
    for xh, yh in hl_cols:
        hl_grid.append([
            Vector((xh, yh - 0.010, 0.478)),
            Vector((xh, yh - 0.014, 0.525)),
            Vector((xh, yh - 0.012, 0.605)),
            Vector((xh, yh - 0.004, 0.652)),
        ])
    loft_grid(bm_hl_gl, hl_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_HeadlightGlass", bm_hl_gl, col_front, mat_glass_clear, mirror=True, subsurf=1)

    # Wrap-around Corner Turn Signal Lens (classic R129 clear/smoked fender corner!)
    bm_turn = bmesh.new()
    turn_cols = [
        (0.712, -2.154),
        (0.778, -2.118),
        (0.822, -2.060),
        (0.848, -1.978),
        (0.858, -1.915),
    ]
    turn_grid = []
    for xt, yt in turn_cols:
        turn_grid.append([
            Vector((xt, yt, 0.484)),
            Vector((xt + 0.006, yt, 0.535)),
            Vector((xt + 0.006, yt, 0.605)),
            Vector((xt - 0.004, yt, 0.654)),
        ])
    loft_grid(bm_turn, turn_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_CornerTurnLens", bm_turn, col_front, mat_corner_lens, mirror=True, subsurf=1)

    # Dark trim frame around headlight & corner turn signal
    hl_trim_pts = [
        (0.420, -2.206, 0.476), (0.712, -2.152, 0.480), (0.855, -1.915, 0.484),
        (0.852, -1.915, 0.654), (0.712, -2.148, 0.652), (0.420, -2.198, 0.652),
    ]
    build_tube("R129_HeadlightTrim", hl_trim_pts, 0.006, col_front, mat_gloss_blk, closed=True, mirror=True)

    # 3g. Lower Front Bumper Wide Intake Opening + 2 Horizontal Pink Slats + Fog Lights
    bm_intake = bmesh.new()
    add_box(bm_intake, (0.0, -2.222, 0.228), (1.06, 0.045, 0.095), rot_deg=(0, 0, 0), bevel=0.010)
    make_obj_bm("R129_LowerIntakeRecess", bm_intake, col_front, mat_matte_blk)

    # 2 Horizontal Pink Slats across lower front intake (exact match to Front View!)
    bm_is = bmesh.new()
    for zs in (0.205, 0.248):
        s_grid = []
        for xs in (-0.52, -0.26, 0.0, 0.26, 0.52):
            yc = -2.238 + (xs * xs) * 0.075
            s_grid.append([
                Vector((xs, yc - 0.008, zs + 0.008)),
                Vector((xs, yc + 0.014, zs + 0.008)),
                Vector((xs, yc + 0.014, zs - 0.008)),
                Vector((xs, yc - 0.008, zs - 0.008)),
            ])
        loft_grid(bm_is, s_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_LowerIntakeSlats", bm_is, col_front, mat_pink)

    # Rectangular Integrated Fog Lights flanking the lower intake
    bm_fog_bg = bmesh.new()
    add_box(bm_fog_bg, (0.645, -2.165, 0.232), (0.175, 0.048, 0.076), rot_deg=(0, 0, -14), bevel=0.008)
    make_obj_bm("R129_FogHousing", bm_fog_bg, col_front, mat_matte_blk, mirror=True)

    bm_fog_ref = bmesh.new()
    add_box(bm_fog_ref, (0.648, -2.178, 0.232), (0.148, 0.018, 0.056), rot_deg=(0, 0, -14), bevel=0.006)
    make_obj_bm("R129_FogReflector", bm_fog_ref, col_front, mat_reflector, mirror=True)

    bm_fog_gl = bmesh.new()
    add_box(bm_fog_gl, (0.652, -2.188, 0.232), (0.156, 0.010, 0.062), rot_deg=(0, 0, -14), bevel=0.006)
    make_obj_bm("R129_FogGlass", bm_fog_gl, col_front, mat_glass_clear, mirror=True)

    # ── 4. Rear Fascia (Ridged Smoked-Purple Taillights, Wing Spoiler, Plate Pocket, Exhausts) ──
    # 4a. Classic R129 Corrugated/Ridged Smoked-Purple Taillights
    bm_tl_bg = bmesh.new()
    bm_tl_cells = bmesh.new()
    bm_tl_lens = bmesh.new()
    bm_tl_ridges = bmesh.new()

    # Taillight curved path wrapping from inner trunk edge (X=0.39) around corner to quarter side (Y=2.04)
    tl_cols = [
        (0.395, 2.226),
        (0.525, 2.216),
        (0.665, 2.196),
        (0.778, 2.156),
        (0.838, 2.095),
        (0.862, 2.020),
    ]
    # Backing shell
    bg_grid = []
    for xt, yt in tl_cols:
        bg_grid.append([
            Vector((xt, yt - 0.016, 0.545)),
            Vector((xt, yt - 0.016, 0.728)),
        ])
    loft_grid(bm_tl_bg, bg_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TaillightBacking", bm_tl_bg, col_rear, mat_tail_backing, mirror=True)

    # Internal segmented cells (classic 90s Mercedes grid look visible behind smoked purple lens)
    for row_idx, (z0, z1, m_idx) in enumerate([
        (0.556, 0.608, 0),  # lower red/purple tail band
        (0.614, 0.666, 1),  # middle reverse/turn band (lighter silver-purple)
        (0.672, 0.718, 0),  # upper dark smoked band
    ]):
        for seg_idx in range(3):
            x_a = lerp(0.415, 0.760, seg_idx / 3.0) + 0.008
            x_b = lerp(0.415, 0.760, (seg_idx + 1) / 3.0) - 0.008
            xm = 0.5 * (x_a + x_b)
            ym = 2.218 - ((xm - 0.39) ** 2) * 0.42
            add_box(bm_tl_cells, (xm, ym, 0.5 * (z0 + z1)), (x_b - x_a, 0.016, z1 - z0),
                    rot_deg=(0, 0, -10 * seg_idx), bevel=0.003, mat_idx=m_idx)
    make_obj_bm("R129_TaillightCells", bm_tl_cells, col_rear, [mat_tail_red_cell, mat_tail_clear_cell], mirror=True)

    # Smoked purple translucent outer lens with horizontal corrugated ribs!
    lens_grid = []
    for xt, yt in tl_cols:
        row_pts = []
        # 5 horizontal corrugation ridges (sawtooth/wave in Y/X outward normal)
        for k in range(19):
            fz = k / 18.0
            zz = lerp(0.545, 0.728, fz)
            # Corrugation wave
            wave = 0.008 * math.sin(fz * 5.0 * 2.0 * math.pi)
            nx = 0.35 if xt > 0.78 else 0.05
            ny = 0.95 if xt <= 0.78 else 0.55
            row_pts.append(Vector((xt + nx * wave, yt + 0.008 + ny * wave, zz)))
        lens_grid.append(row_pts)
    loft_grid(bm_tl_lens, lens_grid, closed_u=False, closed_v=False)
    make_obj_bm("R129_TaillightLens", bm_tl_lens, col_rear, mat_tail_purple, mirror=True, auto_smooth_deg=55)

    # Dark horizontal divider ridges + outer black bezel trim on taillights
    for rz in (0.545, 0.582, 0.618, 0.654, 0.690, 0.728):
        pts = [(xt + (0.006 if xt > 0.78 else 0.0), yt + 0.014, rz) for (xt, yt) in tl_cols]
        build_tube(f"R129_TailRidge_{int(rz*1000)}", pts, 0.0038, col_rear, mat_gloss_blk, closed=False, mirror=True)
    tl_border = [
        (0.394, 2.230, 0.544), (0.394, 2.230, 0.729),
        (0.864, 2.020, 0.729), (0.864, 2.020, 0.544),
    ]
    build_tube("R129_TaillightBorder", tl_border, 0.0055, col_rear, mat_gloss_blk, closed=True, mirror=True)

    # 4b. Rear Trunk License Plate Recess Pocket (trapezoidal body-color recess)
    bm_lp = bmesh.new()
    # Recessed dark shadow border + recessed pink inner plate panel
    add_box(bm_lp, (0.0, 2.220, 0.635), (0.43, 0.025, 0.165), rot_deg=(4, 0, 0), bevel=0.008)
    make_obj_bm("R129_PlatePocketShadow", bm_lp, col_rear, mat_seam_blk)

    bm_lp_in = bmesh.new()
    add_box(bm_lp_in, (0.0, 2.224, 0.635), (0.405, 0.018, 0.148), rot_deg=(4, 0, 0), bevel=0.006)
    make_obj_bm("R129_PlatePocketInner", bm_lp_in, col_rear, mat_pink)

    # 4c. Rear Chrome Mercedes-Benz Star + Trunk Keyhole
    build_mercedes_star(
        "R129_RearStar",
        center_pos=Vector((0.0, 2.234, 0.785)),
        radius=0.043,
        forward_vec=Vector((0.0, 1.0, 0.10)),
        col=col_rear,
        ring_mat=mat_chrome,
        disc_mat=None,
    )

    # Small circular trunk keyhole (right of center, near right taillight top-inner corner)
    bm_kh = bmesh.new()
    g = bmesh.ops.create_cone(bm_kh, cap_ends=True, cap_tris=False, segments=20,
                              radius1=0.014, radius2=0.013, depth=0.010)
    bmesh.ops.transform(
        bm_kh,
        matrix=Matrix.Translation((0.305, 2.226, 0.762)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_TrunkKeyhole", bm_kh, col_rear, mat_gloss_blk)

    # 4d. Dual Wide Oval Chrome Exhaust Tips + Lower Rear Valance Cutout Shadow
    bm_diff = bmesh.new()
    add_box(bm_diff, (0.0, 2.185, 0.148), (1.36, 0.085, 0.085), rot_deg=(0, 0, 0), bevel=0.015)
    make_obj_bm("R129_RearLowerValance", bm_diff, col_rear, mat_matte_blk)

    bm_ex_chr = bmesh.new()
    bm_ex_in = bmesh.new()
    # Mirrored right/left oval exhaust tip at X = ±0.535, Z = 0.165
    segs_ex = 32
    rx_ex, rz_ex = 0.072, 0.036
    ex_ring_stations = [
        (2.12, 1.00, 0.000),
        (2.21, 1.00, 0.000),
        (2.248, 0.99, 0.000),
        (2.252, 0.92, 0.000),
        (2.238, 0.86, 0.000),
        (2.14, 0.85, 0.000),
    ]
    ex_grid = []
    for ye, sc, _ in ex_ring_stations:
        row = []
        for i in range(segs_ex):
            a = 2 * math.pi * i / segs_ex
            # Slight slant cut matching rear bumper curvature
            y_slant = ye - 0.012 * math.cos(a)
            row.append(Vector((0.535 + rx_ex * sc * math.cos(a), y_slant, 0.165 + rz_ex * sc * math.sin(a))))
        ex_grid.append(row)
    loft_grid(bm_ex_chr, ex_grid, closed_u=False, closed_v=True)
    make_obj_bm("R129_ExhaustTips", bm_ex_chr, col_rear, mat_chrome, mirror=True, auto_smooth_deg=45)

    # Dark inner exhaust pipe plug
    g = bmesh.ops.create_cone(bm_ex_in, cap_ends=True, cap_tris=False, segments=24,
                              radius1=rx_ex * 0.84, radius2=rx_ex * 0.84, depth=0.04)
    bmesh.ops.scale(bm_ex_in, vec=(1.0, rz_ex / rx_ex, 1.0), verts=g['verts'])
    bmesh.ops.transform(
        bm_ex_in,
        matrix=Matrix.Translation((0.535, 2.18, 0.165)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
        verts=g['verts']
    )
    make_obj_bm("R129_ExhaustInteriors", bm_ex_in, col_rear, mat_matte_blk, mirror=True)

    # ── 5. Signature Rear Pedestal Wing Spoiler (Matches both Side & Rear Views!) ──
    bm_wing = bmesh.new()
    # Main horizontal airfoil blade spanning X = 0 to 0.72 (mirrored)
    w_xs = [0.0, 0.18, 0.36, 0.54, 0.67, 0.715]
    wing_grid = []
    for xw in w_xs:
        # Subtle planform sweep backward slightly toward center or straight classic 90s wing
        drop = (xw / 0.72) ** 2 * 0.012
        y_le = 1.885 + (xw / 0.72) ** 2 * 0.018
        y_te = 2.165 + (xw / 0.72) ** 2 * 0.012
        z_le = 1.032 - drop
        z_te = 1.062 - drop
        # 8-point airfoil cross-section
        wing_grid.append([
            Vector((xw, y_le,                 z_le)),
            Vector((xw, lerp(y_le, y_te, 0.22), z_le + 0.022)),
            Vector((xw, lerp(y_le, y_te, 0.60), lerp(z_le, z_te, 0.60) + 0.018)),
            Vector((xw, y_te,                 z_te + 0.005)),
            Vector((xw, y_te,                 z_te - 0.008)),
            Vector((xw, lerp(y_le, y_te, 0.60), lerp(z_le, z_te, 0.60) - 0.010)),
            Vector((xw, lerp(y_le, y_te, 0.22), z_le - 0.012)),
        ])
    loft_grid(bm_wing, wing_grid, closed_u=False, closed_v=True)

    # Thick sculpted outer endplates / side pedestals sweeping down to trunk edge
    ep_stations = [
        # (z, y_front, y_rear, x_in, x_out)
        (0.845, 1.72, 2.13, 0.675, 0.742),
        (0.915, 1.78, 2.15, 0.680, 0.740),
        (0.995, 1.84, 2.17, 0.685, 0.735),
        (1.060, 1.89, 2.18, 0.690, 0.730),
        (1.080, 1.94, 2.17, 0.695, 0.722),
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
    # Cap top of endplate
    top_ep = ep_stations[-1]
    add_box(bm_wing, (0.5 * (top_ep[3] + top_ep[4]), 0.5 * (top_ep[1] + top_ep[2]), top_ep[0] - 0.006),
            (top_ep[4] - top_ep[3], top_ep[2] - top_ep[1], 0.014), bevel=0.004)

    # Two inner vertical support struts (visible in Rear View!)
    add_box(bm_wing, (0.315, 1.995, 0.945), (0.044, 0.165, 0.185), rot_deg=(-8, 0, 0), bevel=0.008)

    make_obj_bm("R129_RearWingSpoiler", bm_wing, col_rear, mat_pink, mirror=True, subsurf=1)

    # ── 6. Side Details (Fender Strake Vents, Side Mirrors, Door Handles, Shutlines) ──
    # 6a. Front Fender Side Vent Recess + 2 Sharp Black Horizontal Slots (behind front wheel!)
    bm_vent_bg = bmesh.new()
    add_box(bm_vent_bg, (0.902, -0.805, 0.302), (0.036, 0.215, 0.072), rot_deg=(0, 0, 0), bevel=0.006)
    make_obj_bm("R129_FenderVentRecess", bm_vent_bg, col_details, mat_matte_blk, mirror=True)

    # Middle pink strake bar dividing the 2 horizontal black slots
    bm_vent_bar = bmesh.new()
    add_box(bm_vent_bar, (0.914, -0.805, 0.302), (0.022, 0.215, 0.018), bevel=0.004)
    make_obj_bm("R129_FenderVentStrake", bm_vent_bar, col_details, mat_pink, mirror=True)

    # Small rectangular chrome fender badge above/near front door seam (visible in Side Profile!)
    bm_badge = bmesh.new()
    add_box(bm_badge, (0.916, -0.925, 0.435), (0.012, 0.088, 0.024), bevel=0.003)
    make_obj_bm("R129_SideBadge", bm_badge, col_details, mat_chrome, mirror=True)

    # 6b. Classic 1990s Mercedes Aerodynamic Rectangular Side Mirrors
    bm_mir_stalk = bmesh.new()
    add_box(bm_mir_stalk, (0.815, -0.375, 0.875), (0.075, 0.095, 0.068), rot_deg=(0, 8, -15), bevel=0.008)
    make_obj_bm("R129_MirrorBase", bm_mir_stalk, col_details, mat_gloss_blk, mirror=True)

    bm_mir_cap = bmesh.new()
    # Sculpted tapered aerodynamic mirror housing
    m_stations = [
        (0.840, -0.385, 0.885, 0.056, 0.044),
        (0.910, -0.370, 0.900, 0.064, 0.054),
        (0.985, -0.348, 0.910, 0.060, 0.052),
        (1.032, -0.328, 0.912, 0.042, 0.036),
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
    # Cap outer tip
    add_box(bm_mir_cap, (1.028, -0.328, 0.912), (0.016, 0.065, 0.062), bevel=0.008)
    make_obj_bm("R129_SideMirrors", bm_mir_cap, col_details, mat_pink, mirror=True, subsurf=1)

    # Mirror glass face
    bm_mir_gl = bmesh.new()
    add_box(bm_mir_gl, (0.945, -0.312, 0.904), (0.145, 0.008, 0.082), rot_deg=(0, 0, -14), bevel=0.003)
    make_obj_bm("R129_MirrorGlass", bm_mir_gl, col_details, mat_chrome, mirror=True)

    # 6c. Flush 90s Mercedes Door Handles
    bm_dh_rec = bmesh.new()
    add_box(bm_dh_rec, (0.874, 0.455, 0.745), (0.022, 0.165, 0.046), bevel=0.006)
    make_obj_bm("R129_DoorHandleRecess", bm_dh_rec, col_details, mat_matte_blk, mirror=True)

    bm_dh_bar = bmesh.new()
    add_box(bm_dh_bar, (0.892, 0.455, 0.745), (0.024, 0.155, 0.032), bevel=0.006)
    make_obj_bm("R129_DoorHandles", bm_dh_bar, col_details, mat_pink, mirror=True)

    # 6d. Crisp Subtle Panel Shutlines (Door, Hood, Trunk, Sacco Cladding Line)
    # Door shutline (front vertical at Y=-0.56, bottom at Z=0.375, rear vertical at Y=0.64)
    door_seam_pts = [
        (0.860, -0.56, 0.835),
        (0.908, -0.56, 0.620),
        (0.906, -0.56, 0.375),
        (0.904, -0.56, 0.165),
        (0.908,  0.64, 0.165),
        (0.912,  0.64, 0.375),
        (0.908,  0.64, 0.620),
        (0.858,  0.64, 0.856),
    ]
    build_tube("R129_DoorShutline", door_seam_pts, 0.0032, col_details, mat_seam_blk, closed=False, mirror=True)

    # Hood shutline along top of front fender
    hood_seam = [
        (0.76, -0.56, 0.846), (0.77, -1.00, 0.818), (0.76, -1.45, 0.776),
        (0.73, -1.85, 0.728), (0.68, -2.14, 0.676), (0.42, -2.20, 0.664),
    ]
    build_tube("R129_HoodShutline", hood_seam, 0.0032, col_details, mat_seam_blk, closed=False, mirror=True)

    # Horizontal Sacco lower molding groove along door & quarters
    sacco_seam = [
        (0.914, -0.94, 0.375), (0.906, -0.50, 0.375),
        (0.905,  0.10, 0.375), (0.915,  0.64, 0.375), (0.922, 0.84, 0.375),
    ]
    build_tube("R129_SaccoMoldingLine", sacco_seam, 0.0035, col_details, mat_seam_blk, closed=False, mirror=True)

    # Trunk lid shutline
    trunk_seam = [
        (0.68, 1.50, 0.868), (0.66, 1.85, 0.860), (0.62, 2.15, 0.834),
        (0.39, 2.22, 0.730), (0.39, 2.22, 0.542), (0.0, 2.23, 0.538),
    ]
    build_tube("R129_TrunkShutline", trunk_seam, 0.0032, col_details, mat_seam_blk, closed=False, mirror=True)

    # Windshield wiper blade (classic single Mercedes monoblade wiper!)
    wiper_pts = [
        (0.0, -0.58, 0.878), (-0.18, -0.56, 0.888), (-0.42, -0.52, 0.902),
    ]
    build_tube("R129_MonoWiper", wiper_pts, 0.008, col_details, mat_gloss_blk, closed=False, mirror=False)

    # ── 7. Four Deep-Dish 5-Spoke Wheels with Lowered Negative Camber Stance ──
    # Track half-width calibrated so tires sit flush inside the lowered flared fenders
    X_TRACK_F = 0.798
    X_TRACK_R = 0.795
    build_wheel("Wheel_FL", -X_TRACK_F, Y_F_AXLE, Z_AXLE, -1, 0.252, R_TIRE, R_RIM, 4.5, col_wheels, wheel_mats)
    build_wheel("Wheel_FR", +X_TRACK_F, Y_F_AXLE, Z_AXLE, +1, 0.252, R_TIRE, R_RIM, 4.5, col_wheels, wheel_mats)
    build_wheel("Wheel_RL", -X_TRACK_R, Y_R_AXLE, Z_AXLE, -1, 0.282, R_TIRE, R_RIM, 5.2, col_wheels, wheel_mats)
    build_wheel("Wheel_RR", +X_TRACK_R, Y_R_AXLE, Z_AXLE, +1, 0.282, R_TIRE, R_RIM, 5.2, col_wheels, wheel_mats)

    # ── 8. Cabin Interior (Dashboard, Steering Wheel, Bucket Seats, Center Console) ──
    # Interior tub floor & rear bulkhead
    bm_itub = bmesh.new()
    add_box(bm_itub, (0.0, 0.25, 0.24), (1.36, 1.55, 0.08))
    add_box(bm_itub, (0.0, 0.10, 0.42), (0.28, 1.35, 0.34), bevel=0.025)   # center console tunnel
    add_box(bm_itub, (0.0, -0.42, 0.74), (1.42, 0.44, 0.24), bevel=0.035)  # dashboard
    add_box(bm_itub, (-0.34, -0.34, 0.84), (0.38, 0.24, 0.14), bevel=0.025)  # gauge binnacle
    add_box(bm_itub, (0.0, 1.02, 0.72), (1.32, 0.45, 0.24), bevel=0.025)   # rear parcel shelf
    make_obj_bm("R129_InteriorCabin", bm_itub, col_int, mat_interior)

    # Two Classic R129 Leather Seats (with bolsters & headrests visible through glass!)
    bm_seats = bmesh.new()
    for sz, loc, rx in (
        ((0.46, 0.48, 0.12), (0.36, 0.26, 0.40),   4),   # seat cushion
        ((0.44, 0.13, 0.56), (0.36, 0.52, 0.70), -20),   # seat backrest
        ((0.24, 0.10, 0.20), (0.36, 0.62, 1.02), -12),   # headrest
    ):
        add_box(bm_seats, loc, sz, rot_deg=(rx, 0, 0), bevel=0.025, bevel_segs=2)
    make_obj_bm("R129_Seats", bm_seats, col_int, mat_interior_mid, mirror=True, subsurf=1)

    # Steering wheel (Left-hand drive, X = -0.34)
    bm_sw = bmesh.new()
    sw_mt = Matrix.Translation((-0.34, -0.14, 0.79)) @ Matrix.Rotation(math.radians(66), 4, 'X')
    segs, r_segs = 32, 10
    rvs = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        row = []
        for j in range(r_segs):
            b = 2 * math.pi * j / r_segs
            rr = 0.170 + 0.018 * math.cos(b)
            row.append(bm_sw.verts.new(sw_mt @ Vector((rr * ca, rr * sa, 0.018 * math.sin(b)))))
        rvs.append(row)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(r_segs):
            nj = (j + 1) % r_segs
            bm_sw.faces.new((rvs[i][j], rvs[ni][j], rvs[ni][nj], rvs[i][nj]))
    # Center airbag pad
    g = bmesh.ops.create_cube(bm_sw, size=1.0)
    bmesh.ops.scale(bm_sw, vec=(0.14, 0.11, 0.05), verts=g['verts'])
    bmesh.ops.transform(bm_sw, matrix=sw_mt, verts=g['verts'])
    make_obj_bm("R129_SteeringWheel", bm_sw, col_int, mat_interior_mid)

    # Interior Rearview Mirror
    bm_irm = bmesh.new()
    add_box(bm_irm, (0.0, -0.06, 1.135), (0.21, 0.032, 0.052), bevel=0.008)
    make_obj_bm("R129_InteriorMirror", bm_irm, col_int, mat_gloss_blk)

    # ── 9. Clean Bright Studio Floor, Lighting & Safe Blender 3.6 EEVEE Setup ──
    bm_f = bmesh.new()
    bmesh.ops.create_grid(bm_f, x_segments=1, y_segments=1, size=28.0)
    make_obj_bm("Studio_Floor", bm_f, col_studio, mat_floor, mirror=False, subsurf=0, smooth=True)

    world = scene.world or bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.96, 0.96, 0.97, 1.0)
    bg.inputs['Strength'].default_value = 0.85

    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    ev = scene.eevee
    if hasattr(ev, 'use_gtao'):
        ev.use_gtao = True
        ev.gtao_distance = 0.65
    if hasattr(ev, 'use_ssr'):
        ev.use_ssr = False  # Crash-safe on Blender 3.6 Windows drivers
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

    add_area("Key_TopLongStrip",   (0.0,  0.0, 4.2), (0.0,  0.0, 0.65), 620, 2.2, 6.4, (1.0, 0.99, 0.98))
    add_area("Key_FrontLeftSoft",  (-4.2, -4.4, 2.2), (0.0, -0.4, 0.60), 420, 3.4, 1.8, (1.0, 0.99, 1.0))
    add_area("Fill_FrontRight",    ( 4.4, -3.8, 2.0), (0.0, -0.4, 0.55), 340, 3.2, 1.6, (1.0, 0.99, 0.98))
    add_area("Rim_RearRight",      ( 4.0,  4.2, 2.2), (0.0,  0.6, 0.65), 400, 3.2, 1.6, (0.98, 0.99, 1.0))
    add_area("Rim_RearLeft",       (-4.0,  4.2, 2.2), (0.0,  0.6, 0.65), 340, 3.2, 1.6, (1.0, 0.98, 0.99))

    cam_d = bpy.data.cameras.new("Camera")
    cam_d.lens = 65
    cam = bpy.data.objects.new("Camera", cam_d)
    col_studio.objects.link(cam)
    scene.camera = cam
    cam_pos = Vector((-4.6, -4.6, 1.22))
    cam_tgt = Vector((0.0, -0.05, 0.56))
    cam.location = cam_pos
    cam.rotation_euler = (cam_tgt - cam_pos).to_track_quat('-Z', 'Y').to_euler()

    if save_path:
        os.makedirs(os.path.dirname(save_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_path)
    print(f"SL R129 built! Total objects: {len(bpy.data.objects)}")


if __name__ == "__main__":
    out_blend = r"c:\Users\GABI\Documents\Gta casabo\assets\models\mercedes_sl_r129.blend"
    build_sl_r129(out_blend)
