"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import type { City } from "@/data/cities";
import { prefersReducedMotion } from "@/lib/motion";
import {
  SUNSET,
  beaconMaterial,
  buildingMaterial,
  cityTime,
  groundMaterial,
  roadMaterial,
  skyMaterial,
} from "./dusk";
import type { CityModel } from "./loadCity";

/** The keyless city at dusk: real shapes, streets and terrain, lit by its own lights. */
export function CityScene({ city, model }: { city: City; model: CityModel }) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const skyRef = useRef<THREE.Mesh>(null);
  const reach = 2.8;

  const materials = useMemo(
    () => ({
      ground: groundMaterial(model, city.extent),
      buildings: buildingMaterial(model, city.extent),
      roads: roadMaterial(city.drivesOnLeft ?? false),
      beacons: beaconMaterial(),
      sky: skyMaterial(),
    }),
    [model, city.extent, city.drivesOnLeft],
  );

  useEffect(() => {
    // Nothing that casts a shadow moves, so shadows are drawn once.
    const shadow = lightRef.current?.shadow;
    if (shadow) {
      shadow.autoUpdate = false;
      shadow.needsUpdate = true;
    }
    return () => Object.values(materials).forEach((material) => material.dispose());
  }, [materials]);

  useFrame(({ camera }, delta) => {
    skyRef.current?.position.copy(camera.position);
    if (!prefersReducedMotion()) cityTime.value += Math.min(delta, 0.1);
  });

  return (
    <>
      <mesh ref={skyRef} material={materials.sky} renderOrder={-2} frustumCulled={false}>
        <sphereGeometry args={[50, 32, 24]} />
      </mesh>
      <hemisphereLight args={["#4f74c4", "#1c1a20", 0.42]} />
      <directionalLight
        ref={lightRef}
        position={SUNSET.clone().multiplyScalar(reach * 3)}
        intensity={0.85}
        color="#ff9a5c"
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
        <mesh geometry={model.terrain} material={materials.ground} receiveShadow />
        <mesh geometry={model.buildings} material={materials.buildings} castShadow receiveShadow />
        <mesh geometry={model.roads} material={materials.roads} renderOrder={1} />
        <points geometry={model.beacons} material={materials.beacons} renderOrder={2} />
      </group>
    </>
  );
}
