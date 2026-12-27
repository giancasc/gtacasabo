"""
Procedural PBR Texture Generator for Fortaleza General Artigas (Fortaleza del Cerro)
Pure NumPy + stdlib zlib/struct PNG writer — zero external deps, runs directly inside Blender 5.3 Python.
Generates tileable Albedo, Roughness, and Normal maps in assets/fortaleza_cerro/textures/.
"""
import os
import math
import struct
import zlib
import numpy as np


def save_png_rgb(path, arr_float):
    """Save HxWx3 float32 [0..1] array as 8-bit RGB PNG."""
    arr = np.clip(arr_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    h, w, c = arr.shape
    assert c == 3
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def save_png_gray(path, arr_float):
    """Save HxW float32 [0..1] array as 8-bit grayscale PNG."""
    arr = np.clip(arr_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    h, w = arr.shape
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def tileable_value_noise(size, grid, rng):
    """Smooth tileable 2D value noise via bilinear + smoothstep interpolation."""
    g = rng.random((grid, grid)).astype(np.float32)
    coords = np.linspace(0, grid, size, endpoint=False, dtype=np.float32)
    ix = np.floor(coords).astype(np.int32)
    fx = coords - ix
    sx = fx * fx * (3.0 - 2.0 * fx)
    ix1 = (ix + 1) % grid

    x0 = ix[None, :]
    x1 = ix1[None, :]
    y0 = ix[:, None]
    y1 = ix1[:, None]
    tx = sx[None, :]
    ty = sx[:, None]

    v00 = g[y0, x0]
    v10 = g[y0, x1]
    v01 = g[y1, x0]
    v11 = g[y1, x1]
    return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty


def fbm_tileable(size, octaves=(8, 16, 32, 64, 128), weights=(0.45, 0.25, 0.15, 0.10, 0.05), seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    wsum = 0.0
    for g, w in zip(octaves, weights):
        if g < size:
            acc += tileable_value_noise(size, g, rng) * w
            wsum += w
    return acc / max(wsum, 1e-6)


def height_to_normal(height, strength=3.0):
    """Convert tileable heightmap [0..1] to OpenGL tangent-space normal map [0..1] RGB."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nz = np.ones_like(height)
    nx = -dx
    ny = dy  # OpenGL +Y up
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv) * 0.5 + 0.5, (ny * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return np.clip(rgb, 0.0, 1.0)


def gen_granite_rubble(out_dir, size=512):
    """Dark weathered brownish-gray granite masonry for outer star fort battered walls."""
    rng = np.random.default_rng(101)
    fbm1 = fbm_tileable(size, (4, 8, 16, 32, 64), (0.35, 0.28, 0.18, 0.12, 0.07), seed=102)
    fbm2 = fbm_tileable(size, (16, 32, 64, 128), (0.4, 0.3, 0.2, 0.1), seed=103)

    # Coursed irregular stone rows
    rows = 12
    row_h = size / rows
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)

    # Slight organic wave in horizontal courses
    y_warped = (yy + (fbm1 - 0.5) * 6.5) % size
    row_idx = np.floor(y_warped / row_h).astype(np.int32) % rows
    row_frac = (y_warped / row_h) - np.floor(y_warped / row_h)

    # Per-row variable stone widths (using deterministic pseudo-random per row)
    stone_id = np.zeros((size, size), dtype=np.int32)
    edge_dist = np.ones((size, size), dtype=np.float32)

    for r in range(rows):
        mask = (row_idx == r)
        cols = int(rng.integers(5, 8))
        offset = float(rng.random()) * size
        col_w = size / cols
        xw = (xx + offset + (fbm1 - 0.5) * 5.0) % size
        c_idx = np.floor(xw / col_w).astype(np.int32) % cols
        c_frac = (xw / col_w) - np.floor(xw / col_w)

        dx_edge = np.minimum(c_frac, 1.0 - c_frac) * (col_w / size)
        dy_edge = np.minimum(row_frac, 1.0 - row_frac) * (row_h / size)
        d_edge = np.minimum(dx_edge, dy_edge)

        stone_id[mask] = r * 16 + c_idx[mask]
        edge_dist[mask] = d_edge[mask]

    # Per-stone color variation (warm dark granite, slate, mossy umber, pale gneiss)
    palette = np.array([
        [0.36, 0.33, 0.29],
        [0.31, 0.29, 0.26],
        [0.42, 0.38, 0.32],
        [0.27, 0.26, 0.24],
        [0.45, 0.40, 0.34],
        [0.34, 0.34, 0.30],
        [0.39, 0.34, 0.28],
        [0.29, 0.27, 0.23],
    ], dtype=np.float32)
    stone_cols = palette[rng.integers(0, len(palette), size=256)]
    base_col = stone_cols[stone_id % 256]

    # Mortar joint mask (recessed joints)
    joint_w = 0.0085
    stone_mask = np.clip((edge_dist - joint_w * 0.45) / (joint_w * 0.9), 0.0, 1.0)
    stone_mask = stone_mask * stone_mask * (3.0 - 2.0 * stone_mask)

    mortar_col = np.array([0.22, 0.20, 0.18], dtype=np.float32)[None, None, :]
    # Subtle moss/weathering patches
    moss = np.clip((fbm1 - 0.58) * 2.4, 0.0, 0.42)[..., None]
    moss_col = np.array([0.23, 0.26, 0.17], dtype=np.float32)[None, None, :]

    grain = (fbm2 - 0.5) * 0.16
    albedo = mortar_col * (1.0 - stone_mask[..., None]) + (base_col + grain[..., None]) * stone_mask[..., None]
    albedo = albedo * (1.0 - moss * 0.55) + moss_col * (moss * 0.55)

    # Heightmap for normal + roughness
    height = stone_mask * (0.62 + 0.28 * fbm2 + 0.10 * fbm1) + (1.0 - stone_mask) * (0.12 + 0.08 * fbm2)
    rough = np.clip(0.82 + (1.0 - stone_mask) * 0.14 - (fbm2 - 0.5) * 0.16, 0.55, 0.98)
    normal = height_to_normal(height, strength=4.2)

    save_png_rgb(os.path.join(out_dir, "granite_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "granite_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "granite_normal.png"), normal)


def gen_dressed_stone(out_dir, size=512):
    """Lighter cut ashlar sandstone/limestone for cornices, portal, arches, stairs, parapet coping."""
    rng = np.random.default_rng(201)
    fbm1 = fbm_tileable(size, (4, 8, 16, 32, 64), (0.35, 0.25, 0.20, 0.12, 0.08), seed=202)
    fbm2 = fbm_tileable(size, (16, 32, 64, 128), (0.4, 0.3, 0.2, 0.1), seed=203)

    rows = 8
    cols = 4
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    row_h = size / rows
    col_w = size / cols
    row_idx = np.floor(yy / row_h).astype(np.int32) % rows
    row_frac = (yy / row_h) - np.floor(yy / row_h)

    xw = (xx + (row_idx % 2) * (col_w * 0.5)) % size
    col_idx = np.floor(xw / col_w).astype(np.int32) % cols
    col_frac = (xw / col_w) - np.floor(xw / col_w)

    dx = np.minimum(col_frac, 1.0 - col_frac) * (col_w / size)
    dy = np.minimum(row_frac, 1.0 - row_frac) * (row_h / size)
    d = np.minimum(dx, dy)
    block_mask = np.clip((d - 0.003) / 0.007, 0.0, 1.0)
    block_mask = block_mask * block_mask * (3.0 - 2.0 * block_mask)

    bid = (row_idx * 8 + col_idx) % 64
    tones = (0.58 + rng.uniform(-0.06, 0.07, size=(64, 1))).astype(np.float32)
    tint = np.array([1.0, 0.96, 0.89], dtype=np.float32)[None, :]
    block_col = (tones * tint)[bid]

    mortar = np.array([0.36, 0.34, 0.30], dtype=np.float32)[None, None, :]
    detail = ((fbm2 - 0.5) * 0.10 + (fbm1 - 0.5) * 0.08)[..., None]
    albedo = mortar * (1.0 - block_mask[..., None]) + (block_col + detail) * block_mask[..., None]

    height = block_mask * (0.72 + 0.22 * fbm2) + (1.0 - block_mask) * 0.20
    rough = np.clip(0.74 + (1.0 - block_mask) * 0.18 + (fbm1 - 0.5) * 0.14, 0.50, 0.96)
    normal = height_to_normal(height, strength=3.0)

    save_png_rgb(os.path.join(out_dir, "dressed_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "dressed_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "dressed_normal.png"), normal)


def gen_colonial_plaster(out_dir, size=512, name="plaster", base_rgb=(0.86, 0.83, 0.77), seed=301):
    """Aged colonial whitewashed/cream lime plaster with subtle masonry bleed & patina."""
    fbm1 = fbm_tileable(size, (4, 8, 16, 32), (0.40, 0.28, 0.20, 0.12), seed=seed)
    fbm2 = fbm_tileable(size, (16, 32, 64, 128), (0.35, 0.30, 0.20, 0.15), seed=seed + 1)
    # Subtle warm stucco patches
    warm_stain = np.clip((fbm1 - 0.45) * 1.4, -0.12, 0.14)
    base = np.array(base_rgb, dtype=np.float32)[None, None, :]
    stain_col = np.array([0.74, 0.67, 0.57], dtype=np.float32)[None, None, :]

    mix = np.clip((fbm1 - 0.52) * 1.8, 0.0, 0.38)[..., None]
    albedo = base * (1.0 - mix) + stain_col * mix
    albedo += ((fbm2 - 0.5) * 0.065)[..., None] - (warm_stain * 0.05)[..., None]

    height = 0.5 + (fbm1 - 0.5) * 0.35 + (fbm2 - 0.5) * 0.45
    rough = np.clip(0.78 + (fbm1 - 0.5) * 0.18 + (fbm2 - 0.5) * 0.10, 0.60, 0.96)
    normal = height_to_normal(height, strength=1.8)

    save_png_rgb(os.path.join(out_dir, f"{name}_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, f"{name}_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, f"{name}_normal.png"), normal)


def gen_cobblestone(out_dir, size=512):
    """Irregular polygonal Voronoi flagstone courtyard paving matching the blueprint."""
    rng = np.random.default_rng(401)
    n_pts = 56
    pts = rng.random((n_pts, 2)).astype(np.float32)  # [0..1)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    d1 = np.full((size, size), 1e9, dtype=np.float32)
    d2 = np.full((size, size), 1e9, dtype=np.float32)
    cid = np.zeros((size, size), dtype=np.int32)

    for i in range(n_pts):
        px, py = pts[i]
        dx = np.abs(xx - px)
        dx = np.minimum(dx, 1.0 - dx)
        dy = np.abs(yy - py)
        dy = np.minimum(dy, 1.0 - dy)
        dist = np.sqrt(dx * dx + dy * dy)
        m1 = dist < d1
        d2 = np.where(m1, d1, np.minimum(d2, dist))
        d1 = np.where(m1, dist, d1)
        cid = np.where(m1, i, cid)

    edge = d2 - d1
    fbm = fbm_tileable(size, (8, 16, 32, 64, 128), (0.3, 0.25, 0.2, 0.15, 0.1), seed=402)
    edge_j = edge + (fbm - 0.5) * 0.008

    stone_mask = np.clip((edge_j - 0.009) / 0.011, 0.0, 1.0)
    stone_mask = stone_mask * stone_mask * (3.0 - 2.0 * stone_mask)

    pal = np.array([
        [0.54, 0.51, 0.45],
        [0.48, 0.46, 0.41],
        [0.58, 0.54, 0.47],
        [0.44, 0.43, 0.39],
        [0.52, 0.48, 0.42],
        [0.60, 0.56, 0.49],
    ], dtype=np.float32)
    col_map = pal[rng.integers(0, len(pal), size=n_pts)][cid]
    joint_col = np.array([0.26, 0.25, 0.21], dtype=np.float32)[None, None, :]

    albedo = joint_col * (1.0 - stone_mask[..., None]) + (col_map + (fbm - 0.5)[..., None] * 0.12) * stone_mask[..., None]
    height = stone_mask * (0.68 + 0.25 * fbm) + (1.0 - stone_mask) * 0.18
    rough = np.clip(0.76 + (1.0 - stone_mask) * 0.18 - (fbm - 0.5) * 0.14, 0.55, 0.96)
    normal = height_to_normal(height, strength=3.6)

    save_png_rgb(os.path.join(out_dir, "cobble_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "cobble_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "cobble_normal.png"), normal)


def gen_aged_wood(out_dir, size=512):
    """Dark colonial oak planks for fort gate, vaulted room doors, cannon carriages & crates."""
    rng = np.random.default_rng(501)
    fbm_grain = fbm_tileable(size, (4, 8, 32, 128), (0.35, 0.25, 0.25, 0.15), seed=502)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)

    planks = 6
    pw = size / planks
    p_idx = np.floor(xx / pw).astype(np.int32) % planks
    p_frac = (xx / pw) - np.floor(xx / pw)
    seam = np.minimum(p_frac, 1.0 - p_frac)
    p_mask = np.clip((seam - 0.012) / 0.025, 0.0, 1.0)

    # Elongated vertical wood fiber
    fiber = np.sin((xx * 0.35 + fbm_grain * 18.0)) * 0.5 + 0.5
    plank_tone = rng.uniform(0.84, 1.12, size=planks).astype(np.float32)[p_idx]

    base = np.array([0.27, 0.17, 0.10], dtype=np.float32)[None, None, :]
    dark = np.array([0.14, 0.08, 0.05], dtype=np.float32)[None, None, :]
    wood = base * plank_tone[..., None] * (0.78 + 0.32 * fiber[..., None])
    albedo = dark * (1.0 - p_mask[..., None]) + wood * p_mask[..., None]

    height = p_mask * (0.65 + 0.25 * fiber + 0.10 * fbm_grain) + (1.0 - p_mask) * 0.15
    rough = np.clip(0.72 + (1.0 - p_mask) * 0.20 - fiber * 0.12, 0.45, 0.95)
    normal = height_to_normal(height, strength=2.6)

    save_png_rgb(os.path.join(out_dir, "wood_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "wood_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "wood_normal.png"), normal)


def gen_uruguay_flag(out_dir, w=512, h=342):
    """Official Flag of Uruguay (9 stripes + golden Sol de Mayo in canton)."""
    img = np.ones((h, w, 3), dtype=np.float32)
    azure = np.array([0.00, 0.22, 0.66], dtype=np.float32)
    gold = np.array([0.99, 0.82, 0.09], dtype=np.float32)
    gold_edge = np.array([0.62, 0.41, 0.03], dtype=np.float32)

    sh = h / 9.0
    for i in range(9):
        if i % 2 == 1:
            y0 = int(round(i * sh))
            y1 = int(round((i + 1) * sh))
            img[y0:y1, :] = azure

    # White canton (top-left 5 stripes tall, square)
    canton_h = int(round(5 * sh))
    canton_w = canton_h
    img[0:canton_h, 0:canton_w] = 1.0

    # Sol de Mayo centered in canton
    cx, cy = canton_w * 0.5, canton_h * 0.5
    yy, xx = np.mgrid[0:canton_h, 0:canton_w].astype(np.float32)
    dx, dy = xx - cx, yy - cy
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    ray_r = canton_h * (0.28 + 0.14 * np.power(np.abs(np.cos(ang * 8.0)), 1.6))
    sun_mask = (r <= ray_r)
    core_mask = (r <= canton_h * 0.17)
    ring_mask = (r >= canton_h * 0.155) & (r <= canton_h * 0.178)

    canton = img[0:canton_h, 0:canton_w]
    canton[sun_mask] = gold
    canton[core_mask] = gold
    canton[ring_mask] = gold_edge

    # Subtle fabric weave shading
    yy_f, xx_f = np.mgrid[0:h, 0:w].astype(np.float32)
    weave = 0.96 + 0.04 * np.sin(xx_f * 0.7) * np.sin(yy_f * 0.7)
    img = np.clip(img * weave[..., None], 0.0, 1.0)
    save_png_rgb(os.path.join(out_dir, "uruguay_flag.png"), img)


def generate_all(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    gen_granite_rubble(out_dir, 512)
    gen_dressed_stone(out_dir, 512)
    gen_colonial_plaster(out_dir, 512, name="plaster", base_rgb=(0.87, 0.84, 0.78), seed=301)
    gen_colonial_plaster(out_dir, 512, name="vault_plaster", base_rgb=(0.80, 0.76, 0.69), seed=315)
    gen_cobblestone(out_dir, 512)
    gen_aged_wood(out_dir, 512)
    gen_uruguay_flag(out_dir)
    print(f"Generated all PBR textures in {out_dir}")


if __name__ == "__main__":
    base = os.path.dirname(os.path.abspath(__file__))
    generate_all(os.path.join(base, "textures"))
