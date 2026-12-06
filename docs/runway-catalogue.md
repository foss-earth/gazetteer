# Runway catalogue

How the packed airport and runway tiles work. This is the current guide. The place-name index and the drawn vector overlay are not in this package. Their design record is the [geographic catalogue proposal](https://github.com/foss-earth/docs/blob/main/docs/proposals/geographic-place-labels.md).

## Lookup

A code lookup reads [`airports.idx`](https://foss-earth.github.io/gazetteer-data/v1/airports.idx) once, binary-searches the code, then fetches one tile at `v1/tiles/{z}/{x}/{y}.bin`. The flight app's prefix is `https://foss-earth.github.io/gazetteer-data/v1`, in 0SFS `fly/src/flight/location/lookup/searchAirports.ts`.

The index is not bundled into the app. On 2026-12-05, after the first publish, GitHub Pages answered `Access-Control-Allow-Origin: *` and `Cache-Control: max-age=600` for the manifest and for a tile. Pages does not offer custom response headers, so a later publish has to check that the origin header is still present.

`KMSP` and `MSP` both resolve. The published tile is `6/15/23`. Runway 35 is heading 350°, 2,440 m, threshold elevation 254 m. The airport elevation is 256 m. On 2026-12-05 a departure from that runway in the flight app teleported onto the runway.

## Why this replaced Overpass

Flight used to request runway geometry from `overpass-api.de` and aborted at 20 seconds. On the evening of 2026-12-05 a GET of the KMSP runway query returned HTTP 502 in 0.9 seconds, body "This Overpass API server is currently at capacity." A smaller POST, the aerodrome only, returned HTTP 200 in 33.0 seconds. That is already past the client abort. FreeAirportDB still returned an elevation and nearby airports, and no runway geometry. Nominatim still resolved the aerodrome.

Flight now uses this catalogue for runways. Place text still goes to Nominatim. Nearby airports still come from FreeAirportDB. An elevation missing from the tile still falls back to FreeAirportDB. The globe copy in [engine `searchAirports.ts`](https://github.com/foss-earth/engine/blob/main/src/location/provider/searchAirports.ts) still calls Overpass.

## Sources

OurAirports `airports.csv` and `runways.csv`, public domain. The packer keeps large, medium, and small airports. It drops closed surfaces, water, and anything shorter than 200 m after the displaced threshold is removed. Each end moves inward by that end's displaced threshold, and the stored length is the distance between those thresholds. Both directions of a surface are stored. Heading comes from the source, or from the bearing when the source has none. Earth radius is 6,371,008.8 m, the same sphere the flight spawn uses.

FAA NASR `APT_RWY.csv` and `APT_RWY_END.csv` replace the OurAirports runways when the FAA id matches the ident, IATA, GPS code, local code, or ICAO. The FAA id for Minneapolis–Saint Paul is `MSP`, not `KMSP`. One airport record remains. A displaced-threshold coordinate in NASR is already the landing threshold. Heliports are not packed. An airport with no usable runway is dropped.

The first published pack used the OurAirports airports snapshot dated 2026-11-01 that was already under `0sfs/route/build/sources/`, `runways.csv` downloaded that evening from `https://davidmegginson.github.io/ourairports-data/runways.csv` (the site listed it as modified 2026-12-04), and NASR dated 2026-10-29. Result: 14,579 airports, 46 tiles, index 494,351 bytes. Tile sizes were min 96 bytes, median 27,830, 95th percentile 93,527, max 121,091. The 96-byte tile stayed because folding it into its parent would have passed 128 KiB.

## Bytes

Little-endian. A tile starts with ASCII `GZTL`, version `u8` 1, then `z` `u8`, `x` `u16`, `y` `u16`, and airport count `u16`. Each airport is a `u8` byte-length and UTF-8 code, a `u16` byte-length and UTF-8 name, latitude and longitude as `i32` microdegrees (1e-7 degrees), elevation as `i16` meters (`-32768` means missing), and a `u8` runway count. Each runway is a `u8` byte-length and UTF-8 label, start and end latitude and longitude as `i32` microdegrees, heading as `u16` centidegrees, length as `u16` meters, and elevation as `i16` meters. The reader rebuilds the runway id as `code:label`.

The index starts with ASCII `GZIX`, version `u8` 1, and count `u32`. Entries are sorted by code. Each entry is the code, `z` `u8`, `x` `u16`, `y` `u16`, latitude and longitude as `i32` microdegrees, and elevation as `i16` meters. The same coordinates are how a code that is only an alias finds its airport inside the tile.

Tiles are seeded at zoom 10. A group of children folds into the parent when any child is under 8 KiB and the merged parent is at most 128 KiB. A cell is stored at one zoom, so a lookup does not search both a parent and its children. Empty tiles are not written. `names.idx` is not in this version.

## Where the files live

[foss-earth/gazetteer](https://github.com/foss-earth/gazetteer) is this package: the reader, the packer, and the tests. [foss-earth/gazetteer-data](https://github.com/foss-earth/gazetteer-data) `main` is only a pointer. GitHub Pages serves the `gh-pages` branch at [foss-earth.github.io/gazetteer-data](https://foss-earth.github.io/gazetteer-data/). A rebuild replaces the `v1/` directory as a whole. Do not put the tree on `foss-earth/foss-earth.github.io`. That site's deploy keeps `.gitignore`, `eac-prototype/`, and `examples/`, and replaces everything else.

Source CSVs are downloaded into this repo's gitignored `build/sources/` for a packing run. They are not committed. The published manifest records the source names.

```sh
npm run pack -- --airports airports.csv --runways runways.csv --out build/gazetteer \
  --nasr-ends APT_RWY_END.csv --nasr-runways APT_RWY.csv
```

## What flight does with a runway

The tile stores the thresholds. Flight computes the spawn. Departure is 50 m along the runway from the threshold, less on a short runway, on the ground, paused. Arrival is 5 NM before the threshold on a 3° path, 50 ft above the threshold. Those rules live in 0SFS `fly/src/flight/location/airportGeometry.ts` and are described from the flight side in [0SFS fly `docs/runway-catalogue.md`](https://github.com/0SFS/fly/blob/main/docs/runway-catalogue.md).
