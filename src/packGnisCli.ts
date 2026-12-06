#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseGnisPipeDelimited } from "./gnis.js";
import { packGnisFeatures } from "./gnisPack.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const inputPath = args[0];
  const outDir = args[1] ?? "build/gnis/v1";
  if (!inputPath) {
    console.error("Usage: packGnisCli <DomesticNames_National_Text.txt> [outDir]");
    process.exitCode = 1;
    return;
  }
  const raw = await readFile(resolve(inputPath), "utf8");
  const features = parseGnisPipeDelimited(raw);
  const packed = packGnisFeatures(features);
  const root = resolve(outDir);
  await mkdir(root, { recursive: true });
  for (const [relPath, bytes] of packed.tiles) {
    const dest = join(root, relPath);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
  }
  await writeFile(join(root, "manifest.json"), JSON.stringify(packed.manifest, null, 2) + "\n", "utf8");
  console.log(`Packed ${packed.manifest.featureCount} GNIS features into ${packed.manifest.tileCount} tiles at ${root}`);
}

void main();
