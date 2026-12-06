#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parsePlssGeoJson } from "./plss.js";
import { packPlssTownships } from "./plssPack.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const inputPath = args[0];
  const outDir = args[1] ?? "build/plss/v1";
  if (!inputPath) {
    console.error("Usage: packPlssCli <blm-plss-townships.geojson> [outDir]");
    process.exitCode = 1;
    return;
  }
  const raw = await readFile(resolve(inputPath), "utf8");
  const townships = parsePlssGeoJson(raw);
  const packed = packPlssTownships(townships);
  const root = resolve(outDir);
  await mkdir(root, { recursive: true });
  for (const [relPath, bytes] of packed.tiles) {
    const dest = join(root, relPath);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
  }
  await writeFile(join(root, "manifest.json"), JSON.stringify(packed.manifest, null, 2) + "\n", "utf8");
  console.log(`Packed ${packed.manifest.featureCount} PLSS townships into ${packed.manifest.tileCount} tiles at ${root}`);
}

void main();
