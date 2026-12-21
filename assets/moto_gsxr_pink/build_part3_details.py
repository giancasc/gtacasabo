"""
Part 3: Engine & Radiator, Upswept Carbon-Fiber Exhaust, Left Drivetrain & Kickstand,
Smoked Double-Bubble Windscreen, Stacked GSX-R Headlight & Rear LED Taillight,
Clip-On Handlebars, Instrument Dash, Mirrors, Frame Sliders & License Bracket.
"""
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

from build_part1_chassis import (
    FRONT_Y, FRONT_Z, REAR_Y, REAR_Z, FORK_RAKE_DEG, FORK_HALF_X,
    pchip, smoothstep, ensure_collection, finish_mesh,
    add_cylinder, add_box, create_tube_along_points
)


# ==============================================================================
#  1. Inline-4 Engine Block, Clutch/Stator Covers & Curved Radiator
# ==============================================================================
def build_engine_and_radiator(col, mats):
    bm = bmesh.new()
    # 0: Engine Satin Black, 1: Alloy Silver (bolts/sight glass), 2: Dark Cavity (radiator fins)
    mat_list = [mats['Mat_Engine_Black'], mats['Mat_Alloy_Silver'], mats['Mat_Dark_Cavity']]

    # Main crankcase & transmission housing
    add_box(bm, (0.0, -0.02, 0.40), (0.29, 0.36, 0.25), rot_euler=(0.08, 0, 0), bevel=0.022, mat_idx=0)
    # Forward-tilted inline-4 cylinder block & valve head
    add_box(bm, (0.0, -0.15, 0.57), (0.31, 0.22, 0.24), rot_euler=(-0.35, 0, 0), bevel=0.018, mat_idx=0)
    # Oil sump pan tucked inside belly pan
    add_box(bm, (0.0, -0.05, 0.24), (0.22, 0.28, 0.12), rot_euler=(0.0, 0, 0), bevel=0.015, mat_idx=0)

    # Prominent RIGHT-side circular clutch cover (visible right behind fairing cutout in side view!)
    add_cylinder(bm, (-0.135, 0.01, 0.375), (-0.185, 0.01, 0.375), 0.092, 0.082, segs=28, cap=True, mat_idx=0)
    add_cylinder(bm, (-0.178, 0.01, 0.375), (-0.194, 0.01, 0.375), 0.058, 0.052, segs=24, cap=True, mat_idx=0)
    # Secondary small starter/pickup cover forward-up of clutch
    add_cylinder(bm, (-0.140, -0.09, 0.42), (-0.178, -0.09, 0.42), 0.044, 0.038, segs=20, cap=True, mat_idx=0)
    # Perimeter cover bolts (silver hex specs)
    for k in range(8):
        th = 2.0 * math.pi * k / 8.0
        by = 0.01 + math.cos(th) * 0.078
        bz = 0.375 + math.sin(th) * 0.078
        add_cylinder(bm, (-0.180, by, bz), (-0.188, by, bz), 0.004, 0.004, segs=6, cap=True, mat_idx=1)

    # LEFT-side stator/alternator cover & sprocket cover
    add_cylinder(bm, (0.135, -0.02, 0.385), (0.182, -0.02, 0.385), 0.078, 0.068, segs=24, cap=True, mat_idx=0)
    add_box(bm, (0.148, 0.09, 0.375), (0.048, 0.11, 0.11), rot_euler=(0, 0, 0), bevel=0.012, mat_idx=0)

    # Curved Aluminum/Black Radiator + Oil Cooler behind front wheel
    add_box(bm, (0.0, -0.355, 0.545), (0.35, 0.042, 0.22), rot_euler=(-0.38, 0, 0), bevel=0.006, mat_idx=2)
    # Radiator side end-tanks
    for s in (-1, 1):
        add_box(bm, (s * 0.178, -0.355, 0.545), (0.026, 0.048, 0.23), rot_euler=(-0.38, 0, 0), bevel=0.005, mat_idx=0)
    # Lower oil cooler
    add_box(bm, (0.0, -0.39, 0.34), (0.24, 0.036, 0.095), rot_euler=(-0.22, 0, 0), bevel=0.005, mat_idx=2)

    return finish_mesh(bm, "Engine_And_Radiator", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


# ==============================================================================
#  2. Upswept Carbon-Fiber Exhaust System (Right side, -X)
# ==============================================================================
def build_exhaust_system(col, mats):
    bm = bmesh.new()
    # 0: Titanium/Stainless Pipe, 1: Carbon Fiber Canister, 2: Chrome Clamp/Band, 3: Dark Exhaust Bore/Endcap, 4: Silver Hanger
    mat_list = [
        mats['Mat_Exhaust_Steel'],
        mats['Mat_Carbon_Fiber'],
        mats['Mat_Chrome'],
        mats['Mat_Dark_Cavity'],
        mats['Mat_Alloy_Silver'],
    ]
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # 1. Exhaust headers curving down from engine cylinder front under oil pan
    for hx in (-0.105, -0.035, 0.035, 0.105):
        h_pts = [
            (hx, -0.25, 0.52),
            (hx * 0.95, -0.31, 0.36),
            (hx * 0.72, -0.24, 0.21),
            (hx * 0.45, -0.05, 0.195),
            (-0.04, 0.10, 0.205),
        ]
        create_tube_along_points(bm, h_pts, 0.017, segs=12, cap_start=True, cap_end=True, mat_idx=0)

    # 2. Upswept Titanium/Stainless Mid-Pipe (emerging from under belly pan on RIGHT side -X!)
    mid_pts = [
        (-0.04,  0.10, 0.205),
        (-0.145, 0.21, 0.225),
        (-0.188, 0.30, 0.280),
        (-0.205, 0.38, 0.335),
        (-0.214, 0.44, 0.375),
    ]
    mid_rads = [0.025, 0.026, 0.027, 0.029, 0.034]
    create_tube_along_points(bm, mid_pts, mid_rads, segs=20, cap_start=True, cap_end=True, mat_idx=0)

    # 3. Carbon Fiber Oval/Cylindrical Muffler Canister (iconic angled GSX-R aftermarket race pipe!)
    p_start = Vector((-0.212, 0.435, 0.372))
    p_end = Vector((-0.236, 0.855, 0.625))
    axis = (p_end - p_start).normalized()
    can_len = (p_end - p_start).length
    # Local orthonormal basis around canister axis
    right_v = axis.cross(Vector((0, 0, 1))).normalized()
    up_v = right_v.cross(axis).normalized()

    # Tapered stainless steel inlet cone (from mid-pipe into canister front)
    add_cylinder(bm, p_start - axis * 0.055, p_start + axis * 0.022, 0.030, 0.055, segs=28, cap=True, mat_idx=0)

    # Main Carbon Fiber Canister Sleeve (slight vertical oval 54mm x 63mm, clean cylindrical UVs!)
    n_seg = 32
    n_ring = 10
    rx, rz = 0.052, 0.062
    can_rings = []
    for k in range(n_ring + 1):
        t = k / n_ring
        c = p_start + axis * (0.02 + t * (can_len - 0.06))
        ring = []
        for s in range(n_seg):
            ang = 2.0 * math.pi * s / n_seg
            pt = c + right_v * (math.cos(ang) * rx) + up_v * (math.sin(ang) * rz)
            ring.append(bm.verts.new(pt))
        can_rings.append(ring)

    for k in range(n_ring):
        v0, v1 = k / n_ring * 2.4, (k + 1) / n_ring * 2.4
        for s in range(n_seg):
            s1 = (s + 1) % n_seg
            u0, u1 = s / n_seg * 2.0, (s + 1) / n_seg * 2.0
            f = bm.faces.new((can_rings[k][s], can_rings[k][s1], can_rings[k + 1][s1], can_rings[k + 1][s]))
            f.material_index = 1
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)

    # Twin Gleaming Stainless Steel Clamp Bands around canister (matches the reference photo!)
    for t_band, bw in [(0.04, 0.022), (0.48, 0.024), (0.94, 0.020)]:
        b0 = p_start + axis * (t_band * (can_len - 0.04))
        b1 = b0 + axis * bw
        # Build oval strap band slightly wider than canister
        r0_b, r1_b = [], []
        for s in range(n_seg):
            ang = 2.0 * math.pi * s / n_seg
            off = right_v * (math.cos(ang) * (rx + 0.003)) + up_v * (math.sin(ang) * (rz + 0.003))
            r0_b.append(bm.verts.new(b0 + off))
            r1_b.append(bm.verts.new(b1 + off))
        for s in range(n_seg):
            s1 = (s + 1) % n_seg
            f = bm.faces.new((r0_b[s], r0_b[s1], r1_b[s1], r1_b[s]))
            f.material_index = 2

    # Dark Sculpted Outlet End-Cap + Exhaust Tip + Inner Black Bore
    cap_base = p_start + axis * (can_len - 0.04)
    cap_tip = p_end + axis * 0.025
    # Tapered oval cap
    cap_r0, cap_r1 = [], []
    for s in range(n_seg):
        ang = 2.0 * math.pi * s / n_seg
        cap_r0.append(bm.verts.new(cap_base + right_v * (math.cos(ang) * rx) + up_v * (math.sin(ang) * rz)))
        cap_r1.append(bm.verts.new(cap_tip + right_v * (math.cos(ang) * 0.036) + up_v * (math.sin(ang) * 0.042)))
    for s in range(n_seg):
        s1 = (s + 1) % n_seg
        f = bm.faces.new((cap_r0[s], cap_r0[s1], cap_r1[s1], cap_r1[s]))
        f.material_index = 3
    f_cap = bm.faces.new(cap_r1)
    f_cap.material_index = 3
    # Outlet stainless nozzle lip & dark bore
    add_cylinder(bm, cap_tip - axis * 0.005, cap_tip + axis * 0.028, 0.028, 0.026, segs=22, cap=True, mat_idx=0)
    add_cylinder(bm, cap_tip + axis * 0.002, cap_tip + axis * 0.030, 0.022, 0.022, segs=20, cap=True, mat_idx=3)

    # Brushed Aluminum Muffler Hanger Strap connecting mid-clamp up to right passenger peg mount!
    p_band_top = p_start + axis * (0.49 * (can_len - 0.04)) + up_v * (rz + 0.002)
    p_peg_mount = Vector((-0.175, 0.515, 0.560))
    add_cylinder(bm, p_band_top, p_peg_mount, 0.009, 0.008, segs=8, mat_idx=4)

    return finish_mesh(bm, "Exhaust_Carbon_System", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


# ==============================================================================
#  3. Left-Side Drive Chain, Chain Guard & Kickstand (+X side)
# ==============================================================================
def build_drivetrain_left(col, mats):
    bm = bmesh.new()
    # 0: Chain Steel, 1: Black Plastic Guard / Stand
    mat_list = [mats['Mat_Chain_Steel'], mats['Mat_Plastic_Black']]

    cx = 0.112
    front_sp = Vector((cx, 0.09, 0.375))
    rear_sp = Vector((cx, REAR_Y, REAR_Z))
    # Upper and lower chain runs tangent to sprockets (r_front=0.042, r_rear=0.112)
    p_f_top = front_sp + Vector((0, 0, 0.042))
    p_r_top = rear_sp + Vector((0, 0, 0.112))
    p_f_bot = front_sp + Vector((0, 0, -0.042))
    p_r_bot = rear_sp + Vector((0, 0, -0.112))

    # Build continuous chain links along top & bottom runs
    for pa, pb in [(p_f_top, p_r_top), (p_f_bot, p_r_bot)]:
        add_box(bm, (pa + pb) * 0.5, (0.016, (pb - pa).length, 0.015),
                rot_euler=(math.atan2(pb.z - pa.z, pb.y - pa.y), 0, 0), bevel=0.002, mat_idx=0)
        # Individual chain roller plates for close-up crispness
        n_links = 24
        for k in range(n_links):
            t = k / (n_links - 1)
            pt = pa.lerp(pb, t)
            add_cylinder(bm, pt + Vector((-0.010, 0, 0)), pt + Vector((0.010, 0, 0)), 0.006, 0.006, segs=6, cap=True, mat_idx=0)

    # Rear half-loop of chain wrapping sprocket
    for k in range(14):
        th = -math.pi * 0.5 + (k / 13.0) * math.pi
        pt = rear_sp + Vector((0, math.cos(th) * 0.114, math.sin(th) * 0.114))
        add_cylinder(bm, pt + Vector((-0.010, 0, 0)), pt + Vector((0.010, 0, 0)), 0.0065, 0.0065, segs=6, cap=True, mat_idx=0)

    # Black molded upper chain guard above left swingarm
    guard_pts = [
        (0.118, 0.28, 0.445),
        (0.122, 0.44, 0.455),
        (0.120, 0.62, 0.448),
        (0.116, 0.72, 0.435),
    ]
    create_tube_along_points(bm, guard_pts, [(0.022, 0.010)] * 4, segs=8, cap_start=True, cap_end=True, mat_idx=1)

    # Folded side kickstand tucked cleanly on left side (+X)
    add_cylinder(bm, (0.145, 0.15, 0.25), (0.175, 0.39, 0.215), 0.011, 0.009, segs=10, cap=True, mat_idx=1)
    add_box(bm, (0.178, 0.40, 0.210), (0.022, 0.042, 0.012), bevel=0.002, mat_idx=1)

    return finish_mesh(bm, "Drivetrain_Left", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


# ==============================================================================
#  4. Smoked Double-Bubble Windscreen
# ==============================================================================
def build_windscreen(col, mats):
    bm = bmesh.new()
    n_u = 18
    n_v = 20

    # Sweeps from nose fairing front lip (Y=-0.75, Z=0.875) smoothly up and back to (Y=-0.45, Z=1.145)
    y_pts = [(0.0, -0.755), (0.25, -0.685), (0.55, -0.595), (0.82, -0.515), (1.0, -0.455)]
    z_pts = [(0.0,  0.875), (0.25,  0.968), (0.55,  1.062), (0.82,  1.124), (1.0,  1.148)]
    hw_pts = [(0.0, 0.105), (0.20,  0.142), (0.50,  0.148), (0.80,  0.126), (1.0,  0.072)]
    drop_pts = [(0.0, 0.032), (0.25, 0.078), (0.55, 0.115), (0.85, 0.105), (1.0, 0.042)]

    grid = []
    for i in range(n_u + 1):
        tu = i / n_u
        yc = pchip(y_pts, tu)
        zc = pchip(z_pts, tu)
        hw = pchip(hw_pts, tu)
        dr = pchip(drop_pts, tu)

        row = []
        for j in range(n_v + 1):
            tv = (j / n_v) * 2.0 - 1.0  # -1..+1
            av = abs(tv)
            ang = av * (math.pi * 0.5)
            x = math.copysign(math.sin(ang) * hw, tv)
            # Signature double-bubble raised center dome!
            bubble = 0.022 * math.exp(-((av / 0.58) ** 2)) * math.sin(tu * math.pi)
            z = zc - (1.0 - math.cos(ang)) * dr + bubble
            # Slight backward curve at outer edges so windscreen wraps cleanly around cockpit
            y = yc + (av ** 1.8) * (0.11 * (1.0 - 0.35 * tu))
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for i in range(n_u):
        for j in range(n_v):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))

    ob = finish_mesh(bm, "Windscreen_Smoked", col, mat=mats['Mat_Windscreen_Smoked'], smooth=True, auto_smooth_deg=55.0)
    sol = ob.modifiers.new("Solidify", 'SOLIDIFY')
    sol.thickness = 0.004
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=sol.name)
    ob.select_set(False)
    return ob


# ==============================================================================
#  5. Stacked GSX-R Headlight, Flush Turn Signals, Rear Taillight & Plate Bracket
# ==============================================================================
def build_lights_and_bracket(col, mats):
    # A. Headlight Interior (Chrome multi-faceted reflector + stacked dual bulbs + dark bezel)
    bm_hl = bmesh.new()
    # 0: Chrome Reflector, 1: Headlight LED Glow, 2: Dark Bezel/Housing
    hl_mats = [mats['Mat_Chrome'], mats['Mat_Headlight_LED'], mats['Mat_Plastic_Black']]

    # Diamond/Shield reflector sitting FLUSH inside the front nose cutout!
    hl_outline = [
        ( 0.000, -0.842, 0.704),  # bottom point
        ( 0.056, -0.822, 0.758),  # lower-left cheek
        ( 0.074, -0.785, 0.842),  # upper-left wing
        ( 0.042, -0.758, 0.882),  # top-left brow
        ( 0.000, -0.764, 0.868),  # top center V-notch (iconic GSX-R shield!)
        (-0.042, -0.758, 0.882),  # top-right brow
        (-0.074, -0.785, 0.842),  # upper-right wing
        (-0.056, -0.822, 0.758),  # lower-right cheek
    ]
    center_back = Vector((0.0, -0.742, 0.794))
    outer_verts = [bm_hl.verts.new(p) for p in hl_outline]
    rim_verts = [bm_hl.verts.new(Vector(p) + Vector((0, 0.036, 0))) for p in hl_outline]
    c_vert = bm_hl.verts.new(center_back)

    n_hl = len(hl_outline)
    for i in range(n_hl):
        i1 = (i + 1) % n_hl
        f_bezel = bm_hl.faces.new((outer_verts[i], outer_verts[i1], rim_verts[i1], rim_verts[i]))
        f_bezel.material_index = 2
        f_ref = bm_hl.faces.new((rim_verts[i], rim_verts[i1], c_vert))
        f_ref.material_index = 0

    # Stacked Dual Reflector Cones & Bulbs (Upper Low-Beam + Lower High-Beam — exact GSX-R face!)
    for z_b, y_b, r_cone, r_bulb in [(0.828, -0.772, 0.042, 0.019), (0.752, -0.802, 0.034, 0.016)]:
        add_cylinder(bm_hl, (0.0, y_b + 0.025, z_b), (0.0, y_b - 0.018, z_b - 0.008),
                     r_cone * 0.45, r_cone, segs=22, cap=True, mat_idx=0)
        add_cylinder(bm_hl, (0.0, y_b + 0.010, z_b), (0.0, y_b - 0.016, z_b - 0.005),
                     r_bulb, r_bulb * 0.85, segs=16, cap=True, mat_idx=1)

    # Twin upper corner position-light bulbs
    for s in (-1, 1):
        add_cylinder(bm_hl, (s * 0.046, -0.768, 0.854), (s * 0.046, -0.792, 0.854), 0.010, 0.008, segs=12, cap=True, mat_idx=1)

    ob_hl = finish_mesh(bm_hl, "Headlight_Reflector", col, mat=hl_mats, smooth=True, auto_smooth_deg=35.0)

    # B. Clear Polycarbonate Headlight Outer Lens (curved flush over the diamond nose opening)
    bm_lens = bmesh.new()
    lens_verts = [bm_lens.verts.new(Vector(p) + Vector((0, -0.006, 0))) for p in hl_outline]
    lens_center = bm_lens.verts.new(Vector((0.0, -0.826, 0.798)))
    for i in range(n_hl):
        i1 = (i + 1) % n_hl
        bm_lens.faces.new((lens_verts[i], lens_verts[i1], lens_center))
    ob_lens = finish_mesh(bm_lens, "Headlight_Lens", col, mat=mats['Mat_Glass_Clear'], smooth=True, auto_smooth_deg=55.0)

    # C. Flush-Mount Teardrop Side Turn Signals on upper side fairing cheeks
    bm_sig = bmesh.new()
    for s in (-1, 1):
        add_cylinder(bm_sig, (s * 0.228, -0.59, 0.685), (s * 0.244, -0.59, 0.685), 0.016, 0.008, segs=14, cap=True, mat_idx=0)
    ob_sig = finish_mesh(bm_sig, "Front_Turn_Signals", col, mat=mats['Mat_Chrome'], smooth=True, auto_smooth_deg=45.0)

    # D. Rear Clear/Smoked Trapezoidal LED Taillight + Fender Eliminator Plate Bracket
    bm_tl = bmesh.new()
    # 0: Clear/Red LED Taillight, 1: Black Bracket/Housing, 2: Chrome Reflector Trim
    tl_mats = [mats['Mat_Taillight_Clear'], mats['Mat_Plastic_Black'], mats['Mat_Chrome']]

    # Iconic GSX-R trapezoidal rear taillight tucked cleanly into the pink tail frame!
    tl_w_top, tl_w_bot = 0.056, 0.070
    tl_pts = [
        (-tl_w_bot, 1.022, 0.952),
        ( tl_w_bot, 1.022, 0.952),
        ( tl_w_top, 1.036, 1.008),
        (-tl_w_top, 1.036, 1.008),
    ]
    tl_front = [Vector(p) + Vector((0, -0.032, 0)) for p in tl_pts]
    v_back = [bm_tl.verts.new(p) for p in tl_pts]
    v_frnt = [bm_tl.verts.new(p) for p in tl_front]
    f_l = bm_tl.faces.new(v_back)
    f_l.material_index = 0
    for i in range(4):
        i1 = (i + 1) % 4
        f_s = bm_tl.faces.new((v_frnt[i], v_frnt[i1], v_back[i1], v_back[i]))
        f_s.material_index = 1
    # Center vertical divider rib inside clear LED lens (signature GSX-R look from rear view!)
    add_box(bm_tl, (0.0, 1.030, 0.980), (0.008, 0.012, 0.056), rot_euler=(-0.24, 0, 0), mat_idx=1)

    # Compact Black Fender Eliminator / License Plate Bracket under tail
    add_box(bm_tl, (0.0, 0.875, 0.855), (0.088, 0.012, 0.085), rot_euler=(0.72, 0, 0), bevel=0.002, mat_idx=1)
    # Angled plate holder tab sticking down slightly (visible in side profile!)
    add_box(bm_tl, (0.0, 0.935, 0.818), (0.145, 0.006, 0.095), rot_euler=(0.72, 0, 0), bevel=0.002, mat_idx=1)
    # Tiny LED license plate light housing
    add_box(bm_tl, (0.0, 0.920, 0.872), (0.038, 0.022, 0.016), bevel=0.003, mat_idx=1)

    ob_tl = finish_mesh(bm_tl, "Taillight_And_Bracket", col, mat=tl_mats, smooth=True, auto_smooth_deg=35.0)

    return [ob_hl, ob_lens, ob_sig, ob_tl]


# ==============================================================================
#  6. Clip-On Handlebars, Controls, Dash, Mirrors & Frame Sliders
# ==============================================================================
def build_cockpit_and_mirrors(col, mats):
    bm = bmesh.new()
    # 0: Black Plastic/Metal Controls, 1: Rubber Grips, 2: Chrome Bar Ends/Hardware,
    # 3: Mirror Reflective Glass, 4: Brake Fluid Cup, 5: LCD Dash Screen, 6: Alloy Silver
    mat_list = [
        mats['Mat_Plastic_Black'],
        mats['Mat_Rubber_Grip'],
        mats['Mat_Chrome'],
        mats['Mat_Mirror_Glass'],
        mats['Mat_Fluid_Cup'],
        mats['Mat_LCD_Dash'],
        mats['Mat_Alloy_Silver'],
    ]

    rake = math.radians(FORK_RAKE_DEG)
    up_dir = Vector((0.0, math.sin(rake), math.cos(rake)))
    axle_c = Vector((0.0, FRONT_Y, FRONT_Z))
    p_clamp = axle_c + up_dir * 0.618

    # 1. CLIP-ON HANDLEBARS, GRIPS, BAR ENDS, LEVERS & FLUID RESERVOIR
    for s in (-1, 1):
        p_mount = p_clamp + Vector((s * FORK_HALF_X, 0.0, 0.0))
        # Clip-on collar around upper fork tube
        add_cylinder(bm, p_mount - up_dir * 0.016, p_mount + up_dir * 0.016, 0.032, 0.032, segs=18, cap=True, mat_idx=0)
        # Handlebar tube angling outward, backward (+Y) and slightly downward (-Z)
        p_bar_mid = p_mount + Vector((s * 0.095, 0.035, -0.022))
        p_bar_end = p_mount + Vector((s * 0.218, 0.082, -0.058))
        add_cylinder(bm, p_mount, p_bar_mid, 0.012, 0.012, segs=14, cap=True, mat_idx=0)
        # Black textured rubber grip
        add_cylinder(bm, p_bar_mid, p_bar_end, 0.0165, 0.016, segs=16, cap=True, mat_idx=1)
        # Chrome bar-end weight
        bar_dir = (p_bar_end - p_bar_mid).normalized()
        add_cylinder(bm, p_bar_end, p_bar_end + bar_dir * 0.026, 0.0155, 0.0135, segs=16, cap=True, mat_idx=2)

        # Switchgear control cube near inner grip
        add_box(bm, p_bar_mid - bar_dir * 0.015, (0.042, 0.044, 0.044), bevel=0.006, mat_idx=0)

        # Curved Brake (right -X) & Clutch (left +X) Levers in front of grips
        lev_pts = [
            p_bar_mid + Vector((0, -0.024, -0.005)),
            p_bar_mid + bar_dir * 0.045 + Vector((0, -0.048, -0.012)),
            p_bar_mid + bar_dir * 0.105 + Vector((0, -0.052, -0.018)),
            p_bar_mid + bar_dir * 0.135 + Vector((0, -0.036, -0.020)),
        ]
        create_tube_along_points(bm, lev_pts, [0.006, 0.0055, 0.005, 0.0085], segs=8, cap_start=True, cap_end=True, mat_idx=6)

    # Translucent White/Amber Front Brake Fluid Reservoir Cup on RIGHT handlebar (-X)
    p_res = p_clamp + Vector((-0.148, 0.015, 0.046))
    add_cylinder(bm, p_res + Vector((0, 0, -0.022)), p_res + Vector((0, 0, 0.020)), 0.018, 0.019, segs=18, cap=True, mat_idx=4)
    add_cylinder(bm, p_res + Vector((0, 0, 0.018)), p_res + Vector((0, 0, 0.028)), 0.020, 0.020, segs=18, cap=True, mat_idx=0)
    add_cylinder(bm, p_clamp + Vector((-0.145, 0.015, 0.0)), p_res + Vector((0, 0, -0.020)), 0.004, 0.004, segs=8, mat_idx=0)

    # 2. INSTRUMENT CLUSTER (tucked cleanly behind smoked windscreen!)
    dash_c = Vector((0.0, -0.575, 0.945))
    add_box(bm, dash_c, (0.175, 0.078, 0.068), rot_euler=(-0.55, 0, 0), bevel=0.012, mat_idx=0)
    # Tachometer circular bezel + LCD screen
    add_cylinder(bm, dash_c + Vector((0.036, 0.025, 0.020)), dash_c + Vector((0.036, 0.042, 0.032)),
                 0.032, 0.030, segs=22, cap=True, mat_idx=5)
    add_box(bm, dash_c + Vector((-0.032, 0.030, 0.024)), (0.065, 0.010, 0.042), rot_euler=(-0.55, 0, 0), mat_idx=5)

    # 3. TWIN AERODYNAMIC MIRRORS (very distinctive in front and rear views!)
    for s in (-1, 1):
        # Rubberized mounting base bolted to upper nose fairing flank
        p_base = Vector((s * 0.148, -0.605, 0.935))
        add_box(bm, p_base, (0.028, 0.062, 0.022), rot_euler=(0.32, s * 0.45, 0), bevel=0.005, mat_idx=0)

        # Swept black stalk curving outward & upward
        stalk_pts = [
            p_base,
            Vector((s * 0.215, -0.595, 0.985)),
            Vector((s * 0.275, -0.585, 1.030)),
            Vector((s * 0.305, -0.580, 1.045)),
        ]
        create_tube_along_points(bm, stalk_pts, [(0.009, 0.013), (0.008, 0.011), (0.007, 0.010), (0.008, 0.010)],
                                 segs=10, cap_start=True, cap_end=True, mat_idx=0)

        # Sleek rounded aerodynamic mirror housing head (approx 12cm wide x 7.5cm tall)
        mc = Vector((s * 0.358, -0.582, 1.062))
        m_rot = Euler((0.06, -s * 0.14, s * 0.18), 'XYZ').to_matrix().to_4x4()
        # Sculpted teardrop mirror shell (convex front, flat glass rear)
        n_ms = 18
        rim_m = []
        front_m = []
        for k in range(n_ms):
            th = 2.0 * math.pi * k / n_ms
            # Rounded trapezoid/oval profile matching GSX-R mirrors
            mx = math.cos(th) * 0.064
            mz = math.sin(th) * 0.040 * (1.0 + 0.15 * math.cos(th) * s)
            # Local coords: +Y is rear (mirror glass), -Y is front (convex aerodynamic shell)
            p_rim = mc + (m_rot @ Vector((mx, 0.012, mz)))
            p_mid = mc + (m_rot @ Vector((mx * 0.72, -0.024, mz * 0.72)))
            rim_m.append(bm.verts.new(p_rim))
            front_m.append(bm.verts.new(p_mid))
        p_apex = bm.verts.new(mc + (m_rot @ Vector((0.0, -0.042, 0.0))))
        for k in range(n_ms):
            k1 = (k + 1) % n_ms
            f1 = bm.faces.new((rim_m[k], rim_m[k1], front_m[k1], front_m[k]))
            f1.material_index = 0
            f2 = bm.faces.new((front_m[k], front_m[k1], p_apex))
            f2.material_index = 0
        # Reflective mirror glass face on rear (+Y side, bright light mirror visible in rear view!)
        glass_ring = []
        for k in range(n_ms):
            th = 2.0 * math.pi * k / n_ms
            mx = math.cos(th) * 0.056
            mz = math.sin(th) * 0.034 * (1.0 + 0.15 * math.cos(th) * s)
            glass_ring.append(bm.verts.new(mc + (m_rot @ Vector((mx, 0.014, mz)))))
        for k in range(n_ms):
            k1 = (k + 1) % n_ms
            fb = bm.faces.new((rim_m[k], glass_ring[k], glass_ring[k1], rim_m[k1]))
            fb.material_index = 0
        fg = bm.faces.new(list(reversed(glass_ring)) if s > 0 else list(reversed(glass_ring)))
        fg.material_index = 3

    # 4. BLACK DELRIN FRAME SLIDERS (protruding clearly from mid-fairing sides in front & rear views!)
    for s in (-1, 1):
        add_cylinder(bm, (s * 0.165, -0.225, 0.568), (s * 0.245, -0.225, 0.568), 0.018, 0.018, segs=18, cap=True, mat_idx=6)
        add_cylinder(bm, (s * 0.242, -0.225, 0.568), (s * 0.302, -0.225, 0.568), 0.022, 0.021, segs=20, cap=True, mat_idx=0)
        add_cylinder(bm, (s * 0.300, -0.225, 0.568), (s * 0.310, -0.225, 0.568), 0.020, 0.015, segs=20, cap=True, mat_idx=0)

    return finish_mesh(bm, "Cockpit_And_Mirrors", col, mat=mat_list, smooth=True, auto_smooth_deg=42.0)


def build_part3(mats, col_root=None):
    col_det = ensure_collection("Engine_Exhaust_Cockpit", col_root)
    eng = build_engine_and_radiator(col_det, mats)
    exh = build_exhaust_system(col_det, mats)
    drv = build_drivetrain_left(col_det, mats)
    ws = build_windscreen(col_det, mats)
    lights = build_lights_and_bracket(col_det, mats)
    cockpit = build_cockpit_and_mirrors(col_det, mats)
    print("Part 3 built: Engine, Carbon Exhaust, Drivetrain, Windscreen, Lights, Cockpit & Mirrors")
    return [eng, exh, drv, ws, cockpit] + lights
