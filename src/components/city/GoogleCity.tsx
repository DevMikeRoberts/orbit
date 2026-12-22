"use client";

import { useContext, useEffect } from "react";
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import {
  TilesAttributionOverlay,
  TilesPlugin,
  TilesRenderer,
  TilesRendererContext,
} from "3d-tiles-renderer/r3f";
import { GoogleCloudAuthPlugin } from "3d-tiles-renderer/core/plugins";
import {
  GLTFExtensionsPlugin,
  ReorientationPlugin,
  TilesFadePlugin,
} from "3d-tiles-renderer/three/plugins";
import type { City } from "@/data/cities";

const RADIANS = Math.PI / 180;
const HAZE = "#b9cbdf";
/** How long the clouds stay closed for tiles before settling for what there is. */
const PATIENCE_MS = 9000;

// Google's tiles are Draco-compressed. The decoder is copied from three.js.
const dracoLoader = new DRACOLoader().setDecoderPath("/draco/");

/** Reports when the first full view has loaded, or that it is not coming. */
function LoadWatcher({ onReady, onFail }: { onReady: () => void; onFail: () => void }) {
  const tiles = useContext(TilesRendererContext);

  useEffect(() => {
    if (!tiles) return;
    const settle = () => {
      if (tiles.visibleTiles.size > 0) onReady();
    };
    // Only the root request has no tile: a bad key, spent quota or no network.
    const onError = ({ tile }: { tile: unknown }) => {
      if (!tile) onFail();
    };
    const onModel = ({ scene }: { scene: THREE.Object3D }) => {
      scene.traverse((object) => {
        const { material } = object as THREE.Mesh;
        // The photos already look right; film toning would darken them.
        if (material) [material].flat().forEach((m) => (m.toneMapped = false));
      });
    };
    tiles.addEventListener("tiles-load-end", settle);
    tiles.addEventListener("load-error", onError);
    tiles.addEventListener("load-model", onModel);
    const timer = setTimeout(
      () => (tiles.visibleTiles.size > 0 ? onReady() : onFail()),
      PATIENCE_MS,
    );
    return () => {
      clearTimeout(timer);
      tiles.removeEventListener("tiles-load-end", settle);
      tiles.removeEventListener("load-error", onError);
      tiles.removeEventListener("load-model", onModel);
    };
  }, [tiles, onReady, onFail]);

  return null;
}

/** Google's photogrammetry of the real city, in place of CityScene. */
export default function GoogleCity({
  city,
  apiKey,
  onReady,
  onFail,
}: {
  city: City;
  apiKey: string;
  onReady: () => void;
  onFail: () => void;
}) {
  return (
    <>
      <color attach="background" args={[HAZE]} />
      <fogExp2 attach="fog" args={[HAZE, 0.05]} />
      {/* Tiles come with sunlight baked in, so they are lit evenly. */}
      <ambientLight intensity={3} />
      {/* Tiles are in metres; the scene is in kilometres. */}
      <group scale={0.001}>
        <TilesRenderer>
          <LoadWatcher onReady={onReady} onFail={onFail} />
          <TilesPlugin
            plugin={GoogleCloudAuthPlugin}
            args={[{ apiToken: apiKey, autoRefreshToken: true }]}
          />
          <TilesPlugin plugin={GLTFExtensionsPlugin} args={[{ dracoLoader }]} />
          <TilesPlugin
            plugin={ReorientationPlugin}
            args={[{ lat: city.lat * RADIANS, lon: city.lng * RADIANS, height: city.elevation, up: "+y" }]}
          />
          <TilesPlugin plugin={TilesFadePlugin} />
          {/* Google requires its name and the data credits on the picture. */}
          <TilesAttributionOverlay
            className="google-credits"
            style={{ bottom: undefined, left: undefined, padding: undefined, color: undefined, fontSize: undefined }}
          >
            <strong translate="no">Google Maps</strong>
          </TilesAttributionOverlay>
        </TilesRenderer>
      </group>
    </>
  );
}
