import type { Shape } from "../../core.js";
import type tr from "../tr/dispatch.js";

/** English server messages for dispatch. */
export default {
  timeout: "Timeout: the run did not finish within {minutes} minutes and was stopped.",
  /** chat-runner also recognises this prefix in a failed manager run's output (see chatReplyText). */
  prepError: "Preparation error: {error}",
  startFailed: "Could not start {engine}: {error}",
  exitCode: "Exit code {code}.",
  stoppedByUser: "Stopped (user).",
  managerNotConnected: "{engine} is not connected as a manager agent: connect it under Models › Engines › Manager agent.",
  managerEngineUnavailable: "The manager agent engine is unavailable: {engine}",
  unknownEngine: "Unknown engine: {engine}",
  mergeAborted: "The manager agent's unfinished merge was rolled back (git merge --abort): {branch}. The task must not be considered done until the conflict is resolved.",
  route: {
    taskModel: "model specified on the task",
    level: "level {level}",
    profile: "level {level}, profile \"{name}\"",
    levelViaDefault: "level {level} (fallback: level 3)",
    builtIn: "built-in default",
    fallback: "level {level} fallback ({key}: {kind})"
  },
  failKind: {
    quota: "quota/limit reached",
    auth: "not logged in",
    missing: "not installed"
  },
  recovery: {
    runOutput: "\n[panel restarted]",
    taskNote: "The task was rolled back because the panel restarted.",
    planNote: "The panel restarted; start the plan again.",
    interview: "The panel restarted; Try again."
  },
  worker: {
    taskDeleted: "The task was deleted; the run was not started.",
    gaveUp: "{max} attempts produced no result; automatic running stopped. Review the task/description by hand.",
    attempt: "Attempt {n}/{max}; the task will be retried.",
    branch: "(git branch: {branch})",
    failover: "{engine} ({model}): {kind}. Switching to the level {level} fallback engine → {nextEngine}: {nextModel}. This run does not count as an attempt.\n{summary}",
    engineMissing: "{engine} is not installed. Install it, or pick an installed engine or fallback for level {level} on the Models tab.",
    stopped: "Stopped (user); will be retried from where it left off.",
    noOutput: "(no output)",
    permissionPrompt: "This task asked for permission to run commands, but the permission mode does not allow it ({permission}). Set Settings > Permission mode to \"Sandbox\", add the command under Settings > \"Commands workers may run\", or reduce the task to file editing.\n{summary}",
    emptyOutput: "Warning: the agent produced no output; a permission may have been denied. Review the result.",
    committed: "Changes were committed to the branch ({sha}).",
    commitFailed: "Warning: the changes could not be committed automatically: {error}",
    done: "Completed ({engine}: {model}, {why}) — awaiting review.",
    loginHint: "Hint: the {engine} login or quota may be a problem; under Models > Difficulty → agent, pick a fallback from another provider for this level.",
    exitCode: "Exit code {code} ({engine}: {model}).",
    started: "Started (level {level} → {engine}: {model} — {why})"
  },
  gate: {
    passed: "Automatic checks passed: {commands}.",
    failed: "Automatic checks failed: `{command}` returned an error.",
    timedOut: "Automatic checks failed: `{command}` did not finish in time and was stopped.",
    error: "Warning: the automatic checks could not run, so the result is not verified. Installing dependencies failed: `{command}`\n{output}"
  },
  memory: {
    busy: "The memory agent is already running; try again when it is done.",
    noAgent: "Choose a memory agent on the Models tab first.",
    nothingNew: "There is nothing new to record.",
    done: "Memory updated: {added} new, {updated} corrected, {merged} merged, {stale} outdated, {refused} refused.",
  },
  plan: {
    managerBusy: "The manager agent is busy with another job; wait for it to finish.",
    paused: "Paused. Press \"Resume\" at the top first.",
    projectNotFound: "Project not found.",
    created: { one: "{count} task created.", other: "{count} tasks created." },
    noRoadmap: "The roadmap file was not created. {out}",
    ready: { one: "Plan ready for \"{name}\": {count} task created. Roadmap: {path}", other: "Plan ready for \"{name}\": {count} tasks created. Roadmap: {path}" },
    failed: "The plan for \"{name}\" could not be completed: {note}"
  }
} satisfies Shape<typeof tr>;
