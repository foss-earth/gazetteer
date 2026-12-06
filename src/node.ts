/** Node-only entry: packing measures gzip bytes with `node:zlib`, which a browser bundle cannot load. */
export * from "./index.js";
export {
  FINE_ZOOM,
  gzipByteLength,
  MAX_COMPRESSED_TILE_BYTES,
  MAX_TILE_BYTES,
  MIN_COMPRESSED_TILE_BYTES,
  MIN_TILE_BYTES,
  packAirports,
  placeAirports,
  type PackOptions,
  type PackedCatalogue,
} from "./pack.js";
