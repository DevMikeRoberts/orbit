"use client";

import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { latLngToVector3 } from "@/lib/geo";
import { useGlobeLabel } from "./useGlobeLabel";
import { cities, MOON_ID } from "@/data/cities";
import { GOOGLE_KEY } from "@/components/city/googleKey";
import { loadCity } from "@/components/city/loadCity";
import { loadMoon } from "@/components/moon/loadMoon";
import type { Location } from "@/data/locations";

const GLOBE_RADIUS = 1;
const CARD_RADIUS = GLOBE_RADIUS * 1.04;
/** Matches --globe-glow in globals.css. */
const GLOW = "#3b82f6";
const PIN_SIZES = [0.004, 0.005, 0.004, 0.0045, 0.004];

export function PinWithCard({
  location,
  index,
  cardDelay = 0,
  hidden,
  onSelect,
}: {
  location: Location;
  index: number;
  cardDelay?: number;
  hidden: boolean;
  onSelect: (id: string) => void;
}) {
  const [lit, setLit] = useState(false);
  const toMoon = location.id === MOON_ID;
  const compact = useThree(({ size }) => size.width < size.height * 1.1);
  const [east, north] = compact ? location.compactOffset : location.offset;

  const { pinPos, cardPos, points } = useMemo(() => {
    const pin = latLngToVector3(location.lat, location.lng, GLOBE_RADIUS);

    // Step across the surface from the pin, then lift clear of the ground.
    const eastDir = new THREE.Vector3(0, 1, 0).cross(pin).normalize();
    const northDir = pin.clone().cross(eastDir).normalize();
    const card = pin
      .clone()
      .addScaledVector(eastDir, east)
      .addScaledVector(northDir, north);
    card.setLength(Math.max(card.length(), CARD_RADIUS));

    const mid = pin.clone().lerp(card, 0.5).setLength(CARD_RADIUS + 0.02);
    const points = new THREE.QuadraticBezierCurve3(pin, mid, card).getPoints(24);

    return { pinPos: pin, cardPos: card, points };
  }, [location.lat, location.lng, east, north]);

  const { anchorRef, markerRef, labelRef, calculatePosition } = useGlobeLabel(pinPos, hidden);

  const pinSize = PIN_SIZES[index % PIN_SIZES.length] * (lit ? 1.6 : 1);
  // Hovering starts the download, so the city is often ready before the click.
  const light = () => {
    setLit(true);
    if (toMoon) loadMoon().catch(() => {});
    else if (GOOGLE_KEY) void import("@/components/city/GoogleCity");
    else loadCity(location.id, cities[location.id]).catch(() => {});
  };

  const diamondRef = useRef<THREE.Mesh>(null);
  const { camera } = useThree();

  useFrame(() => {
    if (diamondRef.current) diamondRef.current.quaternion.copy(camera.quaternion);
  });

  const workEntries = location.subEntries.filter((e) => e.company);
  const otherEntries = location.subEntries.filter((e) => !e.company);
  const companies = [...new Set(workEntries.map((e) => e.company!))];

  return (
    <group ref={anchorRef}>
      <group ref={markerRef}>
        <mesh position={pinPos}>
          <sphereGeometry args={[pinSize * 4, 12, 12]} />
          <meshBasicMaterial
            color="#3b82f6"
            transparent
            opacity={0.1}
            depthWrite={false}
          />
        </mesh>

        <mesh position={pinPos}>
          <sphereGeometry args={[pinSize * 2, 12, 12]} />
          <meshBasicMaterial
            color="#3b82f6"
            transparent
            opacity={0.25}
            depthWrite={false}
          />
        </mesh>

        <mesh position={pinPos}>
          <sphereGeometry args={[pinSize, 12, 12]} />
          <meshBasicMaterial color="#60a5fa" />
        </mesh>

        <Line
          points={points}
          color={lit ? GLOW : "#dbeafe"}
          transparent
          opacity={lit ? 1 : 0.75}
          dashed
          dashSize={0.025}
          gapSize={0.02}
          lineWidth={lit ? 2.4 : 1.2}
        />

        <mesh ref={diamondRef} position={cardPos}>
          <circleGeometry args={[0.015, 4]} />
          <meshBasicMaterial
            color="#60a5fa"
            transparent
            opacity={0.6}
            depthWrite={false}
          />
        </mesh>
      </group>

      <Html position={cardPos} center pointerEvents="none" calculatePosition={calculatePosition}>
        <div ref={labelRef} className="globe-label">
          <button
            type="button"
            className="card"
            style={{ animationDelay: `${cardDelay}s` }}
            onPointerEnter={light}
            onPointerLeave={() => setLit(false)}
            onFocus={light}
            onBlur={() => setLit(false)}
            onClick={() => onSelect(location.id)}
          >
            <span className="card-head">
              <span className="card-city">{location.city}</span>
              <span className="card-fly">{toMoon ? "To the Moon" : "Fly in"}</span>
            </span>

            {companies.map((company) => {
              const entries = workEntries.filter((e) => e.company === company);
              const logo = entries.find((e) => e.logo)?.logo;
              return (
                <span key={company} className="card-entry">
                  {logo ? (
                    <span className="card-icon card-icon--logo">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={logo} alt="" />
                    </span>
                  ) : (
                    <span className="card-icon">{entries[0].emoji}</span>
                  )}
                  <span className="card-body">
                    <span className="card-title">{company}</span>
                    {entries.map((entry) => (
                      <span key={entry.role} className="card-line">
                        <span className="card-detail">{entry.role}</span>
                        <span className="card-date">{entry.date}</span>
                      </span>
                    ))}
                  </span>
                </span>
              );
            })}

            {otherEntries.map((entry) => (
              <span key={entry.role} className="card-entry">
                <span className="card-icon">{entry.emoji}</span>
                <span className="card-body">
                  <span className="card-title">{entry.role}</span>
                  <span className="card-line">
                    <span className="card-detail">{entry.place}</span>
                    <span className="card-date">{entry.date}</span>
                  </span>
                </span>
              </span>
            ))}
          </button>
        </div>
      </Html>
    </group>
  );
}
