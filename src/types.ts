/** The flight's airport record. Field names match FOSS Earth's `Airport`. */
export interface AirportPoint {
  latDeg: number;
  lonDeg: number;
}

export interface AirportRunway {
  id: string;
  label: string;
  start: AirportPoint;
  end: AirportPoint;
  headingDeg: number;
  lengthMeters: number;
  elevationMeters?: number;
}

export interface Airport {
  code: string;
  name: string;
  latDeg: number;
  lonDeg: number;
  elevationMeters?: number;
  /** Present when this record came from a tile that carries thresholds. */
  runways: AirportRunway[];
  /** Extra lookup keys (IATA, local id) that point at this airport. */
  aliases?: readonly string[];
}

export interface TileAddress {
  z: number;
  x: number;
  y: number;
}

export interface IndexEntry extends TileAddress {
  code: string;
  latDeg: number;
  lonDeg: number;
  elevationMeters?: number;
}

export interface CatalogueSource {
  name: string;
  note: string;
  url?: string;
  license?: string;
  date?: string;
  sha256?: string;
}

export interface TileByteDistribution {
  min: number;
  median: number;
  p95: number;
  max: number;
}

export interface CatalogueManifest {
  schema: 1;
  tileCount: number;
  airportCount: number;
  indexBytes: number;
  /** Gzip-compressed wire size of `airports.idx`. */
  compressedIndexBytes: number;
  /** Uncompressed binary tile size distribution. */
  tileBytes: TileByteDistribution;
  /** Gzip-compressed wire tile size distribution (targeting the 16–64 KiB band). */
  compressedTileBytes: TileByteDistribution;
  /** Sorted relative tile paths present in `tiles/` so clients never probe missing tiles with 404s. */
  tilePaths: readonly string[];
  /** ISO-8601 build timestamp when generated via CLI. */
  generatedAt?: string;
  sources: readonly CatalogueSource[];
}
