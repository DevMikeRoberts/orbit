"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { SUN_DIRECTION } from "./sun";

const GLOBE_RADIUS = 1;
const FADE_IN_DURATION = 1.2;
/** Cloud drift, in fractions of a full turn per second. */
const CLOUD_DRIFT = 0.00012;
/** Terrain strength for the 8K map, whose elevation is encoded differently. */
const RELIEF_8K = 2.6;

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vNormalW;
  varying vec3 vEastW;

  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPosition = world.xyz;
    mat3 rot = mat3(modelMatrix);
    vNormalW = rot * normalize(position);
    vEastW = rot * vec3(position.z, 0.0, -position.x);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  // R = elevation, G = roughness (low = water), B = clouds
  uniform sampler2D surfaceMap;
  uniform vec2 surfaceTexel;
  uniform float relief;
  uniform vec3 sunDirection;
  uniform float cloudOffset;
  uniform float cloudStrength;
  uniform float fade;

  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vNormalW;
  varying vec3 vEastW;

  float cloudAt(vec2 uv) {
    return smoothstep(0.16, 0.95, texture2D(surfaceMap, uv + vec2(cloudOffset, 0.0)).b);
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 E = normalize(vEastW + vec3(1e-5));
    vec3 North = cross(N, E);
    vec3 V = normalize(cameraPosition - vWorldPosition);
    vec3 L = sunDirection;
    float sun = dot(N, L);

    vec3 surface = texture2D(surfaceMap, vUv).rgb;
    float water = 1.0 - smoothstep(0.12, 0.45, surface.g);

    // Terrain relief from the elevation gradient.
    vec2 t = surfaceTexel * 1.5;
    float hE = texture2D(surfaceMap, vUv + vec2(t.x, 0.0)).r - texture2D(surfaceMap, vUv - vec2(t.x, 0.0)).r;
    float hN = texture2D(surfaceMap, vUv + vec2(0.0, t.y)).r - texture2D(surfaceMap, vUv - vec2(0.0, t.y)).r;
    vec3 bumped = normalize(N - (E * hE + North * hN) * relief * (1.0 - water));

    // Ground colour: muted land, deep ocean that keeps its turquoise shallows.
    vec3 day = texture2D(dayMap, vUv).rgb;
    float luma = dot(day, vec3(0.2126, 0.7152, 0.0722));
    vec3 land = pow(mix(vec3(luma), day, 0.9), vec3(1.22)) * vec3(1.0, 0.94, 0.86);
    float shallow = smoothstep(0.08, 0.4, day.g);
    vec3 ocean = mix(vec3(0.006, 0.026, 0.075), day * 0.55, shallow);
    vec3 ground = mix(land, ocean, water);

    // Clouds, plus the soft shadow they drop away from the sun.
    float cloud = cloudAt(vUv) * cloudStrength;
    vec2 toSun = vec2(dot(L, E), dot(L, North));
    float shadow = cloudAt(vUv + toSun * vec2(0.0016, 0.0032)) * cloudStrength;

    float direct = max(dot(bumped, L), 0.0) * smoothstep(-0.02, 0.12, sun);
    // Low sun travels through more air and reddens.
    vec3 sunColor = mix(vec3(1.0, 0.42, 0.18), vec3(1.0, 0.965, 0.91), smoothstep(0.0, 0.32, sun)) * 2.15;
    vec3 skylight = vec3(0.05, 0.085, 0.16) * smoothstep(-0.15, 0.6, sun);

    vec3 lit = ground * (sunColor * direct * (1.0 - 0.55 * shadow) + skylight);

    // Sun glint: a tight core inside a broad, wind-roughened sheen. Water only.
    vec3 H = normalize(L + V);
    float NdH = max(dot(N, H), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    float glint = pow(NdH, 320.0) * 2.4 + pow(NdH, 36.0) * 0.4;
    lit += sunColor * glint * (fresnel + 0.05) * water * smoothstep(0.0, 0.2, sun);

    float cloudLight = max(sun * 0.92 + 0.08, 0.0) * smoothstep(-0.08, 0.15, sun);
    // Thicker cloud toward the sun means this side is in shade: gives them volume.
    float puff = clamp(1.0 + (cloud - shadow) * 0.7, 0.55, 1.35);
    vec3 cloudColor = vec3(0.80, 0.83, 0.87) * (sunColor * 0.62 * cloudLight * puff + skylight);
    lit = mix(lit, cloudColor, cloud * 0.92);

    // City lights exist only where the sun has set, and clouds muffle them.
    vec3 night = texture2D(nightMap, vUv).rgb;
    float lights = smoothstep(0.06, 0.7, dot(night, vec3(0.45, 0.45, 0.1)));
    float dark = 1.0 - smoothstep(-0.16, 0.06, sun);
    vec3 nightSide = vec3(1.0, 0.62, 0.28) * lights * 2.2 * (1.0 - cloud * 0.8);
    nightSide += (ground * 0.035 + vec3(0.0016, 0.0028, 0.0064)) * (1.0 + cloud * 2.0);
    vec3 color = lit + nightSide * dark;

    // Haze thickens toward the limb, where we look through more atmosphere.
    float grazing = 1.0 - max(dot(N, V), 0.0);
    float haze = pow(grazing, 3.6) * 0.8 + 0.02;
    float hazeSun = smoothstep(-0.12, 0.5, sun);
    vec3 hazeColor = mix(vec3(0.26, 0.17, 0.20), vec3(0.17, 0.38, 0.92), smoothstep(-0.1, 0.16, sun));
    color = mix(color, hazeColor * 1.15, haze * hazeSun);

    gl_FragColor = vec4(color * fade, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Break up 8-bit banding across the dark gradients.
    gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  }
`;

/** Loads and uploads a texture ahead of use, so swapping it in is seamless. */
async function loadMap(url: string, gl: THREE.WebGLRenderer, srgb: boolean) {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  await (texture.image as HTMLImageElement).decode?.();
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = THREE.RepeatWrapping;
  gl.initTexture(texture);
  return texture;
}

/** `distant` keeps the smaller maps, for when Earth is only a dot in the sky. */
export function Earth({ distant = false }: { distant?: boolean }) {
  const gl = useThree((state) => state.gl);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const age = useRef(0);

  // Phones get half-size night/surface maps to keep GPU memory in check.
  const [suffix] = useState(() =>
    typeof window !== "undefined" && window.innerWidth < 900 ? "-2k" : "",
  );

  const [dayMap, nightMap, surfaceMap] = useTexture(
    [
      "/textures/earth-day.jpg",
      `/textures/earth-night${suffix}.webp`,
      `/textures/earth-surface${suffix}.jpg`,
    ],
    ([day, night, surface]) => {
      day.colorSpace = THREE.SRGBColorSpace;
      night.colorSpace = THREE.SRGBColorSpace;
      for (const texture of [day, night, surface]) {
        texture.anisotropy = 8;
        texture.wrapS = THREE.RepeatWrapping;
        texture.needsUpdate = true;
      }
    },
  );

  const uniforms = useMemo(() => {
    const { width, height } = surfaceMap.image as HTMLImageElement;
    return {
      dayMap: { value: dayMap },
      nightMap: { value: nightMap },
      surfaceMap: { value: surfaceMap },
      surfaceTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
      relief: { value: 2.2 },
      sunDirection: { value: SUN_DIRECTION },
      cloudOffset: { value: 0 },
      cloudStrength: { value: 1 },
      fade: { value: 0 },
    };
  }, [dayMap, nightMap, surfaceMap]);

  useFrame(({ camera }, delta) => {
    const u = materialRef.current?.uniforms;
    if (!u) return;
    age.current += delta;
    u.fade.value = THREE.MathUtils.smoothstep(age.current, 0, FADE_IN_DURATION);
    u.cloudOffset.value = -age.current * CLOUD_DRIFT;
    // Thin the clouds when zoomed right in, where the map runs out of detail.
    u.cloudStrength.value = THREE.MathUtils.lerp(
      0.55,
      0.95,
      THREE.MathUtils.smoothstep(camera.position.length(), 2.0, 2.8),
    );
  });

  // The globe appears with the 4K maps; big screens then upgrade to 8K.
  useEffect(() => {
    const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (distant || suffix || gl.capabilities.maxTextureSize < 8192 || connection?.saveData) return;
    let current = true;
    const loaded: THREE.Texture[] = [];
    Promise.all([
      loadMap("/textures/earth-day-8k.jpg", gl, true),
      loadMap("/textures/earth-surface-8k.jpg", gl, false),
    ]).then(
      ([day, surface]) => {
        loaded.push(day, surface);
        const u = materialRef.current?.uniforms;
        if (!current || !u) return loaded.forEach((texture) => texture.dispose());
        u.dayMap.value = day;
        u.surfaceMap.value = surface;
        u.surfaceTexel.value.set(1 / 8192, 1 / 4096);
        u.relief.value = RELIEF_8K;
      },
      () => {}, // The 4K maps are already showing.
    );
    return () => {
      current = false;
      loaded.forEach((texture) => texture.dispose());
    };
  }, [gl, suffix, distant]);

  return (
    <mesh>
      <sphereGeometry args={[GLOBE_RADIUS, 192, 128]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
      />
    </mesh>
  );
}
