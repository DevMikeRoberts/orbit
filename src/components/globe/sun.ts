import * as THREE from "three";

/**
 * World-space direction to the sun, shared by the surface and the atmosphere so
 * the terminator lines up. The camera orbits a fixed sun, so dragging the globe
 * round reveals the night side.
 */
export const SUN_DIRECTION = new THREE.Vector3(-1.15, 0.6, 0.72).normalize();
