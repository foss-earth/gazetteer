import { describe, expect, it } from "vitest";
import { decodeGnisTile, encodeGnisTile, parseGnisPipeDelimited } from "./gnis.js";
import { packGnisFeatures } from "./gnisPack.js";
import { buildPlssTileData, decodePlssTile, encodePlssTile, parsePlssGeoJson } from "./plss.js";
import { packPlssTownships } from "./plssPack.js";

describe("USGS GNIS landform parser, FEGN codec & packer", () => {
  it("parses pipe-delimited GNIS rows, filters physical/hydro classes, and round-trips FEGN v1", () => {
    const sample = [
      "FEATURE_ID|FEATURE_NAME|FEATURE_CLASS|STATE_ALPHA|PRIM_LAT_DEC|PRIM_LONG_DEC|ELEV_IN_M",
      "1|Mount Rainier|Summit|WA|46.8523|-121.7603|4392",
      "2|Grand Canyon|Canyon|AZ|36.0544|-112.1401|2000",
      "3|Cedar Creek|Stream|MN|45.40|-93.20|",
      "4|Downtown Post Office|Post Office|WA|47.61|-122.33|50",
    ].join("\n");

    const parsed = parseGnisPipeDelimited(sample);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      name: "Mount Rainier",
      category: "summit",
      elevationMeters: 4392,
    });
    expect(parsed[0].rank).toBeLessThanOrEqual(2);
    expect(parsed[2]).toMatchObject({
      name: "Cedar Creek",
      category: "stream",
      elevationMeters: null,
    });

    const bytes = encodeGnisTile(parsed);
    expect(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])).toBe("FEGN");
    const decoded = decodeGnisTile(bytes);
    expect(decoded).toHaveLength(3);
    const rainier = decoded.find(f => f.name === "Mount Rainier");
    expect(rainier?.category).toBe("summit");
    expect(rainier?.elevationMeters).toBe(4392);
    expect(rainier?.latDeg).toBeCloseTo(46.8523, 3);
    expect(rainier?.lonDeg).toBeCloseTo(-121.7603, 3);

    const packed = packGnisFeatures(parsed, { generatedAt: "2026-12-06T00:00:00Z" });
    expect(packed.manifest.dataset).toBe("usgs-gnis-landforms");
    expect(packed.manifest.featureCount).toBe(3);
    expect(packed.manifest.tilePaths.length).toBeGreaterThan(0);
    expect(packed.tiles.size).toBe(packed.manifest.tilePaths.length);
  });
});

describe("BLM PLSS Township/Range GeoJSON parser, FEPL codec & packer", () => {
  it("parses GeoJSON townships, projects to tile coords, and round-trips FEPL v1", () => {
    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { TWNSHPLAB: "T29N R24W", STATEABBR: "MN" },
          geometry: {
            type: "Polygon",
            coordinates: [[
              [-93.30, 44.95],
              [-93.20, 44.95],
              [-93.20, 45.02],
              [-93.30, 45.02],
              [-93.30, 44.95],
            ]],
          },
        },
      ],
    };

    const townships = parsePlssGeoJson(geojson);
    expect(townships).toHaveLength(1);
    expect(townships[0].label).toBe("T29N R24W");

    const packed = packPlssTownships(townships, { zoom: 9, generatedAt: "2026-12-06T00:00:00Z" });
    expect(packed.manifest.dataset).toBe("blm-plss-townships");
    expect(packed.manifest.tileCount).toBeGreaterThan(0);

    const firstBytes = [...packed.tiles.values()][0];
    expect(String.fromCharCode(firstBytes[0], firstBytes[1], firstBytes[2], firstBytes[3])).toBe("FEPL");
    const decoded = decodePlssTile(firstBytes);
    expect(decoded.lines.length).toBeGreaterThan(0);
    expect(decoded.labels.some(l => l.text === "T29N R24W")).toBe(true);

    const built = buildPlssTileData(9, 123, 183, townships);
    const redecoded = decodePlssTile(encodePlssTile(built));
    expect(redecoded.extent).toBe(4096);
    expect(redecoded.lines.length).toBe(built.lines.length);
  });
});
