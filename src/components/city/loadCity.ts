import * as THREE from "three";
import type { City } from "@/data/cities";

/** Metres to scene units: the city scene is in kilometres. */
const KM = 0.001;
/** Longest stretch of work between frames while building geometry, in ms. */
const SLICE_MS = 7;

export interface CityModel {
  groundMap: THREE.Texture;
  /** Sharper photo of the centre, where there is one. */
  aerialMap: THREE.Texture | null;
  terrain: THREE.BufferGeometry;
  buildings: THREE.BufferGeometry;
  /** Red: street lighting. Green: water. Covers the same square as groundMap. */
  lightsMap: THREE.Texture;
  /** Ribbons along the streets near the centre. */
  roads: THREE.BufferGeometry;
  /** A point on top of each of the tallest buildings. */
  beacons: THREE.BufferGeometry;
  /** Ground height at the centre, in km. */
  centerHeight: number;
}

async function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function loadShapes(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return new Int16Array(await response.arrayBuffer());
}

function readElevation(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  const heights = new Float32Array(image.width * image.height);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = (data[i * 4] * 256 + data[i * 4 + 1]) * 0.1 * KM;
  }
  return heights;
}

/** Half the drawn width of each road class, in metres. Order matches ROADS in scripts/build-cities.py. */
const ROAD_HALF_WIDTHS = [7, 8, 8, 7, 5.5, 4];
/** Longest road piece, in km, so ribbons follow the hills. */
const ROAD_STEP = 0.03;
/** Buildings this tall get a warning light, in metres. */
const BEACON_HEIGHT = 125;

const nextFrame = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Extrudes footprints into one mesh. `wall` carries [metres along the wall,
 * metres above the street, random seed, building height]; roofs use -1 for the
 * first. Works in slices so the dive animation keeps running meanwhile.
 */
async function extrude(
  data: Int16Array,
  heightAt: (x: number, z: number) => number,
) {
  let vertexCount = 0;
  let indexCount = 0;
  for (let i = 0; i < data.length; i += 3 + data[i] * 2) {
    vertexCount += data[i] * 5;
    indexCount += data[i] * 6 + (data[i] - 2) * 3;
  }

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Int8Array(vertexCount * 3);
  const walls = new Float32Array(vertexCount * 4);
  const indices = new Uint32Array(indexCount);
  const tallest: THREE.Vector3[] = [];
  let v = 0;
  let k = 0;
  let sliceStart = performance.now();

  const vertex = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    along: number, up: number, seed: number, top: number,
  ) => {
    positions.set([x, y, z], v * 3);
    normals.set([nx * 127, ny * 127, nz * 127], v * 3);
    walls.set([along, up, seed, top], v * 4);
    return v++;
  };

  for (let i = 0; i < data.length; ) {
    const n = data[i];
    const base = data[i + 1] * 0.1;
    const top = data[i + 2] * 0.1;
    const ring: THREE.Vector2[] = [];
    let cx = 0;
    let cz = 0;
    for (let j = 0; j < n; j++) {
      const x = data[i + 3 + j * 2] * 0.25 * KM;
      const z = data[i + 4 + j * 2] * 0.25 * KM;
      ring.push(new THREE.Vector2(x, z));
      cx += x / n;
      cz += z / n;
    }
    i += 3 + n * 2;

    const street = heightAt(cx, cz);
    // Sink ground-floor walls a little so slopes never show a gap.
    const bottom = base > 0 ? base : -8;
    const y0 = street + bottom * KM;
    const y1 = street + top * KM;
    const seed = Math.abs(Math.sin(cx * 127.1 + cz * 311.7) * 43758.5453) % 1;

    if (top > BEACON_HEIGHT) tallest.push(new THREE.Vector3(cx, y1 + 0.004, cz));

    let along = 0;
    for (let j = 0; j < n; j++) {
      const a = ring[j];
      const b = ring[(j + 1) % n];
      const length = a.distanceTo(b) || 1e-6;
      // Rings run counter-clockwise seen from above, so this points outward.
      const nx = -(b.y - a.y) / length;
      const nz = (b.x - a.x) / length;
      const end = along + length / KM;
      const p = vertex(a.x, y0, a.y, nx, 0, nz, along, bottom, seed, top);
      vertex(b.x, y0, b.y, nx, 0, nz, end, bottom, seed, top);
      vertex(b.x, y1, b.y, nx, 0, nz, end, top, seed, top);
      vertex(a.x, y1, a.y, nx, 0, nz, along, top, seed, top);
      indices.set([p, p + 1, p + 2, p, p + 2, p + 3], k);
      k += 6;
      along = end;
    }

    const roof = v;
    for (const p of ring) vertex(p.x, y1, p.y, 0, 1, 0, -1, top, seed, top);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) {
      if (k + 3 > indices.length) break;
      // Keep every roof triangle facing up, whichever way earcut wound it.
      const cross =
        (ring[b].x - ring[a].x) * (ring[c].y - ring[a].y) -
        (ring[b].y - ring[a].y) * (ring[c].x - ring[a].x);
      indices.set(
        cross < 0 ? [roof + a, roof + b, roof + c] : [roof + a, roof + c, roof + b],
        k,
      );
      k += 3;
    }

    if (performance.now() - sliceStart > SLICE_MS) {
      await nextFrame();
      sliceStart = performance.now();
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3, true));
  geometry.setAttribute("wall", new THREE.BufferAttribute(walls, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, k), 1));

  // Towers are often modelled in many parts; only the highest gets the light.
  const beacons: THREE.Vector3[] = [];
  for (const top of tallest.sort((a, b) => b.y - a.y)) {
    if (beacons.every((b) => Math.hypot(b.x - top.x, b.z - top.z) > 0.045)) beacons.push(top);
  }
  const points = new THREE.BufferGeometry().setFromPoints(beacons);
  return { buildings: geometry, beacons: points };
}

/**
 * Turns road lines into flat ribbons draped on the ground. `road` carries
 * [metres along, metres to the right of the middle, half width in metres, class].
 */
function drape(data: Int16Array, heightAt: (x: number, z: number) => number) {
  const positions: number[] = [];
  const roads: number[] = [];
  const headings: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < data.length; ) {
    const n = data[i];
    const kind = data[i + 1];
    const half = ROAD_HALF_WIDTHS[kind];
    const line: [number, number][] = [];
    for (let j = 0; j < n; j++) {
      const x = data[i + 2 + j * 2] * 0.25 * KM;
      const z = data[i + 3 + j * 2] * 0.25 * KM;
      const [px, pz] = line[line.length - 1] ?? [x, z];
      const pieces = Math.max(1, Math.ceil(Math.hypot(x - px, z - pz) / ROAD_STEP));
      for (let k = j ? 1 : pieces; k <= pieces; k++) {
        line.push([px + ((x - px) * k) / pieces, pz + ((z - pz) * k) / pieces]);
      }
    }
    i += 2 + n * 2;

    // Start each road somewhere else, so lamps and cars never line up.
    let along = Math.abs(line[0][0] * 7919 + line[0][1] * 6271) % 1000;
    line.forEach(([x, z], j) => {
      const [ax, az] = line[Math.max(j - 1, 0)];
      const [bx, bz] = line[Math.min(j + 1, line.length - 1)];
      const length = Math.hypot(bx - ax, bz - az) || 1e-6;
      const nx = (-(bz - az) / length) * half * KM;
      const nz = ((bx - ax) / length) * half * KM;
      along += Math.hypot(x - ax, z - az) / KM;
      const first = positions.length / 3;
      for (const side of [-1, 1]) {
        const ex = x + nx * side;
        const ez = z + nz * side;
        positions.push(ex, heightAt(ex, ez) + 0.0008, ez);
        roads.push(along, side * half, half, kind);
        headings.push((bx - ax) / length, (bz - az) / length);
      }
      if (j) indices.push(first - 2, first, first - 1, first - 1, first, first + 1);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("road", new THREE.Float32BufferAttribute(roads, 4));
  geometry.setAttribute("heading", new THREE.Float32BufferAttribute(headings, 2));
  geometry.setIndex(indices);
  return geometry;
}

function photo(image: HTMLImageElement, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace) {
  const texture = new THREE.Texture(image);
  texture.colorSpace = colorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

async function load(id: string, city: City): Promise<CityModel> {
  const [ground, elevation, lights, streets, aerial, footprints] = await Promise.all([
    loadImage(`/cities/${id}-ground.jpg`),
    loadImage(`/cities/${id}-terrain.png`),
    loadImage(`/cities/${id}-lights.webp`),
    loadShapes(`/cities/${id}-roads.bin`),
    city.hasAerial ? loadImage(`/cities/${id}-center.jpg`) : null,
    loadShapes(`/cities/${id}-buildings.bin`),
  ]);

  const heights = readElevation(elevation);
  const n = elevation.width;
  const heightAt = (x: number, z: number) => {
    const u = THREE.MathUtils.clamp((x / city.extent + 0.5) * (n - 1), 0, n - 1.001);
    const w = THREE.MathUtils.clamp((z / city.extent + 0.5) * (n - 1), 0, n - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(w);
    const mix = THREE.MathUtils.lerp;
    return mix(
      mix(heights[j * n + i], heights[j * n + i + 1], u - i),
      mix(heights[(j + 1) * n + i], heights[(j + 1) * n + i + 1], u - i),
      w - j,
    );
  };

  const terrain = new THREE.PlaneGeometry(city.extent, city.extent, n - 1, n - 1);
  terrain.rotateX(-Math.PI / 2);
  const position = terrain.getAttribute("position");
  for (let i = 0; i < heights.length; i++) position.setY(i, heights[i]);
  terrain.computeVertexNormals();

  const { buildings, beacons } = await extrude(footprints, heightAt);

  return {
    groundMap: photo(ground),
    aerialMap: aerial && photo(aerial),
    terrain,
    lightsMap: photo(lights, THREE.NoColorSpace),
    buildings,
    roads: drape(streets, heightAt),
    beacons,
    centerHeight: heightAt(0, 0),
  };
}

const cache = new Map<string, Promise<CityModel>>();

/** Loads a city once; hovering a card calls this early to get a head start. */
export function loadCity(id: string, city: City) {
  let model = cache.get(id);
  if (!model) {
    model = load(id, city);
    cache.set(id, model);
    // Let a failed download be retried.
    model.catch(() => cache.delete(id));
  }
  return model;
}
