"""
Procedural high-resolution texture generator for Pink GSX-R Sportbike.
Runs inside Blender 3.6 (uses numpy + bpy.data.images).
Generates:
  - gsxr_pink_livery_albedo.png     (2048x1024 side-projected pink pearl + metallic silver tribal flames)
  - gsxr_pink_livery_metallic.png   (2048x1024 metallic mask)
  - gsxr_pink_livery_roughness.png  (2048x1024 roughness map)
  - gsxr_seat_quilted_bump.png      (512x512 diamond/hex quilted leather seat height map)
  - gsxr_carbon_albedo.png          (512x512 twill carbon fiber albedo)
  - gsxr_carbon_bump.png            (512x512 twill carbon fiber bump)
  - gsxr_tire_tread_bump.png        (512x512 curved sport radial tire tread bump)
"""
import os
import math
import numpy as np
import bpy

# World-space (Y, Z) bounds for side-projection livery UV mapping:
# U = (Y - UV_Y_MIN) / (UV_Y_MAX - UV_Y_MIN)   [0 = front nose, 1 = rear tail tip]
# V = (Z - UV_Z_MIN) / (UV_Z_MAX - UV_Z_MIN)   [0 = belly bottom, 1 = windscreen/tail top]
UV_Y_MIN = -0.92
UV_Y_MAX =  1.08
UV_Z_MIN =  0.10
UV_Z_MAX =  1.10


def save_rgba_png(arr_rgba, filepath):
    """Save HxWx4 float32 numpy array (0..1, bottom-up for Blender) to PNG."""
    h, w, _ = arr_rgba.shape
    img = bpy.data.images.new(os.path.basename(filepath), width=w, height=h, alpha=True)
    flat = np.clip(arr_rgba, 0.0, 1.0).astype(np.float32).ravel()
    img.pixels.foreach_set(flat)
    img.filepath_raw = filepath
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    print(f"Saved {filepath} ({w}x{h})")


def eval_cubic_bezier(p0, p1, p2, p3, t):
    u = 1.0 - t
    return (u**3) * p0 + 3 * (u**2) * t * p1 + 3 * u * (t**2) * p2 + (t**3) * p3


def sample_flame_stroke(ctrl_pts, widths, samples=48):
    """Sample a cubic Bezier stroke into (pts, radii) arrays."""
    p0, p1, p2, p3 = [np.array(p, dtype=np.float32) for p in ctrl_pts]
    ts = np.linspace(0.0, 1.0, samples, dtype=np.float32)
    pts = np.array([eval_cubic_bezier(p0, p1, p2, p3, t) for t in ts], dtype=np.float32)
    # Smooth width profile interpolated across t
    w_ts = np.linspace(0.0, 1.0, len(widths), dtype=np.float32)
    rads = np.interp(ts, w_ts, widths).astype(np.float32)
    return pts, rads


def stroke_sdf_box(Y, Z, pts, rads, margin=0.05):
    """Compute signed distance to a variable-radius polyline inside its bounding box."""
    y_min = float(pts[:, 0].min() - rads.max() - margin)
    y_max = float(pts[:, 0].max() + rads.max() + margin)
    z_min = float(pts[:, 1].min() - rads.max() - margin)
    z_max = float(pts[:, 1].max() + rads.max() + margin)

    H, W = Y.shape
    ys = Y[0, :]
    zs = Z[:, 0]
    ix0 = max(0, int(np.searchsorted(ys, y_min)) - 1)
    ix1 = min(W, int(np.searchsorted(ys, y_max)) + 1)
    iz0 = max(0, int(np.searchsorted(zs, z_min)) - 1)
    iz1 = min(H, int(np.searchsorted(zs, z_max)) + 1)
    if ix0 >= ix1 or iz0 >= iz1:
        return None

    subY = Y[iz0:iz1, ix0:ix1]
    subZ = Z[iz0:iz1, ix0:ix1]
    sdf = np.full(subY.shape, 1e6, dtype=np.float32)

    for i in range(len(pts) - 1):
        ay, az = pts[i]
        by, bz = pts[i + 1]
        ra, rb = rads[i], rads[i + 1]
        vy, vz = by - ay, bz - az
        seg_len2 = vy * vy + vz * vz + 1e-10
        t = ((subY - ay) * vy + (subZ - az) * vz) / seg_len2
        t = np.clip(t, 0.0, 1.0)
        py = ay + t * vy
        pz = az + t * vz
        d = np.sqrt((subY - py) ** 2 + (subZ - pz) ** 2) - (ra + t * (rb - ra))
        np.minimum(sdf, d, out=sdf)

    return iz0, iz1, ix0, ix1, sdf


def smin(a, b, k=0.012):
    """Polynomial smooth minimum for organic flame merging."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1.0 - h) + a * h - k * h * (1.0 - h)


def generate_livery_textures(out_dir, width=2048, height=1024):
    ys = np.linspace(UV_Y_MIN, UV_Y_MAX, width, dtype=np.float32)
    zs = np.linspace(UV_Z_MIN, UV_Z_MAX, height, dtype=np.float32)
    Y, Z = np.meshgrid(ys, zs)  # shape (H, W), bottom-up matching Blender UV V

    # Tribal flame strokes in world (Y, Z) meters!
    # Forward is negative Y (-0.84 nose), Rear is positive Y (+1.03 tail).
    # Each entry: (ctrl_pts[(y,z)x4], width_profile, smooth_blend_k)
    flame_groups = []

    # --- GROUP 1: MAIN SIDE FAIRING SWEEPING TRIBAL FLAMES ---
    # Flowing from front nose/ram-air edge backward and sweeping across mid-fairing
    fairing_strokes = [
        # Root glowing mass at nose-cheek/front fairing edge
        ([(-0.62, 0.56), (-0.54, 0.58), (-0.44, 0.55), (-0.34, 0.50)], [0.008, 0.040, 0.042, 0.018]),
        # Upper primary flame tongue sweeping up & back above engine cutout toward frame
        ([(-0.62, 0.62), (-0.48, 0.69), (-0.30, 0.72), (-0.10, 0.68)], [0.012, 0.026, 0.018, 0.002]),
        # Secondary upper lick curling back toward tank/frame seam
        ([(-0.46, 0.66), (-0.34, 0.66), (-0.22, 0.62), (-0.08, 0.60)], [0.018, 0.016, 0.010, 0.0015]),
        # High slender flame wisp near nose top/cheek
        ([(-0.74, 0.76), (-0.64, 0.79), (-0.54, 0.75), (-0.45, 0.69)], [0.002, 0.012, 0.014, 0.008]),
        # Mid-upper dramatic wave sweeping across side fairing center
        ([(-0.58, 0.55), (-0.42, 0.53), (-0.24, 0.52), (-0.04, 0.56)], [0.026, 0.028, 0.016, 0.002]),
        # Lower-mid sinuous S-wave flame (signature long tail on lower side fairing)
        ([(-0.56, 0.49), (-0.42, 0.43), (-0.24, 0.44), (-0.02, 0.48)], [0.024, 0.026, 0.018, 0.002]),
        # Deep sweeping lower flame tongue curling down toward belly pan
        ([(-0.50, 0.42), (-0.38, 0.34), (-0.22, 0.33), (-0.05, 0.39)], [0.020, 0.022, 0.015, 0.002]),
        # Small sharp counter-curl lick under main wave
        ([(-0.34, 0.36), (-0.25, 0.30), (-0.16, 0.27), (-0.08, 0.28)], [0.014, 0.013, 0.008, 0.0015]),
        # Forward lower fang hugging front wheel arch
        ([(-0.56, 0.52), (-0.54, 0.42), (-0.48, 0.33), (-0.40, 0.26)], [0.018, 0.017, 0.012, 0.002]),
        # Fine wispy trailing accent lick on mid fairing
        ([(-0.36, 0.48), (-0.24, 0.49), (-0.14, 0.44), (-0.06, 0.41)], [0.012, 0.011, 0.007, 0.0015]),
        # Small upper front nose curl around headlight cheek
        ([(-0.78, 0.72), (-0.70, 0.67), (-0.62, 0.61), (-0.54, 0.56)], [0.003, 0.014, 0.018, 0.016]),
    ]
    flame_groups.append((fairing_strokes, 0.014))

    # --- GROUP 2: FUEL TANK SIDE TRIBAL FLAME ---
    # Horizontal sleek silver flame along the sculpted flank of the pink fuel tank
    tank_strokes = [
        # Main sweeping tank flame body
        ([(-0.22, 0.855), (-0.12, 0.835), (-0.01, 0.840), (0.09, 0.865)], [0.002, 0.020, 0.016, 0.002]),
        # Lower counter-lick curving backward toward knee indent
        ([(-0.14, 0.835), (-0.06, 0.805), (0.02, 0.805), (0.10, 0.822)], [0.015, 0.014, 0.009, 0.0015]),
        # Small upper curl accent on tank
        ([(-0.10, 0.848), (-0.03, 0.868), (0.03, 0.878), (0.08, 0.885)], [0.010, 0.009, 0.006, 0.0015]),
    ]
    flame_groups.append((tank_strokes, 0.010))

    # --- GROUP 3: UPSWEPT REAR TAIL COWL TRIBAL FLAME ---
    # Sweeping flame licking along the upswept pink tail fairing
    tail_strokes = [
        # Primary long sweeping tail flame (from rear tip down-forward toward seat)
        ([(0.95, 0.995), (0.82, 0.945), (0.66, 0.875), (0.50, 0.815)], [0.002, 0.016, 0.020, 0.003]),
        # Upper curling tongue along the tail hump
        ([(0.82, 0.950), (0.72, 0.940), (0.62, 0.915), (0.52, 0.885)], [0.011, 0.012, 0.008, 0.0015]),
        # Lower trailing flame edge along under-tail flank
        ([(0.78, 0.910), (0.68, 0.855), (0.58, 0.810), (0.46, 0.770)], [0.012, 0.013, 0.008, 0.0015]),
    ]
    flame_groups.append((tail_strokes, 0.010))

    # Compute combined SDF field
    sdf = np.full((height, width), 1e4, dtype=np.float32)
    for strokes, blend_k in flame_groups:
        grp_sdf = np.full((height, width), 1e4, dtype=np.float32)
        for ctrl, wprof in strokes:
            pts, rads = sample_flame_stroke(ctrl, wprof, samples=44)
            res = stroke_sdf_box(Y, Z, pts, rads, margin=0.04)
            if res is None:
                continue
            iz0, iz1, ix0, ix1, sub = res
            grp_sdf[iz0:iz1, ix0:ix1] = smin(grp_sdf[iz0:iz1, ix0:ix1], sub, k=blend_k)
        np.minimum(sdf, grp_sdf, out=sdf)

    # Also compute a slightly offset SDF for subtle airbrushed drop-shadow behind the flames
    # (offset slightly backward +Y and downward -Z by ~7mm)
    sh_y = int(round(0.007 / (UV_Y_MAX - UV_Y_MIN) * width))
    sh_z = int(round(0.008 / (UV_Z_MAX - UV_Z_MIN) * height))
    sdf_shadow = np.roll(np.roll(sdf, sh_y, axis=1), -sh_z, axis=0)

    # Base paint: Gloss Pearl Metallic Bubblegum/Candy Pink (sRGB calibrated to reference!)
    # Reference pink is a bright, clean candy pearl baby pink (~RGB 0.93, 0.56, 0.75 in sRGB)
    # Add very subtle vertical pearlescent gradient for richness
    v_grad = np.clip((Z - 0.15) / 0.90, 0.0, 1.0)
    pink_r = 0.88 + 0.08 * v_grad
    pink_g = 0.47 + 0.12 * v_grad
    pink_b = 0.68 + 0.09 * v_grad

    # Anti-aliased masks from SDF (pixel size ~ 0.001 m)
    px = (UV_Y_MAX - UV_Y_MIN) / width
    aa = 1.6 * px

    # Flame interior: sdf < 0
    # Crisp dark charcoal tribal outline: 0 <= sdf <= 0.0045
    outline_w = 0.0042
    flame_mask = np.clip((0.0 - sdf) / aa + 0.5, 0.0, 1.0)
    outer_mask = np.clip((outline_w - sdf) / aa + 0.5, 0.0, 1.0)
    outline_mask = np.clip(outer_mask - flame_mask, 0.0, 1.0)

    # Subtle airbrush drop shadow outside the flame outline
    shadow_strength = np.clip(1.0 - (sdf_shadow / 0.018), 0.0, 1.0) ** 1.8
    shadow_strength *= (1.0 - outer_mask) * 0.34

    # Inside the silver flame: create metallic airbrushed bevel/gradient using -sdf depth
    depth = np.clip(-sdf / 0.022, 0.0, 1.0)
    # Subtle metallic highlight ridge inside flames
    ridge = np.sin(depth * math.pi * 0.85)
    # Slight directional airbrush shading across flame
    dir_shade = 0.5 + 0.5 * np.sin((Y * 6.0 + Z * 8.0))
    silver_val = 0.68 + 0.24 * ridge + 0.06 * dir_shade
    # Slight cool silver tint
    sil_r = np.clip(silver_val * 0.96, 0.0, 1.0)
    sil_g = np.clip(silver_val * 0.98, 0.0, 1.0)
    sil_b = np.clip(silver_val * 1.02, 0.0, 1.0)

    # Dark outline color (deep charcoal/gunmetal black)
    out_r, out_g, out_b = 0.14, 0.13, 0.16

    # Composite albedo
    r = pink_r * (1.0 - shadow_strength)
    g = pink_g * (1.0 - shadow_strength)
    b = pink_b * (1.0 - shadow_strength)

    r = r * (1.0 - outline_mask) + out_r * outline_mask
    g = g * (1.0 - outline_mask) + out_g * outline_mask
    b = b * (1.0 - outline_mask) + out_b * outline_mask

    r = r * (1.0 - flame_mask) + sil_r * flame_mask
    g = g * (1.0 - flame_mask) + sil_g * flame_mask
    b = b * (1.0 - flame_mask) + sil_b * flame_mask

    albedo = np.stack([r, g, b, np.ones_like(r)], axis=-1)
    save_rgba_png(albedo, os.path.join(out_dir, "gsxr_pink_livery_albedo.png"))

    # Metallic map: pearl pink (0.28), silver flames (0.90), dark outline (0.10)
    met = 0.28 * (1.0 - outer_mask) + 0.10 * outline_mask + 0.90 * flame_mask
    met_img = np.stack([met, met, met, np.ones_like(met)], axis=-1)
    save_rgba_png(met_img, os.path.join(out_dir, "gsxr_pink_livery_metallic.png"))

    # Roughness map: gloss clearcoat pink (0.14), metallic silver (0.20), dark outline (0.26)
    rgh = 0.14 * (1.0 - outer_mask) + 0.26 * outline_mask + 0.20 * flame_mask
    rgh_img = np.stack([rgh, rgh, rgh, np.ones_like(rgh)], axis=-1)
    save_rgba_png(rgh_img, os.path.join(out_dir, "gsxr_pink_livery_roughness.png"))


def generate_seat_quilted_texture(out_dir, size=512):
    """Generate a tileable diamond/hexagonal quilted leather seat bump map."""
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    U, V = np.meshgrid(u, v)

    # Elongated hexagonal/diamond quilt cells matching reference seat
    reps_u = 10.0
    reps_v = 14.0
    x = U * reps_u
    y = V * reps_v

    # Diamond distance field (Manhatten / rotated grid)
    d1 = np.abs(((x + y) % 1.0) - 0.5) * 2.0  # 0 at seam, 1 at center
    d2 = np.abs(((x - y) % 1.0) - 0.5) * 2.0
    seam_dist = np.minimum(d1, d2)

    # Puffy pillow profile inside each diamond cell
    pillow = np.power(np.clip(seam_dist, 0.0, 1.0), 0.42)
    # Subtle leather micro-grain noise
    rng = np.random.default_rng(42)
    grain = rng.normal(0.0, 0.018, (size, size)).astype(np.float32)
    h = np.clip(0.15 + 0.80 * pillow + grain, 0.0, 1.0)

    bump = np.stack([h, h, h, np.ones_like(h)], axis=-1)
    save_rgba_png(bump, os.path.join(out_dir, "gsxr_seat_quilted_bump.png"))


def generate_carbon_textures(out_dir, size=512):
    """Generate 2x2 twill carbon fiber weave albedo and bump maps."""
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    U, V = np.meshgrid(u, v)

    cells = 32.0
    ix = np.floor(U * cells).astype(np.int32)
    iy = np.floor(V * cells).astype(np.int32)
    fx = (U * cells) % 1.0
    fy = (V * cells) % 1.0

    # 2x2 twill pattern: ((ix + iy) % 4) < 2 -> warp over weft
    twill = ((ix + iy) % 4) < 2
    warp_arch = np.sin(fx * math.pi)
    weft_arch = np.sin(fy * math.pi)

    height = np.where(twill, 0.55 + 0.40 * warp_arch, 0.35 + 0.40 * weft_arch)
    # Albedo: dark charcoal weave with subtle sheen contrast between warp & weft
    alb = np.where(twill, 0.09 + 0.07 * warp_arch, 0.045 + 0.045 * weft_arch)

    albedo = np.stack([alb, alb * 1.01, alb * 1.03, np.ones_like(alb)], axis=-1)
    bump = np.stack([height, height, height, np.ones_like(height)], axis=-1)
    save_rgba_png(albedo, os.path.join(out_dir, "gsxr_carbon_albedo.png"))
    save_rgba_png(bump, os.path.join(out_dir, "gsxr_carbon_bump.png"))


def generate_tire_tread_texture(out_dir, size=512):
    """Generate curved diagonal sport-bike tire tread bump map (U=around tire, V=across width)."""
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)
    U, V = np.meshgrid(u, v)

    # Center of tread is V=0.5, shoulders at V=0.15..0.85
    w = (V - 0.5) * 2.0  # -1..1 across tire width
    aw = np.abs(w)

    # Repeating sipes along circumference (18 repetitions)
    reps = 18.0
    # Curved V-chevron diagonal grooves sweeping backward toward edges
    phase_l = (U * reps - 0.55 * np.power(aw, 1.15)) % 1.0
    phase_r = (U * reps + 0.5 - 0.55 * np.power(aw, 1.15)) % 1.0
    phase = np.where(w >= 0, phase_l, phase_r)

    # Primary long sipes (from near-center out to shoulder)
    in_band1 = (aw > 0.06) & (aw < 0.72)
    g1 = np.abs(phase - 0.5)
    groove1 = in_band1 & (g1 < 0.045)

    # Secondary shorter outer sipes
    phase2 = (phase + 0.5) % 1.0
    in_band2 = (aw > 0.25) & (aw < 0.80)
    g2 = np.abs(phase2 - 0.5)
    groove2 = in_band2 & (g2 < 0.032)

    h = np.ones((size, size), dtype=np.float32) * 0.85
    h[groove1 | groove2] = 0.18

    bump = np.stack([h, h, h, np.ones_like(h)], axis=-1)
    save_rgba_png(bump, os.path.join(out_dir, "gsxr_tire_tread_bump.png"))


def generate_all(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    generate_livery_textures(out_dir)
    generate_seat_quilted_texture(out_dir)
    generate_carbon_textures(out_dir)
    generate_tire_tread_texture(out_dir)
    print("All textures generated successfully in:", out_dir)


if __name__ == "__main__":
    out_dir = r"c:\Users\GABI\Documents\Gta casabo\assets\moto_gsxr_pink\textures"
    generate_all(out_dir)
