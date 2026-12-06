import { describe, expect, it } from "vitest";
import { decodeIndex, decodeTile, lookupCode } from "./codec.js";
import { distance } from "./geometry.js";
import { applyNasr, runwaysFromNasr } from "./nasr.js";
import { airportsFromOurAirports } from "./ourairports.js";
import { packAirports } from "./pack.js";

const airportsCsv = [
  "ident,type,name,latitude_deg,longitude_deg,elevation_ft,icao_code,iata_code,gps_code,local_code",
  "KMSP,large_airport,\"Minneapolis, Saint Paul\",44.881972,-93.221741,841,KMSP,MSP,KMSP,MSP",
  "KHLP,heliport,Pad,44.88,-93.22,800,,,,",
  "KSHT,small_airport,Short,45,-93,800,KSHT,,,",
].join("\n");

const runwaysCsv = [
  "airport_ident,length_ft,surface,closed,le_ident,le_latitude_deg,le_longitude_deg,le_elevation_ft,le_heading_degT,le_displaced_threshold_ft,he_ident,he_latitude_deg,he_longitude_deg,he_elevation_ft,he_heading_degT,he_displaced_threshold_ft",
  "KMSP,8000,CON,0,17,44.87,-93.22,840,170,1000,35,44.89,-93.22,842,350,",
  "KMSP,3000,WATER,0,09,44.88,-93.23,841,90,,27,44.88,-93.21,841,270,",
  "KMSP,400,ASP,1,01,44.881,-93.221,841,10,,19,44.885,-93.221,841,190,",
  "KSHT,400,ASP,0,09,45,-93.001,800,90,,27,45,-93,800,270,",
].join("\n");

const nasrEnds = [
  "ARPT_ID,RWY_ID,RWY_END_ID,TRUE_ALIGNMENT,LAT_DECIMAL,LONG_DECIMAL,LAT_DISPLACED_THR_DECIMAL,LONG_DISPLACED_THR_DECIMAL,RWY_END_ELEV",
  "MSP,17/35,17,170,44.870,-93.220,44.872,-93.220,840",
  "MSP,17/35,35,350,44.890,-93.220,,,842",
].join("\n");

const nasrRunways = [
  "ARPT_ID,RWY_ID,RWY_LEN,SURFACE_TYPE_CODE,COND",
  "MSP,17/35,8000,CONC,GOOD",
].join("\n");

describe("catalogue", () => {
  it("keeps usable OurAirports thresholds and drops water, closed, short, and heliports", () => {
    const [msp, short] = airportsFromOurAirports({ airports: airportsCsv, runways: runwaysCsv });
    expect(msp.code).toBe("KMSP");
    expect(msp.aliases).toEqual(["MSP"]);
    expect(msp.runways.map(runway => runway.label).sort()).toEqual(["17", "35"]);
    expect(short.runways).toEqual([]);
    const south = msp.runways.find(runway => runway.label === "17")!;
    expect(south.elevationMeters).toBeCloseTo(840 * 0.3048, 3);
    expect(distance(south.start, { latDeg: 44.87, lonDeg: -93.22 })).toBeCloseTo(1000 * 0.3048, 0);
    expect(south.lengthMeters).toBeGreaterThan(200);
    expect(south.lengthMeters).toBeLessThan(8000 * 0.3048);
  });

  it("lets a NASR threshold replace the OurAirports end for the same airport", () => {
    const parsed = airportsFromOurAirports({ airports: airportsCsv, runways: runwaysCsv });
    const [msp] = applyNasr(parsed, runwaysFromNasr(nasrEnds, nasrRunways));
    const south = msp.runways.find(runway => runway.label === "17")!;
    expect(south.start.latDeg).toBeCloseTo(44.872, 5);
    expect(south.id).toBe("KMSP:17");
  });

  it("round-trips a packed tile, records gzip stats, tilePaths & provenance, and finds KMSP from MSP", () => {
    const packed = packAirports(
      airportsFromOurAirports({ airports: airportsCsv, runways: runwaysCsv }),
      [{ name: "OurAirports", note: "fixture", license: "Public Domain", date: "2026-12-05", sha256: "abc123" }],
      { generatedAt: "2026-12-05T00:00:00.000Z" },
    );
    expect(packed.manifest.airportCount).toBe(1);
    expect(packed.tiles.size).toBe(1);
    expect(packed.manifest.compressedIndexBytes).toBeGreaterThan(0);
    expect(packed.manifest.compressedTileBytes.min).toBeGreaterThan(0);
    expect(packed.manifest.tilePaths).toEqual([...packed.tiles.keys()].sort());
    expect(packed.manifest.sources[0].license).toBe("Public Domain");
    expect(packed.manifest.generatedAt).toBe("2026-12-05T00:00:00.000Z");

    const index = decodeIndex(packed.index);
    const hit = lookupCode(index, "msp");
    expect(hit?.code).toBe("MSP");
    const tile = decodeTile(packed.tiles.values().next().value!);
    expect(tile.z).toBe(hit?.z);
    expect(tile.airports[0].runways).toHaveLength(2);
    expect(tile.airports[0].code).toBe("KMSP");
  });
});
