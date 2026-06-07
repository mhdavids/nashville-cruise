// Shared types, constants, and geo helpers for Nashville Cruise.

export const RAD = Math.PI / 180;
export const DEG = 180 / Math.PI;
export const M_LAT = 111320; // meters per degree latitude
export const mPerLng = (lat: number) => 111320 * Math.cos(lat * RAD);

export type Seg = { a: [number, number]; b: [number, number] };
export interface RoadHit { d2: number; cx: number; cy: number; dx: number; dy: number }
export interface CarState { lng: number; lat: number; heading: number; speed: number }
export interface Landmark { name: string; short: string; lng: number; lat: number; heading?: number }

// Everything the traffic + mission systems need from the main world.
export interface Ctx {
  map: any;
  player: CarState;
  landmarks: Landmark[];
  roadSegs: () => Seg[];
  nearestRoad: (maxR?: number) => RoadHit | null;
  inAnyBuilding: (lng: number, lat: number) => boolean;
  flashPlace: (s: string) => void;
}

// great-circle-ish distance in meters (fine for city scale)
export function distM(aLng: number, aLat: number, bLng: number, bLat: number) {
  const dx = (bLng - aLng) * mPerLng((aLat + bLat) / 2);
  const dy = (bLat - aLat) * M_LAT;
  return Math.hypot(dx, dy);
}

// compass bearing (deg, 0 = north) from A to B
export function bearingTo(aLng: number, aLat: number, bLng: number, bLat: number) {
  const dx = (bLng - aLng) * mPerLng((aLat + bLat) / 2);
  const dy = (bLat - aLat) * M_LAT;
  return (Math.atan2(dx, dy) * DEG + 360) % 360;
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// shortest signed angular difference b - a, in (-180, 180]
export function angleDiff(a: number, b: number) {
  return ((b - a + 540) % 360) - 180;
}
