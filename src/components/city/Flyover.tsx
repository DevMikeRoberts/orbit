"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import type { City } from "@/data/cities";
import { prefersReducedMotion } from "@/lib/motion";

const ARRIVAL_SECONDS = 5.5;
/** How far the arrival swings round the city, in radians. */
const ARRIVAL_SWING = 0.9;

/** Swoops down to the skyline, then hands over to slow, draggable orbiting. */
export function Flyover({
  city,
  panelWidth,
  waiting,
}: {
  city: City;
  panelWidth: number;
  /** Hold at the start of the swoop until there is something to see. */
  waiting: boolean;
}) {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const size = useThree((state) => state.size);
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const elapsed = useRef(0);
  const { distance, height, lookAt } = city.camera;

  // Shift the picture so the city centres in the space the panel leaves free.
  useEffect(() => {
    const side = panelWidth < size.width * 0.5;
    camera.setViewOffset(
      size.width, size.height,
      side ? -panelWidth / 2 : 0, side ? 0 : size.height * 0.2,
      size.width, size.height,
    );
    return () => camera.clearViewOffset();
  }, [camera, size, panelWidth]);

  useFrame((state, delta) => {
    if (!controls.current || controls.current.enabled) return;
    if (!waiting) elapsed.current += Math.min(delta, 0.1);
    const t = prefersReducedMotion() ? 1 : Math.min(elapsed.current / ARRIVAL_SECONDS, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    const angle = (city.bearing * Math.PI) / 180 - ARRIVAL_SWING * (1 - ease);
    const out = THREE.MathUtils.lerp(distance * 1.5, distance, ease);
    state.camera.position.set(
      Math.sin(angle) * out,
      THREE.MathUtils.lerp(height * 5, height, ease),
      -Math.cos(angle) * out,
    );
    state.camera.lookAt(0, lookAt, 0);
    if (t === 1 && !waiting) controls.current.enabled = true;
  });

  return (
    <OrbitControls
      ref={controls}
      enabled={false}
      target={[0, lookAt, 0]}
      autoRotate={!prefersReducedMotion()}
      autoRotateSpeed={-0.35}
      enablePan={false}
      enableDamping
      dampingFactor={0.06}
      rotateSpeed={0.45}
      minDistance={distance * 0.35}
      maxDistance={distance * 1.8}
      minPolarAngle={0.15}
      maxPolarAngle={Math.PI * 0.465}
    />
  );
}
