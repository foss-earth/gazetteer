import { encodeIndex, encodeTile } from "./codec.js";
import { tilePath, tileXY } from "./mercator.js";
import type { Airport, CatalogueManifest, IndexEntry, TileAddress } from "./types.js";

/** Finest zoom before small tiles fold into their parent. */
export const FINE_ZOOM = 10;
/** A child under this size folds upward. Above the maximum, children stay put. */
export const MIN_TILE_BYTES = 8 * 1024;
export const MAX_TILE_BYTES = 128 * 1024;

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

function tileBytes(placed: Placed): number {
  return encodeTile(placed.z, placed.x, placed.y, placed.airports).length;
}

/**
 * Fold every sibling group into its parent when any sibling is under 8 KiB and
 * the parent stays under 128 KiB. A cell is entirely at one zoom, so a lookup
 * never has to search both a parent and its children.
 */
export function placeAirports(airports: readonly Airport[]): Placed[] {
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
      const anySmall = children.some(child => tileBytes(child) < MIN_TILE_BYTES);
      if (anySmall && tileBytes(merged) <= MAX_TILE_BYTES) next.push(merged);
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

export function packAirports(airports: readonly Airport[], sources: CatalogueManifest["sources"] = []): PackedCatalogue {
  const kept = airports.filter(airport => airport.runways.length > 0);
  const placed = placeAirports(kept);
  const tiles = new Map<string, Uint8Array>();
  const located = new Map<string, TileAddress>();
  const sizes: number[] = [];
  for (const tile of placed) {
    const bytes = encodeTile(tile.z, tile.x, tile.y, tile.airports);
    tiles.set(tilePath(tile.z, tile.x, tile.y), bytes);
    sizes.push(bytes.length);
    for (const airport of tile.airports) located.set(airport.code, tile);
  }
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
  const sorted = [...sizes].sort((a, b) => a - b);
  const manifest: CatalogueManifest = {
    schema: 1,
    tileCount: tiles.size,
    airportCount: kept.length,
    indexBytes: index.length,
    tileBytes: {
      min: sorted[0] ?? 0,
      median: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      max: sorted[sorted.length - 1] ?? 0,
    },
    sources,
  };
  return { tiles, index, manifest };
}
