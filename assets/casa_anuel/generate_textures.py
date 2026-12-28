"""
Procedural PBR Texture Generator for Casa de Anuel ("La Casa Grande")
Pure NumPy + stdlib zlib/struct PNG writer — zero external deps, runs directly inside Blender 5.3 Python.
Generates tileable 512x512 Albedo, Roughness, and Normal maps in assets/casa_anuel/textures/.
"""
import os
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
    ny = dy
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv) * 0.5 + 0.5, (ny * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return np.clip(rgb, 0.0, 1.0)


def gen_white_stucco(out_dir, size=512):
    """Crisp warm-white luxury architectural stucco with fine trowel grain."""
    fbm_macro = fbm_tileable(size, (4, 8, 16), (0.5, 0.3, 0.2), seed=11)
    fbm_fine = fbm_tileable(size, (32, 64, 128, 256), (0.35, 0.3, 0.2, 0.15), seed=12)

    base = np.array([0.92, 0.90, 0.87], dtype=np.float32)[None, None, :]
    var = ((fbm_macro - 0.5) * 0.045 + (fbm_fine - 0.5) * 0.03)[..., None]
    albedo = np.clip(base + var, 0.0, 1.0)

    height = 0.5 + (fbm_fine - 0.5) * 0.65 + (fbm_macro - 0.5) * 0.25
    rough = np.clip(0.76 + (fbm_fine - 0.5) * 0.14 + (fbm_macro - 0.5) * 0.08, 0.60, 0.92)
    normal = height_to_normal(height, strength=1.5)

    save_png_rgb(os.path.join(out_dir, "stucco_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "stucco_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "stucco_normal.png"), normal)


def gen_dark_stone(out_dir, size=512):
    """Modern dark charcoal/basalt stacked architectural ledger stone cladding."""
    rng = np.random.default_rng(21)
    fbm1 = fbm_tileable(size, (8, 16, 32, 64), (0.35, 0.3, 0.2, 0.15), seed=22)
    fbm2 = fbm_tileable(size, (32, 64, 128), (0.45, 0.35, 0.2), seed=23)

    rows = 16
    row_h = size / rows
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    row_idx = np.floor(yy / row_h).astype(np.int32) % rows
    row_frac = (yy / row_h) - np.floor(yy / row_h)

    stone_id = np.zeros((size, size), dtype=np.int32)
    edge_dist = np.ones((size, size), dtype=np.float32)

    for r in range(rows):
        mask = (row_idx == r)
        cols = int(rng.integers(4, 7))
        offset = float(rng.random()) * size
        col_w = size / cols
        xw = (xx + offset) % size
        c_idx = np.floor(xw / col_w).astype(np.int32) % cols
        c_frac = (xw / col_w) - np.floor(xw / col_w)

        dx_edge = np.minimum(c_frac, 1.0 - c_frac) * (col_w / size)
        dy_edge = np.minimum(row_frac, 1.0 - row_frac) * (row_h / size)
        d_edge = np.minimum(dx_edge, dy_edge)

        stone_id[mask] = r * 12 + c_idx[mask]
        edge_dist[mask] = d_edge[mask]

    palette = np.array([
        [0.19, 0.20, 0.21],
        [0.24, 0.24, 0.25],
        [0.16, 0.17, 0.18],
        [0.27, 0.26, 0.24],
        [0.21, 0.22, 0.23],
        [0.15, 0.16, 0.17],
    ], dtype=np.float32)
    stone_cols = palette[rng.integers(0, len(palette), size=256)]
    stone_depths = rng.uniform(0.55, 0.95, size=256).astype(np.float32)

    base_col = stone_cols[stone_id % 256]
    base_h = stone_depths[stone_id % 256]

    joint = np.clip((edge_dist - 0.0025) / 0.005, 0.0, 1.0)
    joint = joint * joint * (3.0 - 2.0 * joint)

    mortar = np.array([0.09, 0.09, 0.10], dtype=np.float32)[None, None, :]
    grain = ((fbm2 - 0.5) * 0.09 + (fbm1 - 0.5) * 0.06)[..., None]
    albedo = mortar * (1.0 - joint[..., None]) + (base_col + grain) * joint[..., None]

    height = joint * (base_h * 0.78 + 0.22 * fbm2) + (1.0 - joint) * 0.08
    rough = np.clip(0.74 + (1.0 - joint) * 0.18 - (fbm2 - 0.5) * 0.16, 0.50, 0.96)
    normal = height_to_normal(height, strength=4.0)

    save_png_rgb(os.path.join(out_dir, "stone_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "stone_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "stone_normal.png"), normal)


def gen_travertine(out_dir, size=512):
    """Warm cream-beige large-format architectural travertine tiles for terraces & steps."""
    rng = np.random.default_rng(31)
    fbm1 = fbm_tileable(size, (4, 8, 16, 32), (0.4, 0.3, 0.2, 0.1), seed=32)
    fbm2 = fbm_tileable(size, (16, 32, 64, 128), (0.4, 0.3, 0.2, 0.1), seed=33)

    rows, cols = 4, 4
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    row_h, col_w = size / rows, size / cols
    r_idx = np.floor(yy / row_h).astype(np.int32) % rows
    r_frac = (yy / row_h) - np.floor(yy / row_h)
    xw = (xx + (r_idx % 2) * (col_w * 0.5)) % size
    c_idx = np.floor(xw / col_w).astype(np.int32) % cols
    c_frac = (xw / col_w) - np.floor(xw / col_w)

    dx = np.minimum(c_frac, 1.0 - c_frac) * (col_w / size)
    dy = np.minimum(r_frac, 1.0 - r_frac) * (row_h / size)
    d = np.minimum(dx, dy)
    tile_mask = np.clip((d - 0.0022) / 0.0045, 0.0, 1.0)
    tile_mask = tile_mask * tile_mask * (3.0 - 2.0 * tile_mask)

    tid = (r_idx * 4 + c_idx) % 16
    tones = rng.uniform(0.95, 1.04, size=(16, 1)).astype(np.float32)
    tint = np.array([0.82, 0.77, 0.69], dtype=np.float32)[None, :]
    tile_col = (tones * tint)[tid]

    # Subtle horizontal travertine veining
    vein = np.sin((yy / size) * 28.0 * np.pi + fbm1 * 5.0) * 0.022
    detail = ((fbm2 - 0.5) * 0.06 + vein)[..., None]
    grout = np.array([0.52, 0.49, 0.44], dtype=np.float32)[None, None, :]
    albedo = grout * (1.0 - tile_mask[..., None]) + np.clip(tile_col + detail, 0.0, 1.0) * tile_mask[..., None]

    height = tile_mask * (0.78 + 0.14 * fbm2) + (1.0 - tile_mask) * 0.25
    rough = np.clip(0.56 + (1.0 - tile_mask) * 0.28 + (fbm2 - 0.5) * 0.12, 0.40, 0.90)
    normal = height_to_normal(height, strength=2.2)

    save_png_rgb(os.path.join(out_dir, "travertine_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "travertine_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "travertine_normal.png"), normal)


def gen_cedar_wood(out_dir, size=512):
    """Warm architectural cedar/teak horizontal slats for soffits, garage, pergola & louvers."""
    rng = np.random.default_rng(41)
    fbm_grain = fbm_tileable(size, (8, 16, 32, 64), (0.4, 0.3, 0.2, 0.1), seed=42)
    fbm_fine = fbm_tileable(size, (32, 64, 128), (0.5, 0.3, 0.2), seed=43)

    planks = 10
    plank_h = size / planks
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    p_idx = np.floor(yy / plank_h).astype(np.int32) % planks
    p_frac = (yy / plank_h) - np.floor(yy / plank_h)

    dy = np.minimum(p_frac, 1.0 - p_frac)
    plank_mask = np.clip((dy - 0.035) / 0.045, 0.0, 1.0)
    plank_mask = plank_mask * plank_mask * (3.0 - 2.0 * plank_mask)

    # Wood grain streaks stretched along X
    streak = np.sin((yy / size) * 90.0 * np.pi + fbm_grain * 12.0 + (xx / size) * 2.0 * np.pi) * 0.5 + 0.5
    p_tones = rng.uniform(0.86, 1.12, size=(planks, 1)).astype(np.float32)
    base_rgb = np.array([0.52, 0.31, 0.17], dtype=np.float32)[None, :]
    plank_col = (p_tones * base_rgb)[p_idx]

    grain_mod = ((streak - 0.5) * 0.10 + (fbm_fine - 0.5) * 0.06)[..., None]
    gap_col = np.array([0.14, 0.08, 0.05], dtype=np.float32)[None, None, :]
    albedo = gap_col * (1.0 - plank_mask[..., None]) + np.clip(plank_col + grain_mod, 0.0, 1.0) * plank_mask[..., None]

    height = plank_mask * (0.75 + 0.15 * streak + 0.10 * fbm_fine) + (1.0 - plank_mask) * 0.10
    rough = np.clip(0.52 + (1.0 - plank_mask) * 0.35 + (fbm_fine - 0.5) * 0.14, 0.38, 0.92)
    normal = height_to_normal(height, strength=2.6)

    save_png_rgb(os.path.join(out_dir, "wood_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "wood_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "wood_normal.png"), normal)


def gen_concrete(out_dir, size=512):
    """Smooth architectural light-gray concrete for driveway apron, slabs & coping."""
    fbm1 = fbm_tileable(size, (4, 8, 16, 32), (0.4, 0.3, 0.2, 0.1), seed=51)
    fbm2 = fbm_tileable(size, (32, 64, 128), (0.45, 0.35, 0.2), seed=52)

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    # Subtle expansion joints (2x2 grid)
    fx = (xx / (size * 0.5)) % 1.0
    fy = (yy / (size * 0.5)) % 1.0
    d = np.minimum(np.minimum(fx, 1.0 - fx), np.minimum(fy, 1.0 - fy))
    slab_mask = np.clip((d - 0.004) / 0.008, 0.0, 1.0)

    base = np.array([0.58, 0.57, 0.55], dtype=np.float32)[None, None, :]
    var = ((fbm1 - 0.5) * 0.08 + (fbm2 - 0.5) * 0.06)[..., None]
    joint = np.array([0.34, 0.33, 0.32], dtype=np.float32)[None, None, :]
    albedo = joint * (1.0 - slab_mask[..., None]) + np.clip(base + var, 0.0, 1.0) * slab_mask[..., None]

    height = slab_mask * (0.72 + 0.20 * fbm2) + (1.0 - slab_mask) * 0.22
    rough = np.clip(0.80 + (fbm2 - 0.5) * 0.14, 0.62, 0.95)
    normal = height_to_normal(height, strength=1.8)

    save_png_rgb(os.path.join(out_dir, "concrete_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "concrete_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "concrete_normal.png"), normal)


def gen_pool_water(out_dir, size=256):
    """Turquoise illuminated pool water with subtle caustics."""
    fbm1 = fbm_tileable(size, (8, 16, 32), (0.5, 0.3, 0.2), seed=61)
    fbm2 = fbm_tileable(size, (16, 32, 64), (0.5, 0.3, 0.2), seed=62)
    caustic = np.power(np.clip(1.0 - np.abs(fbm1 - 0.5) * 3.5, 0.0, 1.0), 2.0)

    base = np.array([0.08, 0.56, 0.68], dtype=np.float32)[None, None, :]
    glow = np.array([0.38, 0.88, 0.94], dtype=np.float32)[None, None, :]
    albedo = np.clip(base + glow * caustic[..., None] * 0.45, 0.0, 1.0)
    rough = np.clip(0.08 + fbm2 * 0.06, 0.04, 0.18)
    normal = height_to_normal(fbm2, strength=1.2)

    save_png_rgb(os.path.join(out_dir, "water_albedo.png"), albedo)
    save_png_gray(os.path.join(out_dir, "water_rough.png"), rough)
    save_png_rgb(os.path.join(out_dir, "water_normal.png"), normal)


def generate_all(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    gen_white_stucco(out_dir, size=512)
    gen_dark_stone(out_dir, size=512)
    gen_travertine(out_dir, size=512)
    gen_cedar_wood(out_dir, size=512)
    gen_concrete(out_dir, size=512)
    gen_pool_water(out_dir, size=256)
    print(f"Generated Casa de Anuel PBR textures in {out_dir}")


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    generate_all(os.path.join(here, "textures"))
