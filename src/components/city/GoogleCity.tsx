"use client";

import { TilesAttributionOverlay, TilesPlugin, TilesRenderer } from "3d-tiles-renderer/r3f";
import {
  GoogleCloudAuthPlugin,
  ReorientationPlugin,
  TilesFadePlugin,
} from "3d-tiles-renderer/plugins";
import type { City } from "@/data/cities";
import { GOOGLE_KEY } from "./googleKey";

const RADIANS = Math.PI / 180;

/** Google's photogrammetry of the real city, in place of CityScene. */
export default function GoogleCity({ city, groundHeight }: { city: City; groundHeight: number }) {
  return (
    <>
      <color attach="background" args={["#a9c0da"]} />
      {/* Tiles come with sunlight baked in, so they are lit evenly. */}
      <ambientLight intensity={3} />
      {/* Tiles are in metres; the scene is in kilometres. */}
      <group scale={0.001}>
        <TilesRenderer key={`${city.lat},${city.lng}`}>
          <TilesPlugin plugin={GoogleCloudAuthPlugin} args={[{ apiToken: GOOGLE_KEY!, autoRefreshToken: true }]} />
          <TilesPlugin
            plugin={ReorientationPlugin}
            args={[{ lat: city.lat * RADIANS, lon: city.lng * RADIANS, height: groundHeight, up: "+y" }]}
          />
          <TilesPlugin plugin={TilesFadePlugin} />
          <TilesAttributionOverlay />
        </TilesRenderer>
      </group>
    </>
  );
}
