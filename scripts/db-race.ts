/**
 * Multiprocess contention test for state store backends.
 * Spawns 4 concurrent child Node processes against the same temp folder and verifies
 * claim exclusivity, dense unique ids, and zero lost commits.
 */
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Backend } from "../src/db/api.js";

const WORKERS = ["w1", "w2", "w3", "w4"];
const ROUNDS = 50;
const EXPECTED_COUNT = WORKERS.length * ROUNDS;
const CHILD_PATH = fileURLToPath(new URL("./db-race-child.ts", import.meta.url));

interface ChildResult {
  worker: string;
  code: number | null;
  stdout: string;
  stderr: string;
}

function runChild(name: string, dir: string, worker: string): Promise<ChildResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ["--import", "tsx", CHILD_PATH, name, dir, worker], {
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");
    proc.stdout.on("data", chunk => { stdout += chunk; });
    proc.stderr.on("data", chunk => { stderr += chunk; });
    proc.once("error", reject);
    proc.once("close", code => resolve({ worker, code, stdout, stderr }));
  });
}

function parseClaimed(res: ChildResult): number[] {
  assert.equal(res.code, 0, `${res.worker} exited with ${res.code}: ${res.stderr.trim()}`);
  const line = res.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
  assert.ok(line, `${res.worker} printed no output`);
  const parsed = JSON.parse(line) as unknown;
  assert.ok(Array.isArray(parsed), `${res.worker} output is not an array`);
  return parsed as number[];
}

/** Runs 4 competing writers against `open` on a fresh temp folder. Returns the number of failed checks. */
export async function race(name: string, open: (dir: string) => Backend): Promise<number> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "db-race-"));
  let backend: Backend | undefined;
  let failed = 0;

  try {
    const children = await Promise.all(WORKERS.map(w => runChild(name, dir, w)));
    backend = open(dir);
    const { tasks, messages, runs } = await backend.read(st => ({
      tasks: st.tasks.list(),
      messages: st.messages.query(),
      runs: st.runs.list()
    }));

    const check = (title: string, fn: () => void) => {
      try {
        fn();
        console.log(`  ok   ${name}: ${title}`);
      } catch (e) {
        failed++;
        console.error(`  FAIL ${name}: ${title}\n       ${(e as Error).message.split("\n").join("\n       ")}`);
      }
    };

    check("no task claimed twice", () => {
      const claimedBy = new Map<number, string>();
      for (const c of children) {
        for (const id of parseClaimed(c)) {
          assert.equal(claimedBy.has(id), false, `task #${id} claimed by both ${claimedBy.get(id)} and ${c.worker}`);
          claimedBy.set(id, c.worker);
        }
      }
      const taskById = new Map(tasks.map(t => [t.id, t]));
      for (const t of tasks) {
        if (t.assignee !== null) {
          assert.equal(claimedBy.get(t.id), t.assignee, `task #${t.id} assigned to ${t.assignee} but claimed by ${claimedBy.get(t.id)}`);
        }
      }
      for (const [id, worker] of claimedBy) {
        const t = taskById.get(id);
        assert.ok(t, `claimed task #${id} missing from store`);
        assert.equal(t.assignee, worker, `task #${id} claimed by ${worker} but assigned to ${t.assignee}`);
      }
    });

    check("ids are unique and dense", () => {
      const expected = Array.from({ length: EXPECTED_COUNT }, (_, i) => i + 1);
      assert.deepEqual(tasks.map(t => t.id), expected, "task ids");
      assert.deepEqual(messages.map(m => m.id), expected, "message ids");
      assert.deepEqual(runs.map(r => r.id), expected, "run ids");
    });

    check("writers under contention all commit", () => {
      for (const c of children) {
        assert.equal(c.code, 0, `${c.worker} exited with ${c.code}: ${c.stderr.trim()}`);
      }
      assert.equal(tasks.length, EXPECTED_COUNT, "tasks count");
      assert.equal(messages.length, EXPECTED_COUNT, "messages count");
      assert.equal(runs.length, EXPECTED_COUNT, "runs count");
    });
  } finally {
    try { backend?.close(); } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true });
  }

  return failed;
}
