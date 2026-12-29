"""
Part 2: 2025/2026 Ducati Panigale V4 S (7th Gen) Sculpted Aero Bodywork —
Carbon Front Fender, 916/MotoGP-Inspired Nose Fairing with Recessed Twin Headlight Pods
& Double-V LED DRLs, Integrated Body-Color Biplane Winglets, Side Fairings with Dual
Shark-Gill Extraction Vents & Belly Pan, Sculpted 17L V4 Fuel Tank, Alcantara Race Seat,
Hollow-Vent Solo Tail Cowl & Carbon Rear Hugger.
"""
import math
import bpy
import bmesh
from mathutils import Vector

from build_part1_chassis import (
    FRONT_Y, FRONT_Z, FRONT_R, REAR_Y, REAR_Z, REAR_R,
    pchip, smoothstep, finish_mesh, apply_side_livery_uv,
    add_cylinder, add_box, create_tube_along_points
)


def smooth_open_boundaries(bm, iters=3, factor=0.45):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015)
    for _ in range(iters):
        moves = {}
        for v in bm.verts:
            if not v.is_boundary:
                continue
            nbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nbrs) == 2:
                avg = (nbrs[0].co + nbrs[1].co) * 0.5
                new_co = v.co.lerp(avg, factor)
                if abs(v.co.x) < 0.003:
                    new_co.x = 0.0
                moves[v] = new_co
        for v, co in moves.items():
            v.co = co


def apply_subsurf_solidify(ob, thick=0.006, sub_levels=1, apply_uv_after=False):
    if sub_levels > 0:
        sub = ob.modifiers.new("Subsurf", 'SUBSURF')
        sub.levels = sub_levels
        sub.render_levels = sub_levels
    if thick > 0.0:
        sol = ob.modifiers.new("Solidify", 'SOLIDIFY')
        sol.thickness = thick
        sol.offset = -1.0
        sol.use_even_offset = True
        sol.use_rim = True
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for mod in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass
    ob.select_set(False)
    for p in ob.data.polygons:
        p.use_smooth = True
    if apply_uv_after:
        apply_side_livery_uv(ob)


# ==============================================================================
#  1. Carbon Fiber Front Fender (hugs 17" Pirelli front tire + fork guards)
# ==============================================================================
def build_front_fender(col, mats):
    bm = bmesh.new()
    r_base = FRONT_R + 0.015
    n_arc = 22
    n_w = 13
    ang_start = math.radians(30.0)
    ang_end = math.radians(150.0)

    grid = []
    for i in range(n_arc + 1):
        t = i / float(n_arc)
        ang = ang_start + t * (ang_end - ang_start)
        half_w = pchip([
            (0.00, 0.060),
            (0.18, 0.074),
            (0.45, 0.084),
            (0.70, 0.088),
            (0.90, 0.076),
            (1.00, 0.056),
        ], t)
        skirt_drop = pchip([
            (0.00, 0.020),
            (0.28, 0.044),
            (0.55, 0.088),
            (0.76, 0.092),
            (1.00, 0.038),
        ], t)
        cy = -math.cos(ang)
        cz =  math.sin(ang)

        row = []
        for j in range(n_w):
            u = (j / float(n_w - 1)) * 2.0 - 1.0
            au = abs(u)
            x = u * half_w
            r_local = r_base - (au ** 2.2) * skirt_drop
            # Sharp Ducati central aero ridge
            r_local += 0.006 * math.exp(-((au / 0.24) ** 2))
            y = FRONT_Y + cy * r_local
            z = FRONT_Z + cz * r_local
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for i in range(n_arc):
        for j in range(n_w - 1):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))

    ob = finish_mesh(bm, "Front_Fender_Carbon", col, mat=mats['Mat_Carbon'], smooth=True)
    apply_subsurf_solidify(ob, thick=0.005, sub_levels=1, apply_uv_after=False)
    return ob


# ==============================================================================
#  2. 2025/2026 Panigale V4 Nose Fairing + Twin Recessed LED Headlights & Double-V DRLs
# ==============================================================================
def build_nose_fairing_and_lights(col, mats):
    bm = bmesh.new()
    n_u = 28
    n_v = 34

    # Wide, predatory, flatter 7th-Gen Panigale V4 nose (inspired by 916 + Desmosedici GP)
    y_pts = [
        (0.00, -0.920),
        (0.12, -0.895),
        (0.28, -0.840),
        (0.50, -0.735),
        (0.72, -0.595),
        (0.88, -0.475),
        (1.00, -0.365),
    ]
    z_top_pts = [
        (0.00, 0.725),
        (0.10, 0.790),
        (0.26, 0.858),
        (0.48, 0.922),
        (0.72, 0.942),
        (0.88, 0.905),
        (1.00, 0.848),
    ]
    z_bot_pts = [
        (0.00, 0.675),
        (0.18, 0.642),
        (0.40, 0.630),
        (0.68, 0.652),
        (0.88, 0.675),
        (1.00, 0.705),
    ]
    hw_pts = [
        (0.00, 0.088),
        (0.12, 0.165),
        (0.28, 0.228),
        (0.50, 0.256),
        (0.72, 0.258),
        (0.88, 0.238),
        (1.00, 0.205),
    ]

    grid = []
    for i in range(n_u + 1):
        tu = i / float(n_u)
        y_base = pchip(y_pts, tu)
        z_top = pchip(z_top_pts, tu)
        z_bot = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)

        row = []
        for j in range(n_v + 1):
            tv = (j / float(n_v)) * 2.0 - 1.0
            av = abs(tv)
            ang = av * (math.pi * 0.56)

            x = math.copysign(hw * (math.sin(ang) ** 0.85), tv)
            z_frac = (math.cos(ang) + 0.16) / 1.16
            z = z_bot + (z_top - z_bot) * max(0.0, min(1.0, z_frac))

            # Aggressive swept-back Ducati V-planform
            y = y_base + (av ** 1.65) * (0.165 * (1.0 - 0.50 * tu))

            # Sharp horizontal predatory brow overhanging twin recessed headlights!
            brow = math.exp(-(((av - 0.42) / 0.28) ** 2)) * math.exp(-(((tu - 0.14) / 0.11) ** 2))
            z += 0.018 * brow
            y -= 0.026 * brow

            # Central sculpted nose crease running up to windscreen
            spine = math.exp(-((av / 0.12) ** 2)) * (1.0 - smoothstep(0.25, 0.42, tu))
            z += 0.010 * spine

            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for i in range(n_u):
        tu_m = (i + 0.5) / float(n_u)
        for j in range(n_v):
            tv_m = ((j + 0.5) / float(n_v)) * 2.0 - 1.0
            av_m = abs(tv_m)
            # 1) Windscreen cutout behind nose brow
            ws_half = pchip([(0.28, 0.0), (0.42, 0.36), (0.68, 0.46), (1.00, 0.52)], tu_m)
            if tu_m > 0.30 and av_m < ws_half:
                continue
            # 2) Clean wide lower front visor opening under the predatory red eyebrow (no jagged corners!)
            if tu_m < 0.13 and av_m < 0.72:
                continue
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))

    smooth_open_boundaries(bm, iters=4, factor=0.45)
    ob_nose = finish_mesh(bm, "Nose_Fairing", col, mat=mats['Mat_Ducati_Red'], smooth=True)
    apply_subsurf_solidify(ob_nose, thick=0.006, sub_levels=1, apply_uv_after=False)

    # --- Sculpted Recessed Dark Headlight Visor, Central Red Nose Divider, Twin Projectors & Double-V LED DRLs ---
    bm_hl = bmesh.new()
    # 0: Dark Intake/Headlight Cavity, 1: White LED DRL, 2: Gloss Dark Projector Optic, 3: Carbon Chin Lip, 4: Ducati Red Bridge
    mat_hl = [mats['Mat_Dark_Cavity'], mats['Mat_LED_DRL'], mats['Mat_Headlight_Glass'], mats['Mat_Carbon'], mats['Mat_Ducati_Red']]

    # Contoured dark inner headlight visor curved cleanly INSIDE the nose width (never poking out sides!)
    visor_pts = [
        (-0.185, -0.785, 0.728),
        (-0.125, -0.842, 0.732),
        ( 0.000, -0.868, 0.735),
        ( 0.125, -0.842, 0.732),
        ( 0.185, -0.785, 0.728),
    ]
    create_tube_along_points(bm_hl, visor_pts, [(0.026, 0.056), (0.030, 0.068), (0.032, 0.072), (0.030, 0.068), (0.026, 0.056)],
                             segs=16, mat_idx=0)
    # Upper dark inner cowl seal closing the arch cleanly up under the red nose brow (zero see-through gap!)
    seal_pts = [
        (-0.160, -0.780, 0.795),
        (-0.085, -0.822, 0.808),
        ( 0.000, -0.838, 0.812),
        ( 0.085, -0.822, 0.808),
        ( 0.160, -0.780, 0.795),
    ]
    create_tube_along_points(bm_hl, seal_pts, [(0.024, 0.038), (0.028, 0.044), (0.030, 0.046), (0.028, 0.044), (0.024, 0.038)],
                             segs=12, mat_idx=0)
    # Sleek painted Ducati Red central beak bridge splitting the twin headlight eyes cleanly from brow to chin!
    bridge_pts = [
        (0.0, -0.870, 0.828),
        (0.0, -0.898, 0.782),
        (0.0, -0.896, 0.734),
        (0.0, -0.880, 0.690),
    ]
    create_tube_along_points(bm_hl, bridge_pts, [(0.032, 0.018), (0.024, 0.017), (0.018, 0.015), (0.014, 0.012)], segs=10, mat_idx=4)
    # Sleek tapered carbon lower chin ram-air splitter tucked under nose beak
    chin_pts = [
        (-0.145, -0.775, 0.668),
        (-0.085, -0.850, 0.662),
        ( 0.000, -0.875, 0.660),
        ( 0.085, -0.850, 0.662),
        ( 0.145, -0.775, 0.668),
    ]
    create_tube_along_points(bm_hl, chin_pts, [(0.010, 0.008), (0.014, 0.009), (0.016, 0.009), (0.014, 0.009), (0.010, 0.008)],
                             segs=10, mat_idx=3)

    for s in (-1, 1):
        # Twin sleek dark-gloss LED projector lenses recessed cleanly inside each eye socket
        add_cylinder(bm_hl, (s * 0.072, -0.870, 0.720), (s * 0.068, -0.835, 0.722), 0.020, 0.018, segs=18, cap=True, mat_idx=2)
        add_cylinder(bm_hl, (s * 0.128, -0.844, 0.724), (s * 0.122, -0.810, 0.726), 0.018, 0.016, segs=18, cap=True, mat_idx=2)

        # SIGNATURE 2025/2026 PANIGALE V4 DOUBLE-V WHITE LED DRL EYEBROW BLADES!
        # Bold razor-sharp upper swept eyebrow blade right beneath the red nose brow
        drl_outer = [
            (s * 0.026, -0.896, 0.736),
            (s * 0.074, -0.884, 0.746),
            (s * 0.132, -0.854, 0.758),
            (s * 0.182, -0.808, 0.772),
        ]
        create_tube_along_points(bm_hl, drl_outer, [(0.0062, 0.0044)] * 4, segs=10, mat_idx=1)

        # Crisp lower inner V-slash DRL blade completing the unmistakable 2025 Panigale V4 glare!
        drl_inner = [
            (s * 0.032, -0.892, 0.706),
            (s * 0.082, -0.878, 0.698),
            (s * 0.134, -0.850, 0.708),
            (s * 0.176, -0.812, 0.726),
        ]
        create_tube_along_points(bm_hl, drl_inner, [(0.0052, 0.0038)] * 4, segs=10, mat_idx=1)

    ob_hl = finish_mesh(bm_hl, "Headlights_And_DoubleV_DRL", col, mat=mat_hl, smooth=True)
    return ob_nose, ob_hl


# ==============================================================================
#  3. 2025/2026 Panigale V4 SIGNATURE: Integrated Body-Color Biplane Winglets!
# ==============================================================================
def build_integrated_biplane_winglets(col, mats):
    """
    The 7th-Gen 2025/2026 Panigale V4 integrates sleek Ducati-Red biplane winglets
    directly into the upper-front fairing cheeks with carbon inner aero endplates.
    """
    bm = bmesh.new()
    # 0: Ducati Red Wing Profiles, 1: Carbon Inner Flow Vanes / Endplate
    mat_list = [mats['Mat_Ducati_Red'], mats['Mat_Carbon']]

    def build_airfoil_wing(side, root_y, root_z, span, sweep_y, drop_z, chord_root, chord_tip, thick, mat_idx):
        n_span = 12
        n_prof = 14
        rings = []
        for i in range(n_span + 1):
            t = i / float(n_span)
            # Smoothly curve span outward then subtly curl down at wingtip (MotoGP biplane loop!)
            x_root = side * 0.215
            x = x_root + side * (span * math.sin(t * math.pi * 0.52))
            y_le = root_y + sweep_y * (t ** 1.15)
            z_le = root_z + drop_z * (t ** 1.45)
            chord = chord_root + (chord_tip - chord_root) * t
            th = thick * (1.0 - 0.35 * t)
            # Negative angle of attack (-11 deg) for real high-speed front downforce!
            aoa = math.radians(-11.0 - 4.0 * t)
            ca, sa = math.cos(aoa), math.sin(aoa)

            ring = []
            for j in range(n_prof):
                ang = 2.0 * math.pi * j / float(n_prof)
                # NACA-like cambered airfoil coordinates along local chord (u in 0..1)
                u = 0.5 * (1.0 - math.cos(ang))
                camber = 0.010 * math.sin(u * math.pi)
                # Teardrop thickness distribution
                yt = th * (math.sin(ang) * (1.0 - 0.52 * u))
                ly = u * chord
                lz = camber + yt
                # Apply pitch AoA
                wy = y_le + ly * ca - lz * sa
                wz = z_le + ly * sa + lz * ca
                ring.append(bm.verts.new((x, wy, wz)))
            rings.append(ring)

        for i in range(n_span):
            for j in range(n_prof):
                j1 = (j + 1) % n_prof
                if side > 0:
                    f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
                else:
                    f = bm.faces.new((rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j]))
                f.material_index = mat_idx
        f0 = bm.faces.new(list(reversed(rings[0])) if side > 0 else rings[0])
        f0.material_index = mat_idx
        f1 = bm.faces.new(rings[-1] if side > 0 else list(reversed(rings[-1])))
        f1.material_index = mat_idx

    for s in (-1, 1):
        # Upper primary Ducati Red wing element (flowing flush out of upper nose cheek!)
        build_airfoil_wing(
            side=s, root_y=-0.765, root_z=0.708,
            span=0.105, sweep_y=0.140, drop_z=-0.036,
            chord_root=0.175, chord_tip=0.105, thick=0.014, mat_idx=0
        )
        # Lower secondary biplane Ducati Red wing element tucked cleanly beneath!
        build_airfoil_wing(
            side=s, root_y=-0.725, root_z=0.646,
            span=0.095, sweep_y=0.125, drop_z=-0.018,
            chord_root=0.155, chord_tip=0.095, thick=0.012, mat_idx=0
        )
        # Sculpted vertical wingtip endplate joining upper & lower biplane wings cleanly!
        end_pts = [
            (s * 0.314, -0.595, 0.674),
            (s * 0.316, -0.580, 0.650),
            (s * 0.305, -0.575, 0.625),
        ]
        create_tube_along_points(bm, end_pts, [(0.007, 0.048), (0.007, 0.050), (0.007, 0.044)], segs=10, mat_idx=0)
        # Inner dark carbon aero splitter vane inside the biplane channel
        add_box(bm, (s * 0.268, -0.630, 0.662), (0.006, 0.098, 0.056), rot_euler=(0.12, s * 0.08, -s * 0.22), bevel=0.001, mat_idx=1)

    ob = finish_mesh(bm, "Integrated_Biplane_Winglets", col, mat=mat_list, smooth=True)
    apply_subsurf_solidify(ob, thick=0.0, sub_levels=1, apply_uv_after=False)
    return ob


# ==============================================================================
#  4. Side Fairings & Lower Belly Pan (with Signature Dual Shark-Gill Extraction Vents!)
# ==============================================================================
def build_side_fairings_and_belly(col, mats):
    bm = bmesh.new()
    n_u = 36
    n_v = 26

    for side in (-1, 1):
        grid = []
        for j in range(n_v + 1):
            tv = j / float(n_v)  # 0=bottom belly keel (X=0), 1=upper fairing top edge

            y_front = pchip([
                (0.00, -0.455),
                (0.16, -0.485),
                (0.35, -0.535),
                (0.58, -0.605),
                (0.80, -0.690),
                (0.92, -0.755),
                (1.00, -0.790),
            ], tv)

            y_rear = pchip([
                (0.00,  0.295),
                (0.14,  0.275),
                (0.28,  0.215),
                (0.42,  0.095),
                (0.58, -0.025),
                (0.76, -0.135),
                (0.90, -0.225),
                (1.00, -0.320),
            ], tv)

            z_front = pchip([
                (0.00, 0.162),
                (0.18, 0.182),
                (0.36, 0.275),
                (0.58, 0.435),
                (0.80, 0.595),
                (0.92, 0.672),
                (1.00, 0.712),
            ], tv)

            z_rear = pchip([
                (0.00, 0.142),
                (0.18, 0.162),
                (0.36, 0.258),
                (0.58, 0.420),
                (0.80, 0.600),
                (0.92, 0.692),
                (1.00, 0.745),
            ], tv)

            x_base = pchip([
                (0.00, 0.000),
                (0.08, 0.082),
                (0.18, 0.148),
                (0.32, 0.194),
                (0.52, 0.228),
                (0.72, 0.246),
                (0.88, 0.244),
                (1.00, 0.215),
            ], tv)

            row = []
            for i in range(n_u + 1):
                tu = i / float(n_u)
                y = y_front + tu * (y_rear - y_front)
                z = z_front + tu * (z_rear - z_front)

                bulge = pchip([
                    (0.00, 0.78),
                    (0.18, 0.95),
                    (0.45, 1.04),
                    (0.75, 0.98),
                    (0.92, 0.87),
                    (1.00, 0.74),
                ], tu)
                if j == 0:
                    x = 0.0
                else:
                    x = side * (x_base * bulge)
                    # Crisp Panigale V4 horizontal aero shoulder crease
                    crease = 0.012 * math.exp(-(((tv - 0.66) / 0.12) ** 2)) * math.sin(tu * math.pi)
                    x += side * crease
                    # Subtle lower belly intake undercut
                    undercut = 0.010 * math.exp(-(((tv - 0.26) / 0.10) ** 2)) * math.sin(tu * math.pi)
                    x -= side * undercut

                if tv < 0.20:
                    z += 0.008 * math.sin(tu * math.pi) * (1.0 - tv / 0.20)

                row.append(bm.verts.new((x, y, z)))
            grid.append(row)

        # Build faces while cutting out signature 2025 Panigale V4 dual horizontal shark-gill vents!
        for j in range(n_v):
            tv_m = (j + 0.5) / float(n_v)
            for i in range(n_u):
                v00, v01 = grid[j][i], grid[j][i + 1]
                v11, v10 = grid[j + 1][i + 1], grid[j + 1][i]
                ym = 0.25 * (v00.co.y + v01.co.y + v11.co.y + v10.co.y)
                zm = 0.25 * (v00.co.z + v01.co.z + v11.co.z + v10.co.z)

                # Upper shark-gill extraction slot
                dy1 = (ym - (-0.235)) / 0.095
                dz1 = (zm - 0.525) / 0.032
                ry1 = dy1 * 0.94 + dz1 * 0.34
                rz1 = -dy1 * 0.34 + dz1 * 0.94
                if (ry1 * ry1 + rz1 * rz1) < 0.85 and tv_m > 0.42:
                    continue

                # Lower parallel shark-gill extraction slot
                dy2 = (ym - (-0.205)) / 0.088
                dz2 = (zm - 0.435) / 0.030
                ry2 = dy2 * 0.94 + dz2 * 0.34
                rz2 = -dy2 * 0.34 + dz2 * 0.94
                if (ry2 * ry2 + rz2 * rz2) < 0.85 and tv_m > 0.34:
                    continue

                if side > 0:
                    bm.faces.new((v00, v01, v11, v10))
                else:
                    bm.faces.new((v00, v10, v11, v01))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    for _ in range(4):
        moves = {}
        for v in bm.verts:
            if not v.is_boundary:
                continue
            if -0.36 < v.co.y < -0.10 and 0.37 < v.co.z < 0.59:
                nbrs = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                if len(nbrs) == 2:
                    moves[v] = v.co.lerp((nbrs[0].co + nbrs[1].co) * 0.5, 0.48)
        for v, co in moves.items():
            v.co = co

    ob = finish_mesh(bm, "Side_Fairings_BellyPan", col, mat=mats['Mat_Ducati_Livery_Pair'], smooth=True)
    apply_subsurf_solidify(ob, thick=0.006, sub_levels=1, apply_uv_after=True)

    # Dark inner louvered heat-extractor fins tucked inside the shark-gill cutouts
    bm_v = bmesh.new()
    for s in (-1, 1):
        for vz, vy in [(0.525, -0.235), (0.435, -0.205)]:
            add_box(bm_v, (s * 0.195, vy, vz), (0.042, 0.165, 0.044), rot_euler=(0.30, 0, 0), bevel=0.003, mat_idx=0)
            for k in range(3):
                add_box(bm_v, (s * 0.212, vy - 0.04 + k * 0.04, vz), (0.016, 0.006, 0.048),
                        rot_euler=(0.25, 0, s * 0.35), bevel=0.001, mat_idx=1)
    ob_v = finish_mesh(bm_v, "Fairing_SharkGill_Vents", col, mat=[mats['Mat_Dark_Cavity'], mats['Mat_Carbon']], smooth=True)
    return ob, ob_v


# ==============================================================================
#  5. Muscular 17L 2025/2026 Panigale V4 Fuel Tank + Knee Grips + CNC Fuel Cap
# ==============================================================================
def build_fuel_tank(col, mats):
    bm = bmesh.new()
    n_u = 28
    n_v = 28
    y_start, y_end = -0.39, 0.19

    # Iconic high sculpted 2025 Panigale V4 fuel tank with flat MotoGP helmet-tuck top & sharp tail slope
    z_top_pts = [
        (0.00, 0.875),
        (0.14, 0.942),
        (0.32, 0.992),
        (0.50, 1.005),
        (0.68, 0.968),
        (0.84, 0.885),
        (0.95, 0.822),
        (1.00, 0.790),
    ]
    z_bot_pts = [
        (0.00, 0.780),
        (0.25, 0.755),
        (0.55, 0.735),
        (0.82, 0.730),
        (1.00, 0.740),
    ]
    hw_pts = [
        (0.00, 0.095),
        (0.14, 0.158),
        (0.34, 0.198),
        (0.52, 0.202),
        (0.72, 0.172),
        (0.88, 0.125),
        (1.00, 0.088),
    ]

    rings = []
    for i in range(n_u + 1):
        tu = i / float(n_u)
        y = y_start + tu * (y_end - y_start)
        zt = pchip(z_top_pts, tu)
        zb = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)
        zc = 0.5 * (zt + zb)
        hz = 0.5 * (zt - zb)

        ring = []
        for j in range(n_v):
            ang = 2.0 * math.pi * j / float(n_v)
            sx = math.sin(ang)
            cz = math.cos(ang)

            if cz >= 0:
                x = math.copysign((abs(sx) ** 0.80) * hw, sx)
                z = zc + (cz ** 0.84) * hz
            else:
                x = math.copysign((abs(sx) ** 0.92) * hw * 0.90, sx)
                z = zc - (abs(cz) ** 0.76) * hz

            # Signature 2025 V4 deep sculpted rider knee-lock cutouts on rear flanks!
            knee_u = smoothstep(0.38, 0.58, tu) * (1.0 - smoothstep(0.88, 1.00, tu))
            knee_v = math.exp(-(((abs(sx) - 0.86) / 0.24) ** 2)) * math.exp(-(((cz + 0.08) / 0.42) ** 2))
            x -= math.copysign(0.028 * knee_u * knee_v, sx)

            # Iconic Ducati MotoGP helmet-tuck flat depression on top-center + twin muscular upper ridges
            top_ridge = math.exp(-(((abs(sx) - 0.52) / 0.18) ** 2)) * max(0.0, cz) * math.sin(tu * math.pi)
            z += 0.011 * top_ridge
            helmet_tuck = math.exp(-((abs(sx) / 0.30) ** 2)) * max(0.0, cz) * smoothstep(0.28, 0.48, tu) * (1.0 - smoothstep(0.68, 0.86, tu))
            z -= 0.010 * helmet_tuck

            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(n_u):
        for j in range(n_v):
            j1 = (j + 1) % n_v
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    ob_tank = finish_mesh(bm, "Fuel_Tank", col, mat=mats['Mat_Ducati_Red'], smooth=True)
    apply_subsurf_solidify(ob_tank, thick=0.0, sub_levels=1, apply_uv_after=False)

    # Flush CNC Billet Black/Silver Fuel Cap + Black Tank Front Airbox Cover + Grip Pads
    bm_acc = bmesh.new()
    # 0: Dark Anthracite / Black CNC, 1: Billet Silver Bolts/Ring, 2: Grip Rubber
    cap_c = Vector((0.0, -0.175, 0.992))
    add_cylinder(bm_acc, cap_c + Vector((0, 0, -0.012)), cap_c + Vector((0, 0, 0.006)), 0.048, 0.046, segs=28, cap=True, mat_idx=0)
    add_cylinder(bm_acc, cap_c + Vector((0, 0, 0.004)), cap_c + Vector((0, 0, 0.009)), 0.032, 0.030, segs=24, cap=True, mat_idx=1)
    for k in range(6):
        th = 2.0 * math.pi * k / 6.0
        bx, by = math.cos(th) * 0.039, math.sin(th) * 0.039
        add_cylinder(bm_acc, cap_c + Vector((bx, by, 0.004)), cap_c + Vector((bx, by, 0.0085)), 0.0032, 0.0032, segs=6, cap=True, mat_idx=1)

    # Satin-black sculpted under-tank / airbox side infill panels bridging tank, frame & seat seamlessly!
    for s in (-1, 1):
        infill_pts = [
            (s * 0.135, -0.26, 0.765),
            (s * 0.138, -0.06, 0.742),
            (s * 0.118,  0.12, 0.755),
            (s * 0.105,  0.26, 0.775),
        ]
        create_tube_along_points(bm_acc, infill_pts, [(0.016, 0.036), (0.018, 0.042), (0.018, 0.040), (0.015, 0.030)],
                                 segs=10, mat_idx=0)
        # Flush black race tank grip pads hugging concave knee pockets cleanly
        add_box(bm_acc, (s * 0.126, 0.040, 0.832), (0.012, 0.145, 0.056),
                rot_euler=(-0.22, s * 0.24, -s * 0.26), bevel=0.004, mat_idx=2)

    ob_acc = finish_mesh(bm_acc, "Fuel_Tank_Cap_And_Grips", col,
                         mat=[mats['Mat_Plastic_Black'], mats['Mat_Alloy_Bright'], mats['Mat_Grip_Rubber']], smooth=True)
    return ob_tank, ob_acc


# ==============================================================================
#  6. Alcantara Race Seat + Upswept Hollow-Vent Solo Tail Cowl + Split LED Taillight
# ==============================================================================
def build_seat_and_tail(col, mats):
    # --- A) Perforated Alcantara Race Seat (850 mm seat height) ---
    bm_s = bmesh.new()
    n_u = 18
    n_v = 20
    y0, y1 = 0.11, 0.49
    rings = []
    for i in range(n_u + 1):
        tu = i / float(n_u)
        y = y0 + tu * (y1 - y0)
        z_top = pchip([(0.0, 0.815), (0.25, 0.835), (0.55, 0.850), (0.85, 0.865), (1.0, 0.892)], tu)
        z_bot = pchip([(0.0, 0.745), (0.50, 0.765), (1.0, 0.815)], tu)
        hw = pchip([(0.0, 0.088), (0.30, 0.125), (0.65, 0.132), (0.90, 0.116), (1.0, 0.095)], tu)
        zc = 0.5 * (z_top + z_bot)
        hz = 0.5 * (z_top - z_bot)
        ring = []
        for j in range(n_v):
            ang = 2.0 * math.pi * j / float(n_v)
            sx, cz = math.sin(ang), math.cos(ang)
            x = math.copysign((abs(sx) ** 0.78) * hw, sx)
            z = zc + math.copysign((abs(cz) ** 0.78) * hz, cz)
            ring.append(bm_s.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(n_u):
        for j in range(n_v):
            j1 = (j + 1) % n_v
            bm_s.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
    bm_s.faces.new(list(reversed(rings[0])))
    bm_s.faces.new(rings[-1])

    ob_seat = finish_mesh(bm_s, "Rider_Race_Seat", col, mat=mats['Mat_Seat'], smooth=True)
    apply_subsurf_solidify(ob_seat, thick=0.0, sub_levels=1, apply_uv_after=False)

    # --- B) Upswept Panigale V4 Hollow-Vent Solo Tail Cowl ---
    bm_t = bmesh.new()
    # Build two sculpted Ducati-Red outer aero tail wings flanking a recessed central spine
    # to create the signature Ducati Panigale pass-through hollow tail tunnels!
    for s in (-1, 1):
        n_tu = 20
        n_tv = 14
        wing_rings = []
        for i in range(n_tu + 1):
            tu = i / float(n_tu)
            y = 0.42 + tu * (1.03 - 0.42)
            # Outer flank sweeps cleanly inward to sharp needle tail tip
            x_out = s * pchip([(0.0, 0.134), (0.28, 0.146), (0.60, 0.122), (0.85, 0.072), (1.0, 0.022)], tu)
            # Inner edge leaves an open hollow aero tunnel between X=0.032 and X=0.088 in mid-tail!
            x_in = s * pchip([(0.0, 0.072), (0.25, 0.078), (0.55, 0.068), (0.82, 0.038), (1.0, 0.004)], tu)
            z_top = pchip([(0.0, 0.882), (0.25, 0.940), (0.58, 0.985), (0.85, 1.005), (1.0, 0.995)], tu)
            z_bot = pchip([(0.0, 0.785), (0.30, 0.845), (0.65, 0.905), (0.88, 0.948), (1.0, 0.972)], tu)

            xc = 0.5 * (x_out + x_in)
            hx = max(0.008, abs(x_out - x_in) * 0.5)
            zc = 0.5 * (z_top + z_bot)
            hz = max(0.008, (z_top - z_bot) * 0.5)

            ring = []
            for j in range(n_tv):
                ang = 2.0 * math.pi * j / float(n_tv)
                cx = math.cos(ang)
                sz = math.sin(ang)
                px = xc + math.copysign((abs(cx) ** 0.82) * hx, cx)
                pz = zc + math.copysign((abs(sz) ** 0.85) * hz, sz)
                ring.append(bm_t.verts.new((px, y, pz)))
            wing_rings.append(ring)

        for i in range(n_tu):
            for j in range(n_tv):
                j1 = (j + 1) % n_tv
                if s > 0:
                    bm_t.faces.new((wing_rings[i][j], wing_rings[i + 1][j], wing_rings[i + 1][j1], wing_rings[i][j1]))
                else:
                    bm_t.faces.new((wing_rings[i][j], wing_rings[i][j1], wing_rings[i + 1][j1], wing_rings[i + 1][j]))
        bm_t.faces.new(list(reversed(wing_rings[0])) if s > 0 else wing_rings[0])
        bm_t.faces.new(wing_rings[-1] if s > 0 else list(reversed(wing_rings[-1])))

    # Central raised solo-seat pillion cover spine bridging between the hollow aero tunnels!
    n_cu = 16
    n_cv = 12
    spine_rings = []
    for i in range(n_cu + 1):
        tu = i / float(n_cu)
        y = 0.46 + tu * (0.98 - 0.46)
        hw = pchip([(0.0, 0.082), (0.25, 0.064), (0.55, 0.044), (0.85, 0.032), (1.0, 0.016)], tu)
        z_top = pchip([(0.0, 0.902), (0.25, 0.962), (0.58, 0.992), (0.85, 1.005), (1.0, 0.992)], tu)
        z_bot = z_top - pchip([(0.0, 0.055), (0.50, 0.040), (1.0, 0.018)], tu)
        zc = 0.5 * (z_top + z_bot)
        hz = 0.5 * (z_top - z_bot)
        ring = []
        for j in range(n_cv):
            ang = 2.0 * math.pi * j / float(n_cv)
            px = math.sin(ang) * hw
            pz = zc + math.cos(ang) * hz
            ring.append(bm_t.verts.new((px, y, pz)))
        spine_rings.append(ring)

    for i in range(n_cu):
        for j in range(n_cv):
            j1 = (j + 1) % n_cv
            bm_t.faces.new((spine_rings[i][j], spine_rings[i + 1][j], spine_rings[i + 1][j1], spine_rings[i][j1]))
    bm_t.faces.new(list(reversed(spine_rings[0])))
    bm_t.faces.new(spine_rings[-1])

    ob_tail = finish_mesh(bm_t, "Solo_Tail_Hollow_Cowl", col, mat=mats['Mat_Ducati_Livery_Pair'], smooth=True)
    apply_subsurf_solidify(ob_tail, thick=0.0, sub_levels=1, apply_uv_after=True)

    # --- C) Tail Undertail Tray, Full-Width Split Twin-Blade Red LED Taillight & Fender Eliminator ---
    bm_tu = bmesh.new()
    # 0: Black Plastic Undertail/Plate Bracket, 1: Glowing Red LED Taillight, 2: Amber Turn Micro-LEDs, 3: White Plate
    mat_tu = [mats['Mat_Plastic_Black'], mats['Mat_LED_Tail'], mats['Mat_LED_Amber'], mats['Mat_Alloy_Bright']]

    # Undertail enclosure pan
    add_box(bm_tu, (0.0, 0.68, 0.855), (0.145, 0.44, 0.032), rot_euler=(0.30, 0, 0), bevel=0.006, mat_idx=0)

    # Iconic 2025/2026 Panigale V4 Split Twin-Blade Red LED Taillight tucked right under tail lip!
    for s in (-1, 1):
        tl_pts = [
            (s * 0.014, 1.005, 0.962),
            (s * 0.056, 0.978, 0.954),
            (s * 0.095, 0.922, 0.936),
            (s * 0.110, 0.862, 0.916),
        ]
        create_tube_along_points(bm_tu, tl_pts, [(0.008, 0.010), (0.008, 0.011), (0.007, 0.009), (0.005, 0.006)],
                                 segs=10, mat_idx=1)

    # Sleek tail-tidy license plate arm + plate + compact LED rear turn signals
    arm_pts = [(0.0, 0.85, 0.895), (0.0, 0.96, 0.835), (0.0, 1.01, 0.775)]
    create_tube_along_points(bm_tu, arm_pts, [(0.022, 0.010), (0.018, 0.009), (0.016, 0.008)], segs=8, mat_idx=0)
    # License plate frame & backing
    add_box(bm_tu, (0.0, 1.028, 0.742), (0.165, 0.008, 0.105), rot_euler=(-0.56, 0, 0), bevel=0.002, mat_idx=0)
    add_box(bm_tu, (0.0, 1.033, 0.740), (0.152, 0.004, 0.094), rot_euler=(-0.56, 0, 0), bevel=0.001, mat_idx=3)
    # Micro amber turn indicators flanking plate stalk
    for s in (-1, 1):
        add_cylinder(bm_tu, (s * 0.020, 0.955, 0.832), (s * 0.092, 0.955, 0.832), 0.006, 0.005, segs=8, mat_idx=0)
        add_box(bm_tu, (s * 0.098, 0.960, 0.832), (0.022, 0.010, 0.010), bevel=0.002, mat_idx=2)

    ob_tu = finish_mesh(bm_tu, "Taillight_And_TailTidy", col, mat=mat_tu, smooth=True)

    # --- D) Carbon Fiber Rear Tire Hugger ---
    bm_h = bmesh.new()
    r_hug = REAR_R + 0.018
    n_ha, n_hw = 14, 9
    hgrid = []
    for i in range(n_ha + 1):
        t = i / float(n_ha)
        ang = math.radians(15.0 + t * 72.0)  # front-low to top of rear tire
        hw = pchip([(0.0, 0.098), (0.4, 0.106), (0.85, 0.094), (1.0, 0.068)], t)
        cy = -math.cos(ang)
        cz =  math.sin(ang)
        row = []
        for j in range(n_hw):
            u = (j / float(n_hw - 1)) * 2.0 - 1.0
            r_loc = r_hug - (abs(u) ** 2.2) * 0.032
            row.append(bm_h.verts.new((u * hw, REAR_Y + cy * r_loc, REAR_Z + cz * r_loc)))
        hgrid.append(row)
    for i in range(n_ha):
        for j in range(n_hw - 1):
            bm_h.faces.new((hgrid[i][j], hgrid[i][j + 1], hgrid[i + 1][j + 1], hgrid[i + 1][j]))
    ob_hug = finish_mesh(bm_h, "Rear_Tire_Hugger_Carbon", col, mat=mats['Mat_Carbon'], smooth=True)
    apply_subsurf_solidify(ob_hug, thick=0.004, sub_levels=1, apply_uv_after=False)

    return ob_seat, ob_tail, ob_tu, ob_hug


def build_part2(mats, col):
    obs = []
    obs.append(build_front_fender(col, mats))
    obs.extend(build_nose_fairing_and_lights(col, mats))
    obs.append(build_integrated_biplane_winglets(col, mats))
    obs.extend(build_side_fairings_and_belly(col, mats))
    obs.extend(build_fuel_tank(col, mats))
    obs.extend(build_seat_and_tail(col, mats))
    return obs
