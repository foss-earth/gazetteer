import { tileXY } from "./mercator.js";
import { buildPlssTileData, encodePlssTile, type PlssTownship } from "./plss.js";
import type { StaticTopoManifest } from "./gnisPack.js";

export interface PackedPlssCatalogue {
  tiles: Map<string, Uint8Array>;
  manifest: StaticTopoManifest;
}

export interface PackPlssOptions {
  /** Target Web Mercator tile zoom for PLSS Township/Range tiles (default: z9). */
  zoom?: number;
  generatedAt?: string;
}

/**
 * Tile BLM PLSS Township/Range polygons into fixed-zoom `FEPL` v1 binary tiles
 * plus a zero-404 `manifest.json` index.
 */
export function packPlssTownships(
  townships: readonly PlssTownship[],
  options: PackPlssOptions = {},
): PackedPlssCatalogue {
  const zoom = options.zoom ?? 9;
  const grouped = new Map<string, { x: number; y: number; townships: PlssTownship[] }>();

  for (const township of townships) {
    const touched = new Set<string>();
    const addCorner = (lonDeg: number, latDeg: number): void => {
      const { x, y } = tileXY(latDeg, lonDeg, zoom);
      const key = `${x}/${y}`;
      if (touched.has(key)) return;
      touched.add(key);
      let entry = grouped.get(key);
      if (!entry) {
        entry = { x, y, townships: [] };
        grouped.set(key, entry);
      }
      entry.townships.push(township);
    };
    addCorner(township.centroidLonDeg, township.centroidLatDeg);
    for (const ring of township.rings) {
      for (const [lon, lat] of ring) addCorner(lon, lat);
    }
  }

  const tiles = new Map<string, Uint8Array>();
  for (const entry of grouped.values()) {
    const data = buildPlssTileData(zoom, entry.x, entry.y, entry.townships);
    if (data.lines.length === 0 && data.labels.length === 0) continue;
    const relPath = `${zoom}/${entry.x}/${entry.y}.bin`;
    tiles.set(relPath, encodePlssTile(data));
  }

  const tilePaths = [...tiles.keys()].sort();
  return {
    tiles,
    manifest: {
      schemaVersion: 1,
      dataset: "blm-plss-townships",
      generatedAt: options.generatedAt ?? new Date().toISOString(),
      minZoom: tilePaths.length > 0 ? zoom : 0,
      maxZoom: tilePaths.length > 0 ? zoom : 0,
      featureCount: townships.length,
      tileCount: tilePaths.length,
      tilePaths,
    },
  };
}
