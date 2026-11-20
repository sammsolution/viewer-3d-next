import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = join(projectRoot, "public", "cad-assets");

const workerFiles = [
  [
    join(
      projectRoot,
      "node_modules",
      "@mlightcad",
      "cad-simple-viewer",
      "dist",
      "mtext-renderer-worker.js",
    ),
    "mtext-renderer-worker.js",
  ],
  [
    join(
      projectRoot,
      "node_modules",
      "@mlightcad",
      "libredwg-converter",
      "dist",
      "libredwg-parser-worker.js",
    ),
    "libredwg-parser-worker.js",
  ],
  [
    join(
      projectRoot,
      "node_modules",
      "@mlightcad",
      "libredwg-converter",
      "dist",
      "libredwg-web.wasm",
    ),
    "libredwg-web.wasm",
  ],
];

mkdirSync(outputDirectory, { recursive: true });

for (const [source, filename] of workerFiles) {
  copyFileSync(source, join(outputDirectory, filename));
}
