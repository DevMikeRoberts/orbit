/** Width of the aerial photo, in km. Matches CENTER_M in scripts/build-cities.py. */
export const AERIAL_KM = 5.6;

/** City models for the flyover, keyed by location id. Baked by scripts/build-cities.py. */
export interface City {
  lat: number;
  lng: number;
  /** Width of the ground square, in km. */
  extent: number;
  /** Whether there is a sharper aerial photo of the centre (US cities). */
  hasAerial?: boolean;
  /** Which side the traffic keeps to. */
  drivesOnLeft?: boolean;
  /** Rough height of the centre above the WGS84 ellipsoid, in metres. */
  elevation: number;
  /** Flyover camera, in km: distance out from the centre, height, and look-at height. */
  camera: { distance: number; height: number; lookAt: number };
  /** Compass bearing the camera starts from, in degrees. */
  bearing: number;
}

export const cities: Record<string, City> = {
  atlanta: {
    lat: 33.764, lng: -84.387, extent: 14, hasAerial: true, elevation: 275,
    camera: { distance: 2.2, height: 0.66, lookAt: 0.12 }, bearing: 160,
  },
  "san-francisco": {
    lat: 37.791, lng: -122.403, extent: 14, hasAerial: true, elevation: -25,
    camera: { distance: 2.3, height: 0.7, lookAt: 0.12 }, bearing: 125,
  },
  "south-carolina": {
    lat: 34.0007, lng: -81.0335, extent: 14, hasAerial: true, elevation: 60,
    camera: { distance: 1.4, height: 0.42, lookAt: 0.04 }, bearing: 200,
  },
  tokyo: {
    lat: 35.662, lng: 139.744, extent: 14, drivesOnLeft: true, elevation: 50,
    camera: { distance: 1.9, height: 0.6, lookAt: 0.11 }, bearing: 200,
  },
};

/** The location whose card flies to the Moon instead of a city. */
export const MOON_ID = "projects";
