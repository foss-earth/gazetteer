/**
 * Browser-safe USGS GNIS Domestic Names parser and compact `FEGN` v1 binary
 * encoder/decoder. Matches `foss-earth/engine/src/vector/staticTopoClient.ts`.
 */
export const GNIS_BINARY_MAGIC = "FEGN";

export const GNIS_CATEGORY_NAMES = [
  "summit",
  "ridge",
  "valley",
  "canyon",
  "cape",
  "island",
  "water",
  "stream",
  "spring",
  "waterfall",
  "glacier",
  "other",
] as const;

export type GnisCategory = (typeof GNIS_CATEGORY_NAMES)[number];

export interface GnisFeature {
  lonDeg: number;
  latDeg: number;
  name: string;
  category: GnisCategory;
  /** Cartographic prominence rank (`1` = most prominent, `20` = local detail). */
  rank: number;
  /** Elevation in metres when known, otherwise `null`. */
  elevationMeters: number | null;
}

const GNIS_CLASS_MAP: Readonly<Record<string, { category: GnisCategory; baseRank: number }>> = {
  summit: { category: "summit", baseRank: 4 },
  ridge: { category: "ridge", baseRank: 6 },
  range: { category: "ridge", baseRank: 3 },
  valley: { category: "valley", baseRank: 6 },
  basin: { category: "valley", baseRank: 7 },
  gap: { category: "valley", baseRank: 8 },
  bench: { category: "valley", baseRank: 11 },
  flat: { category: "valley", baseRank: 11 },
  plain: { category: "valley", baseRank: 8 },
  slope: { category: "ridge", baseRank: 10 },
  canyon: { category: "canyon", baseRank: 5 },
  arroyo: { category: "canyon", baseRank: 11 },
  cliff: { category: "canyon", baseRank: 8 },
  crater: { category: "canyon", baseRank: 6 },
  pillar: { category: "summit", baseRank: 9 },
  arch: { category: "canyon", baseRank: 8 },
  cape: { category: "cape", baseRank: 6 },
  bar: { category: "cape", baseRank: 11 },
  beach: { category: "cape", baseRank: 9 },
  island: { category: "island", baseRank: 5 },
  lake: { category: "water", baseRank: 5 },
  reservoir: { category: "water", baseRank: 6 },
  bay: { category: "water", baseRank: 5 },
  swamp: { category: "water", baseRank: 9 },
  sea: { category: "water", baseRank: 2 },
  stream: { category: "stream", baseRank: 8 },
  channel: { category: "stream", baseRank: 8 },
  canal: { category: "stream", baseRank: 9 },
  spring: { category: "spring", baseRank: 11 },
  falls: { category: "waterfall", baseRank: 7 },
  rapids: { category: "waterfall", baseRank: 9 },
  glacier: { category: "glacier", baseRank: 5 },
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

function categoryIndex(category: GnisCategory): number {
  const idx = GNIS_CATEGORY_NAMES.indexOf(category);
  return idx >= 0 ? idx : GNIS_CATEGORY_NAMES.length - 1;
}

/**
 * Parse a USGS GNIS pipe-delimited text file (`DomesticNames_National_Text.txt`
 * or state extracts) and retain physical landforms and hydrographic features.
 */
export function parseGnisPipeDelimited(text: string): GnisFeature[] {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return [];
  const headerLine = lines[0].replace(/^\uFEFF/, "");
  const headers = headerLine.split("|").map(col => col.trim().toLowerCase());
  const col = (...names: string[]): number => {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const nameIdx = col("feature_name", "name");
  const classIdx = col("feature_class", "class");
  const latIdx = col("prim_lat_dec", "primary_latitude_dec", "lat");
  const lonIdx = col("prim_long_dec", "primary_longitude_dec", "lon");
  const elevIdx = col("elev_in_m", "elevation_in_meters", "elev_m");
  if (nameIdx < 0 || classIdx < 0 || latIdx < 0 || lonIdx < 0) return [];

  const features: GnisFeature[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const parts = line.split("|");
    const rawClass = (parts[classIdx] ?? "").trim().toLowerCase();
    const mapped = GNIS_CLASS_MAP[rawClass];
    if (!mapped) continue;
    const name = (parts[nameIdx] ?? "").trim();
    if (!name || name.length > 80) continue;
    const latDeg = Number(parts[latIdx]);
    const lonDeg = Number(parts[lonIdx]);
    if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg)) continue;
    if (latDeg === 0 && lonDeg === 0) continue;
    if (latDeg < -85 || latDeg > 85 || lonDeg < -180 || lonDeg > 180) continue;

    let elevationMeters: number | null = null;
    if (elevIdx >= 0 && parts[elevIdx]) {
      const parsed = Number(parts[elevIdx]);
      if (Number.isFinite(parsed) && parsed > -12000 && parsed < 10000) {
        elevationMeters = Math.round(parsed);
      }
    }

    let rank = mapped.baseRank;
    if (mapped.category === "summit" && elevationMeters !== null) {
      if (elevationMeters >= 3500) rank = Math.max(1, rank - 2);
      else if (elevationMeters >= 2000) rank = Math.max(2, rank - 1);
      else if (elevationMeters < 400) rank = Math.min(18, rank + 3);
    }

    features.push({
      lonDeg,
      latDeg,
      name,
      category: mapped.category,
      rank: Math.max(1, Math.min(20, rank)),
      elevationMeters,
    });
  }
  return features;
}

/** Encode GNIS features into compact little-endian `FEGN` v1 binary tile bytes. */
export function encodeGnisTile(features: readonly GnisFeature[]): Uint8Array {
  const ordered = features.slice().sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const encodedNames: Uint8Array[] = [];
  const offsets: number[] = [];
  let strTotal = 0;
  for (const feature of ordered) {
    const encoded = textEncoder.encode(feature.name);
    offsets.push(strTotal);
    encodedNames.push(encoded);
    strTotal += encoded.byteLength;
  }

  const totalBytes = 16 + strTotal + ordered.length * 20;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x46; // 'F'
  out[1] = 0x45; // 'E'
  out[2] = 0x47; // 'G'
  out[3] = 0x4e; // 'N'
  view.setUint16(4, 1, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, ordered.length, true);
  view.setUint32(12, strTotal, true);

  let strPos = 16;
  for (const nameBytes of encodedNames) {
    out.set(nameBytes, strPos);
    strPos += nameBytes.byteLength;
  }

  const recStart = 16 + strTotal;
  for (let i = 0; i < ordered.length; i++) {
    const f = ordered[i];
    const off = recStart + i * 20;
    view.setFloat32(off, f.lonDeg, true);
    view.setFloat32(off + 4, f.latDeg, true);
    view.setUint32(off + 8, offsets[i], true);
    view.setUint16(off + 12, encodedNames[i].byteLength, true);
    view.setUint8(off + 14, categoryIndex(f.category));
    view.setUint8(off + 15, Math.max(1, Math.min(20, Math.round(f.rank))));
    const elev = f.elevationMeters === null ? -32768 : Math.max(-32767, Math.min(32767, Math.round(f.elevationMeters)));
    view.setInt16(off + 16, elev, true);
    view.setUint16(off + 18, 0, true);
  }
  return out;
}

/** Decode `FEGN` v1 binary bytes back into GNIS features. */
export function decodeGnisTile(bytes: Uint8Array): GnisFeature[] {
  if (bytes.byteLength < 16) return [];
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== GNIS_BINARY_MAGIC) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(4, true) !== 1) return [];
  const count = view.getUint32(8, true);
  const strByteLen = view.getUint32(12, true);
  const strStart = 16;
  const recStart = strStart + strByteLen;
  if (recStart + count * 20 > bytes.byteLength) return [];
  const strBytes = bytes.subarray(strStart, recStart);

  const out: GnisFeature[] = [];
  for (let i = 0; i < count; i++) {
    const off = recStart + i * 20;
    const lonDeg = view.getFloat32(off, true);
    const latDeg = view.getFloat32(off + 4, true);
    const nameOffset = view.getUint32(off + 8, true);
    const nameLength = view.getUint16(off + 12, true);
    const catIdx = view.getUint8(off + 14);
    const rank = view.getUint8(off + 15);
    const elevRaw = view.getInt16(off + 16, true);
    if (nameOffset + nameLength > strBytes.byteLength) continue;
    const name = textDecoder.decode(strBytes.subarray(nameOffset, nameOffset + nameLength));
    out.push({
      lonDeg,
      latDeg,
      name,
      category: GNIS_CATEGORY_NAMES[catIdx] ?? "other",
      rank: Math.max(1, rank),
      elevationMeters: elevRaw === -32768 ? null : elevRaw,
    });
  }
  return out;
}
