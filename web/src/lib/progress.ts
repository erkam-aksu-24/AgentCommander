import type { ApiState, Run, RunProgress } from "../api/types";
import { t as tr } from "../i18n";

/** A live run that has printed nothing for this long says so on its card. */
export const QUIET_MS = 3 * 60_000;

// eslint-disable-next-line no-control-regex -- terminal colour and cursor codes start with ESC
const ANSI_RE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;

const TOOL_KIND: Record<string, "edit" | "read" | "search" | "command"> = {
  edit: "edit", multiedit: "edit", write: "edit", notebookedit: "edit", patch: "edit", apply_patch: "edit",
  read: "read", grep: "search", glob: "search", websearch: "search",
  bash: "command", shell: "command", powershell: "command",
};

/** "→ Edit src/a.ts" (how the engines' steps are logged) in the panel's language; any other line unchanged. */
export function stepText(line: string): string {
  const m = /^→ (\S+) (.+)$/.exec(line);
  const kind = m && TOOL_KIND[m[1]!.toLowerCase()];
  if (!kind) return line;
  const target = kind === "edit" || kind === "read" ? m[2]!.split(/[\\/]/).at(-1)! : m[2]!;
  return tr(`board.progress.${kind}`, { target });
}

/** The newest output line that says something: no colour codes, blank lines or rules such as "-----". */
export function lastLine(output: string): string {
  // progress bars rewrite their line with a bare \r: only what is visible at the end counts
  const lines = output.slice(-4000).replace(ANSI_RE, "").split(/[\r\n]+/);
  return lines.reverse().find(l => /[\p{L}\p{N}]/u.test(l))?.trim().slice(0, 300) ?? "";
}

export interface CardProgress {
  phase: RunProgress["phase"];
  label: string;
  startedAt: string;
  line: string;
  /** Whole minutes without output, once that is worth saying. */
  quietMin?: number;
  files?: RunProgress["files"];
  check?: { step: number; total: number };
}

/** What the task's live worker run is doing; null when none is alive. */
export function progressOf(s: ApiState, taskId: number): CardProgress | null {
  const run: Run | undefined = s.runs.find(r => r.taskId === taskId && r.kind === "worker" && r.status === "running" && !!s.live[r.id]);
  if (!run) return null;
  const p = s.live[run.id]!;
  const quiet = s.now - p.activeAt;
  const check = p.phase === "check" ? run.gate?.at : undefined;
  const last = lastLine(run.output);
  return {
    phase: p.phase,
    label: check ? tr("board.progress.checkStep", check) : tr(`board.progress.${p.phase}`),
    startedAt: run.startedAt,
    line: last === `$ ${run.gate?.command}` ? "" : stepText(last), // the card names the running check itself
    ...(p.phase !== "prepare" && quiet >= QUIET_MS ? { quietMin: Math.floor(quiet / 60_000) } : {}),
    ...(p.files?.count ? { files: p.files } : {}),
    ...(check ? { check } : {}),
  };
}
