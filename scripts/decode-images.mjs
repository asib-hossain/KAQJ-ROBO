/**
 * W2 image asset bootstrap.
 *
 * Concept renders are committed as base64 text files
 * (`assets/images/*.webp.b64`) because repository writes go through a
 * text-only GitHub API channel. This script decodes them into
 * `public/robots/`. It runs automatically before `npm run dev` /
 * `npm run build` (see package.json) and never overwrites an existing
 * image — so a real product photo dropped into `public/robots/` always
 * wins. Once direct git access is available the base64 files can be
 * replaced by real binaries.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const robots = ["qubi", "era"];

for (const name of robots) {
  const target = join(root, "public", "robots", `${name}.webp`);

  if (existsSync(target)) continue;

  // Node strips whitespace/newlines when decoding base64, so the wrapped
  // .b64 text files decode as-is.
  const encoded = readFileSync(
    join(root, "assets", "images", `${name}.webp.b64`),
    "ascii",
  );
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, Buffer.from(encoded, "base64"));
  console.log(`decoded assets/images/${name}.webp.b64 -> public/robots/${name}.webp`);
}
