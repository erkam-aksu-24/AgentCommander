/**
 * Child worker for scripts/db-race.ts.
 * Opens the requested backend ("json" | "sql") on a shared temp dir, performs 50 rounds of
 * concurrent writes (task insert, task claim, message insert, run insert), and prints the
 * claimed task ids as JSON on the last stdout line.
 */
import type { Backend } from "../src/db/api.js";
import { openJson } from "../src/db/json/store.js";
import { openSql } from "../src/db/sql/store.js";

const T0 = "2026-11-28T10:00:00.000Z";
const ROUNDS = 50;

const [, , backendName, dir, workerArg] = process.argv;
if (!backendName || !dir) {
  console.error("usage: db-race-child.ts <json|sql> <dir> [workerName]");
  process.exit(2);
}

const worker = workerArg || `child-${process.pid}`;
const openBackend = (name: string): Backend => {
  if (name === "json") return openJson(dir);
  if (name === "sql") return openSql(dir);
  throw new Error(`unknown backend: ${name}`);
};

const backend = openBackend(backendName);
const claimed: number[] = [];

try {
  for (let i = 0; i < ROUNDS; i++) {
    await backend.write(worker, "worker", st =>
      st.tasks.insert({
        title: `${worker}-${i}`,
        description: "",
        status: "todo",
        assignee: null,
        createdBy: worker,
        createdAt: T0,
        updatedAt: T0,
        log: []
      })
    );

    const id = await backend.write(worker, "worker", st => {
      const first = st.tasks.list({ status: "todo", assignee: null })[0];
      if (!first) return null;
      st.tasks.update(first.id, { assignee: worker, status: "in_progress" });
      return first.id;
    });
    if (id !== null) claimed.push(id);

    await backend.write(worker, "worker", st =>
      st.messages.insert({ from: worker, to: "all", text: `${worker}-${i}`, at: T0 })
    );

    await backend.write(worker, "worker", st =>
      st.runs.insert({
        taskId: id ?? 0,
        agent: worker,
        model: "agy:m",
        kind: "worker",
        startedAt: T0,
        status: "ok",
        workdir: "",
        output: ""
      })
    );
  }
} finally {
  backend.close();
}

console.log(JSON.stringify(claimed));
