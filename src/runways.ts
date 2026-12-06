import { bearing, destination, distance } from "./geometry.js";
import type { AirportPoint, AirportRunway } from "./types.js";

const SHORTEST_RUNWAY_METERS = 200;

export interface RunwayEnds {
  le: AirportPoint;
  he: AirportPoint;
  leLabel: string;
  heLabel: string;
  leHeadingDeg?: number;
  heHeadingDeg?: number;
  leElevationMeters?: number;
  heElevationMeters?: number;
  /** Metres to move each pavement end inward to the landing threshold. */
  leDisplacedMeters?: number;
  heDisplacedMeters?: number;
}

/** Usable threshold-to-threshold directions. Pavement shorter than 200 m is dropped. */
export function runwayDirections(code: string, ends: RunwayEnds, airportElevation?: number): AirportRunway[] {
  let le = ends.le;
  let he = ends.he;
  const span = distance(le, he);
  const leShift = ends.leDisplacedMeters ?? 0;
  const heShift = ends.heDisplacedMeters ?? 0;
  if (leShift > 0 && leShift < span) le = destination(le, bearing(le, he), leShift);
  if (heShift > 0 && heShift < span) he = destination(he, bearing(he, le), heShift);
  const lengthMeters = distance(le, he);
  if (lengthMeters < SHORTEST_RUNWAY_METERS) return [];
  const pair: [string, AirportPoint, AirportPoint, number | undefined, number | undefined][] = [
    [ends.leLabel, le, he, ends.leHeadingDeg, ends.leElevationMeters],
    [ends.heLabel, he, le, ends.heHeadingDeg, ends.heElevationMeters],
  ];
  return pair.map(([label, start, end, heading, elevation]) => {
    const headingDeg = heading ?? bearing(start, end);
    const name = label || `${Math.round(headingDeg)}`;
    return {
      id: `${code}:${name}`,
      label: name,
      start,
      end,
      headingDeg,
      lengthMeters,
      elevationMeters: elevation ?? airportElevation,
    };
  });
}
