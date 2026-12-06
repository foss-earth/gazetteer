/** Browser-safe entry: reading, adapters and types. Packing needs Node and lives in `@foss-earth/gazetteer/node`. */
export { decodeIndex, decodeTile, encodeIndex, encodeTile, lookupCode } from "./codec.js";
export { airportsFromOurAirports } from "./ourairports.js";
export { applyNasr, runwaysFromNasr } from "./nasr.js";
export { tilePath, tileXY } from "./mercator.js";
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
