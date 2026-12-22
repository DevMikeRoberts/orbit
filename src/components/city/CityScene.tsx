"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { AERIAL_KM, type City } from "@/data/cities";
import type { CityModel } from "./loadCity";

/** Late-afternoon sun from the south-west; +x is east and +z is south. */
const SUN = new THREE.Vector3(-0.62, 0.5, 0.6).normalize();
const HAZE = new THREE.Color("#b9c9da");
const ZENITH = new THREE.Color("#3f74b5");

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 haze;
  uniform vec3 zenith;
  uniform vec3 sun;
  varying vec3 vDirection;
  void main() {
    vec3 d = normalize(vDirection);
    vec3 color = mix(haze, zenith, smoothstep(0.0, 0.55, d.y));
    float s = max(dot(d, sun), 0.0);
    color += vec3(1.0, 0.78, 0.5) * (pow(s, 6.0) * 0.16 + pow(s, 900.0) * 6.0);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Declares sharpen(): swaps in the aerial photo where it covers the ground. */
function aerialChunk(shader: THREE.WebGLProgramParametersWithUniforms, map: THREE.Texture | null) {
  shader.uniforms.aerialMap = { value: map };
  return map
    ? `uniform sampler2D aerialMap;
       vec3 sharpen(vec3 photo, vec2 km) {
         vec2 p = km / ${AERIAL_KM.toFixed(1)};
         float inside = 1.0 - smoothstep(0.42, 0.495, max(abs(p.x), abs(p.y)));
         return mix(photo, texture2D(aerialMap, vec2(p.x, -p.y) + 0.5).rgb, inside);
       }`
    : "vec3 sharpen(vec3 photo, vec2 km) { return photo; }";
}

/** Fades the ground square into the horizon, so its edge is never seen. */
function fadeEdge(
  shader: THREE.WebGLProgramParametersWithUniforms,
  half: number,
  aerialMap: THREE.Texture | null,
) {
  shader.uniforms.haze = { value: HAZE };
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = position.xz;");
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
       varying vec2 vGround;
       uniform vec3 haze;
       ${aerialChunk(shader, aerialMap)}
       float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
       float grain(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
       }`,
    )
    .replace(
      "#include <map_fragment>",
      // The photo has 7 m pixels; grain keeps close ground from looking blurred.
      `#include <map_fragment>
       diffuseColor.rgb = sharpen(diffuseColor.rgb, vGround);
       vec2 metres = vGround * 1000.0;
       float near = 1.0 - smoothstep(0.4, 2.5, fwidth(metres.x) + fwidth(metres.y));
       float detail = grain(metres / 9.0) * 0.5 + grain(metres / 3.1) * 0.3 + grain(metres / 1.2) * 0.2;
       diffuseColor.rgb *= 1.0 + (detail - 0.5) * ${aerialMap ? "0.3" : "0.75"} * near;`,
    )
    .replace(
      "#include <opaque_fragment>",
      `outgoingLight = mix(outgoingLight, haze, smoothstep(${(half * 0.5).toFixed(2)}, ${(half * 0.98).toFixed(2)}, length(vGround)));
       #include <opaque_fragment>`,
    );
}

/** Roofs take their colour from the satellite photo; walls get a facade. */
function paintBuildings(
  shader: THREE.WebGLProgramParametersWithUniforms,
  groundMap: THREE.Texture,
  aerialMap: THREE.Texture | null,
  extent: number,
) {
  shader.uniforms.groundMap = { value: groundMap };
  shader.uniforms.skyColor = { value: ZENITH };
  shader.uniforms.haze = { value: HAZE };
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
       attribute vec4 wall;
       varying vec4 vWall;
       varying vec2 vPhoto;
       varying vec3 vWorldNormal2;
       varying vec3 vWorldPosition2;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       vWall = wall;
       vPhoto = vec2(position.x, -position.z) / ${extent.toFixed(1)} + 0.5;
       vWorldNormal2 = normal;
       vWorldPosition2 = (modelMatrix * vec4(position, 1.0)).xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
       uniform sampler2D groundMap;
       uniform vec3 skyColor;
       uniform vec3 haze;
       ${aerialChunk(shader, aerialMap)}
       varying vec4 vWall;
       varying vec2 vPhoto;
       varying vec3 vWorldNormal2;
       varying vec3 vWorldPosition2;
       float glazing = 0.0;
       // A repeating pane mask that settles to its average when too small to see.
       float panes(float metres, float period, float share) {
         float x = metres / period;
         float w = clamp(fwidth(x), 0.0001, 1.0);
         float f = abs(fract(x) - 0.5) * 2.0;
         return mix(1.0 - smoothstep(share - w, share + w, f), share, smoothstep(0.35, 0.9, w));
       }`,
    )
    .replace(
      "#include <color_fragment>",
      `vec3 photo = sharpen(texture2D(groundMap, vPhoto).rgb, vec2(vPhoto.x - 0.5, 0.5 - vPhoto.y) * ${extent.toFixed(1)});
       if (vWall.x < 0.0) {
         diffuseColor.rgb = mix(photo, vec3(0.42), 0.35) * (0.8 + vWall.z * 0.35);
       } else {
         float seed = vWall.z;
         // Tall buildings lean to glass; low ones to brick, stucco and concrete.
         float glass = step(0.62 - smoothstep(30.0, 140.0, vWall.w) * 0.4, fract(seed * 7.31));
         vec3 stone = mix(vec3(0.50, 0.46, 0.41), vec3(0.62, 0.60, 0.57), fract(seed * 3.7));
         stone = mix(stone, vec3(0.36, 0.22, 0.17), step(0.78, fract(seed * 11.3)) * step(vWall.w, 45.0));
         stone = mix(stone, photo, 0.22);
         float rows = panes(vWall.y, 3.7, mix(0.5, 0.84, glass));
         float columns = panes(vWall.x, mix(3.2, 1.6, glass), mix(0.55, 0.9, glass));
         glazing = rows * columns * smoothstep(1.0, 4.0, vWall.y);
         vec3 pane = mix(vec3(0.07, 0.085, 0.10), vec3(0.09, 0.14, 0.18), fract(seed * 5.1));
         diffuseColor.rgb = mix(mix(stone, vec3(0.32, 0.36, 0.39), glass), pane, glazing);
         // Streets are darker than rooftops: cheap ambient occlusion.
         diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 28.0, vWall.y));
       }`,
    )
    .replace(
      "#include <roughnessmap_fragment>",
      "float roughnessFactor = mix(roughness, 0.18, glazing);",
    )
    .replace(
      "#include <opaque_fragment>",
      `if (glazing > 0.0) {
         vec3 eye = normalize(vWorldPosition2 - cameraPosition);
         vec3 bounce = reflect(eye, normalize(vWorldNormal2));
         float fresnel = 0.10 + 0.75 * pow(1.0 - abs(dot(eye, normalize(vWorldNormal2))), 3.0);
         outgoingLight += mix(haze * 0.8, skyColor, smoothstep(0.0, 0.5, bounce.y)) * fresnel * glazing
           * smoothstep(-0.35, 0.05, bounce.y);
       }
       #include <opaque_fragment>`,
    );
}

/** The keyless city: satellite ground, real terrain and real building shapes. */
export function CityScene({ city, model }: { city: City; model: CityModel }) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const skyRef = useRef<THREE.Mesh>(null);
  const half = city.extent / 2;
  const reach = city.hasBuildings ? 2.8 : 11;

  const { ground, facade, sky } = useMemo(() => {
    const ground = new THREE.MeshStandardMaterial({ map: model.groundMap, roughness: 1 });
    if (city.hasBuildings) {
      ground.onBeforeCompile = (shader) => fadeEdge(shader, half, model.aerialMap);
      ground.customProgramCacheKey = () => `ground-${half}-${!!model.aerialMap}`;
    }
    const facade = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    facade.onBeforeCompile = (shader) => paintBuildings(shader, model.groundMap, model.aerialMap, city.extent);
    facade.customProgramCacheKey = () => `facade-${city.extent}-${!!model.aerialMap}`;
    const sky = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: { haze: { value: HAZE }, zenith: { value: ZENITH }, sun: { value: SUN } },
      vertexShader: `varying vec3 vDirection;
        void main() {
          vDirection = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: SKY_FRAGMENT,
    });
    return { ground, facade, sky };
  }, [model, city.extent, city.hasBuildings, half]);

  useEffect(() => {
    // Nothing in the city moves, so its shadows are drawn once.
    const shadow = lightRef.current?.shadow;
    if (shadow) {
      shadow.autoUpdate = false;
      shadow.needsUpdate = true;
    }
    return () => {
      ground.dispose();
      facade.dispose();
      sky.dispose();
    };
  }, [ground, facade, sky]);

  useFrame(({ camera }) => {
    skyRef.current?.position.copy(camera.position);
  });

  return (
    <>
      <mesh ref={skyRef} material={sky} renderOrder={-2} frustumCulled={false}>
        <sphereGeometry args={[50, 32, 24]} />
      </mesh>
      <fogExp2 attach="fog" args={[HAZE, city.hasBuildings ? 0.1 : 0.016]} />
      <hemisphereLight args={["#bcd3f2", "#6b6456", 1.25]} />
      <directionalLight
        ref={lightRef}
        position={SUN.clone().multiplyScalar(reach * 3)}
        intensity={3.4}
        color="#ffdfb8"
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={0.1}
        shadow-camera-far={reach * 6}
        shadow-bias={-0.0004}
        shadow-normalBias={0.004}
      />
      <group position-y={-model.centerHeight}>
        <mesh geometry={model.terrain} material={ground} receiveShadow castShadow={!city.hasBuildings} />
        {!city.hasBuildings && (
          // Carries the sea, in the colour the photo ends on, out to the horizon.
          <mesh rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow>
            <circleGeometry args={[150, 64]} />
            <meshStandardMaterial color="#143854" roughness={1} />
          </mesh>
        )}
        {model.buildings && (
          <mesh geometry={model.buildings} material={facade} castShadow receiveShadow />
        )}
      </group>
    </>
  );
}
