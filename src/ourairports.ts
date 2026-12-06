import { parseCsv, finite } from "./csv.js";
import { FEET_TO_METERS } from "./geometry.js";
import { runwayDirections } from "./runways.js";
import type { Airport, AirportRunway } from "./types.js";

const KEPT_TYPES = new Set(["large_airport", "medium_airport", "small_airport"]);

export interface OurAirportsRows {
  airports: string;
  runways: string;
}

function feet(value: string | undefined): number | undefined {
  const number = finite(value);
  return number === undefined ? undefined : number * FEET_TO_METERS;
}

function point(row: Record<string, string>, prefix: "le" | "he"): { latDeg: number; lonDeg: number } | undefined {
  const latDeg = finite(row[`${prefix}_latitude_deg`]);
  const lonDeg = finite(row[`${prefix}_longitude_deg`]);
  if (latDeg === undefined || lonDeg === undefined) return undefined;
  if (Math.abs(latDeg) > 90 || Math.abs(lonDeg) > 180) return undefined;
  return { latDeg, lonDeg };
}

/** Large, medium, and small airports. Closed, water, and sub-200 m surfaces are omitted. */
export function airportsFromOurAirports({ airports, runways }: OurAirportsRows): Airport[] {
  const airportRows = parseCsv(airports);
  const byIdent = new Map<string, AirportRunway[]>();
  const elevationByIdent = new Map<string, number | undefined>();
  for (const row of airportRows) {
    const code = row.ident?.trim().toUpperCase();
    if (!code || !KEPT_TYPES.has(row.type)) continue;
    elevationByIdent.set(code, feet(row.elevation_ft));
  }
  for (const row of parseCsv(runways)) {
    const code = row.airport_ident?.trim().toUpperCase();
    if (!code || !elevationByIdent.has(code)) continue;
    if (row.closed === "1" || /^water$/i.test(row.surface ?? "")) continue;
    const le = point(row, "le");
    const he = point(row, "he");
    if (!le || !he) continue;
    const directions = runwayDirections(code, {
      le,
      he,
      leLabel: row.le_ident?.trim().toUpperCase() ?? "",
      heLabel: row.he_ident?.trim().toUpperCase() ?? "",
      leHeadingDeg: finite(row.le_heading_degT),
      heHeadingDeg: finite(row.he_heading_degT),
      leElevationMeters: feet(row.le_elevation_ft),
      heElevationMeters: feet(row.he_elevation_ft),
      leDisplacedMeters: feet(row.le_displaced_threshold_ft),
      heDisplacedMeters: feet(row.he_displaced_threshold_ft),
    }, elevationByIdent.get(code));
    if (!directions.length) continue;
    const list = byIdent.get(code) ?? [];
    list.push(...directions);
    byIdent.set(code, list);
  }
  const built: Airport[] = [];
  for (const row of airportRows) {
    const code = row.ident?.trim().toUpperCase();
    const latDeg = finite(row.latitude_deg);
    const lonDeg = finite(row.longitude_deg);
    if (!code || !KEPT_TYPES.has(row.type) || latDeg === undefined || lonDeg === undefined) continue;
    const aliases = [row.iata_code, row.gps_code, row.local_code, row.icao_code]
      .map(value => value?.trim().toUpperCase() ?? "")
      .filter(value => value.length >= 3 && value !== code);
    built.push({
      code,
      name: row.name?.trim() || code,
      latDeg,
      lonDeg,
      elevationMeters: elevationByIdent.get(code),
      runways: byIdent.get(code) ?? [],
      aliases: [...new Set(aliases)],
    });
  }
  return built;
}
