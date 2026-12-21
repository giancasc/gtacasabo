"""
Procedural high-resolution texture generator for Pink GSX-R Sportbike (Refined V2).
Runs inside Blender 3.6 (uses numpy + bpy.data.images).
"""
import os
import math
import numpy as np
import bpy

UV_Y_MIN = -0.92
UV_Y_MAX =  1.08
UV_Z_MIN =  0.10
UV_Z_MAX =  1.10


def save_rgba_png(arr_rgba, filepath):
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


def sample_flame_stroke(ctrl_pts, widths, samples=52):
    p0, p1, p2, p3 = [np.array(p, dtype=np.float32) for p in ctrl_pts]
    ts = np.linspace(0.0, 1.0, samples, dtype=np.float32)
    pts = np.array([eval_cubic_bezier(p0, p1, p2, p3, t) for t in ts], dtype=np.float32)
    w_ts = np.linspace(0.0, 1.0, len(widths), dtype=np.float32)
    rads = np.interp(ts, w_ts, widths).astype(np.float32)
    return pts, rads


def stroke_sdf_box(Y, Z, pts, rads, margin=0.05):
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
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1.0 - h) + a * h - k * h * (1.0 - h)


def generate_livery_textures(out_dir, width=2048, height=1024):
    ys = np.linspace(UV_Y_MIN, UV_Y_MAX, width, dtype=np.float32)
    zs = np.linspace(UV_Z_MIN, UV_Z_MAX, height, dtype=np.float32)
    Y, Z = np.meshgrid(ys, zs)

    flame_groups = []

    # --- GROUP 1: MAIN SIDE FAIRING SINUOUS S-WAVE TRIBAL FLAMES ---
    # Matching the exact flowing multi-tongue flames on the GSX-R side fairing!
    fairing_strokes = [
        # Upper sweeping flame curving from nose cheek over the engine cutout toward frame
        ([(-0.63, 0.60), (-0.50, 0.69), (-0.34, 0.66), (-0.18, 0.72)], [0.010, 0.024, 0.018, 0.0015]),
        # Upper-inner delicate lick curling up into nose cheek alongside headlight
        ([(-0.74, 0.73), (-0.64, 0.74), (-0.54, 0.68), (-0.45, 0.62)], [0.002, 0.013, 0.016, 0.014]),
        # Bold sinuous middle S-wave sweeping around front of fairing cutout and backward
        ([(-0.56, 0.56), (-0.44, 0.49), (-0.28, 0.56), (-0.10, 0.52)], [0.024, 0.026, 0.018, 0.002]),
        # Secondary high-energy curl branching upward behind engine vent
        ([(-0.26, 0.54), (-0.18, 0.62), (-0.11, 0.64), (-0.04, 0.60)], [0.014, 0.013, 0.008, 0.0015]),
        # Lower-mid dramatic S-wave tongue sweeping across center fairing
        ([(-0.54, 0.48), (-0.38, 0.41), (-0.22, 0.48), (-0.04, 0.43)], [0.022, 0.024, 0.017, 0.002]),
        # Deep curling lower flame sweeping down near belly pan then flicking upward
        ([(-0.48, 0.40), (-0.34, 0.30), (-0.18, 0.36), (-0.02, 0.33)], [0.018, 0.020, 0.014, 0.0018]),
        # Lower trailing counter-wave hugging lower fairing arch
        ([(-0.32, 0.32), (-0.20, 0.25), (-0.08, 0.28), ( 0.04, 0.25)], [0.013, 0.013, 0.008, 0.0015]),
        # Front wheel-arch downward fang
        ([(-0.54, 0.51), (-0.50, 0.38), (-0.44, 0.28), (-0.36, 0.22)], [0.018, 0.016, 0.011, 0.0018]),
        # Delicate trailing flame tongue below clutch curve
        ([(-0.22, 0.41), (-0.12, 0.39), (-0.03, 0.35), ( 0.06, 0.34)], [0.011, 0.010, 0.006, 0.0015]),
    ]
    flame_groups.append((fairing_strokes, 0.013))

    # --- GROUP 2: FUEL TANK SINUOUS TRIBAL FLAME ---
    # Classic wavy horizontal silver flame along sculpted tank flank (rounded front, wispy split tail)
    tank_strokes = [
        # Main sinuous flame body
        ([(-0.24, 0.855), (-0.15, 0.835), (-0.04, 0.865), (0.08, 0.845)], [0.003, 0.020, 0.015, 0.0015]),
        # Lower counter-curling flame lick
        ([(-0.16, 0.840), (-0.08, 0.805), ( 0.00, 0.818), (0.10, 0.802)], [0.014, 0.013, 0.008, 0.0015]),
        # Upper slender flame tip
        ([(-0.11, 0.852), (-0.03, 0.882), ( 0.04, 0.892), (0.11, 0.882)], [0.010, 0.009, 0.005, 0.0012]),
    ]
    flame_groups.append((tank_strokes, 0.009))

    # --- GROUP 3: UPSWEPT REAR TAIL COWL TRIBAL FLAME ---
    # Flowing gracefully along the pink side panel of the upswept tail
    tail_strokes = [
        # Primary long sweeping S-flame along tail side crease
        ([(0.95, 1.005), (0.82, 0.960), (0.68, 0.905), (0.50, 0.855)], [0.002, 0.015, 0.019, 0.002]),
        # Upper tongue curling over solo-seat cowl cheek
        ([(0.82, 0.962), (0.72, 0.958), (0.62, 0.942), (0.52, 0.918)], [0.011, 0.012, 0.008, 0.0015]),
        # Lower lick hugging the lower pink edge of the upswept tail
        ([(0.76, 0.925), (0.66, 0.882), (0.56, 0.855), (0.44, 0.815)], [0.012, 0.013, 0.008, 0.0015]),
    ]
    flame_groups.append((tail_strokes, 0.009))

    # Compute combined SDF
    sdf = np.full((height, width), 1e4, dtype=np.float32)
    for strokes, blend_k in flame_groups:
        grp_sdf = np.full((height, width), 1e4, dtype=np.float32)
        for ctrl, wprof in strokes:
            pts, rads = sample_flame_stroke(ctrl, wprof, samples=48)
            res = stroke_sdf_box(Y, Z, pts, rads, margin=0.04)
            if res is None:
                continue
            iz0, iz1, ix0, ix1, sub = res
            grp_sdf[iz0:iz1, ix0:ix1] = smin(grp_sdf[iz0:iz1, ix0:ix1], sub, k=blend_k)
        np.minimum(sdf, grp_sdf, out=sdf)

    # Airbrushed drop-shadow offset
    sh_y = int(round(0.006 / (UV_Y_MAX - UV_Y_MIN) * width))
    sh_z = int(round(0.007 / (UV_Z_MAX - UV_Z_MIN) * height))
    sdf_shadow = np.roll(np.roll(sdf, sh_y, axis=1), -sh_z, axis=0)

    # Richer Candy Pearl Metallic Rose-Pink (calibrated for Filmic render!)
    v_grad = np.clip((Z - 0.14) / 0.90, 0.0, 1.0)
    pink_r = 0.84 + 0.08 * v_grad
    pink_g = 0.35 + 0.10 * v_grad
    pink_b = 0.56 + 0.09 * v_grad

    px = (UV_Y_MAX - UV_Y_MIN) / width
    aa = 1.6 * px
    outline_w = 0.0038

    flame_mask = np.clip((0.0 - sdf) / aa + 0.5, 0.0, 1.0)
    outer_mask = np.clip((outline_w - sdf) / aa + 0.5, 0.0, 1.0)
    outline_mask = np.clip(outer_mask - flame_mask, 0.0, 1.0)

    shadow_strength = np.clip(1.0 - (sdf_shadow / 0.017), 0.0, 1.0) ** 1.8
    shadow_strength *= (1.0 - outer_mask) * 0.38

    # Smooth continuous airbrushed metallic silver shading inside flames (no flat clamp!)
    depth = 1.0 - np.exp(-np.maximum(0.0, -sdf) / 0.014)
    dir_sheen = 0.5 + 0.5 * np.sin(Y * 7.5 + Z * 9.0)
    silver_val = 0.62 + 0.28 * depth + 0.07 * dir_sheen
    sil_r = np.clip(silver_val * 0.97, 0.0, 1.0)
    sil_g = np.clip(silver_val * 0.99, 0.0, 1.0)
    sil_b = np.clip(silver_val * 1.02, 0.0, 1.0)

    # Crisp dark charcoal tribal outline
    out_r, out_g, out_b = 0.10, 0.095, 0.12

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

    met = 0.34 * (1.0 - outer_mask) + 0.08 * outline_mask + 0.92 * flame_mask
    save_rgba_png(np.stack([met, met, met, np.ones_like(met)], axis=-1),
                  os.path.join(out_dir, "gsxr_pink_livery_metallic.png"))

    rgh = 0.12 * (1.0 - outer_mask) + 0.25 * outline_mask + 0.18 * flame_mask
    save_rgba_png(np.stack([rgh, rgh, rgh, np.ones_like(rgh)], axis=-1),
                  os.path.join(out_dir, "gsxr_pink_livery_roughness.png"))


def generate_all_livery_only(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    generate_livery_textures(out_dir)


if __name__ == "__main__":
    out_dir = r"c:\Users\GABI\Documents\Gta casabo\assets\moto_gsxr_pink\textures"
    generate_all_livery_only(out_dir)
