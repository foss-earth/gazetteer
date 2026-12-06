/**
 * Browser-safe BLM Public Land Survey System (PLSS) Township/Range GeoJSON
 * parser and compact `FEPL` v1 binary encoder/decoder. Matches
 * `foss-earth/engine/src/vector/staticTopoClient.ts`.
 */
export const PLSS_BINARY_MAGIC = "FEPL";
export const DEFAULT_PLSS_EXTENT = 4096;

export interface PlssTownship {
  /** Short Township/Range label such as `"T115N R21W"`. */
  label: string;
  /** Exterior rings as arrays of `[lonDeg, latDeg]` pairs. */
  rings: Array<Array<readonly [number, number]>>;
  centroidLonDeg: number;
  centroidLatDeg: number;
}

export interface PlssLabel {
  x: number;
  y: number;
  text: string;
}

export interface PlssTileData {
  extent: number;
  lines: Int16Array[];
  labels: PlssLabel[];
}

interface GeoJsonFeatureCollection {
  type?: string;
  features?: Array<{
    properties?: Record<string, unknown> | null;
    geometry?: {
      type?: string;
      coordinates?: unknown;
    } | null;
  }>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

function readStringProp(props: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function formatPlssLabel(props: Record<string, unknown>): string {
  const direct = readStringProp(props, "TWNSHPLAB", "twnshplab", "LABEL", "label", "PLSSID");
  if (direct) return direct;
  const twn = readStringProp(props, "TWNSHPNO", "twnshpno");
  const tDir = readStringProp(props, "TWNSHPDIR", "twnshpdir");
  const rng = readStringProp(props, "RANGENO", "rangeno");
  const rDir = readStringProp(props, "RANGEDIR", "rangedir");
  if (twn && rng) return `T${twn}${tDir} R${rng}${rDir}`;
  return "";
}

function asRingCoords(raw: unknown): Array<readonly [number, number]> {
  if (!Array.isArray(raw)) return [];
  const out: Array<readonly [number, number]> = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    out.push([lon, lat] as const);
  }
  return out.length >= 3 ? out : [];
}

/** Parse a BLM PLSS Township/Range GeoJSON FeatureCollection into township outlines and centroids. */
export function parsePlssGeoJson(input: string | GeoJsonFeatureCollection): PlssTownship[] {
  const parsed: GeoJsonFeatureCollection = typeof input === "string"
    ? (JSON.parse(input) as GeoJsonFeatureCollection)
    : input;
  if (!Array.isArray(parsed.features)) return [];

  const townships: PlssTownship[] = [];
  for (const feature of parsed.features) {
    const geom = feature.geometry;
    if (!geom || !geom.coordinates) continue;
    const props = feature.properties ?? {};
    const label = formatPlssLabel(props);
    const rings: Array<Array<readonly [number, number]>> = [];
    if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
      const outer = asRingCoords(geom.coordinates[0]);
      if (outer.length >= 3) rings.push(outer);
    } else if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates) {
        if (!Array.isArray(poly)) continue;
        const outer = asRingCoords(poly[0]);
        if (outer.length >= 3) rings.push(outer);
      }
    }
    if (rings.length === 0) continue;

    let sumLon = 0;
    let sumLat = 0;
    let count = 0;
    const primary = rings[0];
    for (let i = 0; i < primary.length; i++) {
      sumLon += primary[i][0];
      sumLat += primary[i][1];
      count += 1;
    }
    townships.push({
      label,
      rings,
      centroidLonDeg: sumLon / Math.max(1, count),
      centroidLatDeg: sumLat / Math.max(1, count),
    });
  }
  return townships;
}

function projectToTileLocal(
  lonDeg: number,
  latDeg: number,
  z: number,
  tileX: number,
  tileY: number,
  extent: number,
): [number, number] {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, latDeg));
  const latRad = (clampedLat * Math.PI) / 180;
  const gx = ((lonDeg + 180) / 360) * n;
  const gy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x = Math.max(-32767, Math.min(32767, Math.round((gx - tileX) * extent)));
  const y = Math.max(-32767, Math.min(32767, Math.round((gy - tileY) * extent)));
  return [x, y];
}

/** Build tile-local quantized PLSS geometry and labels for a tile `(z, x, y)`. */
export function buildPlssTileData(
  z: number,
  tileX: number,
  tileY: number,
  townships: readonly PlssTownship[],
  extent = DEFAULT_PLSS_EXTENT,
): PlssTileData {
  const lines: Int16Array[] = [];
  const labels: PlssLabel[] = [];
  for (const township of townships) {
    for (const ring of township.rings) {
      if (ring.length < 2) continue;
      const coords = new Int16Array(ring.length * 2);
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = projectToTileLocal(ring[i][0], ring[i][1], z, tileX, tileY, extent);
        coords[i * 2] = x;
        coords[i * 2 + 1] = y;
      }
      lines.push(coords);
    }
    if (township.label) {
      const [cx, cy] = projectToTileLocal(township.centroidLonDeg, township.centroidLatDeg, z, tileX, tileY, extent);
      if (cx >= 0 && cx <= extent && cy >= 0 && cy <= extent) {
        labels.push({ x: cx, y: cy, text: township.label });
      }
    }
  }
  return { extent, lines, labels };
}

/** Encode PLSS tile data into compact little-endian `FEPL` v1 binary tile bytes. */
export function encodePlssTile(data: PlssTileData): Uint8Array {
  let lineBytes = 0;
  const validLines = data.lines.filter(l => l.length >= 4);
  for (const line of validLines) {
    lineBytes += 2 + line.length * 2;
  }

  const encodedLabels: Uint8Array[] = [];
  const labelOffsets: number[] = [];
  let strTotal = 0;
  for (const label of data.labels) {
    const encoded = textEncoder.encode(label.text);
    labelOffsets.push(strTotal);
    encodedLabels.push(encoded);
    strTotal += encoded.byteLength;
  }

  const totalBytes = 16 + lineBytes + 4 + strTotal + data.labels.length * 12;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x46; // 'F'
  out[1] = 0x45; // 'E'
  out[2] = 0x50; // 'P'
  out[3] = 0x4c; // 'L'
  view.setUint16(4, 1, true);
  view.setUint16(6, data.extent || DEFAULT_PLSS_EXTENT, true);
  view.setUint32(8, validLines.length, true);
  view.setUint32(12, data.labels.length, true);

  let pos = 16;
  for (const line of validLines) {
    const ptCount = Math.floor(line.length / 2);
    view.setUint16(pos, ptCount, true);
    pos += 2;
    for (let i = 0; i < ptCount * 2; i++) {
      view.setInt16(pos, line[i], true);
      pos += 2;
    }
  }

  view.setUint32(pos, strTotal, true);
  pos += 4;
  for (const str of encodedLabels) {
    out.set(str, pos);
    pos += str.byteLength;
  }
  for (let i = 0; i < data.labels.length; i++) {
    const label = data.labels[i];
    view.setInt16(pos, label.x, true);
    view.setInt16(pos + 2, label.y, true);
    view.setUint32(pos + 4, labelOffsets[i], true);
    view.setUint16(pos + 8, encodedLabels[i].byteLength, true);
    view.setUint16(pos + 10, 0, true);
    pos += 12;
  }
  return out;
}

/** Decode `FEPL` v1 binary tile bytes back into PLSS polylines and labels. */
export function decodePlssTile(bytes: Uint8Array): PlssTileData {
  if (bytes.byteLength < 16) return { extent: DEFAULT_PLSS_EXTENT, lines: [], labels: [] };
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== PLSS_BINARY_MAGIC) return { extent: DEFAULT_PLSS_EXTENT, lines: [], labels: [] };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(4, true) !== 1) return { extent: DEFAULT_PLSS_EXTENT, lines: [], labels: [] };
  const extent = view.getUint16(6, true) || DEFAULT_PLSS_EXTENT;
  const lineCount = view.getUint32(8, true);
  const labelCount = view.getUint32(12, true);

  let pos = 16;
  const lines: Int16Array[] = [];
  for (let i = 0; i < lineCount; i++) {
    if (pos + 2 > bytes.byteLength) break;
    const ptCount = view.getUint16(pos, true);
    pos += 2;
    if (pos + ptCount * 4 > bytes.byteLength) break;
    const line = new Int16Array(ptCount * 2);
    for (let j = 0; j < ptCount * 2; j++) {
      line[j] = view.getInt16(pos + j * 2, true);
    }
    pos += ptCount * 4;
    if (ptCount >= 2) lines.push(line);
  }

  const labels: PlssLabel[] = [];
  if (pos + 4 <= bytes.byteLength) {
    const strByteLen = view.getUint32(pos, true);
    pos += 4;
    if (pos + strByteLen <= bytes.byteLength) {
      const strBytes = bytes.subarray(pos, pos + strByteLen);
      pos += strByteLen;
      for (let i = 0; i < labelCount; i++) {
        if (pos + 12 > bytes.byteLength) break;
        const x = view.getInt16(pos, true);
        const y = view.getInt16(pos + 2, true);
        const textOffset = view.getUint32(pos + 4, true);
        const textLength = view.getUint16(pos + 8, true);
        pos += 12;
        if (textOffset + textLength > strBytes.byteLength) continue;
        const text = textDecoder.decode(strBytes.subarray(textOffset, textOffset + textLength));
        if (text) labels.push({ x, y, text });
      }
    }
  }
  return { extent, lines, labels };
}
