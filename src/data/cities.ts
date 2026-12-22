/** Width of the aerial photo, in km. Matches CENTER_M in scripts/build-cities.py. */
export const AERIAL_KM = 5.6;

/** City models for the flyover, keyed by location id. Baked by scripts/build-cities.py. */
export interface City {
  lat: number;
  lng: number;
  /** Width of the ground square, in km. */
  extent: number;
  hasBuildings: boolean;
  /** Whether there is a sharper aerial photo of the centre (US cities). */
  hasAerial?: boolean;
  /** Rough height of the centre above the WGS84 ellipsoid, in metres. */
  elevation: number;
  /** Flyover camera, in km: distance out from the centre, height, and look-at height. */
  camera: { distance: number; height: number; lookAt: number };
  /** Compass bearing the camera starts from, in degrees. */
  bearing: number;
}

export const cities: Record<string, City> = {
  atlanta: {
    lat: 33.764, lng: -84.387, extent: 14, hasBuildings: true, hasAerial: true, elevation: 275,
    camera: { distance: 2.3, height: 0.95, lookAt: 0.12 }, bearing: 160,
  },
  "san-francisco": {
    lat: 37.791, lng: -122.403, extent: 14, hasBuildings: true, hasAerial: true, elevation: -25,
    camera: { distance: 2.4, height: 0.95, lookAt: 0.1 }, bearing: 125,
  },
  "south-carolina": {
    lat: 34.0007, lng: -81.0335, extent: 14, hasBuildings: true, hasAerial: true, elevation: 60,
    camera: { distance: 1.5, height: 0.6, lookAt: 0.03 }, bearing: 200,
  },
  tokyo: {
    lat: 35.662, lng: 139.744, extent: 14, hasBuildings: true, elevation: 50,
    camera: { distance: 2.0, height: 0.85, lookAt: 0.1 }, bearing: 200,
  },
  projects: {
    lat: -27.118, lng: -109.35, extent: 28, hasBuildings: false, elevation: 90,
    camera: { distance: 19, height: 8.5, lookAt: 0.2 }, bearing: 200,
  },
};
