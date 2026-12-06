/** Browser-safe entry: reading, adapters and types. Packing needs Node and lives in `@foss-earth/gazetteer/node`. */
export { decodeIndex, decodeTile, encodeIndex, encodeTile, lookupCode } from "./codec.js";
export { airportsFromOurAirports } from "./ourairports.js";
export { applyNasr, runwaysFromNasr } from "./nasr.js";
export { tilePath, tileXY } from "./mercator.js";
export {
  decodeGnisTile,
  encodeGnisTile,
  GNIS_BINARY_MAGIC,
  GNIS_CATEGORY_NAMES,
  parseGnisPipeDelimited,
  type GnisCategory,
  type GnisFeature,
} from "./gnis.js";
export {
  buildPlssTileData,
  decodePlssTile,
  DEFAULT_PLSS_EXTENT,
  encodePlssTile,
  parsePlssGeoJson,
  PLSS_BINARY_MAGIC,
  type PlssLabel,
  type PlssTileData,
  type PlssTownship,
} from "./plss.js";
export type {
  Airport,
  AirportPoint,
  AirportRunway,
  CatalogueManifest,
  CatalogueSource,
  IndexEntry,
  TileAddress,
  TileByteDistribution,
} from "./types.js";
