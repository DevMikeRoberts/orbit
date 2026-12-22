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
  buildings: THREE.BufferGeometry | null;
  /** Ground height at the centre, in km. */
  centerHeight: number;
}

async function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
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
  return geometry;
}

function photo(image: HTMLImageElement) {
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

async function load(id: string, city: City): Promise<CityModel> {
  const [ground, elevation, aerial, footprints] = await Promise.all([
    loadImage(`/cities/${id}-ground.jpg`),
    loadImage(`/cities/${id}-terrain.png`),
    city.hasAerial ? loadImage(`/cities/${id}-center.jpg`) : null,
    city.hasBuildings
      ? fetch(`/cities/${id}-buildings.bin`).then((response) => {
          if (!response.ok) throw new Error(`No buildings for ${id}`);
          return response.arrayBuffer();
        })
      : null,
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

  return {
    groundMap: photo(ground),
    aerialMap: aerial && photo(aerial),
    terrain,
    buildings: footprints
      ? await extrude(new Int16Array(footprints), heightAt)
      : null,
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
