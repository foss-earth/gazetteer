import { parseCsv, finite } from "./csv.js";
import { FEET_TO_METERS } from "./geometry.js";
import { runwayDirections } from "./runways.js";
import type { AirportPoint, AirportRunway } from "./types.js";

function feet(value: string | undefined): number | undefined {
  const number = finite(value);
  return number === undefined ? undefined : number * FEET_TO_METERS;
}

/**
 * FAA NASR runway ends, keyed by the FAA airport id (`MSP`, not `KMSP`).
 * A displaced-threshold coordinate, when NASR has one, is already the landing threshold.
 */
export function runwaysFromNasr(ends: string, runways: string): Map<string, AirportRunway[]> {
  const closed = new Set<string>();
  for (const row of parseCsv(runways)) {
    const key = `${row.ARPT_ID?.trim().toUpperCase()}|${row.RWY_ID?.trim().toUpperCase()}`;
    if (/CLOSED/i.test(row.COND ?? "") || /^WATER$/i.test(row.SURFACE_TYPE_CODE ?? "")) closed.add(key);
  }
  const grouped = new Map<string, { code: string; id: string; ends: { label: string; point: AirportPoint; heading?: number; elevation?: number }[] }>();
  for (const row of parseCsv(ends)) {
    const code = row.ARPT_ID?.trim().toUpperCase();
    const runwayId = row.RWY_ID?.trim().toUpperCase();
    const label = row.RWY_END_ID?.trim().toUpperCase();
    if (!code || !runwayId || !label) continue;
    const key = `${code}|${runwayId}`;
    if (closed.has(key)) continue;
    const latDeg = finite(row.LAT_DISPLACED_THR_DECIMAL) ?? finite(row.LAT_DECIMAL);
    const lonDeg = finite(row.LONG_DISPLACED_THR_DECIMAL) ?? finite(row.LONG_DECIMAL);
    if (latDeg === undefined || lonDeg === undefined) continue;
    const bucket = grouped.get(key) ?? { code, id: runwayId, ends: [] };
    bucket.ends.push({
      label,
      point: { latDeg, lonDeg },
      heading: finite(row.TRUE_ALIGNMENT),
      elevation: feet(row.RWY_END_ELEV),
    });
    grouped.set(key, bucket);
  }
  const byAirport = new Map<string, AirportRunway[]>();
  for (const bucket of grouped.values()) {
    if (bucket.ends.length < 2) continue;
    const [le, he] = bucket.ends;
    const directions = runwayDirections(bucket.code, {
      le: le.point,
      he: he.point,
      leLabel: le.label,
      heLabel: he.label,
      leHeadingDeg: le.heading,
      heHeadingDeg: he.heading,
      leElevationMeters: le.elevation,
      heElevationMeters: he.elevation,
    });
    if (!directions.length) continue;
    const list = byAirport.get(bucket.code) ?? [];
    list.push(...directions);
    byAirport.set(bucket.code, list);
  }
  return byAirport;
}

/** NASR replaces OurAirports thresholds when the FAA id matches an alias or the ident. */
export function applyNasr<T extends { code: string; aliases?: readonly string[]; runways: AirportRunway[] }>(
  airports: readonly T[],
  nasr: ReadonlyMap<string, AirportRunway[]>,
): T[] {
  return airports.map(airport => {
    const keys = [airport.code, ...(airport.aliases ?? [])];
    for (const key of keys) {
      const replacement = nasr.get(key);
      if (replacement?.length) {
        const code = airport.code;
        return {
          ...airport,
          runways: replacement.map(runway => ({ ...runway, id: `${code}:${runway.label}` })),
        };
      }
    }
    return airport;
  });
}
