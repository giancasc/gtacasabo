"""
Part 1: Shared Utilities, Materials, Forged 5-Y-Spoke Wheels, Brembo Hypure Brakes,
Ohlins NPX 25/30 Gold USD Forks, Aluminum Front Frame, 7th-Gen Hollow Symmetrical
Double-Sided Swingarm, Ohlins TTX36 Rear Shock & CNC Rearsets
for the 2025/2026 Ducati Panigale V4 S (Blender 5.3).

Coordinate System (GTA Casabo / glTF Y-up compatible):
  - Forward: -Y   (becomes +Z in glTF)
  - Back:    +Y
  - Up:      +Z   (ground at Z = 0.0)
  - Left:    +X   (Chain/Sprocket side)
  - Right:   -X   (Brake/Clutch/Exhaust outlet side)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")

# Shared livery UV projection bounds (must match generate_textures.py)
UV_Y_MIN = -0.95
UV_Y_MAX =  1.05
UV_Z_MIN =  0.10
UV_Z_MAX =  1.10

# Real 2025/2026 Ducati Panigale V4 S geometry (meters)
WHEELBASE = 1.485
FRONT_Y = -0.7425
FRONT_Z =  0.302
FRONT_R =  0.302        # 120/70-ZR17 Pirelli Diablo Supercorsa SP
FRONT_RIM_R = 0.216     # 17" forged rim outer radius
FRONT_W =  0.122

REAR_Y =   0.7425
REAR_Z =   0.320
REAR_R =   0.320        # 200/60-ZR17 wide superbike rear tire
REAR_RIM_R = 0.216
REAR_W =   0.200

FORK_RAKE_DEG = 24.0
FORK_HALF_X = 0.104     # 208 mm center-to-center Ohlins NPX 25/30 forks
SWINGARM_PIVOT_Y = 0.215
SWINGARM_PIVOT_Z = 0.425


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


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h):
    h = h.lstrip('#')
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, 1.0)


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


def finish_mesh(bm, name, col, mat=None, smooth=True, location=(0, 0, 0)):
    """Finalize bmesh into a Blender 5.3 mesh object (compatible with Blender 4.1+/5.3 shading)."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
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


def apply_side_livery_uv(ob, split_lr_materials=True):
    """
    Assign world-space side-projection UVs (U=Y, V=Z) for crisp Ducati side livery.
    When split_lr_materials=True and ob has [Mat_Ducati_Livery_L, Mat_Ducati_Livery_R],
    assigns material slot 0 for left (+X) faces and slot 1 for right (-X) faces so
    text reads cleanly left-to-right from BOTH sides!
    """
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv_layer = me.uv_layers.active.data
    mw = ob.matrix_world
    can_split = split_lr_materials and len(ob.data.materials) >= 2
    for poly in me.polygons:
        if can_split:
            wc = mw @ poly.center
            poly.material_index = 0 if wc.x >= 0.0 else 1
        for li in poly.loop_indices:
            v = mw @ me.vertices[me.loops[li].vertex_index].co
            u = (v.y - UV_Y_MIN) / (UV_Y_MAX - UV_Y_MIN)
            vv = (v.z - UV_Z_MIN) / (UV_Z_MAX - UV_Z_MIN)
            uv_layer[li].uv = (u, vv)


def create_tube_along_points(bm, pts, radii, segs=16, cap_start=True, cap_end=True, mat_idx=0):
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
            t = (pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()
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

    faces = []
    for i in range(n - 1):
        for s in range(segs):
            s1 = (s + 1) % segs
            f = bm.faces.new((rings[i][s], rings[i][s1], rings[i + 1][s1], rings[i + 1][s]))
            f.material_index = mat_idx
            faces.append(f)
    if cap_start:
        f = bm.faces.new(list(reversed(rings[0])))
        f.material_index = mat_idx
        faces.append(f)
    if cap_end:
        f = bm.faces.new(rings[-1])
        f.material_index = mat_idx
        faces.append(f)
    return faces


def add_cylinder(bm, p0, p1, r0, r1=None, segs=20, cap=True, mat_idx=0):
    if r1 is None:
        r1 = r0
    return create_tube_along_points(bm, [p0, p1], [r0, r1], segs=segs, cap_start=cap, cap_end=cap, mat_idx=mat_idx)


def add_box(bm, center, size, rot_euler=(0, 0, 0), bevel=0.0, mat_idx=0):
    mat = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = res['verts']
    vset = set(verts)
    if bevel > 0.0:
        edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
        bres = bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
        for v in bres.get('verts', []):
            vset.add(v)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_lathe_x(bm, center_y, center_z, profile_xr, segs=40, mat_idx=0, uv_layer=None, close_loop=True):
    """Revolve a 2D (x, radius) profile around an axis parallel to X at (center_y, center_z)."""
    n_p = len(profile_xr)
    rings = []
    for s in range(segs):
        th = 2.0 * math.pi * s / segs
        cy = math.cos(th)
        cz = math.sin(th)
        ring = []
        for (px, pr) in profile_xr:
            ring.append(bm.verts.new((px, center_y + cy * pr, center_z + cz * pr)))
        rings.append(ring)

    faces = []
    n_seg_p = n_p if close_loop else n_p - 1
    for s in range(segs):
        s1 = (s + 1) % segs
        v_coord0 = s / float(segs)
        v_coord1 = (s + 1) / float(segs)
        for j in range(n_seg_p):
            j1 = (j + 1) % n_p
            u_coord0 = j / float(max(1, n_p - 1))
            u_coord1 = j1 / float(max(1, n_p - 1))
            try:
                f = bm.faces.new((rings[s][j], rings[s1][j], rings[s1][j1], rings[s][j1]))
                f.material_index = mat_idx
                if uv_layer is not None:
                    f.loops[0][uv_layer].uv = (u_coord0, v_coord0)
                    f.loops[1][uv_layer].uv = (u_coord0, v_coord1)
                    f.loops[2][uv_layer].uv = (u_coord1, v_coord1)
                    f.loops[3][uv_layer].uv = (u_coord1, v_coord0)
                faces.append(f)
            except ValueError:
                pass
    return faces


# ==============================================================================
#  Materials (Blender 5.3 Principled BSDF)
# ==============================================================================
def make_simple_mat(name, hex_col, metallic=0.0, roughness=0.35, coat=0.0, coat_rough=0.06,
                    specular=0.5, emission_hex=None, emission_strength=0.0,
                    alpha=1.0, transmission=0.0, ior=1.48):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    set_in(bsdf, "Base Color", hex_rgba(hex_col))
    set_in(bsdf, "Metallic", metallic)
    set_in(bsdf, "Roughness", roughness)
    set_in(bsdf, "Specular IOR Level", specular)
    set_in(bsdf, "Coat Weight", coat)
    set_in(bsdf, "Coat Roughness", coat_rough)
    set_in(bsdf, "IOR", ior)
    set_in(bsdf, "Transmission Weight", transmission)
    set_in(bsdf, "Alpha", alpha)
    if emission_hex and emission_strength > 0.0:
        set_in(bsdf, "Emission Color", hex_rgba(emission_hex))
        set_in(bsdf, "Emission Strength", emission_strength)
    else:
        set_in(bsdf, "Emission Strength", 0.0)
    return mat


def create_materials():
    mats = {}

    # 1) Ducati Rosso Corsa Solid (glossy Italian multi-layer clearcoat red)
    mats['Mat_Ducati_Red'] = make_simple_mat(
        "Ducati_Rosso_Corsa", "#C80A15", metallic=0.12, roughness=0.18,
        coat=0.92, coat_rough=0.04, specular=0.60
    )

    # 2) Ducati Rosso Corsa Side Livery (Left +X and Right -X for non-mirrored typography on both sides!)
    for side_tag in ("L", "R"):
        mat_liv = bpy.data.materials.new(f"Ducati_Livery_Red_{side_tag}")
        mat_liv.use_nodes = True
        nt = mat_liv.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        tex_alb = nt.nodes.new("ShaderNodeTexImage")
        tex_alb.image = load_image(os.path.join(TEX_DIR, f"ducati_livery_albedo_{side_tag}.png"), 'sRGB')
        tex_alb.extension = 'EXTEND'
        tex_rgh = nt.nodes.new("ShaderNodeTexImage")
        tex_rgh.image = load_image(os.path.join(TEX_DIR, "ducati_livery_roughness.png"), 'Non-Color')
        tex_rgh.extension = 'EXTEND'
        nt.links.new(tex_alb.outputs['Color'], bsdf.inputs['Base Color'])
        nt.links.new(tex_rgh.outputs['Color'], bsdf.inputs['Roughness'])
        set_in(bsdf, "Metallic", 0.10)
        set_in(bsdf, "Coat Weight", 0.88)
        set_in(bsdf, "Coat Roughness", 0.04)
        set_in(bsdf, "Specular IOR Level", 0.58)
        mats[f'Mat_Ducati_Livery_{side_tag}'] = mat_liv
    mats['Mat_Ducati_Livery_Pair'] = [mats['Mat_Ducati_Livery_L'], mats['Mat_Ducati_Livery_R']]

    # 3) Matte/Satin Twill Carbon Fiber
    mat_carb = bpy.data.materials.new("Ducati_Carbon_Fiber")
    mat_carb.use_nodes = True
    nt = mat_carb.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs['Scale'].default_value = (14.0, 14.0, 14.0)
    t_ca = nt.nodes.new("ShaderNodeTexImage")
    t_ca.image = load_image(os.path.join(TEX_DIR, "ducati_carbon_albedo.png"), 'sRGB')
    t_cb = nt.nodes.new("ShaderNodeTexImage")
    t_cb.image = load_image(os.path.join(TEX_DIR, "ducati_carbon_bump.png"), 'Non-Color')
    bmp = nt.nodes.new("ShaderNodeBump")
    bmp.inputs['Strength'].default_value = 0.14
    bmp.inputs['Distance'].default_value = 0.002
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], t_ca.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], t_cb.inputs['Vector'])
    nt.links.new(t_ca.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(t_cb.outputs['Color'], bmp.inputs['Height'])
    nt.links.new(bmp.outputs['Normal'], bsdf.inputs['Normal'])
    set_in(bsdf, "Metallic", 0.18)
    set_in(bsdf, "Roughness", 0.34)
    set_in(bsdf, "Coat Weight", 0.45)
    set_in(bsdf, "Coat Roughness", 0.14)
    mats['Mat_Carbon'] = mat_carb

    # 4) Pirelli Diablo Supercorsa Tire Rubber with tread bump
    mat_tire = bpy.data.materials.new("Pirelli_Supercorsa_Tire")
    mat_tire.use_nodes = True
    nt = mat_tire.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    t_tb = nt.nodes.new("ShaderNodeTexImage")
    t_tb.image = load_image(os.path.join(TEX_DIR, "ducati_tire_bump.png"), 'Non-Color')
    bmp_t = nt.nodes.new("ShaderNodeBump")
    bmp_t.inputs['Strength'].default_value = 0.35
    bmp_t.inputs['Distance'].default_value = 0.004
    nt.links.new(t_tb.outputs['Color'], bmp_t.inputs['Height'])
    nt.links.new(bmp_t.outputs['Normal'], bsdf.inputs['Normal'])
    set_in(bsdf, "Base Color", hex_rgba("#121316"))
    set_in(bsdf, "Roughness", 0.78)
    set_in(bsdf, "Specular IOR Level", 0.24)
    mats['Mat_Tire'] = mat_tire

    # 5) Perforated Alcantara Race Seat
    mat_seat = bpy.data.materials.new("Alcantara_Race_Seat")
    mat_seat.use_nodes = True
    nt = mat_seat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc_s = nt.nodes.new("ShaderNodeTexCoord")
    mp_s = nt.nodes.new("ShaderNodeMapping")
    mp_s.inputs['Scale'].default_value = (12.0, 12.0, 12.0)
    t_sb = nt.nodes.new("ShaderNodeTexImage")
    t_sb.image = load_image(os.path.join(TEX_DIR, "ducati_seat_bump.png"), 'Non-Color')
    bmp_s = nt.nodes.new("ShaderNodeBump")
    bmp_s.inputs['Strength'].default_value = 0.22
    bmp_s.inputs['Distance'].default_value = 0.002
    nt.links.new(tc_s.outputs['Object'], mp_s.inputs['Vector'])
    nt.links.new(mp_s.outputs['Vector'], t_sb.inputs['Vector'])
    nt.links.new(t_sb.outputs['Color'], bmp_s.inputs['Height'])
    nt.links.new(bmp_s.outputs['Normal'], bsdf.inputs['Normal'])
    set_in(bsdf, "Base Color", hex_rgba("#141519"))
    set_in(bsdf, "Roughness", 0.86)
    set_in(bsdf, "Specular IOR Level", 0.18)
    mats['Mat_Seat'] = mat_seat

    # 6) 6.9-inch MotoGP TFT Dashboard Screen
    mat_tft = bpy.data.materials.new("Ducati_TFT_69")
    mat_tft.use_nodes = True
    nt = mat_tft.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    t_tft = nt.nodes.new("ShaderNodeTexImage")
    t_tft.image = load_image(os.path.join(TEX_DIR, "ducati_tft_dash.png"), 'sRGB')
    nt.links.new(t_tft.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(t_tft.outputs['Color'], bsdf.inputs['Emission Color'])
    set_in(bsdf, "Emission Strength", 2.2)
    set_in(bsdf, "Roughness", 0.08)
    set_in(bsdf, "Coat Weight", 0.8)
    mats['Mat_TFT_Screen'] = mat_tft

    # 7) Forged Aluminum Rims (Satin Black) + Bright Ducati Red Pinstripe
    mats['Mat_Rim_Black'] = make_simple_mat("Forged_Rim_Black", "#16181D", metallic=0.82, roughness=0.28, coat=0.25)
    mats['Mat_Rim_Stripe'] = make_simple_mat("Ducati_Rim_Stripe_Red", "#F21422", metallic=0.04, roughness=0.18, coat=0.75)

    # 8) Cast Aluminum Frame & Hollow Symmetrical Swingarm (signature 2025 V4 raw satin silver-grey aluminum!)
    mats['Mat_Cast_Alum'] = make_simple_mat("Ducati_Cast_Aluminum", "#A8B0BA", metallic=0.88, roughness=0.30, specular=0.55)
    mats['Mat_Frame_Dark'] = make_simple_mat("Ducati_Frame_Anthracite", "#2B2F36", metallic=0.72, roughness=0.36)
    mats['Mat_Alloy_Bright'] = make_simple_mat("CNC_Billet_Silver", "#D0D6DE", metallic=0.94, roughness=0.18)
    mats['Mat_Chrome'] = make_simple_mat("Mirror_Chrome", "#E8ECF2", metallic=0.98, roughness=0.05)

    # 9) Ohlins Signature Gold (NPX 25/30 Forks) + Ohlins Yellow Spring (TTX36)
    mats['Mat_Ohlins_Gold'] = make_simple_mat("Ohlins_Anodized_Gold", "#D4A024", metallic=0.92, roughness=0.20, coat=0.25)
    mats['Mat_Ohlins_TiN'] = make_simple_mat("Ohlins_TiN_Stanchion", "#E2B83B", metallic=0.96, roughness=0.09)
    mats['Mat_Ohlins_Yellow'] = make_simple_mat("Ohlins_Spring_Yellow", "#F2C400", metallic=0.10, roughness=0.24, coat=0.5)

    # 10) Brembo Hypure Calipers (Titanium Grey) + Steel Brake Discs + Gold Bobbins
    mats['Mat_Brembo_Grey'] = make_simple_mat("Brembo_Hypure_Titanium", "#6E737B", metallic=0.88, roughness=0.26)
    mats['Mat_Brake_Disc'] = make_simple_mat("Brake_Rotor_Steel", "#B2B8C0", metallic=0.92, roughness=0.24)
    mats['Mat_Rotor_Carrier'] = make_simple_mat("Brake_Carrier_Black", "#1D1F24", metallic=0.76, roughness=0.34)

    # 11) Engine Desmosedici Stradale V4 (Dark Magnesium/Bronze casings + Matte Black core)
    mats['Mat_Engine_Black'] = make_simple_mat("Desmo_Engine_Black", "#1C1E22", metallic=0.45, roughness=0.44)
    mats['Mat_Engine_Bronze'] = make_simple_mat("Desmo_Magnesium_Bronze", "#5E5245", metallic=0.78, roughness=0.34)
    mats['Mat_Titanium'] = make_simple_mat("Titanium_Exhaust", "#B2A594", metallic=0.90, roughness=0.28)
    mats['Mat_Chain_Steel'] = make_simple_mat("Drive_Chain_Steel", "#767B84", metallic=0.90, roughness=0.30)

    # 12) Dark Plastics, Cavity, Grips, Mirrors
    mats['Mat_Plastic_Black'] = make_simple_mat("Satin_Black_Plastic", "#17181C", metallic=0.04, roughness=0.46)
    mats['Mat_Dark_Cavity'] = make_simple_mat("Dark_Intake_Cavity", "#090A0C", metallic=0.05, roughness=0.72)
    mats['Mat_Grip_Rubber'] = make_simple_mat("Handlebar_Grip_Rubber", "#111214", metallic=0.0, roughness=0.82)

    # 13) Smoked Double-Bubble Windscreen & Lights (smooth BLENDED alpha — no stipple/dither noise!)
    mats['Mat_Windscreen'] = make_simple_mat(
        "Smoked_Windscreen", "#10141C", metallic=0.12, roughness=0.04,
        coat=0.95, coat_rough=0.02, transmission=0.0, ior=1.49, alpha=0.52
    )
    if hasattr(mats['Mat_Windscreen'], 'surface_render_method'):
        mats['Mat_Windscreen'].surface_render_method = 'BLENDED'
    mats['Mat_Headlight_Glass'] = make_simple_mat(
        "Headlight_Lens_Glass", "#1C2430", metallic=0.25, roughness=0.05,
        coat=0.95, transmission=0.0, ior=1.50, alpha=1.0
    )
    mats['Mat_LED_DRL'] = make_simple_mat(
        "Ducati_White_DRL", "#FFFFFF", metallic=0.0, roughness=0.10,
        emission_hex="#F4F9FF", emission_strength=11.0
    )
    mats['Mat_LED_Tail'] = make_simple_mat(
        "Ducati_Red_LED_Tail", "#E00A14", metallic=0.0, roughness=0.12,
        emission_hex="#FF141E", emission_strength=9.5
    )
    mats['Mat_LED_Amber'] = make_simple_mat(
        "Mirror_Amber_Signal", "#FF8C10", metallic=0.0, roughness=0.15,
        emission_hex="#FF9514", emission_strength=4.5
    )

    return mats


# ==============================================================================
#  1. Forged Aluminum 5-Y-Spoke Wheel + Pirelli Tire + Brembo Brake Discs
# ==============================================================================
def build_wheel(col, mats, is_front=True):
    """
    Build wheel centered at local origin (0,0,0) and positioned at axle world coords,
    so Wheel_F / Wheel_R can spin cleanly around local X in game engines too.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # 0: Tire, 1: Forged Black Rim, 2: Red Pinstripe, 3: Steel Disc, 4: Carrier Black,
    # 5: Ohlins/Gold Bobbins, 6: Billet Silver Axle/Sprocket, 7: Chain Steel
    mat_list = [
        mats['Mat_Tire'],
        mats['Mat_Rim_Black'],
        mats['Mat_Rim_Stripe'],
        mats['Mat_Brake_Disc'],
        mats['Mat_Rotor_Carrier'],
        mats['Mat_Ohlins_Gold'],
        mats['Mat_Alloy_Bright'],
        mats['Mat_Chain_Steel'],
    ]

    R = FRONT_R if is_front else REAR_R
    rim_r = FRONT_RIM_R if is_front else REAR_RIM_R
    half_w = (FRONT_W if is_front else REAR_W) * 0.5
    rim_hw = half_w * 0.80

    # 1) Sculpted rounded sportbike tire profile (Pirelli Diablo Supercorsa SP)
    prof_tire = []
    n_arc = 22
    for i in range(n_arc + 1):
        t = i / float(n_arc)  # 0=right bead (-X), 0.5=center crown, 1=left bead (+X)
        ang = (t - 0.5) * math.pi  # -pi/2 .. +pi/2
        # Slightly pointed V-profile sportbike tire for aggressive cornering silhouette
        sx = math.sin(ang)
        cz = math.cos(ang)
        x = sx * half_w
        # Smoothly blend sidewall near bead
        r = rim_r - 0.006 + (R - rim_r + 0.006) * (cz ** 0.72)
        prof_tire.append((x, r))
    # Close inner bead tuck
    prof_tire.append((rim_hw * 0.94, rim_r - 0.012))
    prof_tire.append((-rim_hw * 0.94, rim_r - 0.012))
    add_lathe_x(bm, 0.0, 0.0, prof_tire, segs=48, mat_idx=0, uv_layer=uv_layer, close_loop=True)

    # 2) Forged Aluminum Rim Barrel & Flanges
    prof_rim = [
        (-rim_hw,        rim_r + 0.003),
        (-rim_hw * 0.96, rim_r - 0.014),
        (-rim_hw * 0.60, rim_r - 0.024),
        ( 0.0,           rim_r - 0.028),
        ( rim_hw * 0.60, rim_r - 0.024),
        ( rim_hw * 0.96, rim_r - 0.014),
        ( rim_hw,        rim_r + 0.003),
        ( rim_hw * 0.88, rim_r + 0.004),
        ( rim_hw * 0.82, rim_r - 0.012),
        (-rim_hw * 0.82, rim_r - 0.012),
        (-rim_hw * 0.88, rim_r + 0.004),
    ]
    add_lathe_x(bm, 0.0, 0.0, prof_rim, segs=48, mat_idx=1, close_loop=True)

    # 3) Signature Crisp Ducati Red Rim Lip Pinstripe on both sides (clearly visible on outer rim flange!)
    for s in (-1, 1):
        st_prof = [
            (s * (rim_hw + 0.0020), rim_r + 0.002),
            (s * (rim_hw + 0.0025), rim_r - 0.011),
            (s * (rim_hw - 0.0030), rim_r - 0.011),
            (s * (rim_hw - 0.0030), rim_r + 0.002),
        ]
        add_lathe_x(bm, 0.0, 0.0, st_prof, segs=48, mat_idx=2, close_loop=True)

    # 4) Central Forged Hub & Hollow Axle
    hub_hw = 0.056 if is_front else 0.088
    hub_r = 0.044 if is_front else 0.054
    add_cylinder(bm, (-hub_hw, 0, 0), (hub_hw, 0, 0), hub_r, hub_r, segs=28, cap=True, mat_idx=1)
    add_cylinder(bm, (-hub_hw - 0.022, 0, 0), (hub_hw + 0.022, 0, 0), 0.018, 0.018, segs=20, cap=True, mat_idx=6)

    # 5) Panigale V4 S Exclusive 5-Split-Y-Spoke Forged Aluminum Spokes (10 slender sculpted legs!)
    n_y = 5
    r_split = hub_r + 0.055
    r_outer = rim_r - 0.020
    for k in range(n_y):
        base_ang = 2.0 * math.pi * k / n_y
        # Short sculpted stem from hub to split
        p_hub = Vector((0.0, math.cos(base_ang) * (hub_r - 0.004), math.sin(base_ang) * (hub_r - 0.004)))
        p_mid = Vector((0.0, math.cos(base_ang) * r_split, math.sin(base_ang) * r_split))
        create_tube_along_points(bm, [p_hub, p_mid], [(0.018, 0.011), (0.014, 0.009)], segs=8, mat_idx=1)
        # Split into 2 delicate forged Y-arms fanning out to rim
        for branch in (-1, 1):
            a_end = base_ang + branch * math.radians(17.5)
            p_rim = Vector((branch * 0.008, math.cos(a_end) * r_outer, math.sin(a_end) * r_outer))
            p_knee = p_mid.lerp(p_rim, 0.45) + Vector((branch * 0.004, 0, 0))
            create_tube_along_points(bm, [p_mid, p_knee, p_rim],
                                     [(0.011, 0.007), (0.009, 0.006), (0.010, 0.0065)], segs=8, mat_idx=1)

    # 6) Brake Discs (Front: Twin 338.5 mm floating T-drive discs; Rear: single 245 mm right-side disc)
    if is_front:
        disc_r_out = 0.169      # 338 mm diameter
        disc_r_in = 0.132
        carrier_r_in = 0.048
        for s in (-1, 1):
            dx = s * 0.068
            # Outer brushed steel braking track
            d_prof = [
                (dx - 0.0028, disc_r_in),
                (dx - 0.0028, disc_r_out),
                (dx + 0.0028, disc_r_out),
                (dx + 0.0028, disc_r_in),
            ]
            add_lathe_x(bm, 0.0, 0.0, d_prof, segs=44, mat_idx=3, close_loop=True)
            # Dark anodized inner floating carrier ring + 5 spider arms
            c_prof = [
                (dx - 0.0022, disc_r_in - 0.018),
                (dx - 0.0022, disc_r_in + 0.002),
                (dx + 0.0022, disc_r_in + 0.002),
                (dx + 0.0022, disc_r_in - 0.018),
            ]
            add_lathe_x(bm, 0.0, 0.0, c_prof, segs=36, mat_idx=4, close_loop=True)
            for k in range(5):
                ang = 2.0 * math.pi * k / 5.0 + 0.25
                pa = Vector((s * (hub_hw - 0.005), math.cos(ang) * carrier_r_in, math.sin(ang) * carrier_r_in))
                pb = Vector((dx, math.cos(ang) * (disc_r_in - 0.010), math.sin(ang) * (disc_r_in - 0.010)))
                create_tube_along_points(bm, [pa, pb], [(0.004, 0.010), (0.004, 0.008)], segs=6, mat_idx=4)
            # 10 Gold floating Brembo T-drive bobbins around carrier seam
            for k in range(10):
                ang = 2.0 * math.pi * k / 10.0
                by = math.cos(ang) * disc_r_in
                bz = math.sin(ang) * disc_r_in
                add_cylinder(bm, (dx - 0.0048, by, bz), (dx + 0.0048, by, bz), 0.0062, 0.0062, segs=10, cap=True, mat_idx=5)
    else:
        # Rear right-side (-X) 245 mm brake rotor
        dx = -0.098
        d_prof = [
            (dx - 0.0026, 0.088),
            (dx - 0.0026, 0.1225),
            (dx + 0.0026, 0.1225),
            (dx + 0.0026, 0.088),
        ]
        add_lathe_x(bm, 0.0, 0.0, d_prof, segs=36, mat_idx=3, close_loop=True)
        for k in range(5):
            ang = 2.0 * math.pi * k / 5.0
            pa = Vector((-hub_hw, math.cos(ang) * 0.050, math.sin(ang) * 0.050))
            pb = Vector((dx, math.cos(ang) * 0.092, math.sin(ang) * 0.092))
            create_tube_along_points(bm, [pa, pb], [(0.004, 0.009), (0.004, 0.008)], segs=6, mat_idx=4)

        # Rear left-side (+X) CNC aluminum rear sprocket (41-tooth style)
        sx = 0.106
        sp_prof = [
            (sx - 0.0038, 0.068),
            (sx - 0.0038, 0.114),
            (sx + 0.0038, 0.114),
            (sx + 0.0038, 0.068),
        ]
        add_lathe_x(bm, 0.0, 0.0, sp_prof, segs=40, mat_idx=6, close_loop=True)
        # Sprocket carrier flange + 5 dark lightening hubs
        add_cylinder(bm, (hub_hw, 0, 0), (sx, 0, 0), 0.072, 0.070, segs=24, cap=True, mat_idx=4)
        for k in range(6):
            ang = 2.0 * math.pi * k / 6.0
            by, bz = math.cos(ang) * 0.060, math.sin(ang) * 0.060
            add_cylinder(bm, (sx - 0.006, by, bz), (sx + 0.006, by, bz), 0.0055, 0.0055, segs=8, cap=True, mat_idx=5)

    loc = (0.0, FRONT_Y, FRONT_Z) if is_front else (0.0, REAR_Y, REAR_Z)
    name = "Wheel_F" if is_front else "Wheel_R"
    return finish_mesh(bm, name, col, mat=mat_list, smooth=True, location=loc)


# ==============================================================================
#  2. Ohlins NPX 25/30 Pressurized Gold USD Forks, Triple Clamps & Brembo Hypure Calipers
# ==============================================================================
def build_front_forks_and_brakes(col, mats):
    bm = bmesh.new()
    # 0: Ohlins Gold Outer, 1: Ohlins TiN Gold Stanchion, 2: Billet Silver Clamps/Feet,
    # 3: Dark Anthracite Clamp/Damper, 4: Brembo Hypure Titanium Caliper, 5: Ducati Red Brembo Accent
    mat_list = [
        mats['Mat_Ohlins_Gold'],
        mats['Mat_Ohlins_TiN'],
        mats['Mat_Alloy_Bright'],
        mats['Mat_Frame_Dark'],
        mats['Mat_Brembo_Grey'],
        mats['Mat_Ducati_Red'],
    ]

    rake = math.radians(FORK_RAKE_DEG)
    fork_up = Vector((0.0, math.sin(rake), math.cos(rake))).normalized()
    fork_fwd = Vector((0.0, -math.cos(rake), math.sin(rake))).normalized()

    axle_c = Vector((0.0, FRONT_Y, FRONT_Z))
    for s in (-1, 1):
        fx = s * FORK_HALF_X
        p_foot = Vector((fx, FRONT_Y, FRONT_Z))
        p_st_top = p_foot + fork_up * 0.255
        p_out_bot = p_foot + fork_up * 0.220
        p_out_top = p_foot + fork_up * 0.680

        # CNC billet fork axle foot (radial caliper mounting lugs)
        add_box(bm, p_foot + fork_up * 0.025, (0.036, 0.056, 0.068), rot_euler=(-rake, 0, 0), bevel=0.005, mat_idx=2)
        # Signature Ohlins NPX 25/30 pressurized lower gas canister sticking forward-down on each fork foot!
        p_gas0 = p_foot + fork_fwd * 0.034 + fork_up * 0.006
        p_gas1 = p_gas0 + fork_up * 0.105
        add_cylinder(bm, p_gas0, p_gas1, 0.0125, 0.0125, segs=14, cap=True, mat_idx=0)
        add_cylinder(bm, p_gas0 - fork_up * 0.010, p_gas0, 0.010, 0.012, segs=12, cap=True, mat_idx=3)

        # 43 mm TiN Gold lower inner stanchion
        add_cylinder(bm, p_foot + fork_up * 0.045, p_st_top, 0.0215, 0.0215, segs=22, cap=True, mat_idx=1)
        # Dust seal ring
        add_cylinder(bm, p_out_bot - fork_up * 0.014, p_out_bot + fork_up * 0.004, 0.0265, 0.028, segs=22, cap=True, mat_idx=3)
        # Anodized Ohlins Gold outer USD fork tube (54 mm)
        add_cylinder(bm, p_out_bot, p_out_top, 0.0275, 0.0275, segs=24, cap=True, mat_idx=0)
        # Smart EC 3.0 electronic adjuster cap on top of fork leg!
        add_cylinder(bm, p_out_top, p_out_top + fork_up * 0.018, 0.022, 0.016, segs=18, cap=True, mat_idx=3)
        add_cylinder(bm, p_out_top + fork_up * 0.018, p_out_top + fork_up * 0.028, 0.009, 0.008, segs=12, cap=True, mat_idx=0)

        # Brembo Hypure 4-Piston Radial Monobloc Brake Caliper (mounted aft of fork leg clamping 338mm disc!)
        cal_c = Vector((s * 0.072, FRONT_Y + 0.132, FRONT_Z - 0.045))
        add_box(bm, cal_c, (0.048, 0.068, 0.108), rot_euler=(-0.38, 0, 0), bevel=0.010, mat_idx=4)
        # Sculpted cooling ribs & red Brembo racing accent stripe on outer caliper face
        add_box(bm, cal_c + Vector((s * 0.023, -0.004, 0.002)), (0.006, 0.042, 0.024),
                rot_euler=(-0.38, 0, 0), bevel=0.002, mat_idx=5)
        # Radial mounting spacer brackets from fork foot to caliper
        p_lug1 = p_foot + fork_up * 0.048 - fork_fwd * 0.020
        p_lug2 = p_foot - fork_up * 0.018 - fork_fwd * 0.020
        add_cylinder(bm, p_lug1, cal_c + Vector((s * 0.010, -0.015, 0.036)), 0.010, 0.009, segs=10, mat_idx=2)
        add_cylinder(bm, p_lug2, cal_c + Vector((s * 0.010, -0.015, -0.036)), 0.010, 0.009, segs=10, mat_idx=2)

    # Lower & Upper CNC Billet Triple Clamps (signature Ducati weight-relieved silver top yoke!)
    p_low_clamp = axle_c + fork_up * 0.445
    p_top_clamp = axle_c + fork_up * 0.655
    add_box(bm, p_low_clamp - fork_fwd * 0.016, (FORK_HALF_X * 2.0 + 0.064, 0.072, 0.036),
            rot_euler=(-rake, 0, 0), bevel=0.006, mat_idx=3)
    # Sculpted upper billet aluminum triple clamp
    add_box(bm, p_top_clamp - fork_fwd * 0.018, (FORK_HALF_X * 2.0 + 0.066, 0.068, 0.022),
            rot_euler=(-rake, 0, 0), bevel=0.005, mat_idx=2)
    # Steering stem shaft + anodized central steering nut
    p_stem_bot = p_low_clamp - fork_fwd * 0.032
    p_stem_top = p_top_clamp - fork_fwd * 0.032
    add_cylinder(bm, p_stem_bot, p_stem_top + fork_up * 0.012, 0.022, 0.022, segs=18, cap=True, mat_idx=3)
    add_cylinder(bm, p_stem_top + fork_up * 0.010, p_stem_top + fork_up * 0.022, 0.018, 0.016, segs=6, cap=True, mat_idx=2)

    # Transverse Ohlins Electronic Steering Damper right behind upper triple clamp!
    p_damper = p_top_clamp - fork_fwd * 0.052 + fork_up * 0.014
    add_cylinder(bm, p_damper + Vector((-0.095, 0, 0)), p_damper + Vector((0.095, 0, 0)), 0.0085, 0.0085, segs=12, mat_idx=0)
    add_cylinder(bm, p_damper + Vector((-0.040, 0, 0)), p_damper + Vector((0.040, 0, 0)), 0.013, 0.013, segs=14, mat_idx=3)

    return finish_mesh(bm, "Front_Forks_And_Brakes", col, mat=mat_list, smooth=True)


# ==============================================================================
#  3. Ducati Aluminum "Front Frame", Rear Subframe, 7th-Gen Hollow Symmetrical
#     Double-Sided Swingarm, Ohlins TTX36 Rear Shock & CNC Rearsets
# ==============================================================================
def build_frame_and_swingarm(col, mats):
    bm = bmesh.new()
    # 0: Cast Satin Aluminum (Front Frame + Hollow Symmetrical Swingarm!), 1: Dark Anthracite Subframe,
    # 2: Ohlins Gold Shock Body, 3: Ohlins Yellow Spring, 4: Billet Silver Pegs/Hardware,
    # 5: Brembo Rear Caliper, 6: Carbon Heel Guards
    mat_list = [
        mats['Mat_Cast_Alum'],
        mats['Mat_Frame_Dark'],
        mats['Mat_Ohlins_Gold'],
        mats['Mat_Ohlins_Yellow'],
        mats['Mat_Alloy_Bright'],
        mats['Mat_Brembo_Grey'],
        mats['Mat_Carbon'],
    ]

    # --- A) Ducati Cast-Aluminum "Front Frame" (signature twin exposed side spars!) ---
    rake = math.radians(FORK_RAKE_DEG)
    fork_up = Vector((0.0, math.sin(rake), math.cos(rake))).normalized()
    fork_fwd = Vector((0.0, -math.cos(rake), math.sin(rake))).normalized()
    head_c = Vector((0.0, FRONT_Y, FRONT_Z)) + fork_up * 0.545 - fork_fwd * 0.032

    # Steering head tube
    add_cylinder(bm, head_c - fork_up * 0.085, head_c + fork_up * 0.085, 0.036, 0.036, segs=20, cap=True, mat_idx=0)

    for s in (-1, 1):
        # Iconic Ducati V4 Front Frame upper-side cast aluminum beam curving from steering head back over V4 engine
        spar_pts = [
            (s * 0.036, head_c.y + 0.01, head_c.z + 0.020),
            (s * 0.135, -0.34, 0.775),
            (s * 0.165, -0.18, 0.740),
            (s * 0.155, -0.02, 0.680),
            (s * 0.130,  0.12, 0.585),
        ]
        spar_rads = [(0.022, 0.036), (0.024, 0.044), (0.022, 0.040), (0.018, 0.032), (0.016, 0.026)]
        create_tube_along_points(bm, spar_pts, spar_rads, segs=12, mat_idx=0)

        # Lower diagonal truss leg of Front Frame bolting to cylinder head
        leg_pts = [
            (s * 0.036, head_c.y + 0.01, head_c.z - 0.055),
            (s * 0.145, -0.31, 0.665),
            (s * 0.155, -0.15, 0.585),
            (s * 0.125,  0.02, 0.520),
        ]
        create_tube_along_points(bm, leg_pts, [(0.014, 0.022), (0.016, 0.026), (0.015, 0.022), (0.014, 0.018)], segs=10, mat_idx=0)

        # Cast aluminum swingarm pivot side plates (connecting V4 engine rear to swingarm pivot)
        piv_pts = [
            (s * 0.130, 0.12, 0.585),
            (s * 0.136, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z + 0.04),
            (s * 0.134, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z - 0.03),
        ]
        create_tube_along_points(bm, piv_pts, [(0.018, 0.030), (0.022, 0.042), (0.018, 0.028)], segs=10, mat_idx=0)

        # Lightweight dark cast-aluminum rear subframe tucked neatly into solo tail undertail!
        sub_top = [
            (s * 0.118, 0.14, 0.655),
            (s * 0.106, 0.36, 0.745),
            (s * 0.080, 0.60, 0.835),
            (s * 0.054, 0.78, 0.892),
        ]
        create_tube_along_points(bm, sub_top, [(0.014, 0.020), (0.013, 0.018), (0.011, 0.014), (0.008, 0.011)], segs=8, mat_idx=1)
        sub_bot = [
            (s * 0.122, 0.19, 0.505),
            (s * 0.104, 0.42, 0.675),
            (s * 0.080, 0.62, 0.828),
        ]
        create_tube_along_points(bm, sub_bot, 0.011, segs=8, mat_idx=1)

    # --- B) 2025/2026 Panigale V4 SIGNATURE: Hollow Symmetrical Double-Sided Swingarm! ---
    # Cross-pivot hub
    add_cylinder(bm, (-0.132, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z), (0.132, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z),
                 0.034, 0.034, segs=18, cap=True, mat_idx=0)
    # Pivot boss bolts
    add_cylinder(bm, (-0.144, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z), (0.144, SWINGARM_PIVOT_Y, SWINGARM_PIVOT_Z),
                 0.016, 0.016, segs=12, cap=True, mat_idx=4)

    for s in (-1, 1):
        # Upper arched hollow-beam chord (gull-wing arch clearing rear tire & creating big oval lightening window!)
        arm_top = [
            (s * 0.128, SWINGARM_PIVOT_Y + 0.01, SWINGARM_PIVOT_Z + 0.028),
            (s * 0.138, 0.355, 0.468),
            (s * 0.146, 0.515, 0.445),
            (s * 0.142, 0.645, 0.392),
            (s * 0.136, REAR_Y, REAR_Z + 0.016),
        ]
        create_tube_along_points(bm, arm_top,
                                 [(0.020, 0.022), (0.022, 0.025), (0.020, 0.023), (0.017, 0.019), (0.016, 0.018)],
                                 segs=10, mat_idx=0)
        # Lower straight/swept hollow-beam chord (frames the iconic large triangular/oval cutout!)
        arm_bot = [
            (s * 0.126, SWINGARM_PIVOT_Y + 0.01, SWINGARM_PIVOT_Z - 0.026),
            (s * 0.138, 0.365, 0.338),
            (s * 0.144, 0.535, 0.312),
            (s * 0.140, 0.655, 0.308),
            (s * 0.136, REAR_Y, REAR_Z - 0.016),
        ]
        create_tube_along_points(bm, arm_bot,
                                 [(0.018, 0.018), (0.020, 0.020), (0.018, 0.018), (0.016, 0.016), (0.015, 0.016)],
                                 segs=10, mat_idx=0)
        # Vertical cast reinforcing web near pivot and rear axle block
        add_box(bm, (s * 0.134, 0.285, 0.400), (0.028, 0.055, 0.095), rot_euler=(0.08, 0, 0), bevel=0.005, mat_idx=0)
        # CNC rear axle adjuster block at wheel hub
        add_box(bm, (s * 0.136, REAR_Y, REAR_Z), (0.032, 0.082, 0.058), rot_euler=(0, 0, 0), bevel=0.006, mat_idx=0)
        add_box(bm, (s * 0.146, REAR_Y + 0.022, REAR_Z), (0.014, 0.026, 0.024), rot_euler=(0, 0, 0), bevel=0.003, mat_idx=4)

    # Transverse swingarm bridge brace ahead of rear tire
    add_box(bm, (0.0, 0.335, 0.425), (0.260, 0.052, 0.068), rot_euler=(0.20, 0, 0), bevel=0.008, mat_idx=0)

    # Rear Brembo 2-piston brake caliper tucked on right (-X) swingarm
    add_box(bm, (-0.104, REAR_Y - 0.072, REAR_Z + 0.082), (0.042, 0.058, 0.044), rot_euler=(0.35, 0, 0), bevel=0.007, mat_idx=5)

    # --- C) Ohlins TTX36 Electronic Rear Monoshock (iconic yellow coil spring + gold reservoir!) ---
    sh_top = Vector((0.0, 0.195, 0.615))
    sh_bot = Vector((0.0, 0.325, 0.385))
    sh_axis = (sh_bot - sh_top).normalized()
    sh_len = (sh_bot - sh_top).length
    # Inner gold shock damper cylinder & chrome shaft
    add_cylinder(bm, sh_top, sh_top + sh_axis * (sh_len * 0.58), 0.022, 0.022, segs=18, cap=True, mat_idx=2)
    add_cylinder(bm, sh_top + sh_axis * (sh_len * 0.50), sh_bot, 0.010, 0.010, segs=14, cap=True, mat_idx=4)
    # Piggyback Ohlins gold gas reservoir flanking top of shock (visible through frame!)
    res_p0 = sh_top + Vector((-0.038, 0.015, -0.010))
    res_p1 = res_p0 + sh_axis * 0.095
    add_cylinder(bm, res_p0, res_p1, 0.016, 0.016, segs=16, cap=True, mat_idx=2)
    # Helical Ohlins Yellow Coil Spring
    ref_v = Vector((1, 0, 0))
    u_v = sh_axis.cross(ref_v).normalized()
    w_v = u_v.cross(sh_axis).normalized()
    coil_pts = []
    n_turns = 7
    n_pts = 56
    for i in range(n_pts + 1):
        t = i / float(n_pts)
        th = t * n_turns * 2.0 * math.pi
        c_pos = sh_top + sh_axis * (0.035 + t * (sh_len - 0.075))
        coil_pts.append(c_pos + (u_v * math.cos(th) + w_v * math.sin(th)) * 0.034)
    create_tube_along_points(bm, coil_pts, 0.0068, segs=8, cap_start=True, cap_end=True, mat_idx=3)

    # --- D) CNC Billet Rider Rearsets, Footpegs, Carbon Heel Guards & Controls ---
    for s in (-1, 1):
        # Main triangular rearset mounting hanger
        add_box(bm, (s * 0.155, 0.255, 0.395), (0.014, 0.095, 0.068), rot_euler=(0.24, 0, 0), bevel=0.003, mat_idx=4)
        # Knurled CNC aluminum rider footpeg
        add_cylinder(bm, (s * 0.160, 0.285, 0.382), (s * 0.238, 0.285, 0.382), 0.011, 0.010, segs=12, cap=True, mat_idx=4)
        # Sculpted Carbon Fiber Heel Guard
        add_box(bm, (s * 0.164, 0.258, 0.455), (0.006, 0.088, 0.064), rot_euler=(0.30, s * 0.08, 0), bevel=0.002, mat_idx=6)
        # Rear brake lever (-X) / Quickshifter gear pedal (+X)
        add_cylinder(bm, (s * 0.175, 0.275, 0.378), (s * 0.185, 0.165, 0.365), 0.0065, 0.0055, segs=8, mat_idx=4)
        add_cylinder(bm, (s * 0.180, 0.165, 0.365), (s * 0.222, 0.165, 0.365), 0.0075, 0.0075, segs=10, mat_idx=1)

    return finish_mesh(bm, "Frame_And_Hollow_Swingarm", col, mat=mat_list, smooth=True)


def build_part1(col):
    mats = create_materials()
    obs = [
        build_wheel(col, mats, is_front=True),
        build_wheel(col, mats, is_front=False),
        build_front_forks_and_brakes(col, mats),
        build_frame_and_swingarm(col, mats),
    ]
    return mats, obs
