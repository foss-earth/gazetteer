import type { Airport, AirportRunway, IndexEntry } from "./types.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const MISSING_ELEVATION = -32768;
const MICRO = 1e7;

/** Little-endian tile. Magic `GZTL`, schema 1. */
export const TILE_MAGIC = "GZTL";
/** Little-endian code index. Magic `GZIX`, schema 1. */
export const INDEX_MAGIC = "GZIX";

class Writer {
  private readonly parts: Uint8Array[] = [];
  private length = 0;

  u8(value: number): void {
    this.parts.push(Uint8Array.of(value & 0xff));
    this.length += 1;
  }

  u16(value: number): void {
    const bytes = new Uint8Array(2);
    new DataView(bytes.buffer).setUint16(0, value, true);
    this.parts.push(bytes);
    this.length += 2;
  }

  i16(value: number): void {
    const bytes = new Uint8Array(2);
    new DataView(bytes.buffer).setInt16(0, value, true);
    this.parts.push(bytes);
    this.length += 2;
  }

  i32(value: number): void {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setInt32(0, value, true);
    this.parts.push(bytes);
    this.length += 4;
  }

  u32(value: number): void {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value, true);
    this.parts.push(bytes);
    this.length += 4;
  }

  ascii(value: string): void {
    this.parts.push(textEncoder.encode(value));
    this.length += value.length;
  }

  text(value: string, lengthBytes: 1 | 2): void {
    const encoded = textEncoder.encode(value);
    if (lengthBytes === 1) {
      if (encoded.length > 255) throw new Error("Gazetteer string is longer than 255 bytes.");
      this.u8(encoded.length);
    } else {
      if (encoded.length > 65535) throw new Error("Gazetteer string is longer than 65535 bytes.");
      this.u16(encoded.length);
    }
    this.parts.push(encoded);
    this.length += encoded.length;
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const part of this.parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }
}

class Reader {
  private offset = 0;
  private readonly bytes: Uint8Array;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private need(count: number): void {
    if (this.offset + count > this.bytes.length) throw new Error("Invalid gazetteer tile.");
  }

  u8(): number {
    this.need(1);
    return this.bytes[this.offset++];
  }

  u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  i16(): number {
    this.need(2);
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  i32(): number {
    this.need(4);
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  ascii(count: number): string {
    this.need(count);
    const value = textDecoder.decode(this.bytes.subarray(this.offset, this.offset + count));
    this.offset += count;
    return value;
  }

  text(lengthBytes: 1 | 2): string {
    const length = lengthBytes === 1 ? this.u8() : this.u16();
    this.need(length);
    const value = textDecoder.decode(this.bytes.subarray(this.offset, this.offset + length));
    this.offset += length;
    return value;
  }

  done(): void {
    if (this.offset !== this.bytes.length) throw new Error("Invalid gazetteer tile.");
  }
}

function micro(degrees: number): number {
  return Math.round(degrees * MICRO);
}

function degrees(microDegrees: number): number {
  return microDegrees / MICRO;
}

function writeElevation(writer: Writer, meters: number | undefined): void {
  writer.i16(meters === undefined || !Number.isFinite(meters) ? MISSING_ELEVATION : Math.round(meters));
}

function readElevation(reader: Reader): number | undefined {
  const value = reader.i16();
  return value === MISSING_ELEVATION ? undefined : value;
}

export function encodeTile(z: number, x: number, y: number, airports: readonly Airport[]): Uint8Array {
  const writer = new Writer();
  writer.ascii(TILE_MAGIC);
  writer.u8(1);
  writer.u8(z);
  writer.u16(x);
  writer.u16(y);
  writer.u16(airports.length);
  for (const airport of airports) {
    writer.text(airport.code, 1);
    writer.text(airport.name, 2);
    writer.i32(micro(airport.latDeg));
    writer.i32(micro(airport.lonDeg));
    writeElevation(writer, airport.elevationMeters);
    writer.u8(airport.runways.length);
    for (const runway of airport.runways) {
      writer.text(runway.label, 1);
      writer.i32(micro(runway.start.latDeg));
      writer.i32(micro(runway.start.lonDeg));
      writer.i32(micro(runway.end.latDeg));
      writer.i32(micro(runway.end.lonDeg));
      writer.u16(Math.round(runway.headingDeg * 100) % 36000);
      writer.u16(Math.round(runway.lengthMeters));
      writeElevation(writer, runway.elevationMeters);
    }
  }
  return writer.finish();
}

export function decodeTile(bytes: Uint8Array): { z: number; x: number; y: number; airports: Airport[] } {
  const reader = new Reader(bytes);
  if (reader.ascii(4) !== TILE_MAGIC || reader.u8() !== 1) throw new Error("Invalid gazetteer tile.");
  const z = reader.u8();
  const x = reader.u16();
  const y = reader.u16();
  const count = reader.u16();
  const airports: Airport[] = [];
  for (let i = 0; i < count; i++) {
    const code = reader.text(1);
    const name = reader.text(2);
    const latDeg = degrees(reader.i32());
    const lonDeg = degrees(reader.i32());
    const elevationMeters = readElevation(reader);
    const runwayCount = reader.u8();
    const runways: AirportRunway[] = [];
    for (let r = 0; r < runwayCount; r++) {
      const label = reader.text(1);
      const start = { latDeg: degrees(reader.i32()), lonDeg: degrees(reader.i32()) };
      const end = { latDeg: degrees(reader.i32()), lonDeg: degrees(reader.i32()) };
      const headingDeg = reader.u16() / 100;
      const lengthMeters = reader.u16();
      runways.push({
        id: `${code}:${label}`,
        label,
        start,
        end,
        headingDeg,
        lengthMeters,
        elevationMeters: readElevation(reader),
      });
    }
    airports.push({ code, name, latDeg, lonDeg, elevationMeters, runways });
  }
  reader.done();
  return { z, x, y, airports };
}

export function encodeIndex(entries: readonly IndexEntry[]): Uint8Array {
  const sorted = [...entries].sort((a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  const writer = new Writer();
  writer.ascii(INDEX_MAGIC);
  writer.u8(1);
  writer.u32(sorted.length);
  for (const entry of sorted) {
    writer.text(entry.code, 1);
    writer.u8(entry.z);
    writer.u16(entry.x);
    writer.u16(entry.y);
    writer.i32(micro(entry.latDeg));
    writer.i32(micro(entry.lonDeg));
    writeElevation(writer, entry.elevationMeters);
  }
  return writer.finish();
}

export function decodeIndex(bytes: Uint8Array): IndexEntry[] {
  const reader = new Reader(bytes);
  if (reader.ascii(4) !== INDEX_MAGIC || reader.u8() !== 1) throw new Error("Invalid gazetteer index.");
  const count = reader.u32();
  const entries: IndexEntry[] = [];
  for (let i = 0; i < count; i++) {
    entries.push({
      code: reader.text(1),
      z: reader.u8(),
      x: reader.u16(),
      y: reader.u16(),
      latDeg: degrees(reader.i32()),
      lonDeg: degrees(reader.i32()),
      elevationMeters: readElevation(reader),
    });
  }
  reader.done();
  return entries;
}

export function lookupCode(entries: readonly IndexEntry[], code: string): IndexEntry | undefined {
  const key = code.trim().toUpperCase();
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const found = entries[mid].code;
    if (found === key) return entries[mid];
    if (found < key) low = mid + 1;
    else high = mid;
  }
  return undefined;
}
