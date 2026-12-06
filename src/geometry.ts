import type { AirportPoint } from "./types.js";

const RAD = Math.PI / 180;
const EARTH_RADIUS = 6371008.8;

export function bearing(from: AirportPoint, to: AirportPoint): number {
  const delta = (to.lonDeg - from.lonDeg) * RAD;
  const a = from.latDeg * RAD;
  const b = to.latDeg * RAD;
  const angle = Math.atan2(
    Math.sin(delta) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(delta),
  );
  return (angle / RAD + 360) % 360;
}

export function distance(from: AirportPoint, to: AirportPoint): number {
  const a = Math.sin((to.latDeg - from.latDeg) * RAD / 2) ** 2
    + Math.cos(from.latDeg * RAD) * Math.cos(to.latDeg * RAD) * Math.sin((to.lonDeg - from.lonDeg) * RAD / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, a)));
}

/** Point `meters` from `from` along `bearingDeg`, on the same sphere the flight spawn uses. */
export function destination(from: AirportPoint, bearingDeg: number, meters: number): AirportPoint {
  const angular = meters / EARTH_RADIUS;
  const theta = bearingDeg * RAD;
  const lat1 = from.latDeg * RAD;
  const lon1 = from.lonDeg * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(theta));
  const lon2 = lon1 + Math.atan2(
    Math.sin(theta) * Math.sin(angular) * Math.cos(lat1),
    Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
  );
  return { latDeg: lat2 / RAD, lonDeg: ((lon2 / RAD + 540) % 360) - 180 };
}

export const FEET_TO_METERS = 0.3048;
