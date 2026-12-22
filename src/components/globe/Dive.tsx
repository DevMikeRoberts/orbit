"use client";

import { useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { latLngToVector3 } from "@/lib/geo";
import { prefersReducedMotion } from "@/lib/motion";

const DOWN_SECONDS = 2.6;
const UP_SECONDS = 2.2;
/** Camera distance from the globe's centre at the bottom of the dive. */
const CLOSEST = 1.12;
/** Part of the way down at which the veil starts to close. */
const VEIL_AT = 0.68;

/** Camera distance from Earth when it leaves for, or comes back from, the Moon. */
const FAR_AWAY = 60;
/** Where the first visit looks from: see the Canvas camera in GlobeScene. */
const FIRST_LOOK = new THREE.Vector3(-0.32, 0.63, 2.6).normalize();

const target = new THREE.Vector3();
const direction = new THREE.Vector3();
const turn = new THREE.Quaternion();
const still = new THREE.Quaternion();

/** Flies the camera from orbit down to a city, or out into space, and back again. */
export function Dive({
  city,
  globe,
  direction: way,
  onVeil,
  onEnd,
}: {
  /** The city to dive to, or null to head for the Moon. */
  city: { lat: number; lng: number } | null;
  globe: React.RefObject<THREE.Group | null>;
  direction: "down" | "up";
  onVeil: () => void;
  onEnd: () => void;
}) {
  const elapsed = useRef(0);
  const start = useRef<THREE.Vector3 | null>(null);
  const veiled = useRef(false);
  const ended = useRef(false);

  useFrame(({ camera, size }, delta) => {
    if (!globe.current || ended.current) return;
    if (city) {
      target.copy(latLngToVector3(city.lat, city.lng, 1));
      globe.current.localToWorld(target).normalize();
    } else {
      target.copy(way === "down" ? camera.position : FIRST_LOOK).normalize();
    }
    const end = city ? CLOSEST : FAR_AWAY;
    // Same framing as the first visit: stand further back on narrow screens.
    const orbit = size.width >= 900 ? 2.6 : Math.min(2.6 + ((900 - size.width) / 900) * 2.4, 4.8);

    if (!start.current) {
      start.current = way === "down" ? camera.position.clone() : target.clone().multiplyScalar(end);
    }

    elapsed.current += Math.min(delta, 0.1);
    const seconds = way === "down" ? DOWN_SECONDS : UP_SECONDS;
    const t = prefersReducedMotion() ? 1 : Math.min(elapsed.current / seconds, 1);

    if (way === "down") {
      // Turn to face the city first, then fall faster and faster.
      const from = start.current.length();
      direction.copy(start.current).normalize();
      turn.setFromUnitVectors(direction, target);
      still.identity().slerp(turn, THREE.MathUtils.smootherstep(t, 0, 0.8));
      direction.applyQuaternion(still);
      const altitude = (from - 1) * Math.pow((end - 1) / (from - 1), t * t);
      camera.position.copy(direction).multiplyScalar(1 + altitude);
      if (t >= VEIL_AT && !veiled.current) {
        veiled.current = true;
        onVeil();
      }
    } else {
      const ease = 1 - Math.pow(1 - t, 3);
      const altitude = (end - 1) * Math.pow((orbit - 1) / (end - 1), ease);
      camera.position.copy(target).multiplyScalar(1 + altitude);
    }
    camera.lookAt(0, 0, 0);

    if (t === 1) {
      ended.current = true;
      onEnd();
    }
  });

  return null;
}
