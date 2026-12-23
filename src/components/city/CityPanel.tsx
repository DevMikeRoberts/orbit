"use client";

import { useEffect, useRef } from "react";
import { locations } from "@/data/locations";
import { cities, MOON_ID } from "@/data/cities";
import { GOOGLE_KEY } from "./googleKey";

export const PANEL_WIDTH = 400;

/** The story of one city, beside (or on phones, below) the flyover. */
export function CityPanel({
  cityId,
  onClose,
  googleDown = false,
}: {
  cityId: string;
  onClose: () => void;
  googleDown?: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const location = locations.find((l) => l.id === cityId);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!location) return null;

  return (
    <aside className="city-panel" role="dialog" aria-label={location.city}>
      <button ref={closeRef} className="city-back" onClick={onClose}>
        <span aria-hidden="true">←</span> Back to orbit
      </button>
      <h2 className="city-title">{location.city}</h2>
      <ol className="city-entries">
        {location.subEntries.map((entry) => (
          <li key={entry.role} className="city-entry">
            <span className={`card-icon ${entry.logo ? "card-icon--logo" : ""}`}>
              {entry.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={entry.logo} alt="" />
              ) : (
                entry.emoji
              )}
            </span>
            <div>
              <h3 className="city-role">{entry.role}</h3>
              <p className="city-meta">{entry.company ?? entry.place}</p>
              <p className="city-meta city-date">{entry.date}</p>
              <p className="city-description">{entry.description}</p>
            </div>
          </li>
        ))}
      </ol>
      {cityId === MOON_ID ? (
        <p className="city-credits">
          Elevation: NASA LRO / LOLA. Brightness: Clementine. Mosaics: USGS Astrogeology.
        </p>
      ) : (
        (googleDown || !GOOGLE_KEY) && (
          <p className="city-credits">
            Buildings and roads © OpenStreetMap contributors, Overture Maps.{" "}
            {cities[cityId].hasAerial && "Aerial photo: USGS. "}
            Contains modified Copernicus Sentinel data. Terrain: Tilezen Joerd.
          </p>
        )
      )}
    </aside>
  );
}
