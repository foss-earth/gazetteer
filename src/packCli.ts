import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyNasr, runwaysFromNasr } from "./nasr.js";
import { airportsFromOurAirports } from "./ourairports.js";
import { packAirports } from "./pack.js";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const airportsPath = argument("--airports");
const runwaysPath = argument("--runways");
const out = argument("--out");
if (!airportsPath || !runwaysPath || !out) {
  console.error("Usage: node dist/packCli.js --airports airports.csv --runways runways.csv --out build/gazetteer [--nasr-ends APT_RWY_END.csv --nasr-runways APT_RWY.csv]");
  process.exit(1);
}

const airports = airportsFromOurAirports({
  airports: readFileSync(airportsPath, "utf8"),
  runways: readFileSync(runwaysPath, "utf8"),
});
const nasrEnds = argument("--nasr-ends");
const nasrRunways = argument("--nasr-runways");
const withNasr = nasrEnds && nasrRunways
  ? applyNasr(airports, runwaysFromNasr(readFileSync(nasrEnds, "utf8"), readFileSync(nasrRunways, "utf8")))
  : airports;
const sources = [
  { name: "OurAirports", note: path.basename(airportsPath) + " + " + path.basename(runwaysPath) },
  ...(nasrEnds ? [{ name: "FAA NASR", note: "US thresholds replace OurAirports where the FAA id matches" }] : []),
];
const packed = packAirports(withNasr, sources);
const root = path.join(out, "v1");
mkdirSync(path.join(root, "tiles"), { recursive: true });
writeFileSync(path.join(root, "airports.idx"), packed.index);
writeFileSync(path.join(root, "manifest.json"), JSON.stringify(packed.manifest, null, 2));
for (const [relative, bytes] of packed.tiles) {
  const file = path.join(root, "tiles", relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
const { tileBytes, tileCount, airportCount, indexBytes } = packed.manifest;
console.log(`${airportCount} airports, ${tileCount} tiles, index ${indexBytes} bytes`);
console.log(`tile bytes min ${tileBytes.min} median ${tileBytes.median} p95 ${tileBytes.p95} max ${tileBytes.max}`);
