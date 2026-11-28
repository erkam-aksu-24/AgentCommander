/**
 * State store tests: the contract (scripts/db-contract.ts) against every registered backend.
 * Run: npm run test:db  (uses temp folders only; never touches the real COLLAB_DIR)
 */
import type { Backend } from "../src/db/api.js";
import { contract } from "./db-contract.js";

/** Every backend under test. Each entry opens a backend on an empty folder. */
const backends: { name: string; open: (dir: string) => Backend }[] = [];

let failed = 0;
if (!backends.length) { console.error("no backends registered"); failed = 1; }
for (const b of backends) failed += await contract(b.name, b.open);
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
