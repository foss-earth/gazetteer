# foss-earth/gazetteer

Packs airport and runway records into static tiles and reads them back. Drawn
labels, roads, buildings, and points of interest stay in the engine vector
overlay. This package does not fetch Overpass.

The current guide is [docs/runway-catalogue.md](docs/runway-catalogue.md): the byte layout, the first published pack, and what flight still asks of Nominatim and FreeAirportDB.

## Sources

`airportsFromOurAirports` keeps large, medium, and small airports. It drops
closed, water, and sub-200 m surfaces, and moves each end in by that end's
displaced threshold. `runwaysFromNasr` supplies FAA thresholds; `applyNasr`
uses them when the FAA id matches the ident or an alias such as `MSP`.

## Pack

```sh
npm run pack -- --airports airports.csv --runways runways.csv --out build/gazetteer \
  --nasr-ends APT_RWY_END.csv --nasr-runways APT_RWY.csv
```

The tree is `v1/manifest.json`, `v1/airports.idx`, and `v1/tiles/{z}/{x}/{y}.bin`.
Tiles are little-endian. `GZTL` is a tile and `GZIX` is the code index. A code
lookup is one index hit plus one tile. GitHub Pages serves the current tree at
[foss-earth.github.io/gazetteer-data](https://foss-earth.github.io/gazetteer-data/).
The files live on the `gh-pages` branch of
[foss-earth/gazetteer-data](https://github.com/foss-earth/gazetteer-data), not in this repository.

Small tiles fold into their parent while the parent stays under 128 KiB, and a
parent cell is stored at one zoom so a lookup does not search both.
