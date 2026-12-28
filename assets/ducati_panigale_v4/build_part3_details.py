"""
Part 3: Desmosedici Stradale 90-deg V4 Engine & Dual Radiator, Signature Panigale V4
Under-Engine Twin Titanium Exhaust, Left Drive Chain & Kickstand, Smoked Double-Bubble
Windscreen, 6.9-inch MotoGP TFT Dashboard, Clip-On Handlebars with Brembo Master Cylinder
& Race Lever Guard, and Stealth Aerodynamic Fairing Mirrors with Amber LED Strips.
"""
import math
import bpy
import bmesh
from mathutils import Vector, Euler

from build_part1_chassis import (
    FRONT_Y, FRONT_Z, REAR_Y, REAR_Z, FORK_RAKE_DEG, FORK_HALF_X,
    pchip, finish_mesh, add_cylinder, add_box, create_tube_along_points
)


# ==============================================================================
#  1. Desmosedici Stradale 90° V4 Engine & Dual Stacked Radiator/Oil Cooler
# ==============================================================================
def build_engine_and_radiator(col, mats):
    bm = bmesh.new()
    # 0: Dark Engine Core, 1: Magnesium/Bronze Clutch & Stator Covers,
    # 2: Billet Silver Bolts/Fittings, 3: Dark Radiator Fins
    mat_list = [
        mats['Mat_Engine_Black'],
        mats['Mat_Engine_Bronze'],
        mats['Mat_Alloy_Bright'],
        mats['Mat_Dark_Cavity'],
    ]

    # Main 90° V4 crankcase & cassette gearbox
    add_box(bm, (0.0, 0.00, 0.415), (0.28, 0.36, 0.25), rot_euler=(0.06, 0, 0), bevel=0.022, mat_idx=0)
    # Forward-tilted front V4 cylinder bank & rear vertical cylinder bank
    add_box(bm, (0.0, -0.15, 0.565), (0.29, 0.20, 0.22), rot_euler=(-0.48, 0, 0), bevel=0.016, mat_idx=0)
    add_box(bm, (0.0,  0.07, 0.600), (0.26, 0.17, 0.21), rot_euler=( 0.42, 0, 0), bevel=0.015, mat_idx=0)
    # Deep V4 oil sump tucked inside belly pan
    add_box(bm, (0.0, -0.04, 0.240), (0.21, 0.28, 0.12), bevel=0.014, mat_idx=0)

    # Signature Ducati Magnesium-Bronze Right Clutch Cover (-X, visible behind fairing cutout!)
    add_cylinder(bm, (-0.130, 0.020, 0.382), (-0.184, 0.020, 0.382), 0.092, 0.084, segs=28, cap=True, mat_idx=1)
    add_cylinder(bm, (-0.178, 0.020, 0.382), (-0.194, 0.020, 0.382), 0.060, 0.054, segs=24, cap=True, mat_idx=1)
    # Sculpted dry/slipper clutch accent ring + 8 stainless perimeter bolts
    add_cylinder(bm, (-0.190, 0.020, 0.382), (-0.197, 0.020, 0.382), 0.034, 0.032, segs=20, cap=True, mat_idx=0)
    for k in range(8):
        th = 2.0 * math.pi * k / 8.0
        by = 0.020 + math.cos(th) * 0.078
        bz = 0.382 + math.sin(th) * 0.078
        add_cylinder(bm, (-0.180, by, bz), (-0.188, by, bz), 0.004, 0.004, segs=6, cap=True, mat_idx=2)

    # Secondary water-pump / ignition cover forward of clutch
    add_cylinder(bm, (-0.138, -0.085, 0.435), (-0.178, -0.085, 0.435), 0.045, 0.039, segs=20, cap=True, mat_idx=1)

    # Left Magnesium-Bronze Stator Cover & Front Sprocket Cover (+X)
    add_cylinder(bm, (0.130, -0.015, 0.390), (0.182, -0.015, 0.390), 0.078, 0.068, segs=24, cap=True, mat_idx=1)
    add_box(bm, (0.146, 0.105, 0.380), (0.046, 0.110, 0.110), bevel=0.010, mat_idx=0)

    # Curved Dual Stacked Superbike Radiator (top) + Oil Cooler (bottom) behind front wheel
    add_box(bm, (0.0, -0.375, 0.545), (0.36, 0.044, 0.23), rot_euler=(-0.36, 0, 0), bevel=0.006, mat_idx=3)
    for s in (-1, 1):
        add_box(bm, (s * 0.182, -0.375, 0.545), (0.024, 0.050, 0.24), rot_euler=(-0.36, 0, 0), bevel=0.005, mat_idx=0)
    add_box(bm, (0.0, -0.415, 0.335), (0.26, 0.038, 0.095), rot_euler=(-0.20, 0, 0), bevel=0.005, mat_idx=3)

    return finish_mesh(bm, "Desmosedici_V4_Engine_Radiator", col, mat=mat_list, smooth=True)


# ==============================================================================
#  2. Signature Panigale V4 Under-Engine Twin Titanium Exhaust (tucked under belly!)
# ==============================================================================
def build_under_engine_exhaust(col, mats):
    """
    Authentic Panigale V4 exhaust architecture: compact under-engine collector box
    with twin stubby slash-cut brushed titanium outlets emerging cleanly beneath the
    lower belly pan (preserving the clean exposed hollow symmetrical swingarm!).
    """
    bm = bmesh.new()
    # 0: Brushed Titanium Pipe/Outlets, 1: Dark Exhaust Bore, 2: Carbon Heat Shield, 3: Dark Collector Box
    mat_list = [
        mats['Mat_Titanium'],
        mats['Mat_Dark_Cavity'],
        mats['Mat_Carbon'],
        mats['Mat_Engine_Black'],
    ]

    # Front cylinder twin titanium headers curving down behind oil cooler
    for hx in (-0.075, 0.075):
        h_pts = [
            (hx, -0.26, 0.50),
            (hx * 0.92, -0.31, 0.34),
            (hx * 0.72, -0.24, 0.195),
            (hx * 0.45, -0.05, 0.185),
            (hx * 0.30,  0.10, 0.190),
        ]
        create_tube_along_points(bm, h_pts, 0.019, segs=12, mat_idx=0)

    # Rear cylinder bank header loop tucking down behind rear shock into belly collector
    for hx in (-0.068, 0.068):
        r_pts = [
            (hx, 0.15, 0.58),
            (hx * 1.12, 0.23, 0.46),
            (hx * 0.90, 0.22, 0.28),
            (hx * 0.50, 0.15, 0.195),
        ]
        create_tube_along_points(bm, r_pts, 0.018, segs=12, mat_idx=0)

    # Compact Under-Belly Titanium/Black Pre-Silencer Catalyst Chamber
    add_box(bm, (0.0, 0.165, 0.195), (0.215, 0.22, 0.095), rot_euler=(-0.06, 0, 0), bevel=0.016, mat_idx=3)

    # Signature Panigale V4 Twin Stubby Brushed-Titanium Slash-Cut Outlets (one emerging right -X, one left +X / paired under-belly!)
    for s in (-1, 1):
        p0 = Vector((s * 0.095, 0.215, 0.188))
        p1 = Vector((s * 0.165, 0.305, 0.205))
        p2 = Vector((s * 0.182, 0.345, 0.212))
        # Outer titanium sleeve
        add_cylinder(bm, p0, p2, 0.029, 0.032, segs=22, cap=True, mat_idx=0)
        # Inner dark exhaust bore + perforated baffle ring
        ax = (p2 - p0).normalized()
        add_cylinder(bm, p1, p2 + ax * 0.004, 0.024, 0.025, segs=20, cap=True, mat_idx=1)
        # Sculpted carbon fiber belly exhaust shroud lip hugging each outlet
        add_box(bm, (s * 0.145, 0.265, 0.230), (0.058, 0.125, 0.014),
                rot_euler=(0.14, s * 0.28, -s * 0.32), bevel=0.003, mat_idx=2)

    return finish_mesh(bm, "Under_Engine_Twin_Exhaust", col, mat=mat_list, smooth=True)


# ==============================================================================
#  3. Left Drive Chain, Carbon Chain Guard & Side Kickstand (+X side)
# ==============================================================================
def build_drivetrain_left(col, mats):
    bm = bmesh.new()
    # 0: Chain Steel, 1: Carbon Chain Guard, 2: Black Forged Kickstand
    mat_list = [mats['Mat_Chain_Steel'], mats['Mat_Carbon'], mats['Mat_Frame_Dark']]

    cx = 0.108
    front_sp = Vector((cx, 0.105, 0.380))
    rear_sp = Vector((cx, REAR_Y, REAR_Z))
    p_f_top = front_sp + Vector((0, 0, 0.044))
    p_r_top = rear_sp + Vector((0, 0, 0.114))
    p_f_bot = front_sp + Vector((0, 0, -0.044))
    p_r_bot = rear_sp + Vector((0, 0, -0.114))

    for pa, pb in [(p_f_top, p_r_top), (p_f_bot, p_r_bot)]:
        add_box(bm, (pa + pb) * 0.5, (0.015, (pb - pa).length, 0.015),
                rot_euler=(math.atan2(pb.z - pa.z, pb.y - pa.y), 0, 0), bevel=0.002, mat_idx=0)
        n_links = 24
        for k in range(n_links):
            pt = pa.lerp(pb, k / float(n_links - 1))
            add_cylinder(bm, pt + Vector((-0.009, 0, 0)), pt + Vector((0.009, 0, 0)), 0.006, 0.006, segs=6, cap=True, mat_idx=0)

    for k in range(14):
        th = -math.pi * 0.5 + (k / 13.0) * math.pi
        pt = rear_sp + Vector((0, math.cos(th) * 0.115, math.sin(th) * 0.115))
        add_cylinder(bm, pt + Vector((-0.009, 0, 0)), pt + Vector((0.009, 0, 0)), 0.006, 0.006, segs=6, cap=True, mat_idx=0)

    # Carbon upper chain guard hugging top of hollow swingarm
    guard_pts = [(0.116, 0.30, 0.452), (0.118, 0.46, 0.462), (0.116, 0.62, 0.448), (0.114, 0.72, 0.435)]
    create_tube_along_points(bm, guard_pts, [(0.020, 0.008)] * 4, segs=8, mat_idx=1)

    # Tucked black forged aluminum side kickstand on left (+X)
    ks_pts = [(0.140, 0.145, 0.250), (0.175, 0.265, 0.205), (0.192, 0.395, 0.165)]
    create_tube_along_points(bm, ks_pts, [0.010, 0.009, 0.008], segs=8, mat_idx=2)
    add_box(bm, (0.195, 0.405, 0.162), (0.036, 0.042, 0.008), rot_euler=(-0.35, 0.2, 0), bevel=0.002, mat_idx=2)

    return finish_mesh(bm, "Drive_Chain_And_Kickstand", col, mat=mat_list, smooth=True)


# ==============================================================================
#  4. Smoked Double-Bubble Aerodynamic Windscreen
# ==============================================================================
def build_windscreen(col, mats):
    bm = bmesh.new()
    n_u = 18
    n_v = 20

    grid = []
    for i in range(n_u + 1):
        tu = i / float(n_u)  # 0=front lower lip tucked into nose, 1=upper trailing edge
        y = pchip([(0.0, -0.785), (0.35, -0.665), (0.72, -0.525), (1.0, -0.395)], tu)
        z_center = pchip([(0.0, 0.858), (0.35, 0.968), (0.72, 1.078), (1.0, 1.132)], tu)
        hw = pchip([(0.0, 0.072), (0.28, 0.145), (0.65, 0.175), (0.90, 0.166), (1.0, 0.135)], tu)
        arch_drop = pchip([(0.0, 0.025), (0.35, 0.095), (0.75, 0.135), (1.0, 0.105)], tu)

        row = []
        for j in range(n_v + 1):
            tv = (j / float(n_v)) * 2.0 - 1.0
            av = abs(tv)
            x = tv * hw
            # Double-bubble race canopy dome in center!
            bubble = 0.024 * math.exp(-((av / 0.48) ** 2)) * math.sin(tu * math.pi)
            z = z_center - (av ** 1.95) * arch_drop + bubble
            # Slight sweep-back at outer windscreen edges
            y_loc = y + (av ** 1.6) * 0.055
            row.append(bm.verts.new((x, y_loc, z)))
        grid.append(row)

    for i in range(n_u):
        for j in range(n_v):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))

    ob = finish_mesh(bm, "Windscreen_Smoked_Bubble", col, mat=mats['Mat_Windscreen'], smooth=True)
    sol = ob.modifiers.new("Solidify", 'SOLIDIFY')
    sol.thickness = 0.004
    sol.offset = -1.0
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier="Solidify")
    ob.select_set(False)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


# ==============================================================================
#  5. 6.9-inch MotoGP TFT Dashboard, Clip-On Handlebars, Brembo Master Cylinder & Lever Guard
# ==============================================================================
def build_cockpit_and_controls(col, mats):
    bm = bmesh.new()
    # 0: Dark Anthracite Housing/Clip-ons, 1: Grip Rubber, 2: Billet Silver Levers/Guard,
    # 3: Ducati Red Kill Switch/Accent, 4: Smoked Brake Reservoir, 5: Carbon Lever Guard Tip
    mat_list = [
        mats['Mat_Frame_Dark'],
        mats['Mat_Grip_Rubber'],
        mats['Mat_Alloy_Bright'],
        mats['Mat_Ducati_Red'],
        mats['Mat_Windscreen'],
        mats['Mat_Carbon'],
    ]

    rake = math.radians(FORK_RAKE_DEG)
    fork_up = Vector((0.0, math.sin(rake), math.cos(rake))).normalized()
    fork_fwd = Vector((0.0, -math.cos(rake), math.sin(rake))).normalized()
    p_top_clamp = Vector((0.0, FRONT_Y, FRONT_Z)) + fork_up * 0.642

    # --- A) Clip-On Handlebars (7° race drop, 16° rear sweep) ---
    for s in (-1, 1):
        p_collar = Vector((s * FORK_HALF_X, p_top_clamp.y, p_top_clamp.z - 0.020))
        # Clamp collar around Ohlins gold fork leg
        add_cylinder(bm, p_collar - fork_up * 0.018, p_collar + fork_up * 0.018, 0.032, 0.032, segs=18, cap=True, mat_idx=0)
        bar_dir = Vector((s * 0.94, 0.30, -0.14)).normalized()
        p_bar0 = p_collar + Vector((s * 0.020, 0.012, -0.005))
        p_bar1 = p_bar0 + bar_dir * 0.215
        # Aluminum clip-on bar tube
        add_cylinder(bm, p_bar0, p_bar1, 0.0115, 0.0115, segs=16, cap=True, mat_idx=0)
        # Switchgear pod
        p_sw = p_bar0 + bar_dir * 0.052
        add_box(bm, p_sw, (0.044, 0.046, 0.052), rot_euler=(0, 0, s * 0.28), bevel=0.006, mat_idx=0)
        # Red Ducati engine-kill / mode toggle accent on right switchgear
        if s < 0:
            add_box(bm, p_sw + Vector((0.002, 0.022, 0.008)), (0.016, 0.010, 0.014), bevel=0.002, mat_idx=3)
        # Ribbed black race handlebar grip
        p_g0 = p_bar0 + bar_dir * 0.082
        p_g1 = p_bar0 + bar_dir * 0.208
        add_cylinder(bm, p_g0, p_g1, 0.0165, 0.0165, segs=18, cap=True, mat_idx=1)
        # Bar-end weight cap
        add_cylinder(bm, p_g1, p_g1 + bar_dir * 0.016, 0.015, 0.012, segs=14, cap=True, mat_idx=2)

        # Adjustable CNC Brake (-X) / Clutch (+X) Lever ahead of grip
        p_lev0 = p_sw + Vector((0, -0.026, -0.004))
        p_lev1 = p_lev0 + bar_dir * 0.138 + Vector((0, -0.034, -0.008))
        create_tube_along_points(bm, [p_lev0, p_lev0.lerp(p_lev1, 0.5) + Vector((0, -0.010, 0)), p_lev1],
                                 [(0.005, 0.009), (0.0045, 0.008), (0.008, 0.008)], segs=8, mat_idx=2)

        # Brembo Radial Master Cylinder + Smoked Fluid Reservoir Cup on right (-X) and clutch (+X)
        p_res = p_sw + Vector((-s * 0.016, -0.022, 0.052))
        add_cylinder(bm, p_sw + Vector((-s * 0.008, -0.016, 0.022)), p_res, 0.004, 0.004, segs=8, mat_idx=0)
        add_cylinder(bm, p_res, p_res + Vector((0, 0, 0.032)), 0.018, 0.018, segs=16, cap=True, mat_idx=4)
        add_cylinder(bm, p_res + Vector((0, 0, 0.030)), p_res + Vector((0, 0, 0.038)), 0.0195, 0.0195, segs=16, cap=True, mat_idx=0)

        # Signature MotoGP CNC + Carbon Right Brake Lever Guard (-X bar end)!
        if s < 0:
            guard_pts = [
                p_g1 + bar_dir * 0.010,
                p_g1 + bar_dir * 0.024 + Vector((0, -0.030, -0.006)),
                p_g1 + bar_dir * 0.010 + Vector((0, -0.072, -0.010)),
                p_g1 - bar_dir * 0.048 + Vector((0, -0.082, -0.010)),
            ]
            create_tube_along_points(bm, guard_pts, [(0.006, 0.008), (0.006, 0.009), (0.005, 0.009), (0.004, 0.007)],
                                     segs=8, mat_idx=5)

    # --- B) 6.9-inch Widescreen MotoGP TFT Dashboard Housing ---
    dash_c = Vector((0.0, -0.590, 0.945))
    dash_rot = (math.radians(34.0), 0.0, 0.0)
    # Cast magnesium cockpit stay + slim bezel housing
    add_box(bm, dash_c + Vector((0, -0.018, -0.012)), (0.186, 0.024, 0.092), rot_euler=dash_rot, bevel=0.006, mat_idx=0)
    add_box(bm, dash_c + Vector((0, -0.048, -0.055)), (0.070, 0.065, 0.055), rot_euler=(0.25, 0, 0), bevel=0.006, mat_idx=0)

    ob_cockpit = finish_mesh(bm, "Cockpit_Bars_And_DashHousing", col, mat=mat_list, smooth=True)

    # Separate clean UV-mapped 6.9-inch TFT Display Glass Screen Quad
    bm_tft = bmesh.new()
    uv_l = bm_tft.loops.layers.uv.new("UVMap")
    w_s, h_s = 0.084, 0.037  # 168 mm x 74 mm (21:9 MotoGP 6.9" optical screen!)
    rot_m = Euler(dash_rot, 'XYZ').to_matrix()
    # Screen faces back-up toward the rider (+Y, +Z)
    corners_local = [
        Vector((-w_s, 0.002, -h_s)),
        Vector(( w_s, 0.002, -h_s)),
        Vector(( w_s, 0.002,  h_s)),
        Vector((-w_s, 0.002,  h_s)),
    ]
    vts = [bm_tft.verts.new(dash_c + rot_m @ c) for c in corners_local]
    f = bm_tft.faces.new(vts)
    # Rider sits at +Y looking toward -Y, so right side of screen is -X, left side is +X!
    uvs = [(1.0, 0.0), (0.0, 0.0), (0.0, 1.0), (1.0, 1.0)]
    for li, uv in enumerate(uvs):
        f.loops[li][uv_l].uv = uv
    ob_tft = finish_mesh(bm_tft, "Ducati_TFT_69_Screen", col, mat=mats['Mat_TFT_Screen'], smooth=False)

    return ob_cockpit, ob_tft


# ==============================================================================
#  6. Stealth Aerodynamic Fairing Mirrors with Integrated Amber LED Turn Signals
# ==============================================================================
def build_aero_mirrors(col, mats):
    bm = bmesh.new()
    # 0: Satin Black Aero Stalk/Housing, 1: Mirror Chrome Glass, 2: Amber LED Turn Strip
    mat_list = [mats['Mat_Plastic_Black'], mats['Mat_Chrome'], mats['Mat_LED_Amber']]

    for s in (-1, 1):
        # Swept aerodynamic wing-stalk rising from upper nose fairing cheeks
        stalk_pts = [
            (s * 0.145, -0.665, 0.922),
            (s * 0.215, -0.692, 0.992),
            (s * 0.285, -0.698, 1.042),
            (s * 0.342, -0.688, 1.062),
        ]
        create_tube_along_points(bm, stalk_pts, [(0.008, 0.018), (0.007, 0.015), (0.006, 0.014), (0.006, 0.012)],
                                 segs=10, mat_idx=0)
        # Sleek angular Ducati wing-shaped mirror pod
        pod_c = Vector((s * 0.365, -0.682, 1.066))
        add_box(bm, pod_c, (0.118, 0.036, 0.056), rot_euler=(0.08, -s * 0.10, -s * 0.24), bevel=0.008, mat_idx=0)
        # Reflective chrome mirror glass facing rider (+Y)
        add_box(bm, pod_c + Vector((0, 0.017, 0)), (0.104, 0.005, 0.044),
                rot_euler=(0.08, -s * 0.10, -s * 0.24), bevel=0.001, mat_idx=1)
        # Thin amber LED turn-signal blade integrated into mirror leading edge (-Y)!
        led_pts = [
            pod_c + Vector((-s * 0.044, -0.020, -0.002)),
            pod_c + Vector((0.0,        -0.022,  0.000)),
            pod_c + Vector(( s * 0.044, -0.016,  0.002)),
        ]
        create_tube_along_points(bm, led_pts, 0.0042, segs=8, mat_idx=2)

    return finish_mesh(bm, "Stealth_Aero_Mirrors", col, mat=mat_list, smooth=True)


def build_part3(mats, col):
    obs = [
        build_engine_and_radiator(col, mats),
        build_under_engine_exhaust(col, mats),
        build_drivetrain_left(col, mats),
        build_windscreen(col, mats),
    ]
    obs.extend(build_cockpit_and_controls(col, mats))
    obs.append(build_aero_mirrors(col, mats))
    return obs
