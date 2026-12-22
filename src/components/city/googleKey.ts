import type { City } from "@/data/cities";

/**
 * Set NEXT_PUBLIC_GOOGLE_MAPS_KEY to fly over Google's Photorealistic 3D Tiles
 * instead of the built-in models. The key is visible to visitors, so restrict
 * it to the site's domains and cap its daily quota: each visit to a city bills
 * one root tile request. Past the cap, the built-in models take over.
 */
const GOOGLE_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;

/** The key to show this place with, or undefined to use the built-in model. */
export function googleKeyFor(city: City) {
  return city.hasBuildings ? GOOGLE_KEY : undefined;
}
