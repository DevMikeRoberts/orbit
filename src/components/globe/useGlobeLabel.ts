"use client";

import { useCallback, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

const EDGE_MARGIN = 12;
/** Space the fixed header takes at the top of the screen. */
const HEADER_CLEARANCE = 74;

const world = new THREE.Vector3();
const projected = new THREE.Vector3();

/**
 * Behaviour shared by the HTML labels on the globe:
 * - fades a label out (and hides its pin and leader line) once its pin passes over the horizon, since HTML would
 *   otherwise float on top of the planet;
 * - hides it while `hidden` is set, for the dive into a city;
 * - nudges a label inward (by at most half its width) when it would be cut off
 *   by the edge of the screen, and down (by at most its height) when it
 *   would sit under the header.
 */
export function useGlobeLabel(pin: THREE.Vector3, hidden = false) {
  const anchorRef = useRef<THREE.Group>(null);
  const markerRef = useRef<THREE.Group>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const measured = useRef<[halfWidth: number, halfHeight: number]>([0, 0]);

  useFrame(({ camera }) => {
    const label = labelRef.current;
    if (!label || !anchorRef.current) return;
    // For a unit sphere at the origin, p is visible exactly when p · camera > 1.
    world.copy(pin);
    anchorRef.current.localToWorld(world);
    const visible = !hidden && world.dot(camera.position) > 1.05;
    label.classList.toggle("is-behind", !visible);
    if (markerRef.current) markerRef.current.visible = visible;
  });

  const calculatePosition = useCallback(
    (
      el: THREE.Object3D,
      camera: THREE.Camera,
      size: { width: number; height: number },
    ) => {
      projected.setFromMatrixPosition(el.matrixWorld).project(camera);
      const x = (projected.x * 0.5 + 0.5) * size.width;
      const y = (-projected.y * 0.5 + 0.5) * size.height;
      // drei also calls this while the label is detached and measures zero, and
      // won't correct the result later, so fall back to the last real size.
      const label = labelRef.current;
      if (label?.offsetWidth) {
        measured.current = [label.offsetWidth / 2, label.offsetHeight / 2];
      }
      const [half, halfHeight] = measured.current;
      const min = half + EDGE_MARGIN;
      const max = size.width - half - EDGE_MARGIN;
      const inside = min < max ? THREE.MathUtils.clamp(x, min, max) : x;
      const down = THREE.MathUtils.clamp(
        halfHeight + HEADER_CLEARANCE - y,
        0,
        halfHeight * 2,
      );
      return [x + THREE.MathUtils.clamp(inside - x, -half, half), y + down];
    },
    [],
  );

  return { anchorRef, markerRef, labelRef, calculatePosition };
}
