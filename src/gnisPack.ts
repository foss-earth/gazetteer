import { encodeGnisTile, type GnisFeature } from "./gnis.js";
import { tileXY } from "./mercator.js";
import { gzipByteLength, MAX_COMPRESSED_TILE_BYTES, MIN_COMPRESSED_TILE_BYTES } from "./pack.js";

export interface StaticTopoManifest {
  schemaVersion: 1;
  dataset: "usgs-gnis-landforms" | "blm-plss-townships";
  generatedAt: string;
  minZoom: number;
  maxZoom: number;
  featureCount: number;
  tileCount: number;
  tilePaths: string[];
}

export interface PackedGnisCatalogue {
  tiles: Map<string, Uint8Array>;
  manifest: StaticTopoManifest;
}

export interface PackGnisOptions {
  fineZoom?: number;
  minCompressedBytes?: number;
  maxCompressedBytes?: number;
  generatedAt?: string;
}

interface PlacedGnisTile {
  z: number;
  x: number;
  y: number;
  features: GnisFeature[];
}

/**
 * Adaptive quadtree packer for USGS GNIS landforms & hydro names.
 * Places features at `fineZoom` (default z10) and folds sparse siblings up
 * into their parent while staying inside the 16–64 KiB gzipped wire band.
 */
export function packGnisFeatures(
  features: readonly GnisFeature[],
  options: PackGnisOptions = {},
): PackedGnisCatalogue {
  const fineZoom = options.fineZoom ?? 10;
  const minBytes = options.minCompressedBytes ?? MIN_COMPRESSED_TILE_BYTES;
  const maxBytes = options.maxCompressedBytes ?? MAX_COMPRESSED_TILE_BYTES;

  const byKey = new Map<string, PlacedGnisTile>();
  for (const feature of features) {
    const { x, y } = tileXY(feature.latDeg, feature.lonDeg, fineZoom);
    const key = `${fineZoom}/${x}/${y}`;
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = { z: fineZoom, x, y, features: [] };
      byKey.set(key, bucket);
    }
    bucket.features.push(feature);
  }

  let current = [...byKey.values()];
  const sizeCache = new Map<PlacedGnisTile, number>();
  const sizeOf = (tile: PlacedGnisTile): number => {
    const hit = sizeCache.get(tile);
    if (hit !== undefined) return hit;
    const bytes = gzipByteLength(encodeGnisTile(tile.features));
    sizeCache.set(tile, bytes);
    return bytes;
  };

  for (let z = fineZoom; z > 4; z--) {
    const here = current.filter(t => t.z === z);
    const rest = current.filter(t => t.z !== z);
    const groups = new Map<string, PlacedGnisTile[]>();
    for (const tile of here) {
      const pKey = `${z - 1}/${tile.x >> 1}/${tile.y >> 1}`;
      const list = groups.get(pKey) ?? [];
      list.push(tile);
      groups.set(pKey, list);
    }
    const next: PlacedGnisTile[] = [];
    for (const [pKey, children] of groups) {
      const [pz, px, py] = pKey.split("/").map(Number);
      const merged: PlacedGnisTile = {
        z: pz,
        x: px,
        y: py,
        features: children.flatMap(c => c.features),
      };
      const anySmall = children.some(c => sizeOf(c) < minBytes);
      if (anySmall && sizeOf(merged) <= maxBytes) next.push(merged);
      else next.push(...children);
    }
    current = [...rest, ...next];
  }

  const tiles = new Map<string, Uint8Array>();
  let minZoom = Infinity;
  let maxZoom = 0;
  for (const tile of current) {
    const relPath = `${tile.z}/${tile.x}/${tile.y}.bin`;
    tiles.set(relPath, encodeGnisTile(tile.features));
    if (tile.z < minZoom) minZoom = tile.z;
    if (tile.z > maxZoom) maxZoom = tile.z;
  }
  const tilePaths = [...tiles.keys()].sort();
  return {
    tiles,
    manifest: {
      schemaVersion: 1,
      dataset: "usgs-gnis-landforms",
      generatedAt: options.generatedAt ?? new Date().toISOString(),
      minZoom: tilePaths.length > 0 ? minZoom : 0,
      maxZoom: tilePaths.length > 0 ? maxZoom : 0,
      featureCount: features.length,
      tileCount: tilePaths.length,
      tilePaths,
    },
  };
}
