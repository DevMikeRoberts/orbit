"use client";

import { useMemo } from "react";
import type * as THREE from "three";
import { Html } from "@react-three/drei";
import { latLngToVector3 } from "@/lib/geo";
import { useGlobeLabel } from "./useGlobeLabel";

const GLOBE_RADIUS = 1;

function PinMarker({ pos, hidden }: { pos: THREE.Vector3; hidden: boolean }) {
  const { anchorRef, labelRef } = useGlobeLabel(pos, hidden);
  return (
    <group ref={anchorRef}>
      <Html position={pos} center style={{ pointerEvents: "none" }}>
        <div ref={labelRef} className="globe-label">
          <span className="live-globe-pin">📍</span>
        </div>
      </Html>
    </group>
  );
}

export function LivePin({
  lat,
  lng,
  hidden = false,
}: {
  lat: number;
  lng: number;
  hidden?: boolean;
}) {
  const pos = useMemo(() => latLngToVector3(lat, lng, GLOBE_RADIUS), [lat, lng]);
  const { anchorRef, labelRef, calculatePosition } = useGlobeLabel(pos, hidden);

  return (
    <group ref={anchorRef}>
      <mesh position={pos}>
        <sphereGeometry args={[0.003, 8, 8]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>

      <PinMarker pos={pos} hidden={hidden} />

      <Html position={pos} center pointerEvents="none" calculatePosition={calculatePosition}>
        <div ref={labelRef} className="globe-label">
          <div className="live-pin">
            <div className="live-avatar-wrapper">
              <div className="live-ping-ring" />
              <div className="live-ping-ring live-ping-ring--delay" />
              <div
                className="live-avatar"
                style={{ backgroundImage: "url(/me.png)" }}
              />
            </div>
            <div className="live-text">
              <span className="live-subtitle">Currently in</span>
              <span className="live-city">Atlanta, Georgia</span>
            </div>
          </div>
        </div>
      </Html>
    </group>
  );
}
