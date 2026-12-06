import { gzipSync } from "node:zlib";
import { encodeIndex, encodeTile } from "./codec.js";
import { tilePath, tileXY } from "./mercator.js";
import type { Airport, CatalogueManifest, IndexEntry, TileAddress, TileByteDistribution } from "./types.js";

/** Finest zoom before small tiles fold into their parent. */
export const FINE_ZOOM = 10;
/** Uncompressed fold thresholds (when `measureCompressed` is false). */
export const MIN_TILE_BYTES = 8 * 1024;
export const MAX_TILE_BYTES = 128 * 1024;
/** Gzip-compressed wire fold thresholds targeting the 16–64 KiB compressed band. */
export const MIN_COMPRESSED_TILE_BYTES = 16 * 1024;
export const MAX_COMPRESSED_TILE_BYTES = 64 * 1024;

export interface PackOptions {
  /** Measure gzipped wire bytes when folding tiles (default: true). */
  measureCompressed?: boolean;
  /** Override minimum fold threshold in bytes. */
  minTileBytes?: number;
  /** Override maximum merged parent threshold in bytes. */
  maxTileBytes?: number;
  /** Optional ISO-8601 build timestamp recorded in `manifest.json`. */
  generatedAt?: string;
}

interface Placed extends TileAddress {
  airports: Airport[];
}

export interface PackedCatalogue {
  tiles: Map<string, Uint8Array>;
  index: Uint8Array;
  manifest: CatalogueManifest;
}

function groupAt(airports: readonly Airport[], z: number): Placed[] {
  const tiles = new Map<string, Placed>();
  for (const airport of airports) {
    const { x, y } = tileXY(airport.latDeg, airport.lonDeg, z);
    const key = `${z}/${x}/${y}`;
    const placed = tiles.get(key) ?? { z, x, y, airports: [] };
    placed.airports.push(airport);
    tiles.set(key, placed);
  }
  return [...tiles.values()];
}

export function gzipByteLength(bytes: Uint8Array): number {
  return gzipSync(bytes, { level: 6 }).byteLength;
}

function measurePlacedBytes(placed: Placed, compressed: boolean): number {
  const raw = encodeTile(placed.z, placed.x, placed.y, placed.airports);
  return compressed ? gzipByteLength(raw) : raw.length;
}

/**
 * Fold every sibling group into its parent when any sibling is under the
 * minimum band threshold and the merged parent stays under the maximum band
 * threshold. Measures gzip-compressed wire bytes by default to match static
 * CDN/Pages delivery (`Content-Encoding: gzip`).
 */
export function placeAirports(airports: readonly Airport[], options: PackOptions = {}): Placed[] {
  const compressed = options.measureCompressed ?? true;
  const minBytes = options.minTileBytes ?? (compressed ? MIN_COMPRESSED_TILE_BYTES : MIN_TILE_BYTES);
  const maxBytes = options.maxTileBytes ?? (compressed ? MAX_COMPRESSED_TILE_BYTES : MAX_TILE_BYTES);
  const sizeCache = new Map<Placed, number>();
  const sizeOf = (tile: Placed): number => {
    const hit = sizeCache.get(tile);
    if (hit !== undefined) return hit;
    const measured = measurePlacedBytes(tile, compressed);
    sizeCache.set(tile, measured);
    return measured;
  };

  let current = groupAt(airports, FINE_ZOOM);
  for (let z = FINE_ZOOM; z > 0; z--) {
    const here = current.filter(tile => tile.z === z);
    const rest = current.filter(tile => tile.z !== z);
    const groups = new Map<string, Placed[]>();
    for (const tile of here) {
      const key = `${z - 1}/${tile.x >> 1}/${tile.y >> 1}`;
      const list = groups.get(key) ?? [];
      list.push(tile);
      groups.set(key, list);
    }
    const next: Placed[] = [];
    for (const [key, children] of groups) {
      const [pz, px, py] = key.split("/").map(Number);
      const merged: Placed = { z: pz, x: px, y: py, airports: children.flatMap(child => child.airports) };
      const anySmall = children.some(child => sizeOf(child) < minBytes);
      if (anySmall && sizeOf(merged) <= maxBytes) next.push(merged);
      else next.push(...children);
    }
    current = [...rest, ...next];
  }
  return current;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index];
}

function distribution(values: readonly number[]): TileByteDistribution {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: sorted[0] ?? 0,
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

export function packAirports(
  airports: readonly Airport[],
  sources: CatalogueManifest["sources"] = [],
  options: PackOptions = {},
): PackedCatalogue {
  const kept = airports.filter(airport => airport.runways.length > 0);
  const placed = placeAirports(kept, options);
  const tiles = new Map<string, Uint8Array>();
  const located = new Map<string, TileAddress>();
  const rawSizes: number[] = [];
  const compressedSizes: number[] = [];
  const tilePaths: string[] = [];

  for (const tile of placed) {
    const bytes = encodeTile(tile.z, tile.x, tile.y, tile.airports);
    const relPath = tilePath(tile.z, tile.x, tile.y);
    tiles.set(relPath, bytes);
    tilePaths.push(relPath);
    rawSizes.push(bytes.length);
    compressedSizes.push(gzipByteLength(bytes));
    for (const airport of tile.airports) located.set(airport.code, tile);
  }
  tilePaths.sort();

  const claimed = new Set<string>();
  const entries: IndexEntry[] = [];
  for (const airport of kept) {
    const tile = located.get(airport.code);
    if (!tile) continue;
    for (const code of [airport.code, ...(airport.aliases ?? [])]) {
      if (claimed.has(code)) continue;
      claimed.add(code);
      entries.push({
        code,
        ...tile,
        latDeg: airport.latDeg,
        lonDeg: airport.lonDeg,
        elevationMeters: airport.elevationMeters,
      });
    }
  }
  const index = encodeIndex(entries);
  const manifest: CatalogueManifest = {
    schema: 1,
    tileCount: tiles.size,
    airportCount: kept.length,
    indexBytes: index.length,
    compressedIndexBytes: gzipByteLength(index),
    tileBytes: distribution(rawSizes),
    compressedTileBytes: distribution(compressedSizes),
    tilePaths,
    ...(options.generatedAt ? { generatedAt: options.generatedAt } : {}),
    sources,
  };
  return { tiles, index, manifest };
}
