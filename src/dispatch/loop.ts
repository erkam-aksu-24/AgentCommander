/** The dispatcher tick (every 3 s): manager chat, worktree sweep, workers, automatic review and triage. */
import { announceBudgets } from "./budgets.js";
import { read } from "../db/tx.js";
import { maybeStartChat } from "./chat-runner.js";
import { SWEEP_EVERY_MS, sweep } from "./housekeeping.js";
import { tendMemory } from "./memory-runner.js";
import { recoverAfterRestart } from "./recovery.js";
import { maybeStartReview, maybeStartTriage } from "./schedulers.js";
import { activeWorkerCount, state } from "./state.js";
import { startWorkers } from "./worker.js";

export function startDispatcher(log: (m: string) => void) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const { settings, todo } = await read(st => ({ settings: st.settings.get(), todo: st.tasks.list({ status: "todo" }).length > 0 }));
      await maybeStartChat(); // replying to the user is allowed while paused: it starts no workers
      if (Date.now() - state.lastSweep >= SWEEP_EVERY_MS) void sweep();
      const mayStart = !settings.paused && !state.holdNewWork;
      await tendMemory(mayStart);
      if (!mayStart) return; // global pause or panel closed: start nothing (running jobs finish on their own)
      await announceBudgets();
      const free = Math.max(0, Math.min(6, settings.parallel) - activeWorkerCount());
      if (free > 0 && todo) await startWorkers(free);
      await maybeStartReview();
      await maybeStartTriage();
    } catch (e) { log(`dispatcher: ${(e as Error).message}`); }
    finally { busy = false; }
  };
  recoverAfterRestart();
  setInterval(() => void tick(), 3000).unref();
}
