import type { Shape } from "../../core";
import type tr from "../tr/commands";

/** English messages for commands. */
export default {
  help: "lists the commands",
  status: "board summary",
  pause: "stops new jobs from starting",
  resume: "resumes work",
  plan: "has the manager agent plan the project",
  triage: "has blocked tasks reviewed again",
  reopen: "reopens a task",
  note: "adds a note to a task",
  model: "the manager agent's engine, model and effort (e.g. opus-high, claude:opus)",
  lang: "output language",
  clear: "resets the manager agent's conversation context",
  compact: "the manager agent writes a summary and the context is cleared",
  sync: "adds Claude Code skills (Figma, etc.) to the library",
  skillHint: "skill · {description}",
  /** Argument placeholders shown in the hint list (inside <…>). */
  args: { project: "project", taskNo: "task no", text: "text", engine: "engine" },
} satisfies Shape<typeof tr>;
