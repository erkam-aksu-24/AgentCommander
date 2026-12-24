/**
 * Dispatcher (runs inside the dashboard process). Public API; the implementation lives in src/dispatch/:
 *  - worker.ts: while fewer than settings.parallel runs are active, takes the next todo task whose dependencies are done, picks
 *    engine+model from the team table (task.model > team[task.level]), and runs it headlessly in the project folder or a fresh git worktree:
 *      agy    --model <id> --mode accept-edits --print-timeout 900s -p "<prompt>"
 *      claude -p "<prompt>" --model <alias> [--effort <level>] --permission-mode acceptEdits --no-session-persistence   ("opus-high" -> --model opus --effort high)
 *    Result → task `review`. A failed run (non-zero exit, timeout) goes back to `todo` until MAX_ATTEMPTS attempts have failed, then
 *    `blocked`; failures a retry cannot fix (refused permission, quota/login without a fallback, start errors) are `blocked` at once.
 *    Worktrees of finished runs are removed and done tasks' merges verified by worktrees.ts (housekeeping.ts).
 *  - manager-runner.ts / plan.ts / interview-runner.ts / chat-runner.ts / schedulers.ts: settings.manager's engine (headless, with
 *    the collab MCP server attached; see managerRoute) plans a project on request (startPlan), runs discovery interviews, answers the
 *    chat and, when settings.autoReview is on, reviews tasks that reach `review` and triages blocked ones. One manager run at a time
 *    (the manager slot in state.ts).
 *  - memory-runner.ts: keeps the memory records up to date (memory.ts), by rules or with the memory agent; does not use the manager slot.
 *  - recovery.ts: startup clean-up of runs a previous process left "running". loop.ts: the 3 s tick.
 * No shell is used: arguments go straight to the executables.
 */
export { abandonTaskRuns, activeRunCount, isRunning, managerActive, resetManagerBackoffForTest, setHoldNewWork, stopAll, stopRun } from "./dispatch/state.js";
export { collabEnv, managerRoute, managerSandboxNote, managerSetupError, workerLabel } from "./dispatch/common.js";
export { engineArgs } from "./dispatch/spawn.js";
export { inboxDir, listRequirementFiles, startPlan } from "./dispatch/plan.js";
export { startInterviewTurn } from "./dispatch/interview-runner.js";
export { chatReplyText } from "./dispatch/chat-runner.js";
export { memoryAgentActive, startMemoryAgent } from "./dispatch/memory-runner.js";
export { cleanUp, sweep } from "./dispatch/housekeeping.js";
export { startDispatcher } from "./dispatch/loop.js";
