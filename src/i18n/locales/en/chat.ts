import type { Shape } from "../../core.js";
import type tr from "../tr/chat.js";

/** English server messages for chat. */
export default {
  paused: "Paused: no new work will start; workers will stop when they finish.",
  pausedNow: "Paused: running jobs were stopped and returned to To do.",
  resumed: "Resumed: continuing where it left off.",
  noReply: "I could not produce a reply to your message.",
  noReplyRetry: "I could not produce a reply to your message; I will try once more.",
  teamChannel: "Team conversation ({team} ↔ {peer}):\n{text}",
  autoReviewFailed: "The automatic review produced no result for #{ids}; please check by hand.",
  budget: {
    usd: "${spent} / ${limit}",
    tokens: "{spent} / {limit} tokens",
    all: "The daily budget is used up ({amount}). No new tasks or automatic reviews are started; running jobs finish. Work continues by itself at midnight; you can change the limit on the Usage page.",
    project: "The daily budget of the project \"{name}\" is used up ({amount}). No new tasks or automatic reviews are started in this project; running jobs finish. Work continues by itself at midnight; you can change the limit on the Usage page.",
  },
  commands: {
    help: [
      "Commands (they do not go to the manager agent; the panel handles them instantly):",
      "/durum — board summary",
      "/duraklat [simdi] — stops starting new work; 'simdi' also stops running workers",
      "/devam — resumes",
      "/planla <project> — has the manager agent plan the project",
      "/triyaj — has the manager agent re-review blocked tasks",
      "/yeniden <task no> — reopens a task (the attempt counter is reset)",
      "/not <task no> <text> — adds a note to a task",
      "/model [<engine>:]<model> — the manager agent's engine, model and effort (e.g. opus-high, claude:opus); if no engine is given it stays the same",
      "/dil <tr|en> — output language",
      "/temizle — resets the manager agent's conversation context (the memory note is kept)",
      "/compact — the manager agent summarises the state into the memory note, then the context is cleared",
      "/senkronla [list] — adds skills from Claude Code (including plugins such as Figma) to the library; 'list' only shows what would be added",
      "/<skill name> <request> — has the manager agent apply a skill from the library (e.g. /awwwards build a portfolio site). Typing / lists the skills."
    ].join("\n"),
    status: {
      line: "Status: {state} · manager agent {engine} {model} · parallel {parallel}",
      paused: "PAUSED",
      running: "running",
      tasks: "Tasks: to do {todo}, in progress {inProgress}, review {review}, blocked {blocked}, done {done}",
      workers: "Active workers: {count}{ids}",
      blocked: "Blocked: {list}"
    },
    pausedNow: { one: "Paused; {count} run was stopped, tasks returned to To do.", other: "Paused; {count} runs were stopped, tasks returned to To do." },
    planUsage: "Usage: /planla <project>. Projects: {projects}",
    none: "none",
    planStarted: "Plan started for \"{name}\".",
    planFailed: "Could not start the plan: {error}",
    triaged: { one: "{count} blocked task will be re-reviewed by the manager agent (within a few seconds if not paused).", other: "{count} blocked tasks will be re-reviewed by the manager agent (within a few seconds if not paused)." },
    noBlocked: "There are no blocked tasks.",
    reopenUsage: "Usage: /yeniden <task no>",
    /** Task log note: persisted. */
    reopenedNote: "Reopened by command.",
    reopened: "#{id} reopened.",
    noteUsage: "Usage: /not <task no> <text>",
    noteAdded: "Note added to task #{id}.",
    modelUsage: "Usage: /model [<engine>:]<model> (e.g. opus-high, claude:opus). Currently: {current}",
    modelSet: "Manager agent: {engine} {model}",
    langUsage: "Usage: /dil <tr|en>. Currently: {current}",
    langTr: "Output language: Turkish",
    syncAdded: { one: "Added: {count} skill{refs}. Already in the library: {present}.\n{names}", other: "Added: {count} skills{refs}. Already in the library: {present}.\n{names}" },
    syncWouldAdd: { one: "Would add: {count} skill. Already in the library: {present}.\n{names}", other: "Would add: {count} skills. Already in the library: {present}.\n{names}" },
    syncRefs: { one: " and {count} reference file", other: " and {count} reference files" },
    syncNone: { one: "No new skills: the {count} skill in Claude Code is already in the library.", other: "No new skills: all {count} skills in Claude Code are already in the library." },
    cleared: "The manager agent's conversation context was reset: old messages will not be shown to it again. The memory note (if any) is kept.",
    compacting: "The manager agent will summarise the state and decisions into the memory note; the conversation context is cleared when it finishes.",
    unknown: "Unknown command: /{cmd}. Type /yardim for commands; typing / lists the skills."
  }
} satisfies Shape<typeof tr>;
