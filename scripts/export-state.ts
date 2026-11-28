/**
 * Exports COLLAB_DIR's SQLite state database back to legacy state.json format.
 * Usage: npm run export-state -- [out]
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { exportState, formatLocalTimestamp } from "../src/db/migrate.js";
import { COLLAB_DIR } from "../src/store.js";

const out = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(COLLAB_DIR, `state.export-${formatLocalTimestamp(new Date())}.json`);

if (existsSync(out)) {
  console.error(`Refusing to overwrite existing file: ${out}`);
  process.exit(1);
}

await exportState(COLLAB_DIR, out);
console.log(out);
