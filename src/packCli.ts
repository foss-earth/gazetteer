import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyNasr, runwaysFromNasr } from "./nasr.js";
import { airportsFromOurAirports } from "./ourairports.js";
import { packAirports } from "./pack.js";
import type { CatalogueSource } from "./types.js";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function sha256Of(...buffers: readonly Buffer[]): string {
  const hash = createHash("sha256");
  for (const buf of buffers) hash.update(buf);
  return hash.digest("hex");
}

const airportsPath = argument("--airports");
const runwaysPath = argument("--runways");
const out = argument("--out");
if (!airportsPath || !runwaysPath || !out) {
  console.error("Usage: node dist/packCli.js --airports airports.csv --runways runways.csv --out build/gazetteer [--nasr-ends APT_RWY_END.csv --nasr-runways APT_RWY.csv]");
  process.exit(1);
}

const airportsBuf = readFileSync(airportsPath);
const runwaysBuf = readFileSync(runwaysPath);
const airports = airportsFromOurAirports({
  airports: airportsBuf.toString("utf8"),
  runways: runwaysBuf.toString("utf8"),
});
const nasrEnds = argument("--nasr-ends");
const nasrRunways = argument("--nasr-runways");
const nasrEndsBuf = nasrEnds ? readFileSync(nasrEnds) : null;
const nasrRunwaysBuf = nasrRunways ? readFileSync(nasrRunways) : null;
const withNasr = nasrEndsBuf && nasrRunwaysBuf
  ? applyNasr(airports, runwaysFromNasr(nasrEndsBuf.toString("utf8"), nasrRunwaysBuf.toString("utf8")))
  : airports;

const generatedAt = new Date().toISOString();
const buildDate = generatedAt.slice(0, 10);
const sources: CatalogueSource[] = [
  {
    name: "OurAirports",
    url: "https://davidmegginson.github.io/ourairports-data/",
    license: "Public Domain (Unlicense / CC0 equivalent)",
    date: buildDate,
    sha256: sha256Of(airportsBuf, runwaysBuf),
    note: `${path.basename(airportsPath)} + ${path.basename(runwaysPath)}`,
  },
  ...(nasrEndsBuf && nasrRunwaysBuf ? [{
    name: "FAA NASR",
    url: "https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/",
    license: "Public Domain (US Federal Government Work, 17 U.S.C. § 105)",
    date: buildDate,
    sha256: sha256Of(nasrEndsBuf, nasrRunwaysBuf),
    note: "US thresholds replace OurAirports where the FAA id matches",
  }] : []),
];

const packed = packAirports(withNasr, sources, { generatedAt });
const root = path.join(out, "v1");
mkdirSync(path.join(root, "tiles"), { recursive: true });
writeFileSync(path.join(root, "airports.idx"), packed.index);
writeFileSync(path.join(root, "manifest.json"), JSON.stringify(packed.manifest, null, 2));
for (const [relative, bytes] of packed.tiles) {
  const file = path.join(root, "tiles", relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
const { tileBytes, compressedTileBytes, tileCount, airportCount, indexBytes, compressedIndexBytes } = packed.manifest;
console.log(`${airportCount} airports, ${tileCount} tiles, index ${indexBytes} B (${compressedIndexBytes} B gz)`);
console.log(`raw tile bytes: min ${tileBytes.min} median ${tileBytes.median} p95 ${tileBytes.p95} max ${tileBytes.max}`);
console.log(`gz  tile bytes: min ${compressedTileBytes.min} median ${compressedTileBytes.median} p95 ${compressedTileBytes.p95} max ${compressedTileBytes.max}`);
