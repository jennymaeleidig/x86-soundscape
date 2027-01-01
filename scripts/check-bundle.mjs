import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  path.join(root, "dist/x86-soundscape/browser-stats.json"),
  path.join(root, "dist/x86-soundscape/stats.json"),
];
const statsPath = candidates.find((p) => fs.existsSync(p));

if (!statsPath) {
  console.error(
    'Missing dist/x86-soundscape/browser-stats.json (or stats.json). Run "npm run build -- --stats-json" first.',
  );
  process.exit(1);
}

const stats = JSON.parse(fs.readFileSync(statsPath, "utf8"));
const outputs = stats.outputs ?? {};

const mainEntries = Object.entries(outputs).filter(([file]) =>
  /^main-[^/]+\.js$/.test(path.basename(file)),
);

if (mainEntries.length === 0) {
  console.error("Could not find initial main-*.js bundle in stats.json.");
  process.exit(1);
}

const failures = [];
const MAX_MAIN_BYTES = 900 * 1024;

for (const [file, meta] of mainEntries) {
  const inputs = Object.entries(meta.inputs ?? {});
  const webampBytes = inputs
    .filter(([input]) => input.includes("node_modules/webamp/"))
    .reduce((sum, [, info]) => sum + (info.bytesInOutput ?? 0), 0);
  const jszipBytes = inputs
    .filter(([input]) => input.includes("node_modules/jszip/"))
    .reduce((sum, [, info]) => sum + (info.bytesInOutput ?? 0), 0);

  if (webampBytes > 0) {
    failures.push(
      `${file} contains ${webampBytes} bytes from node_modules/webamp/ (expected 0).`,
    );
  }
  if (jszipBytes > 0) {
    failures.push(
      `${file} contains ${jszipBytes} bytes from node_modules/jszip/ (expected 0).`,
    );
  }
  if ((meta.bytes ?? 0) > MAX_MAIN_BYTES) {
    failures.push(
      `${file} raw size is ${meta.bytes} B, exceeding the ${MAX_MAIN_BYTES} B budget.`,
    );
  }
}

const lazyOutputs = Object.entries(outputs).filter(
  ([file]) =>
    file.endsWith(".js") && !/^main-[^/]+\.js$/.test(path.basename(file)),
);

const webampLazyChunks = lazyOutputs.filter(([, meta]) =>
  Object.keys(meta.inputs ?? {}).some((input) =>
    input.includes("node_modules/webamp/built/webamp.lazy-bundle"),
  ),
);
const jszipLazyChunks = lazyOutputs.filter(([, meta]) =>
  Object.keys(meta.inputs ?? {}).some((input) =>
    input.includes("node_modules/jszip/"),
  ),
);

if (webampLazyChunks.length === 0) {
  failures.push(
    "Expected a separate lazy chunk containing node_modules/webamp/built/webamp.lazy-bundle*.",
  );
}
if (jszipLazyChunks.length === 0) {
  failures.push(
    "Expected a separate lazy chunk containing node_modules/jszip/.",
  );
}

if (failures.length > 0) {
  console.error("Bundle check failed:\n" + failures.join("\n"));
  process.exit(1);
}

const [mainFile, mainMeta] = mainEntries[0];
console.log(
  `Bundle check passed: ${mainFile} is ${(mainMeta.bytes / 1024).toFixed(2)} KiB raw (0 B webamp, 0 B jszip); lazy chunks: webamp/lazy (${webampLazyChunks.map(([f]) => path.basename(f)).join(", ")}), jszip (${jszipLazyChunks.map(([f]) => path.basename(f)).join(", ")}).`,
);
