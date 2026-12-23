"""Bakes the keyless city models in public/cities from open data.

    pip install pyarrow shapely rasterio pillow numpy pyproj
    python scripts/build-cities.py [city ...]

Sources, all public S3 buckets that need no key:
- Buildings, roads and water: Overture Maps (ODbL, includes OpenStreetMap)
- Ground imagery: Copernicus Sentinel-2 L2A, 10 m per pixel
- Elevation: Terrain Tiles on AWS
- US city centres: USGS National Map aerial photos (public domain), about 2 m per pixel

Each city becomes a few files, in local metres (x east, z south) from its centre:
- <id>-ground.jpg     satellite image covering `extent` metres
- <id>-center.jpg     sharper photo of the middle CENTER_M metres (US only)
- <id>-terrain.png    elevation grid over the same square, 16-bit as R*256+G,
                      in decimetres above `floor`
- <id>-buildings.bin  int16 records [n, base, top, x0, z0, ... xn-1, zn-1],
                      base/top in decimetres above ground, x/z in quarter metres
- <id>-lights.webp    over the whole square: red is street lighting, green is water
- <id>-roads.bin      int16 records [n, class, x0, z0, ... xn-1, zn-1] near the
                      centre; class indexes ROADS, x/z in quarter metres
Centres and extents are repeated in src/data/cities.ts.
"""

import io
import json
import math
import os
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import rasterio
import shapely
import shapely.affinity
from PIL import Image, ImageDraw
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.warp import reproject

OUT = Path(__file__).resolve().parent.parent / "public" / "cities"
OVERTURE = "overturemaps-us-west-2"
OVERTURE_RELEASE = "2026-12-16.0"
SENTINEL = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"

SUMMER = ["2025/5", "2025/6", "2025/7"]  # high sun, so short shadows

# extent: width of the ground square. radius: how far out buildings are kept.
CITIES = {
    "atlanta": dict(lat=33.7640, lng=-84.3870, extent=14000, radius=2600, aerial=True, squares=["16/S/GC"], months=["2025/5", "2025/6", "2025/7", "2025/8", "2025/9", "2024/9"]),
    "san-francisco": dict(lat=37.7910, lng=-122.4030, extent=14000, radius=2500, aerial=True, squares=["10/S/EG"], months=SUMMER),
    "south-carolina": dict(lat=34.0007, lng=-81.0335, extent=14000, radius=2600, aerial=True, squares=["17/S/MT"], months=SUMMER),
    "tokyo": dict(lat=35.6620, lng=139.7440, extent=14000, radius=2000, squares=["54/S/UE"], months=["2025/4", "2025/5"]),
}
MAX_BUILDINGS = 16000
GROUND_PX = 2048
TERRAIN_N = 257
USGS = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile"
CENTER_M = 5600
CENTER_PX = 3072
LIGHTS_PX = 2048
ROADS_RADIUS = 2900
# class: (index in the file, painted width in metres, brightness)
ROADS = {
    "motorway": (0, 26, 255), "trunk": (1, 22, 240), "primary": (2, 18, 225),
    "secondary": (3, 14, 190), "tertiary": (4, 11, 150), "residential": (5, 8, 95),
    "unclassified": (5, 8, 95), "living_street": (5, 7, 80),
}


def get(url):
    with urllib.request.urlopen(url, timeout=40) as r:
        return r.read()


def local_crs(c):
    return f"+proj=aeqd +lat_0={c['lat']} +lon_0={c['lng']} +datum=WGS84 +units=m"


def ground(name, c):
    def scenes_in(where):
        prefix = f"sentinel-s2-l2a-cogs/{where[0]}/{where[1]}/"
        listing = get(f"{SENTINEL}/?prefix={prefix}&delimiter=/").decode()
        return [prefix + s for s in sorted(set(re.findall(r"S2[ABC]_\w+?_\d{8}_\d_L2A", listing)))]

    def score(path):
        p = json.loads(get(f"{SENTINEL}/{path}/{path.split('/')[-1]}.json"))["properties"]
        return p.get("eo:cloud_cover", 100) + p.get("s2:nodata_pixel_percentage", 0), path

    with ThreadPoolExecutor(16) as pool:
        found = pool.map(scenes_in, [(q, m) for q in c["squares"] for m in c["months"]])
        ranked = sorted(pool.map(score, [path for paths in found for path in paths]))
    half = c["extent"] / 2
    px = c["extent"] / GROUND_PX
    transform = rasterio.transform.from_origin(-half, half, px, px)
    def load(entry):
        layer = np.zeros((3, GROUND_PX, GROUND_PX), np.uint8)
        with rasterio.open(f"/vsicurl/{SENTINEL}/{entry[1]}/TCI.tif") as src:
            for band in range(3):
                reproject(rasterio.band(src, band + 1), layer[band], dst_transform=transform,
                          dst_crs=local_crs(c), resampling=Resampling.cubic)
        return layer, entry[1].split("/")[-1]

    with ThreadPoolExecutor(4) as pool:
        layers = list(pool.map(load, ranked[:8]))
    # Scene-wide cloud cover says little about one city, so re-rank by how much
    # of this square is blown out. Later scenes only fill gaps in earlier ones.
    seen = lambda layer: layer.sum(0) > 0
    layers.sort(key=lambda l: ((l[0].min(0) > 245) & seen(l[0])).sum() / max(seen(l[0]).sum(), 1) + (~seen(l[0])).mean() * 0.2)
    image, used = np.zeros((3, GROUND_PX, GROUND_PX), np.uint8), []
    for layer, scene in layers:
        gap = ~seen(image)
        if (seen(layer) & gap).any():
            image[:, gap] = layer[:, gap]
            used.append(scene)
    if (~seen(image)).mean() > 0.001:
        raise RuntimeError(f"{name}: scenes leave gaps, used {used}")
    picture = Image.fromarray(image.transpose(1, 2, 0))
    picture.save(OUT / f"{name}-ground.jpg", quality=86)
    return used


def elevation(c):
    zoom = 13
    half = c["extent"] / 2
    axis = np.linspace(-half, half, TERRAIN_N)
    east, south = np.meshgrid(axis, axis)
    lng, lat = Transformer.from_crs(local_crs(c), "EPSG:4326", always_xy=True).transform(east, -south)
    world = 256 * 2**zoom
    px = (lng + 180) / 360 * world
    rad = np.radians(lat)
    py = (1 - np.arcsinh(np.tan(rad)) / math.pi) / 2 * world
    x0, x1 = int(px.min() // 256), int(px.max() // 256) + 1
    y0, y1 = int(py.min() // 256), int(py.max() // 256) + 1
    mosaic = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))

    def tile(xy):
        x, y = xy
        rgb = np.asarray(Image.open(io.BytesIO(get(f"{TERRAIN}/{zoom}/{x}/{y}.png"))).convert("RGB"), float)
        mosaic[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = (
            rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768)

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(tile, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]))
    fx, fy = px - x0 * 256, py - y0 * 256
    ix, iy = fx.astype(int), fy.astype(int)
    tx, ty = fx - ix, fy - iy
    height = (mosaic[iy, ix] * (1 - tx) * (1 - ty) + mosaic[iy, ix + 1] * tx * (1 - ty)
              + mosaic[iy + 1, ix] * (1 - tx) * ty + mosaic[iy + 1, ix + 1] * tx * ty)
    return np.maximum(height, 0)  # sea floor becomes sea level


def terrain(name, c):
    height = elevation(c)
    floor = float(height.min())
    dm = np.round((height - floor) * 10).astype(np.uint16)
    rgb = np.dstack([dm >> 8, dm & 255, np.zeros_like(dm)]).astype(np.uint8)
    Image.fromarray(rgb).save(OUT / f"{name}-terrain.png", optimize=True)
    return round(floor, 1), round(float(height.max() - floor), 1)


def center(name, c):
    if not c.get("aerial"):
        return None
    zoom = 16
    half = CENTER_M / 2
    axis = (np.arange(CENTER_PX) + 0.5) / CENTER_PX * CENTER_M - half
    east, south = np.meshgrid(axis, axis)
    lng, lat = Transformer.from_crs(local_crs(c), "EPSG:4326", always_xy=True).transform(east, -south)
    world = 256 * 2**zoom
    px = (lng + 180) / 360 * world
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * world
    x0, y0 = int(px.min() // 256), int(py.min() // 256)
    columns, rows = int(px.max() // 256) - x0 + 1, int(py.max() // 256) - y0 + 1
    mosaic = Image.new("RGB", (columns * 256, rows * 256))

    def tile(xy):
        x, y = xy
        return xy, Image.open(io.BytesIO(get(f"{USGS}/{zoom}/{y0 + y}/{x0 + x}"))).convert("RGB")

    with ThreadPoolExecutor(12) as pool:
        for (x, y), image in pool.map(tile, [(x, y) for x in range(columns) for y in range(rows)]):
            mosaic.paste(image, (x * 256, y * 256))
    pixels = np.asarray(mosaic)
    sharp = pixels[np.clip((py - y0 * 256).round().astype(int), 0, rows * 256 - 1),
                   np.clip((px - x0 * 256).round().astype(int), 0, columns * 256 - 1)].astype(float)
    # Match the satellite photo's colours, so the two blend without a seam.
    wide = Image.open(OUT / f"{name}-ground.jpg")
    edge = GROUND_PX * (1 - CENTER_M / c["extent"]) / 2
    around = np.asarray(wide.crop((edge, edge, GROUND_PX - edge, GROUND_PX - edge)), float)
    for band in range(3):
        have, want = sharp[..., band], around[..., band]
        sharp[..., band] = (have - have.mean()) * (want.std() / have.std()) * 0.9 + want.mean()
    Image.fromarray(sharp.clip(0, 255).astype(np.uint8)).save(OUT / f"{name}-center.jpg", quality=80)
    return "aerial"


def overture(theme, kind, columns, box):
    proxy = os.environ.get("HTTPS_PROXY")
    fs = pafs.S3FileSystem(anonymous=True, region="us-west-2", **({"proxy_options": proxy} if proxy else {}))
    path = f"{OVERTURE}/release/{OVERTURE_RELEASE}/theme={theme}/type={kind}/"
    west, south, east, north = box
    where = ((pc.field("bbox", "xmin") < east) & (pc.field("bbox", "xmax") > west)
             & (pc.field("bbox", "ymin") < north) & (pc.field("bbox", "ymax") > south))
    return ds.dataset(path, filesystem=fs).to_table(columns=columns, filter=where).to_pylist()


def box_around(c, metres):
    dlat = metres / 111320
    dlng = dlat / math.cos(math.radians(c["lat"]))
    return (c["lng"] - dlng, c["lat"] - dlat, c["lng"] + dlng, c["lat"] + dlat)


def rooftop(ring, base, top):
    """Plant rooms and lift housings: a smaller block on top of larger roofs."""
    poly = shapely.Polygon(ring)
    if top < 18 or poly.area < 350 or poly.area / poly.minimum_rotated_rectangle.area < 0.6:
        return None
    # Varied by position, so neighbours differ but every bake is the same.
    vary = abs(math.sin(ring[0][0] * 12.9 + ring[0][1] * 78.2) * 43758.5) % 1
    block = shapely.affinity.scale(poly.minimum_rotated_rectangle, 0.3 + vary * 0.3, 0.55 - vary * 0.25, origin=poly.centroid)
    if not poly.contains(block):
        return None
    return block.area * 4, top, top + 3 + vary * 4, np.asarray(shapely.geometry.polygon.orient(block).exterior.coords)[:-1]


def streets(name, c):
    half = c["extent"] / 2
    box = box_around(c, half * 1.02)
    with ThreadPoolExecutor(2) as pool:
        roads = pool.submit(overture, "transportation", "segment", ["geometry", "class", "subtype", "road_flags"], box)
        water = pool.submit(overture, "base", "water", ["geometry", "class", "subtype"], box)
        roads, water = roads.result(), water.result()
    to_local = Transformer.from_crs("EPSG:4326", local_crs(c), always_xy=True)
    local = lambda g: shapely.transform(g, lambda p: np.column_stack(to_local.transform(p[:, 0], p[:, 1])))
    window = shapely.box(box[0], box[1], box[2], box[3])
    scale = LIGHTS_PX / c["extent"]
    pixels = lambda coords: [((x + half) * scale, (half - y) * scale) for x, y in coords]

    wet = Image.new("L", (LIGHTS_PX, LIGHTS_PX))
    draw = ImageDraw.Draw(wet)
    for w in water:
        shape = shapely.intersection(shapely.make_valid(shapely.from_wkb(w["geometry"])), window)
        for poly in getattr(shape, "geoms", [shape]):
            if poly.geom_type != "Polygon" or poly.is_empty:
                continue
            poly = local(poly)
            if poly.area < 2000:
                continue
            # Drawn on its own, so its islands do not dry out other water.
            draw.polygon(pixels(poly.exterior.coords), fill=255)
            for hole in poly.interiors:
                draw.polygon(pixels(hole.coords), fill=0)

    kept = []
    for r in roads:
        if r["class"] not in ROADS or r["subtype"] != "road":
            continue
        flags = {f for rule in r["road_flags"] or [] for f in rule["values"] or []}
        if "is_tunnel" in flags:
            continue
        kept.append((ROADS[r["class"]], local(shapely.from_wkb(r["geometry"]))))
    kept.sort(key=lambda k: k[0][2])  # brightest drawn last
    lit = Image.new("L", (LIGHTS_PX * 2, LIGHTS_PX * 2))
    draw = ImageDraw.Draw(lit)
    data, count = [], 0
    for (index, width, bright), line in kept:
        draw.line([(x * 2, y * 2) for x, y in pixels(line.coords)], fill=bright, width=max(2, round(width * scale * 2)))
        inside = line.intersection(shapely.Point(0, 0).buffer(ROADS_RADIUS))
        for near in getattr(inside, "geoms", [inside]):
            if near.geom_type != "LineString" or near.length < 8:
                continue
            coords = np.asarray(near.simplify(0.7).coords)
            data += [len(coords), index]
            data += np.round(np.column_stack([coords[:, 0], -coords[:, 1]]) * 4).astype(int).ravel().tolist()
            count += 1
    np.array(data, "<i2").tofile(OUT / f"{name}-roads.bin")
    lit = lit.resize((LIGHTS_PX, LIGHTS_PX), Image.BOX)
    Image.merge("RGB", (lit, wet, Image.new("L", lit.size))).save(OUT / f"{name}-lights.webp", quality=82, method=6)
    return count, round(float((np.asarray(wet) > 0).mean()), 3)


def buildings(name, c):
    if not c["radius"]:
        return 0
    box = box_around(c, c["radius"])
    with ThreadPoolExecutor(2) as pool:
        whole = pool.submit(overture, "buildings", "building", ["id", "geometry", "height", "num_floors", "min_height", "has_parts"], box)
        parts = pool.submit(overture, "buildings", "building_part", ["building_id", "geometry", "height", "num_floors", "min_height"], box)
        whole, parts = whole.result(), parts.result()
    # Where a tower is modelled in parts, the parts replace its plain outline.
    split = {p["building_id"] for p in parts}
    rows = [b for b in whole if b["id"] not in split] + parts
    to_local = Transformer.from_crs("EPSG:4326", local_crs(c), always_xy=True)
    found = []
    for b in rows:
        shape = shapely.from_wkb(b["geometry"])
        for poly in getattr(shape, "geoms", [shape]):
            if poly.geom_type != "Polygon":
                continue
            poly = shapely.transform(poly, lambda p: np.column_stack(to_local.transform(p[:, 0], p[:, 1])))
            poly = shapely.Polygon(poly.exterior).simplify(0.6)
            mid = poly.centroid
            if poly.is_empty or poly.area < 30 or math.hypot(mid.x, mid.y) > c["radius"]:
                continue
            top = b["height"] or (b["num_floors"] or 0) * 3.4
            if not top:
                top = 4.5 if poly.area < 250 else 7 if poly.area < 1500 else 10
            base = min(b["min_height"] or 0, top - 1)
            ring = np.asarray(shapely.geometry.polygon.orient(poly).exterior.coords)[:-1]
            if 3 <= len(ring) <= 200:
                found.append((poly.area * top, base, top, ring))
    found.sort(key=lambda f: -f[0])
    found = found[:MAX_BUILDINGS]
    found += [block for _, base, top, ring in found[:3000] if (block := rooftop(ring, base, top))]
    data = []
    for _, base, top, ring in found:
        data += [len(ring), round(base * 10), round(top * 10)]
        data += np.round(np.column_stack([ring[:, 0], -ring[:, 1]]) * 4).astype(int).ravel().tolist()
    np.array(data, "<i2").tofile(OUT / f"{name}-buildings.bin")
    return len(found), max(f[2] for f in found), len(split)


def build(name):
    c = CITIES[name]
    with ThreadPoolExecutor(4) as pool:
        jobs = [pool.submit(job, name, c) for job in (ground, terrain, buildings, streets)]
        print(name, *(job.result() for job in jobs), center(name, c), flush=True)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(build, sys.argv[1:] or CITIES))
