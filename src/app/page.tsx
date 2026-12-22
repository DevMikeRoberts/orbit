"use client";

import { useCallback, useState } from "react";
import { GlobeScene } from "@/components/globe/GlobeScene";
import { Header } from "@/components/Header";
import { ContactOverlay } from "@/components/ContactOverlay";
import { ProjectsOverlay } from "@/components/ProjectsOverlay";
import { CityPanel } from "@/components/city/CityPanel";
import { GhostTypewriter } from "@/components/GhostTypewriter";

export type View = "home" | "contact" | "projects";

export default function Home() {
  const [view, setView] = useState<View>("home");

  const [cityId, setCityId] = useState<string | null>(null);
  const [googleDown, setGoogleDown] = useState(false);
  const onGoogleDown = useCallback(() => setGoogleDown(true), []);
  const leaveCity = useCallback(() => setCityId(null), []);

  const changeView = (next: View) => {
    // The handle in the header means "home" wherever you are.
    if (next === "home" && view === "home") leaveCity();
    setView(next);
  };

  return (
    <>
      <GlobeScene
        view={view}
        cityId={cityId}
        onCitySelect={setCityId}
        onCityLost={leaveCity}
        googleDown={googleDown}
        onGoogleDown={onGoogleDown}
      />
      <Header view={view} onViewChange={changeView} />
      {cityId ? (
        <CityPanel key={cityId} cityId={cityId} onClose={leaveCity} googleDown={googleDown} />
      ) : (
        <GhostTypewriter />
      )}
      <ContactOverlay view={view} onViewChange={setView} />
      <ProjectsOverlay view={view} onViewChange={setView} />
    </>
  );
}
