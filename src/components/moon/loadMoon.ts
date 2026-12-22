import * as THREE from "three";

export interface MoonMaps {
  /** Surface brightness with no shading in it, from Clementine. */
  albedo: THREE.Texture;
  /** Slopes measured by the LRO laser altimeter. */
  normal: THREE.Texture;
  height: THREE.Texture;
}

async function load(): Promise<MoonMaps> {
  const small = window.innerWidth < 900;
  const [albedo, normal, height] = await Promise.all(
    ["albedo.jpg", `normal-${small ? "4k" : "8k"}.webp`, "height.png"].map((file) =>
      new THREE.TextureLoader().loadAsync(`/moon/${file}`),
    ),
  );
  for (const texture of [albedo, normal, height]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  albedo.colorSpace = THREE.SRGBColorSpace;
  return { albedo, normal, height };
}

let cached: Promise<MoonMaps> | undefined;

/** Loads the Moon once; hovering its card calls this early to get a head start. */
export function loadMoon() {
  if (!cached) {
    cached = load();
    // Let a failed download be retried.
    cached.catch(() => (cached = undefined));
  }
  return cached;
}
