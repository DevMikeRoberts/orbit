"""Bakes the 8192x4096 globe textures from the 4K ones plus finer open data.

    pip install pillow numpy scipy
    python scripts/build-globe-8k.py

- Land detail: NASA Blue Marble, as served by the USGS National Map (public domain)
- Elevation: Terrain Tiles on AWS

earth-day-8k.jpg keeps the colours of earth-day.jpg and adds Blue Marble's fine
detail. earth-surface-8k.jpg is packed like earth-surface.jpg, except that
R = 255 * sqrt(metres / 6500), which leaves more steps for low hills.
"""

import io
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

TEXTURES = Path(__file__).resolve().parent.parent / "public" / "textures"
IMAGERY = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
ZOOM = 5
W, H = 8192, 4096


def mosaic(template):
    n = 2**ZOOM
    out = np.zeros((n * 256, n * 256, 3), np.uint8)

    def tile(xy):
        x, y = xy
        for attempt in range(3):
            try:
                with urllib.request.urlopen(template.format(z=ZOOM, x=x, y=y), timeout=20) as r:
                    return xy, np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"))
            except OSError:
                if attempt == 2:
                    raise

    with ThreadPoolExecutor(12) as pool:
        for (x, y), pixels in pool.map(tile, [(x, y) for x in range(n) for y in range(n)]):
            out[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = pixels
    return out


def to_latlng(band):
    """Web Mercator to plate carree. Past 85 degrees the edge row repeats."""
    lat = np.radians(90 - (np.arange(H) + 0.5) / H * 180)
    y = (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * band.shape[0] - 0.5
    x = (np.arange(W) + 0.5) / W * band.shape[1] - 0.5
    rows = np.clip(y, 0, band.shape[0] - 1)
    return map_coordinates(band.astype(np.float32), np.meshgrid(rows, x, indexing="ij"), order=1, mode="nearest")


def main():
    with ThreadPoolExecutor(2) as pool:
        imagery, terrain = pool.map(mosaic, [IMAGERY, TERRAIN])

    surface = np.array(Image.open(TEXTURES / "earth-surface.jpg").resize((W, H), Image.BICUBIC))
    land = np.clip((surface[..., 1] / 255 - 0.2) / 0.25, 0, 1)

    luma = to_latlng(imagery @ np.array([0.2126, 0.7152, 0.0722])) + 6
    # Average over land only, so coastlines do not gain a halo.
    weight = gaussian_filter(land.astype(np.float32), 9) + 1e-3
    local = gaussian_filter(luma * land, 9) / weight
    detail = np.clip(luma / np.maximum(local, 1), 0.55, 1.6)
    polar = np.clip((83 - np.abs(90 - (np.arange(H) + 0.5) / H * 180)) / 4, 0, 1)[:, None]
    gain = 1 + (detail - 1) * land * polar
    day = np.asarray(Image.open(TEXTURES / "earth-day.jpg").resize((W, H), Image.BICUBIC), np.float32)
    Image.fromarray((day * gain[..., None]).clip(0, 255).astype(np.uint8)).save(
        TEXTURES / "earth-day-8k.jpg", quality=80, progressive=True)

    metres = to_latlng(terrain @ np.array([256, 1, 1 / 256]) - 32768)
    surface[..., 0] = (255 * np.sqrt(np.clip(metres / 6500, 0, 1))).round()
    Image.fromarray(surface).save(TEXTURES / "earth-surface-8k.jpg", quality=74, subsampling=0)


main()
