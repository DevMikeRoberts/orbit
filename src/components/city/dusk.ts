import * as THREE from "three";
import { AERIAL_KM } from "@/data/cities";
import type { CityModel } from "./loadCity";

/** The sun has just set in the west-south-west; +x is east and +z is south. */
export const SUNSET = new THREE.Vector3(-0.9, 0.2, 0.42).normalize();

/** Seconds since the city appeared. Drives the traffic and the tower beacons. */
export const cityTime = { value: 0 };

type Shader = THREE.WebGLProgramParametersWithUniforms;

const SKY = /* glsl */ `
  vec3 duskSky(vec3 d) {
    float toSun = dot(normalize(d.xz + vec2(1e-5)), normalize(vec2(${SUNSET.x.toFixed(3)}, ${SUNSET.z.toFixed(3)}))) * 0.5 + 0.5;
    vec3 horizon = mix(vec3(0.030, 0.050, 0.115), vec3(0.62, 0.20, 0.065), pow(toSun, 5.0));
    vec3 middle = mix(vec3(0.018, 0.036, 0.100), vec3(0.120, 0.075, 0.130), pow(toSun, 2.5));
    vec3 color = mix(horizon, middle, smoothstep(0.0, 0.2, d.y));
    return mix(color, vec3(0.005, 0.013, 0.045), smoothstep(0.12, 0.75, d.y));
  }
  /** Distance haze, tinted by the sky behind it. 'full' forces it to 1. */
  vec3 duskHaze(vec3 color, vec3 world, float full) {
    vec3 ray = world - cameraPosition;
    float far = length(ray) * 0.115;
    vec3 flatRay = normalize(vec3(ray.x, 0.0, ray.z));
    return mix(color, duskSky(flatRay), max(1.0 - exp(-far * far), full));
  }
`;

const NOISE = /* glsl */ `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float grain(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
`;

const LAMP = "vec3(1.0, 0.56, 0.22)";

/** Passes world position (km) and the unlifted ground position to a shader. */
function addWorld(shader: Shader, declare = "", assign = "") {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\nvarying vec2 vKm;\n${declare}`)
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;\nvKm = position.xz;\n${assign}`,
    );
}

/** GLSL shared by ground and buildings: photo and street-light lookups. */
function photoChunk(shader: Shader, model: CityModel, extent: number) {
  shader.uniforms.groundMap = { value: model.groundMap };
  shader.uniforms.aerialMap = { value: model.aerialMap };
  shader.uniforms.lightsMap = { value: model.lightsMap };
  return /* glsl */ `
    varying vec3 vWorld;
    varying vec2 vKm;
    uniform sampler2D groundMap;
    uniform sampler2D aerialMap;
    uniform sampler2D lightsMap;
    ${SKY}
    ${NOISE}
    vec2 cityUv(vec2 km) { return vec2(km.x, -km.y) / ${extent.toFixed(1)} + 0.5; }
    vec3 photoAt(vec2 km) {
      vec3 photo = texture2D(groundMap, cityUv(km)).rgb;
      ${
        model.aerialMap
          ? `vec2 p = km / ${AERIAL_KM.toFixed(1)};
             float inside = 1.0 - smoothstep(0.42, 0.495, max(abs(p.x), abs(p.y)));
             photo = mix(photo, texture2D(aerialMap, vec2(p.x, -p.y) + 0.5).rgb, inside);`
          : ""
      }
      return photo;
    }
    /** Light spilling off the streets around a point. */
    float streetGlow(vec2 km) {
      vec2 uv = cityUv(km);
      return textureLod(lightsMap, uv, 2.5).r * 0.6 + textureLod(lightsMap, uv, 4.5).r * 0.8;
    }
  `;
}

/** Dusk ground: a dim photo, pools of street light, and water that mirrors the sky. */
export function groundMaterial(model: CityModel, extent: number) {
  const material = new THREE.MeshStandardMaterial({ roughness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = cityTime;
    addWorld(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float time;\n${photoChunk(shader, model, extent)}`)
      .replace(
        "#include <map_fragment>",
        `vec3 photo = photoAt(vKm);
         vec4 lights = texture2D(lightsMap, cityUv(vKm));
         diffuseColor.rgb = photo * 0.8;`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
         vec3 ray = normalize(vWorld - cameraPosition);
         vec2 metres = vKm * 1000.0;
         float inPhoto = dot(photo, vec3(0.3, 0.5, 0.2));
         float away = distance(vWorld, cameraPosition);
         // Roads near the camera are drawn as ribbons, so the map only fills in beyond.
         float beyond = smoothstep(2.2, 2.9, length(vKm));
         outgoingLight += ${LAMP} * streetGlow(vKm) * (0.02 + inPhoto * 0.55) * 0.42;
         outgoingLight += ${LAMP} * lights.r * lights.r * mix(0.05, 0.75, beyond);
         // Single lamps and porches, on dry land with streets nearby.
         vec2 cell = metres / 34.0;
         vec2 lamp = floor(cell) + 0.2 + 0.6 * vec2(hash(floor(cell)), hash(floor(cell) + 71.0));
         float size = max(0.05, fwidth(cell.x) + fwidth(cell.y));
         float spark = exp(-dot(cell - lamp, cell - lamp) / (size * size)) * min(1.0, 0.0035 / (size * size));
         float lively = step(0.45, hash(floor(cell) + 13.0)) * smoothstep(0.02, 0.2, streetGlow(vKm));
         outgoingLight += mix(${LAMP}, vec3(1.0, 0.86, 0.66), hash(floor(cell) + 5.0)) * spark * lively * 2.4;

         float water = smoothstep(0.35, 0.65, lights.g);
         if (water > 0.0) {
           vec2 ripple = vec2(grain(metres / 9.0 + time * 0.35), grain(metres / 7.0 - time * 0.3)) - 0.5;
           ripple *= 0.16 / (1.0 + away * 0.8);
           vec3 mirror = reflect(ray, normalize(vec3(ripple.x, 1.0, ripple.y)));
           float fresnel = 0.03 + 0.97 * pow(1.0 - max(-ray.y, 0.0), 4.0);
           vec3 sea = vec3(0.006, 0.014, 0.026) + duskSky(mirror) * fresnel;
           // Lights on the far shore smear towards the viewer.
           vec2 out2 = normalize(ray.xz) + ripple * 1.5;
           float smear = 0.0;
           for (int i = 1; i <= 6; i++) {
             float reach = float(i);
             smear += textureLod(lightsMap, cityUv(vKm + out2 * reach * 0.07), 2.0 + reach * 0.35).r / (1.0 + reach * 0.45);
           }
           sea += ${LAMP} * smear * 0.10 * (0.6 + ripple.x * 6.0);
           // Bridges stay lit above the water.
           sea += ${LAMP} * lights.r * 0.6;
           outgoingLight = mix(outgoingLight, sea, water);
         }
         outgoingLight = duskHaze(outgoingLight, vWorld,
           smoothstep(${(extent * 0.32).toFixed(2)}, ${(extent * 0.49).toFixed(2)}, length(vKm)));
         #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `dusk-ground-${extent}-${!!model.aerialMap}`;
  return material;
}

/** Dusk buildings: lit windows, sky in the glass, street light on the lower floors. */
export function buildingMaterial(model: CityModel, extent: number) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    addWorld(
      shader,
      "attribute vec4 wall;\nvarying vec4 vWall;\nvarying vec3 vFacing;\nflat varying float vSeed;",
      "vWall = wall;\nvFacing = normal;\nvSeed = wall.z;",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
         ${photoChunk(shader, model, extent)}
         varying vec4 vWall;
         varying vec3 vFacing;
         flat varying float vSeed;
         float glazing = 0.0;
         float glass = 0.0;
         vec3 windowLight = vec3(0.0);
         // A repeating pane mask that settles to its average when too small to see.
         float panes(float x, float share) {
           float w = clamp(fwidth(x), 0.0001, 1.0);
           float f = abs(fract(x) - 0.5) * 2.0;
           return mix(1.0 - smoothstep(share - w, share + w, f), share, smoothstep(0.35, 0.9, w));
         }
         /** Lit windows at one level of detail; coarser levels group windows together. */
         vec3 lit(vec2 room, vec2 level, float share, vec3 tint) {
           vec2 id = floor(room / exp2(level)) + vSeed * 917.0;
           float busyFloor = mix(0.45, 1.5, step(0.4, hash(vec2(id.y, vSeed * 311.0))));
           float p = clamp(share * busyFloor, 0.0, 0.95);
           // Groups of windows are never all on or all off, so they even out.
           float contrast = exp2(-(level.x + level.y) * 0.33);
           float on = mix(p, step(hash(id), p), contrast);
           vec3 color = mix(tint, vec3(1.0, 0.82, 0.58), hash(id + 9.0) * 0.5);
           return color * on * mix(0.6, 0.15 + pow(hash(id + 31.0), 2.0) * 1.35, contrast);
         }`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
         vec3 photo = photoAt(vKm);
         if (vWall.x < 0.0) {
           diffuseColor.rgb = photo * 0.75;
         } else {
           float kind = fract(vSeed * 7.31);
           glass = step(0.6 - smoothstep(30.0, 140.0, vWall.w) * 0.42, kind);
           vec3 stone = mix(vec3(0.46, 0.41, 0.36), vec3(0.60, 0.58, 0.55), fract(vSeed * 3.7));
           stone = mix(stone, vec3(0.36, 0.20, 0.15), step(0.72, fract(vSeed * 11.3)) * step(vWall.w, 45.0));
           stone = mix(stone, photo, 0.2);
           vec2 room = vec2(vWall.x / mix(3.1, 2.1, glass), vWall.y / 3.8);
           glazing = panes(room.x, mix(0.5, 0.9, glass)) * panes(room.y, mix(0.48, 0.82, glass)) * smoothstep(0.5, 1.5, vWall.y);

           // Offices, flats and dark blocks differ in how many lights are on.
           float share = mix(0.05, 0.38, pow(fract(vSeed * 17.9), 1.8));
           share *= mix(0.75, 1.0, smoothstep(10.0, 60.0, vWall.w));
           float mood = fract(vSeed * 23.3);
           vec3 tint = mood < 0.62 ? vec3(1.0, 0.50, 0.17) : mood < 0.9 ? vec3(1.0, 0.70, 0.38) : vec3(0.55, 0.78, 1.0);
           vec2 level = max(log2(max(fwidth(room), vec2(1e-4)) * 1.6), 0.0);
           vec2 low = floor(level);
           vec2 blend = level - low;
           windowLight = mix(lit(room, low, share, tint), lit(room, low + 1.0, share, tint), max(blend.x, blend.y)) * glazing * 0.95;

           // Ground-floor shops, and a lit crown on some towers.
           float shop = (1.0 - smoothstep(4.2, 5.2, vWall.y)) * smoothstep(0.4, 1.0, vWall.y);
           windowLight += tint * shop * step(0.45, hash(vec2(floor(vWall.x / 9.0), vSeed * 77.0))) * 0.6;
           float crown = smoothstep(vWall.w - 7.0, vWall.w - 5.0, vWall.y) * step(85.0, vWall.w) * step(0.6, fract(vSeed * 41.7));
           windowLight += mix(vec3(1.0, 0.62, 0.30), vec3(0.35, 0.62, 1.0), step(0.75, fract(vSeed * 53.1))) * crown * 0.55;
           diffuseColor.rgb = mix(mix(stone, vec3(0.16, 0.19, 0.23), glass), vec3(0.03, 0.04, 0.055), glazing);
         }`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
         vec3 ray = normalize(vWorld - cameraPosition);
         outgoingLight += windowLight;
         float spill = streetGlow(vKm + vFacing.xz * 0.008);
         outgoingLight += ${LAMP} * (diffuseColor.rgb + 0.05) * spill * (vWall.x < 0.0 ? 0.12 : 0.8 * exp(-vWall.y / 13.0));
         if (glazing > 0.0) {
           vec3 facing = normalize(vFacing);
           vec3 bounce = reflect(ray, facing);
           float fresnel = mix(0.05, 0.16, glass) + 0.8 * pow(1.0 - abs(dot(ray, facing)), 4.0);
           outgoingLight += duskSky(vec3(bounce.x, abs(bounce.y), bounce.z)) * fresnel * glazing * smoothstep(-0.7, 0.1, bounce.y);
         }
         outgoingLight = duskHaze(outgoingLight, vWorld, 0.0);
         #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `dusk-buildings-${extent}-${!!model.aerialMap}`;
  return material;
}

/** Street lamps and moving traffic, added on top of the ground. */
export function roadMaterial(drivesOnLeft: boolean) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
    uniforms: { time: cityTime, keepSide: { value: drivesOnLeft ? -1 : 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 road;
      attribute vec2 heading;
      varying vec2 vHeading;
      varying vec4 vRoad;
      varying vec3 vWorld;
      void main() {
        vRoad = road;
        vHeading = heading;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    // vRoad: metres along, metres from the middle, half width in metres, class.
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform float keepSide;
      varying vec2 vHeading;
      varying vec4 vRoad;
      varying vec3 vWorld;
      ${NOISE}
      void main() {
        float busy = 1.0 - vRoad.w / 5.0;
        float blur = fwidth(vRoad.x) + fwidth(vRoad.y);
        float edge = 1.0 - smoothstep(0.55, 1.0, abs(vRoad.y) / vRoad.z);

        // Lamps every 36 m, alternating sides.
        float post = vRoad.x / 36.0;
        vec2 d = vec2((fract(post) - 0.5) * 36.0, vRoad.y - vRoad.z * 0.45 * (mod(floor(post), 2.0) * 2.0 - 1.0));
        float pool = exp(-dot(d, d) / 60.0) + 1.6 * exp(-dot(d, d) / 3.0);
        pool = mix(pool, 0.3, smoothstep(5.0, 22.0, blur));
        vec3 color = ${LAMP} * pool * mix(0.42, 0.26, busy) * edge;

        // Motorways are mapped one line per direction; other streets carry both.
        if (vRoad.w < 4.5) {
          bool oneWay = vRoad.w < 0.5;
          float side = oneWay || vRoad.y * keepSide > 0.0 ? 1.0 : -1.0;
          float lanes = max(1.0, floor(vRoad.z / 3.5));
          float across = (oneWay ? vRoad.y / vRoad.z * 0.5 + 0.5 : abs(vRoad.y) / vRoad.z) * lanes;
          float lane = min(floor(across), lanes - 1.0);
          float gap = mix(70.0, 34.0, busy);
          float travel = (vRoad.x - side * time * mix(9.0, 21.0, busy) * (1.0 - lane * 0.12)) / gap + lane * 0.37;
          float id = floor(travel);
          float seed = hash(vec2(id, side * 7.0 + lane * 3.0 + vRoad.w));
          float here = (fract(travel) - 0.2 - seed * 0.6) * gap;
          float width = (fract(across) - 0.5) * vRoad.z * (oneWay ? 2.0 : 1.0) / lanes;
          float size = 5.0 + blur * blur * 0.4;
          float car = step(0.3, seed) * exp(-(here * here) / (size * 2.2) - (width * width) / size) * 9.0 / size * 1.6;
          car = mix(car, 0.1, smoothstep(9.0, 26.0, blur));
          // White when a car comes towards you, red when it drives away.
          float coming = smoothstep(-0.25, 0.25, dot(normalize(vHeading) * side, normalize(cameraPosition.xz - vWorld.xz)));
          color += mix(vec3(1.0, 0.05, 0.02) * 1.7, vec3(1.0, 0.86, 0.66) * 1.5, coming) * car * edge;
        }
        float far = distance(vWorld, cameraPosition) * 0.115;
        gl_FragColor = vec4(color * exp(-far * far), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Red aircraft-warning lights on the tallest roofs. */
export function beaconMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: cityTime },
    vertexShader: /* glsl */ `
      varying float vPulse;
      uniform float time;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        vPulse = 0.25 + 0.75 * smoothstep(0.2, 1.0, sin(time * 2.1 + position.x * 37.0));
        gl_PointSize = clamp(22.0 / -view.z, 5.0, 22.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float glow = exp(-d * d * 14.0) * 1.6 + exp(-d * d * 4.0) * 0.3 * (1.0 - d);
        gl_FragColor = vec4(vec3(1.0, 0.10, 0.06) * max(glow, 0.0) * vPulse, 1.0);
      }`,
  });
}

export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: `varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDirection;
      ${SKY}
      ${NOISE}
      void main() {
        vec3 d = normalize(vDirection);
        gl_FragColor = vec4(duskSky(vec3(d.x, max(d.y, 0.0), d.z)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Dither, or such a slow gradient shows bands.
        gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 128.0;
      }`,
  });
}
