import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const sourceRoot = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  await readFile(join(sourceRoot, "manifests", "sources.json"), "utf8"),
);

let checked = 0;
const failures = [];

for (const dataset of manifest.datasets) {
  const checksums = [
    ...(dataset.primaryChecksum ? [dataset.primaryChecksum] : []),
    ...(dataset.primaryChecksums ?? []),
  ];

  for (const item of checksums) {
    const path = join(sourceRoot, dataset.localPath, item.file);
    try {
      const bytes = await readFile(path);
      const actual = createHash("sha256").update(bytes).digest("hex");
      checked += 1;
      if (actual !== item.sha256) {
        failures.push({ dataset: dataset.id, file: item.file, expected: item.sha256, actual });
      }
    } catch (error) {
      failures.push({
        dataset: dataset.id,
        file: item.file,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

if (failures.length > 0) {
  console.error(JSON.stringify({ checked, failures }, null, 2));
  process.exitCode = 1;
} else {
  console.log(`Verified ${checked} dataset files with no checksum errors.`);
}
