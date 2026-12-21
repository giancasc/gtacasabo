"""
Part 2: Sculpted Bodywork — Front Fender, Nose Fairing, Side Fairings & Belly Pan,
Muscular Fuel Tank, Quilted Rider Seat, and Upswept Solo-Seat Tail Cowl.
"""
import math
import bpy
import bmesh
from mathutils import Vector

from build_part1_chassis import (
    FRONT_Y, FRONT_Z, FRONT_R, FRONT_W,
    pchip, smoothstep, ensure_collection, finish_mesh,
    apply_side_livery_uv, add_cylinder, add_box, create_tube_along_points
)


def add_solidify_and_subsurf(ob, thick=0.006, sub_levels=1, apply_uv_after=False):
    if sub_levels > 0:
        sub = ob.modifiers.new("Subsurf", 'SUBSURF')
        sub.levels = sub_levels
        sub.render_levels = sub_levels
    if thick > 0:
        sol = ob.modifiers.new("Solidify", 'SOLIDIFY')
        sol.thickness = thick
        sol.offset = -1.0
        sol.use_even_offset = True
        sol.use_rim = True
    # Apply modifiers so world-space UV projection is exact on final geometry
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for mod in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass
    ob.select_set(False)
    if apply_uv_after:
        apply_side_livery_uv(ob)


# ==============================================================================
#  1. Front Fender (Gloss Pearl Pink hugging front tire + fork guard skirts)
# ==============================================================================
def build_front_fender(col, mats):
    bm = bmesh.new()
    r_base = FRONT_R + 0.017
    n_arc = 22
    n_w = 13

    # Arc around front tire from front-low (30 deg from -Y) over top (90 deg) to rear (150 deg)
    ang_start = math.radians(32.0)
    ang_end = math.radians(150.0)

    grid = []
    for i in range(n_arc + 1):
        t = i / n_arc
        ang = ang_start + t * (ang_end - ang_start)
        # Tapered front nose & widened fork-guard mid section
        half_w = pchip([
            (0.00, 0.048),
            (0.15, 0.072),
            (0.45, 0.082),
            (0.70, 0.086),
            (0.88, 0.076),
            (1.00, 0.056),
        ], t)
        # Drop-down skirt depth (deepest near forks t=0.45..0.75)
        skirt_drop = pchip([
            (0.00, 0.022),
            (0.25, 0.042),
            (0.55, 0.082),
            (0.75, 0.088),
            (1.00, 0.040),
        ], t)

        cy = -math.cos(ang)  # -1 at front (0 deg), 0 at top (90 deg), +1 at rear (180 deg)
        cz =  math.sin(ang)

        row = []
        for j in range(n_w):
            u = (j / (n_w - 1)) * 2.0 - 1.0  # -1..+1
            au = abs(u)
            # Crowned top with crisp shoulders dropping into fork guard skirts
            x = u * half_w
            r_local = r_base - (au ** 2.1) * skirt_drop
            # Subtle sculpted center aero ridge
            r_local += 0.005 * math.exp(-((au / 0.28) ** 2))
            y = FRONT_Y + cy * r_local
            z = FRONT_Z + cz * r_local
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for i in range(n_arc):
        for j in range(n_w - 1):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))

    ob = finish_mesh(bm, "Front_Fender", col, mat=mats['Mat_Pink_Solid'], smooth=True, auto_smooth_deg=45.0)
    add_solidify_and_subsurf(ob, thick=0.006, sub_levels=1, apply_uv_after=False)
    return ob


# ==============================================================================
#  2. Upper Nose Fairing & Twin Ram-Air Cowling (Iconic GSX-R Shark Face)
# ==============================================================================
def build_nose_fairing(col, mats):
    bm = bmesh.new()
    # Parametric dome-shell covering nose from front beak (Y=-0.84) back to cockpit cheeks (Y=-0.34)
    # Parameter u in [0, 1] along Y (front to back), v in [-1, +1] around upper-side cross section
    n_u = 28
    n_v = 32  # symmetric across X=0

    y_pts = [
        (0.00, -0.845),
        (0.12, -0.825),
        (0.28, -0.780),
        (0.50, -0.690),
        (0.72, -0.560),
        (0.88, -0.450),
        (1.00, -0.350),
    ]
    # Top centerline Z (from nose beak up to windscreen base, then split into cheeks)
    z_top_pts = [
        (0.00, 0.725),
        (0.12, 0.805),
        (0.28, 0.878),
        (0.50, 0.942),
        (0.72, 0.955),
        (0.88, 0.915),
        (1.00, 0.855),
    ]
    # Lower edge Z of nose fairing (meeting wheel arch & side fairing seam)
    z_bot_pts = [
        (0.00, 0.680),
        (0.15, 0.650),
        (0.35, 0.640),
        (0.60, 0.655),
        (0.85, 0.680),
        (1.00, 0.715),
    ]
    # Half-width along Y
    hw_pts = [
        (0.00, 0.075),
        (0.12, 0.140),
        (0.28, 0.205),
        (0.50, 0.242),
        (0.72, 0.248),
        (0.88, 0.232),
        (1.00, 0.202),
    ]

    grid = []
    for i in range(n_u + 1):
        tu = i / n_u
        y_base = pchip(y_pts, tu)
        z_top = pchip(z_top_pts, tu)
        z_bot = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)

        row = []
        for j in range(n_v + 1):
            tv = (j / n_v) * 2.0 - 1.0  # -1 (right lower) .. 0 (top center) .. +1 (left lower)
            av = abs(tv)
            ang = av * (math.pi * 0.56)  # 0 at top center -> ~100 deg at lower cheek

            # Sculpted cross-section: rounded crown + taut cheeks
            x = math.copysign(hw * (math.sin(ang) ** 0.88), tv)
            z_frac = (math.cos(ang) + 0.18) / 1.18
            z = z_bot + (z_top - z_bot) * max(0.0, min(1.0, z_frac))

            # Sweep front nose corners smoothly back (aerodynamic V-nose planform!)
            y = y_base + (av ** 1.75) * (0.145 * (1.0 - 0.55 * tu))

            # Indent for windscreen recess on upper-rear center (tu > 0.30, av < 0.45)
            # And push outer cheeks slightly outward for aggressive GSX-R eyebrows
            eyebrow = math.exp(-(((av - 0.55) / 0.20) ** 2)) * math.exp(-(((tu - 0.22) / 0.18) ** 2))
            z += 0.014 * eyebrow
            y -= 0.016 * eyebrow

            # Subtle headlight center recess at front beak so headlight sits flush
            hl_u = smoothstep(0.00, 0.06, tu) * (1.0 - smoothstep(0.24, 0.34, tu))
            hl_v = 1.0 - smoothstep(0.20, 0.38, av)
            y += 0.022 * hl_u * hl_v

            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    # Create faces, skipping the windscreen cutout opening in the upper-rear center!
    for i in range(n_u):
        tu_mid = (i + 0.5) / n_u
        for j in range(n_v):
            tv_mid = ((j + 0.5) / n_v) * 2.0 - 1.0
            av_mid = abs(tv_mid)
            # Windscreen opening cutout in upper center behind nose brow
            ws_half = pchip([(0.32, 0.0), (0.45, 0.38), (0.70, 0.46), (1.00, 0.52)], tu_mid)
            if tu_mid > 0.34 and av_mid < ws_half:
                continue
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))

    ob = finish_mesh(bm, "Nose_Fairing", col, mat=mats['Mat_Pink_Flame_Livery'], smooth=True, auto_smooth_deg=45.0)
    add_solidify_and_subsurf(ob, thick=0.008, sub_levels=1, apply_uv_after=True)

    # Add Dark Recessed Twin Ram-Air Intake Scoops & Inner Nose Under-Cowl
    bm_in = bmesh.new()
    for s in (-1, 1):
        # Outer dark ram-air mouth tucked neatly beneath each nose eyebrow
        pts = [
            (s * 0.132, -0.782, 0.742),
            (s * 0.145, -0.735, 0.748),
            (s * 0.140, -0.620, 0.758),
            (s * 0.115, -0.490, 0.775),
        ]
        create_tube_along_points(bm_in, pts, [(0.036, 0.024), (0.038, 0.026), (0.030, 0.022), (0.024, 0.018)],
                                 segs=12, cap_start=True, cap_end=True, mat_idx=0)
    # Dark inner nose cavity plate behind headlight & above front wheel
    add_box(bm_in, (0.0, -0.68, 0.71), (0.28, 0.20, 0.04), rot_euler=(-0.18, 0, 0), bevel=0.008, mat_idx=0)
    ob_in = finish_mesh(bm_in, "Nose_RamAir_Ducts", col, mat=mats['Mat_Dark_Cavity'], smooth=True, auto_smooth_deg=45.0)

    return ob, ob_in


# ==============================================================================
#  3. Side Fairings & Continuous Lower Belly Pan (with real engine vent cutouts)
# ==============================================================================
def build_side_fairings_and_belly(col, mats):
    bm = bmesh.new()
    # Build continuous aerodynamic fairing wrap from top-left around the lower belly keel to top-right!
    # Vertical/circumferential parameter v in [0, 1] from bottom belly keel (v=0) up side wall to upper fairing edge (v=1)
    # Longitudinal parameter u in [0, 1] from front edge to trailing edge (u curves cleanly with Z!)
    n_u = 34
    n_v = 24

    for side in (-1, 1):
        grid = []
        for j in range(n_v + 1):
            tv = j / n_v  # 0 = bottom belly center (X=0), 0.22 = belly corner, 1.0 = upper fairing top edge

            # Longitudinal front Y and rear Y depend on height tv!
            # At bottom belly pan (tv=0..0.28): extends far back to Y=+0.265!
            # At mid-fairing (tv=0.35..0.75): curves forward around engine clutch cover!
            # At upper fairing (tv=0.75..1.0): extends forward to blend into nose (-0.75) and stops at frame (-0.24)
            y_front = pchip([
                (0.00, -0.425),
                (0.15, -0.455),
                (0.32, -0.505),
                (0.55, -0.565),
                (0.78, -0.640),
                (0.92, -0.715),
                (1.00, -0.755),
            ], tv)

            y_rear = pchip([
                (0.00,  0.265),
                (0.14,  0.255),
                (0.28,  0.205),
                (0.42,  0.075),
                (0.58, -0.045),
                (0.75, -0.145),
                (0.90, -0.235),
                (1.00, -0.325),
            ], tv)

            # Base Z profile from belly bottom to upper fairing edge
            z_front = pchip([
                (0.00, 0.168),
                (0.18, 0.185),
                (0.35, 0.275),
                (0.55, 0.425),
                (0.78, 0.590),
                (0.92, 0.675),
                (1.00, 0.720),
            ], tv)

            z_rear = pchip([
                (0.00, 0.142),
                (0.18, 0.162),
                (0.35, 0.260),
                (0.55, 0.415),
                (0.78, 0.595),
                (0.92, 0.695),
                (1.00, 0.755),
            ], tv)

            # Lateral half-width profile across height tv (sleek sculpted superbike tuck!)
            x_base = pchip([
                (0.00, 0.000),
                (0.08, 0.078),
                (0.18, 0.142),
                (0.32, 0.188),
                (0.52, 0.222),
                (0.72, 0.242),
                (0.88, 0.240),
                (1.00, 0.214),
            ], tv)

            row = []
            for i in range(n_u + 1):
                tu = i / n_u
                y = y_front + tu * (y_rear - y_front)
                z = z_front + tu * (z_rear - z_front)

                # Sculpted longitudinal fullness: tapers cleanly at front nose & rear belly tip
                # Fuller over engine/radiator mid-section
                bulge = pchip([
                    (0.00, 0.76),
                    (0.18, 0.94),
                    (0.45, 1.03),
                    (0.75, 0.97),
                    (0.92, 0.86),
                    (1.00, 0.72),
                ], tu)
                # Keep bottom belly center strictly at X=0 to seal seamlessly across left/right
                if j == 0:
                    x = 0.0
                else:
                    x = side * (x_base * bulge)
                    # Add crisp GSX-R mid-fairing aero crease/shoulder
                    crease = 0.010 * math.exp(-(((tv - 0.62) / 0.14) ** 2)) * math.sin(tu * math.pi)
                    x += side * crease

                # Slight graceful upward arch along belly pan middle
                if tv < 0.20:
                    z += 0.008 * math.sin(tu * math.pi) * (1.0 - tv / 0.20)

                row.append(bm.verts.new((x, y, z)))
            grid.append(row)

        # Build faces while cutting out the signature GSX-R upper-mid engine air vent & lower vent!
        for j in range(n_v):
            tv_m = (j + 0.5) / n_v
            for i in range(n_u):
                tu_m = (i + 0.5) / n_u
                # Compute approximate world (y, z) of face center
                v00, v01 = grid[j][i], grid[j][i + 1]
                v11, v10 = grid[j + 1][i + 1], grid[j + 1][i]
                ym = 0.25 * (v00.co.y + v01.co.y + v11.co.y + v10.co.y)
                zm = 0.25 * (v00.co.z + v01.co.z + v11.co.z + v10.co.z)

                # Signature teardrop engine cutout vent (matches dark cutout in mid-fairing!)
                dy1 = (ym - (-0.25)) / 0.088
                dz1 = (zm - 0.565) / 0.072
                # Slight tilt matching fairing flow
                rot_y1 = dy1 * 0.85 + dz1 * 0.45
                rot_z1 = -dy1 * 0.45 + dz1 * 0.85
                if (rot_y1 * rot_y1 + rot_z1 * rot_z1) < 0.82 and tv_m > 0.45:
                    continue

                # Small lower hot-air vent slot near lower-rear side fairing
                dy2 = (ym - (-0.08)) / 0.055
                dz2 = (zm - 0.255) / 0.026
                if (dy2 * dy2 + dz2 * dz2) < 0.85 and 0.18 < tv_m < 0.42:
                    continue

                if side > 0:
                    bm.faces.new((v00, v01, v11, v10))
                else:
                    bm.faces.new((v00, v10, v11, v01))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    ob = finish_mesh(bm, "Side_Fairings_BellyPan", col, mat=mats['Mat_Pink_Flame_Livery'], smooth=True, auto_smooth_deg=48.0)
    add_solidify_and_subsurf(ob, thick=0.007, sub_levels=1, apply_uv_after=True)
    return ob


# ==============================================================================
#  4. Muscular Sculpted Fuel Tank + Flush Aero Filler Cap
# ==============================================================================
def build_fuel_tank(col, mats):
    bm = bmesh.new()
    # Loft 28 longitudinal stations from front steering head (Y=-0.40) to rider seat (Y=+0.19)
    n_u = 28
    n_v = 28  # full closed ring around cross-section

    y_start, y_end = -0.40, 0.19

    # Top centerline Z (iconic high arched GSX-R fuel tank silhouette!)
    z_top_pts = [
        (0.00, 0.865),
        (0.14, 0.925),
        (0.32, 0.972),
        (0.48, 0.992),  # tank peak!
        (0.65, 0.962),
        (0.82, 0.875),
        (0.94, 0.805),
        (1.00, 0.770),
    ]
    # Bottom edge Z (sitting cleanly atop black twin-spar frame!)
    z_bot_pts = [
        (0.00, 0.775),
        (0.25, 0.755),
        (0.55, 0.735),
        (0.80, 0.725),
        (1.00, 0.730),
    ]
    # Max lateral half-width
    hw_pts = [
        (0.00, 0.095),
        (0.14, 0.155),
        (0.32, 0.192),
        (0.50, 0.198),  # broadest muscular shoulders
        (0.70, 0.172),
        (0.86, 0.128),
        (1.00, 0.088),
    ]

    rings = []
    for i in range(n_u + 1):
        tu = i / n_u
        y = y_start + tu * (y_end - y_start)
        zt = pchip(z_top_pts, tu)
        zb = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)
        zc = 0.5 * (zt + zb)
        hz = 0.5 * (zt - zb)

        ring = []
        for j in range(n_v):
            ang = 2.0 * math.pi * j / n_v  # 0=top, pi/2=left(+X), pi=bottom, 3pi/2=right(-X)
            sx = math.sin(ang)
            cz = math.cos(ang)

            # Superellipse cross-section: muscular rounded upper shoulders, flatter tucked lower sides
            if cz >= 0:
                # Upper dome
                x = math.copysign((abs(sx) ** 0.82) * hw, sx)
                z = zc + (cz ** 0.86) * hz
            else:
                # Lower skirt tucking inward into frame
                x = math.copysign((abs(sx) ** 0.92) * hw * 0.90, sx)
                z = zc - (abs(cz) ** 0.75) * hz

            # Sculpted concave rider knee-grip pockets on rear-lower flanks!
            knee_u = smoothstep(0.42, 0.62, tu) * (1.0 - smoothstep(0.88, 1.00, tu))
            knee_v = math.exp(-(((abs(sx) - 0.88) / 0.25) ** 2)) * math.exp(-(((cz + 0.12) / 0.45) ** 2))
            x -= math.copysign(0.024 * knee_u * knee_v, sx)

            # Subtle muscular upper tank crease line along sides
            shoulder = math.exp(-(((abs(sx) - 0.65) / 0.18) ** 2)) * max(0.0, cz) * math.sin(tu * math.pi)
            z += 0.008 * shoulder

            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(n_u):
        for j in range(n_v):
            j1 = (j + 1) % n_v
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
    # Cap ends
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    ob = finish_mesh(bm, "Fuel_Tank", col, mat=mats['Mat_Pink_Flame_Livery'], smooth=True, auto_smooth_deg=45.0)
    add_solidify_and_subsurf(ob, thick=0.0, sub_levels=1, apply_uv_after=True)

    # Flush Aero Fuel Filler Cap on top of tank
    bm_cap = bmesh.new()
    cap_c = Vector((0.0, -0.175, 0.980))
    # Outer brushed silver ring
    add_cylinder(bm_cap, cap_c + Vector((0, 0, -0.012)), cap_c + Vector((0, 0, 0.006)), 0.048, 0.046, segs=28, cap=True, mat_idx=0)
    # Inner dark hinged lid
    add_cylinder(bm_cap, cap_c + Vector((0, 0, 0.004)), cap_c + Vector((0, 0, 0.009)), 0.032, 0.031, segs=24, cap=True, mat_idx=1)
    # 6 perimeter Allen bolts
    for k in range(6):
        th = 2.0 * math.pi * k / 6.0
        bx = math.cos(th) * 0.039
        by = math.sin(th) * 0.039
        add_cylinder(bm_cap, cap_c + Vector((bx, by, 0.004)), cap_c + Vector((bx, by, 0.0085)), 0.0032, 0.0032, segs=6, cap=True, mat_idx=1)
    ob_cap = finish_mesh(bm_cap, "Fuel_Cap", col, mat=[mats['Mat_Alloy_Silver'], mats['Mat_Frame_Black']], smooth=True, auto_smooth_deg=35.0)

    return ob, ob_cap


# ==============================================================================
#  5. Quilted Black Leather Rider Seat
# ==============================================================================
def build_rider_seat(col, mats):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_u = 18
    n_v = 20
    y_start, y_end = 0.135, 0.495

    z_top_pts = [
        (0.00, 0.800),  # curls up slightly against rear of fuel tank
        (0.18, 0.772),
        (0.45, 0.768),  # lowest rider scoop!
        (0.75, 0.790),
        (0.92, 0.825),
        (1.00, 0.858),  # rises smoothly into tail cowl lip
    ]
    z_bot_pts = [
        (0.00, 0.735),
        (0.30, 0.720),
        (0.65, 0.742),
        (1.00, 0.785),
    ]
    hw_pts = [
        (0.00, 0.088),
        (0.22, 0.118),
        (0.52, 0.138),
        (0.80, 0.132),
        (1.00, 0.112),
    ]

    rings = []
    for i in range(n_u + 1):
        tu = i / n_u
        y = y_start + tu * (y_end - y_start)
        zt = pchip(z_top_pts, tu)
        zb = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)
        zc = 0.5 * (zt + zb)
        hz = 0.5 * (zt - zb)

        ring = []
        for j in range(n_v):
            ang = 2.0 * math.pi * j / n_v
            sx = math.sin(ang)
            cz = math.cos(ang)
            # Plush wide flat-topped saddle profile with soft rounded bolster edges
            x = math.copysign((abs(sx) ** 0.72) * hw, sx)
            z = zc + math.copysign((abs(cz) ** 0.72) * hz, cz)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(n_u):
        v0 = i / n_u
        v1 = (i + 1) / n_u
        for j in range(n_v):
            j1 = (j + 1) % n_v
            u0 = j / n_v
            u1 = (j + 1) / n_v
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
            f.loops[0][uv_layer].uv = (u0 * 1.4, v0 * 1.1)
            f.loops[1][uv_layer].uv = (u0 * 1.4, v1 * 1.1)
            f.loops[2][uv_layer].uv = (u1 * 1.4, v1 * 1.1)
            f.loops[3][uv_layer].uv = (u1 * 1.4, v0 * 1.1)
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    ob = finish_mesh(bm, "Rider_Seat", col, mat=mats['Mat_Seat_Quilted'], smooth=True, auto_smooth_deg=55.0)
    return ob


# ==============================================================================
#  6. Sharply Upswept Rear Tail Fairing & Solo-Seat Cowl (Signature GSX-R Tail)
# ==============================================================================
def build_tail_fairing(col, mats):
    bm = bmesh.new()
    # 0: Pink Flame Livery, 1: Black Undertray
    mat_list = [mats['Mat_Pink_Flame_Livery'], mats['Mat_Plastic_Black']]

    n_u = 28
    n_v = 26  # around closed cross-section of tail cowl
    y_start, y_end = 0.29, 1.035

    # Top centerline Z: stays below seat up to Y=0.47, then rises dramatically into the bulbous
    # solo-seat cowl hump (Y=0.52..0.82) and sweeps out to the sharp upturned ducktail tip (Y=1.035, Z=1.035)!
    z_top_pts = [
        (0.00, 0.745),  # under front of seat
        (0.20, 0.770),  # mid-seat side wing
        (0.30, 0.875),  # steep rise into solo cowl front!
        (0.45, 0.992),  # bulbous solo-seat hump crest
        (0.60, 1.022),  # hump peak
        (0.75, 1.010),  # sleek slight dip before upturned ducktail
        (0.90, 1.024),
        (1.00, 1.038),  # razor-sharp upswept rear tail tip!
    ]
    # Bottom undertray Z: clean razor-straight 24-degree upsweep!
    z_bot_pts = [
        (0.00, 0.675),
        (0.25, 0.715),
        (0.50, 0.785),
        (0.75, 0.865),
        (0.92, 0.928),
        (1.00, 0.955),
    ]
    # Lateral half-width: widens smoothly around solo hump, then tapers sharply to rear taillight tip!
    hw_pts = [
        (0.00, 0.132),
        (0.20, 0.146),
        (0.40, 0.156),  # widest sculpted tail cheeks
        (0.60, 0.144),
        (0.78, 0.118),
        (0.92, 0.088),
        (1.00, 0.064),
    ]

    rings = []
    for i in range(n_u + 1):
        tu = i / n_u
        y = y_start + tu * (y_end - y_start)
        zt = pchip(z_top_pts, tu)
        zb = pchip(z_bot_pts, tu)
        hw = pchip(hw_pts, tu)
        zc = 0.5 * (zt + zb)
        hz = 0.5 * (zt - zb)

        ring = []
        for j in range(n_v):
            ang = 2.0 * math.pi * j / n_v  # 0=top, pi/2=left(+X), pi=bottom, 3pi/2=right(-X)
            sx = math.sin(ang)
            cz = math.cos(ang)

            # Sculpted aerodynamic cross-section:
            # Crisp side character crease near upper shoulder, narrower tucked undertray
            if cz >= 0:
                x = math.copysign((abs(sx) ** 0.85) * hw, sx)
                z = zc + (cz ** 0.88) * hz
            else:
                # Undertray tucks inward steeply
                tuck = 0.78 - 0.12 * tu
                x = math.copysign((abs(sx) ** 0.95) * hw * tuck, sx)
                z = zc - (abs(cz) ** 0.78) * hz

            # Before solo cowl begins (tu < 0.26), scoop top center down so rider seat sits cleanly inside!
            if tu < 0.27 and cz > 0.25:
                scoop = (1.0 - smoothstep(0.18, 0.27, tu)) * ((cz - 0.25) / 0.75)
                z -= 0.065 * scoop

            # Crisp horizontal aero shoulder line along tail sides
            crease = math.exp(-(((abs(sx) - 0.94) / 0.15) ** 2)) * math.exp(-(((cz - 0.15) / 0.25) ** 2))
            x += math.copysign(0.008 * crease, sx)

            # Rear ducktail upper overhang (top lip extends 3cm further back than lower taillight recess!)
            y_local = y
            if tu > 0.85:
                overhang = smoothstep(0.85, 1.00, tu)
                y_local += 0.028 * overhang * max(0.0, cz) - 0.020 * overhang * max(0.0, -cz)

            ring.append(bm.verts.new((x, y_local, z)))
        rings.append(ring)

    for i in range(n_u):
        for j in range(n_v):
            j1 = (j + 1) % n_v
            ang_m = 2.0 * math.pi * (j + 0.5) / n_v
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j1], rings[i][j1]))
            # Bottom undertray faces get black plastic material; upper & sides get pink flame livery!
            f.material_index = 1 if math.cos(ang_m) < -0.58 else 0

    # Front cap & recessed dark rear taillight housing pocket
    f_front = bm.faces.new(list(reversed(rings[0])))
    f_front.material_index = 1
    f_rear = bm.faces.new(rings[-1])
    f_rear.material_index = 1

    ob = finish_mesh(bm, "Tail_Fairing_Cowl", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)
    add_solidify_and_subsurf(ob, thick=0.0, sub_levels=1, apply_uv_after=True)
    return ob


def build_part2(mats, col_root=None):
    col_body = ensure_collection("Bodywork", col_root)
    fender = build_front_fender(col_body, mats)
    nose, ram = build_nose_fairing(col_body, mats)
    fairing = build_side_fairings_and_belly(col_body, mats)
    tank, cap = build_fuel_tank(col_body, mats)
    seat = build_rider_seat(col_body, mats)
    tail = build_tail_fairing(col_body, mats)
    print("Part 2 built: Front_Fender, Nose_Fairing, Side_Fairings_BellyPan, Fuel_Tank, Rider_Seat, Tail_Fairing_Cowl")
    return [fender, nose, ram, fairing, tank, cap, seat, tail]
