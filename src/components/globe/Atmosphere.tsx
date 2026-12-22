"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { SUN_DIRECTION } from "./sun";

const SHELL_RADIUS = 1.14;

/**
 * The thin blue line outside the globe's edge. Brightness comes from how close
 * each view ray passes to the surface, so it melts into space with no visible
 * shell edge, and it only glows where the sun reaches.
 */
export function Atmosphere() {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const age = useRef(0);
  const uniforms = useMemo(
    () => ({ sunDirection: { value: SUN_DIRECTION }, fade: { value: 0 } }),
    [],
  );

  useFrame((_, delta) => {
    if (!materialRef.current) return;
    age.current += delta;
    materialRef.current.uniforms.fade.value = THREE.MathUtils.smoothstep(
      age.current,
      0.3,
      1.6,
    );
  });

  return (
    <mesh>
      <sphereGeometry args={[SHELL_RADIUS, 96, 64]} />
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec3 vWorldPosition;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorldPosition = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `}
        fragmentShader={/* glsl */ `
          uniform vec3 sunDirection;
          uniform float fade;
          varying vec3 vWorldPosition;
          void main() {
            vec3 ray = normalize(vWorldPosition - cameraPosition);
            vec3 closest = cameraPosition - ray * dot(cameraPosition, ray);
            float radius = length(closest);
            float altitude = clamp((radius - 1.0) / ${(SHELL_RADIUS - 1).toFixed(3)}, 0.0, 1.0);
            float density = exp(-altitude * 9.0) * (1.0 - altitude);
            float sun = dot(closest / radius, sunDirection);
            float lit = smoothstep(-0.28, 0.5, sun);
            vec3 color = mix(vec3(0.42, 0.30, 0.38), vec3(0.24, 0.50, 1.0), smoothstep(-0.12, 0.2, sun));
            gl_FragColor = vec4(color, density * lit * 0.85 * fade);
            #include <colorspace_fragment>
          }
        `}
        transparent
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
}
