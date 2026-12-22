"use client";

import { Suspense, useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Earth } from "@/components/globe/Earth";
import { Stars } from "@/components/globe/Stars";
import { SUN_DIRECTION } from "@/components/globe/sun";
import { usePanelOffset } from "@/components/city/usePanelOffset";
import { latLngToVector3 } from "@/lib/geo";
import { prefersReducedMotion } from "@/lib/motion";
import type { MoonMaps } from "./loadMoon";

const RADIUS_M = 1737400;
/** Metres that black and white stand for in height.png; see scripts/build-moon.py. */
const HEIGHT_RANGE = [-9200, 10800];
/** 1/3 would be true to life; a little more helps the craters read from afar. */
const RELIEF = 0.55;

/** Turns the Moon so the sun rakes the near side from the west. */
const TURN = THREE.MathUtils.degToRad(-103);
/** The near side faces Earth (longitude 0). Closer and bigger than in reality. */
const EARTH = latLngToVector3(3, 0, 28);

const ARRIVAL_SECONDS = 9;
/** Comes round from the far side, where Earth hangs beyond the limb. */
const FROM = { lat: -4, lng: 164, distance: 3.1 };
const TO = { lat: 9, lng: 12, distance: 3.7 };

const UP = new THREE.Vector3(0, 1, 0);

export function MoonView({ maps, panelWidth }: { maps: MoonMaps; panelWidth: number }) {
  const aspect = useThree(({ size }) => size.width / size.height);
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const elapsed = useRef(0);
  // Stand back on narrow screens, so the whole disc fits.
  const standBack = Math.max(1, 0.95 / aspect);

  usePanelOffset(panelWidth);

  // The maps stay cached for the next visit, but not in GPU memory.
  useEffect(() => () => Object.values(maps).forEach((map: THREE.Texture) => map.dispose()), [maps]);

  useFrame(({ camera }, delta) => {
    if (!controls.current || controls.current.enabled) return;
    elapsed.current += Math.min(delta, 0.1);
    const t = prefersReducedMotion() ? 1 : Math.min(elapsed.current / ARRIVAL_SECONDS, 1);
    const ease = THREE.MathUtils.smootherstep(t, 0, 1);
    const mix = (key: keyof typeof FROM) => THREE.MathUtils.lerp(FROM[key], TO[key], ease);
    camera.position
      .copy(latLngToVector3(mix("lat"), mix("lng"), mix("distance") * standBack))
      .applyAxisAngle(UP, TURN);
    camera.lookAt(0, 0, 0);
    if (t === 1) controls.current.enabled = true;
  });

  return (
    <>
      <color attach="background" args={["#010102"]} />
      <directionalLight position={SUN_DIRECTION} intensity={5.2} color="#fff6ea" />
      {/* Earthshine, just enough to find the night side. */}
      <ambientLight intensity={0.035} color="#9db8e8" />
      <Stars />

      <group rotation-y={TURN}>
        <mesh>
          <sphereGeometry args={[1, 768, 384]} />
          <meshStandardMaterial
            map={maps.albedo}
            color="#d8d0c6"
            normalMap={maps.normal}
            normalScale={[RELIEF, RELIEF]}
            displacementMap={maps.height}
            displacementScale={(HEIGHT_RANGE[1] - HEIGHT_RANGE[0]) / RADIUS_M}
            displacementBias={HEIGHT_RANGE[0] / RADIUS_M}
            roughness={1}
            metalness={0}
          />
        </mesh>
        <Suspense fallback={null}>
          <group position={EARTH}>
            <Earth distant />
          </group>
        </Suspense>
      </group>

      <OrbitControls
        ref={controls}
        enabled={false}
        autoRotate={!prefersReducedMotion()}
        autoRotateSpeed={0.3}
        enablePan={false}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.45}
        zoomSpeed={0.6}
        minDistance={1.5}
        maxDistance={6 * standBack}
      />
    </>
  );
}
