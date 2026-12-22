"""Bakes the Moon textures in public/moon from USGS Astrogeology mosaics.

    pip install pillow numpy scipy rasterio
    python scripts/build-moon.py CACHE_DIR

- Elevation: LRO LOLA, 118 m per pixel (public domain)
- Brightness: Clementine UVVIS 750 nm, 118 m per pixel, shadows removed (public domain)

The sources are 4 to 8 GB, so only 4 rows are read for each output row. That
still takes a while; the averaged grids are kept in CACHE_DIR.

- albedo.jpg       4096x2048 brightness
- normal-8k.webp   8192x4096 tangent-space normals, slopes times SLOPE_GAIN
- normal-4k.webp   the same for phones
- height.png       1024x512, 0..255 spans HEIGHT_RANGE metres
"""

import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from scipy.ndimage import gaussian_filter, grey_closing

OUT = Path(__file__).resolve().parent.parent / "public" / "moon"
BUCKET = "https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/"
W, H = 8192, 4096
RADIUS = 1737400
SLOPE_GAIN = 2
HEIGHT_RANGE = (-9200, 10800)


def average(cache, name, file, dtype, scale):
    """Downsamples a global uncompressed GeoTIFF, stored as one strip per row."""
    saved = cache / f"{name}.npy"
    if saved.exists():
        return np.load(saved)
    url = BUCKET + file
    with rasterio.open("/vsicurl/" + url) as d:
        width, height = d.width, d.height
        first, second = (int(d.get_tag_item(f"BLOCK_OFFSET_0_{i}", "TIFF", 1)) for i in (0, 1))
    row = second - first
    assert row == width * np.dtype(dtype).itemsize
    columns = np.arange(width) * W // width
    share = np.bincount(columns)

    def read(r):
        start = first + r * row
        request = urllib.request.Request(url, headers={"Range": f"bytes={start}-{start + row - 1}"})
        for attempt in range(5):
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    return np.frombuffer(response.read(), dtype)
            except OSError:
                if attempt == 4:
                    raise
                time.sleep(1)

    def line(j):
        rows = [int((j + (k + 0.5) / 4) * height / H) for k in range(4)]
        return sum(np.bincount(columns, read(r) * scale) / share for r in rows) / 4

    with ThreadPoolExecutor(24) as pool:
        grid = np.array(list(pool.map(line, range(H))), np.float32)
    np.save(saved, grid)
    return grid


def save_normals(metres):
    lat = np.radians(90 - (np.arange(H) + 0.5) / H * 180)
    step = np.pi * RADIUS / H
    east = (np.roll(metres, -1, 1) - np.roll(metres, 1, 1)) / (2 * step * np.maximum(np.cos(lat), 0.05))[:, None]
    north = -np.gradient(metres, step, axis=0)
    # Left unnormalised with blue constant, which compresses far better; the
    # shader normalises after sampling.
    slopes = np.stack([-east * SLOPE_GAIN, -north * SLOPE_GAIN, np.ones_like(east)], -1).clip(-1, 1)
    image = Image.fromarray(((slopes * 0.5 + 0.5) * 255).round().astype(np.uint8))
    image.save(OUT / "normal-8k.webp", quality=72, method=4)
    image.resize((4096, 2048), Image.BOX).save(OUT / "normal-4k.webp", quality=78, method=4)


def save_albedo(brightness):
    # The odd missing strip reads as 0; fill it from its surroundings.
    known = (brightness > 4).astype(np.float32)
    around = gaussian_filter(brightness * known, 12) / np.maximum(gaussian_filter(known, 12), 1e-3)
    filled = np.where(known > 0, brightness, around)
    # Hairline gaps between strips: close dark lines only a pixel or two wide.
    closed = grey_closing(filled, size=(5, 5))
    filled = np.where(closed - filled > 6, closed, filled)
    # Clementine mapped the Moon in north-south strips that do not quite match.
    # What is narrow east-west but long north-south is strip, not surface.
    narrow = filled - gaussian_filter(filled, (0, 70), mode=("nearest", "wrap"))
    filled = filled - gaussian_filter(narrow.clip(-12, 12), (220, 3), mode=("nearest", "wrap"))
    # Shadows were not removed near the poles, so fade those to their average.
    lat = np.abs(90 - (np.arange(H) + 0.5) / H * 180)[:, None]
    polar = np.clip((lat - 62) / 12, 0, 1)
    mean = filled[(lat[:, 0] > 50) & (lat[:, 0] < 62)].mean()
    soft = mean + (gaussian_filter(filled, 60) - mean) * 0.3
    filled = filled * (1 - polar) + soft * polar
    low, high = np.percentile(filled, [0.1, 99.9])
    image = Image.fromarray(((filled - low) / (high - low) * 235 + 20).clip(0, 255).astype(np.uint8))
    image.resize((4096, 2048), Image.BOX).save(OUT / "albedo.jpg", quality=80)


def main():
    cache = Path(sys.argv[1])
    OUT.mkdir(exist_ok=True)
    brightness = average(cache, "clementine", "Lunar_Clementine_UVVIS_750nm_Global_Mosaic_118m_v2.1.tif", "u1", 1)
    metres = average(cache, "dem", "Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014.tif", "<i2", 0.5)
    save_albedo(brightness)
    save_normals(metres)
    low, high = HEIGHT_RANGE
    small = np.asarray(Image.fromarray(metres).resize((1024, 512), Image.BOX))
    Image.fromarray(((small - low) / (high - low) * 255).round().clip(0, 255).astype(np.uint8)).save(OUT / "height.png")


if __name__ == "__main__":
    main()
