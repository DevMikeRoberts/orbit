"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";

import { Earth } from "./Earth";
import { Atmosphere } from "./Atmosphere";
import { Stars } from "./Stars";
import { PinWithCard } from "./PinWithCard";
import { HaloRing } from "./HaloRing";
import { LivePin } from "./LivePin";
import { FadeIn } from "./FadeIn";
import { locations } from "@/data/locations";
import { prefersReducedMotion } from "@/lib/motion";
import { useKonami } from "@/context/KonamiContext";
import { cities, MOON_ID } from "@/data/cities";
import { CityScene } from "@/components/city/CityScene";
import { Flyover } from "@/components/city/Flyover";
import { GOOGLE_KEY } from "@/components/city/googleKey";
import { PANEL_WIDTH } from "@/components/city/CityPanel";
import { loadCity, type CityModel } from "@/components/city/loadCity";
import { loadMoon, type MoonMaps } from "@/components/moon/loadMoon";
import { MoonView } from "@/components/moon/MoonView";
import { Dive } from "./Dive";
import type { View } from "@/app/page";

// Only downloaded when a Google key is configured.
const GoogleCity = lazy(() => import("@/components/city/GoogleCity"));

/**
 * orbit → diving → city → leaving → rising → orbit. The veil covers the swap
 * between the globe and the city (or the Moon), which are separate scenes at
 * separate scales.
 */
type Stage = "orbit" | "diving" | "city" | "leaving" | "rising";
const VEIL_SECONDS = 0.7;

function GlobeContent({
  view,
  stage,
  cityId,
  onCitySelect,
  onVeil,
  onDiveEnd,
}: {
  view: View;
  stage: Stage;
  cityId: string | null;
  onCitySelect: (id: string) => void;
  onVeil: () => void;
  onDiveEnd: () => void;
}) {
  const globeGroupRef = useRef<THREE.Group>(null);
  const spinProgress = useRef(0);
  const { activated } = useKonami();
  const didLog = useRef(false);
  // `/?bare` renders the globe alone; scripts/generate-link-cards.mjs photographs it.
  const [bare] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("bare"),
  );

  const free = view === "home" && stage === "orbit";

  useFrame((_, delta) => {
    if (!globeGroupRef.current) return;

    if (activated) {
      if (spinProgress.current < 1) {
        spinProgress.current = Math.min(1, spinProgress.current + delta * 1.5);
        globeGroupRef.current.rotation.y += delta * 8 * (1 - spinProgress.current);
      }
      if (!didLog.current) {
        didLog.current = true;
        console.log("117");
        console.log("Finish the Fight");
      }
    }
  });

  return (
    <>
      <OrbitControls
        enabled={free}
        autoRotate={free && !prefersReducedMotion()}
        autoRotateSpeed={0.15}
        enablePan={false}
                enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.55}
        zoomSpeed={0.6}
        minPolarAngle={0.1}
        maxPolarAngle={Math.PI * 0.85}
        minDistance={2.0}
        maxDistance={5.0}
      />

      {(stage === "diving" || stage === "rising") && cityId && (
        <Dive
          key={stage}
          city={cityId === MOON_ID ? null : cities[cityId]}
          globe={globeGroupRef}
          direction={stage === "diving" ? "down" : "up"}
          onVeil={onVeil}
          onEnd={onDiveEnd}
        />
      )}

      <Stars />

      <group
        ref={globeGroupRef}
        rotation={[Math.PI * 0.13, Math.PI * -0.03, 0]}
      >
        <Suspense fallback={null}>
          <Earth />
        </Suspense>

        <Atmosphere />

        <HaloRing />

        {!bare && (
          <FadeIn delay={1.2} duration={0.5}>
            {locations.map((location, i) => (
              <PinWithCard
                key={location.id}
                location={location}
                index={i}
                hidden={stage !== "orbit"}
                onSelect={onCitySelect}
                cardDelay={1.8 + i * 0.15}
              />
            ))}
            <LivePin lat={33.749} lng={-84.388} hidden={stage !== "orbit"} />
          </FadeIn>
        )}
      </group>
    </>
  );
}

export function GlobeScene({
  view,
  cityId,
  onCitySelect,
  onCityLost,
  googleDown,
  onGoogleDown,
}: {
  view: View;
  /** The city to visit, or null to stay in (or return to) orbit. */
  cityId: string | null;
  onCitySelect: (id: string) => void;
  /** The city could not be loaded. */
  onCityLost: () => void;
  /** Google could not be reached, so the built-in models stand in. */
  googleDown: boolean;
  onGoogleDown: () => void;
}) {
  const [stage, setStage] = useState<Stage>("orbit");
  const [veiled, setVeiled] = useState(false);
  const [dived, setDived] = useState(false);
  const [visit, setVisit] = useState<{ id: string; model: CityModel } | null>(null);
  const [moon, setMoon] = useState<MoonMaps | null>(null);
  // Remembered through the climb back, after cityId has gone null.
  const [lastCity, setLastCity] = useState<string | null>(null);
  const [tilesReady, setTilesReady] = useState(false);
  const googleKey = googleDown ? undefined : GOOGLE_KEY;
  const toMoon = lastCity === MOON_ID;

  // Follow cityId: start a dive when it appears, head home when it clears.
  if (cityId && stage === "orbit") {
    setLastCity(cityId);
    setDived(false);
    setTilesReady(false);
    setStage("diving");
  } else if (!cityId && (stage === "city" || stage === "diving")) {
    setVeiled(true);
    setStage("leaving");
  }

  useEffect(() => {
    if (!cityId || (googleKey && cityId !== MOON_ID)) return;
    let current = true;
    const loading =
      cityId === MOON_ID
        ? loadMoon().then((maps) => current && setMoon(maps))
        : loadCity(cityId, cities[cityId]).then((model) => current && setVisit({ id: cityId, model }));
    loading.catch(() => current && onCityLost());
    return () => {
      current = false;
    };
  }, [cityId, googleKey, onCityLost]);

  // Land once the dive is over, the veil is closed and the city has loaded.
  // Google only starts loading on landing, so its veil stays closed for longer.
  const model = visit !== null && visit.id === lastCity ? visit.model : null;
  const ready = Boolean(toMoon ? moon : googleKey || model);
  const cityShown = !toMoon && googleKey ? tilesReady : ready;
  useEffect(() => {
    if (stage !== "diving" || !dived || !ready) return;
    const timer = setTimeout(() => {
      setStage("city");
      setVeiled(false);
    }, 150);
    return () => clearTimeout(timer);
  }, [stage, dived, ready]);

  useEffect(() => {
    if (stage !== "leaving") return;
    const timer = setTimeout(() => {
      setStage("rising");
      setVeiled(false);
    }, VEIL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [stage]);

  const onVeil = useCallback(() => setVeiled(true), []);
  const onDiveEnd = useCallback(() => {
    setDived(true);
    setStage((now) => (now === "rising" ? "orbit" : now));
  }, []);

  const onTilesReady = useCallback(() => setTilesReady(true), []);

  const inCity = lastCity !== null && (stage === "city" || (stage === "leaving" && ready && dived));

  const [initialZ] = useState(() => {
    if (typeof window === "undefined") return 2.6;
    const w = window.innerWidth;
    if (w >= 900) return 2.6;
    return Math.min(2.6 + ((900 - w) / 900) * 2.4, 4.8);
  });

  return (
    <div className="fixed inset-0 bg-[#020307]" data-stage={stage}>
      <Canvas
        dpr={[1, 2]}
        shadows
        camera={{ position: [-0.32, 0.63, initialZ], fov: 35, near: 0.02 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.2,
          powerPreference: "high-performance",
        }}
      >
        {inCity && toMoon && moon && <MoonView maps={moon} panelWidth={PANEL_WIDTH} />}
        {inCity && !toMoon ? (
          <>
            {googleKey ? (
              <Suspense fallback={null}>
                <GoogleCity
                  key={lastCity}
                  city={cities[lastCity]}
                  apiKey={googleKey}
                  onReady={onTilesReady}
                  onFail={onGoogleDown}
                />
              </Suspense>
            ) : (
              model && <CityScene key={lastCity} city={cities[lastCity]} model={model} />
            )}
            <Flyover
              key={`fly-${lastCity}`}
              city={cities[lastCity]}
              panelWidth={PANEL_WIDTH}
              waiting={!cityShown}
            />
          </>
        ) : null}
        <group visible={!inCity}>
          <GlobeContent
            view={view}
            stage={stage}
            cityId={lastCity}
            onCitySelect={onCitySelect}
            onVeil={onVeil}
            onDiveEnd={onDiveEnd}
          />
        </group>
      </Canvas>
      <div
        className={`veil ${toMoon ? "veil--space" : googleKey ? "" : "veil--dusk"} ${veiled || (stage === "city" && !cityShown) ? "is-closed" : ""}`}
        style={{ transitionDuration: `${VEIL_SECONDS}s` }}
        aria-hidden="true"
      />
    </div>
  );
}
