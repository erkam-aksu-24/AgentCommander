/**
 * State store tests: the contract (scripts/db-contract.ts) and contention race (scripts/db-race.ts) against every registered backend,
 * then the state.json -> state.db migration (scripts/db-migrate-test.ts).
 * Run: npm run test:db  (uses temp folders only; never touches the real COLLAB_DIR)
 */
import type { Backend } from "../src/db/api.js";
import { openJson } from "../src/db/json/store.js";
import { openSql } from "../src/db/sql/store.js";
import { contract } from "./db-contract.js";
import { race } from "./db-race.js";
import { migrateTests } from "./db-migrate-test.js";

/** Every backend under test. Each entry opens a backend on an empty folder. */
const backends: { name: string; open: (dir: string) => Backend }[] = [
  { name: "json", open: openJson },
  { name: "sql", open: openSql }
];

let failed = 0;
if (!backends.length) { console.error("no backends registered"); failed = 1; }
for (const b of backends) failed += await contract(b.name, b.open);
for (const b of backends) failed += await race(b.name, b.open);
failed += await migrateTests();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
