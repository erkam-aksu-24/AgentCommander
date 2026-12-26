import { MEMORY_KINDS, MEMORY_LIMITS, type MemoryView } from "../../../src/memory-config";
import type { MemoryKind, MemorySettings, MemorySource, Note, Run } from "../api/types";
import { localeTag, t } from "../i18n";
import { taskCode } from "./board";

export const KIND_LABEL: Record<MemoryKind, string> = {
  preference: t("memory.kind.preference"),
  request: t("memory.kind.request"),
  decision: t("memory.kind.decision"),
  constraint: t("memory.kind.constraint"),
  fact: t("memory.kind.fact"),
  result: t("memory.kind.result"),
  module: t("memory.kind.module"),
  profile: t("memory.kind.profile"),
  summary: t("memory.kind.summary"),
};

/** Summaries are written by agents; the user does not add them by hand. */
export const ADD_KINDS = MEMORY_KINDS.filter(k => k !== "summary");

export const whenText = (iso: string): string => new Date(iso).toLocaleString(localeTag(), { dateStyle: "medium", timeStyle: "short" });

export function sourceText(s: MemorySource): string {
  const what = s.type === "message" ? t("memory.source.message", { id: s.id })
    : s.type === "task" ? t("memory.source.task", { code: taskCode(s.id) })
    : s.type === "note" ? t("memory.source.note") : t("memory.source.panel");
  return s.at ? what + " · " + whenText(s.at) : what;
}

/** Why "run now" cannot start the memory agent, or null when it can. */
export function runBlock(s: MemorySettings, view: Pick<MemoryView, "agentRunning" | "waiting">): "off" | "noAgent" | "busy" | "nothing" | null {
  if (!s.enabled) return "off";
  if (!s.agent) return "noAgent";
  if (view.agentRunning) return "busy";
  return view.waiting ? null : "nothing";
}

/** How the memory agent's last finished run for this project ("" = general) went: the last line it left. */
export function lastRun(runs: Run[], project: string): { failed: boolean; text: string } | null {
  const run = runs.filter(r => r.kind === "memory" && r.status !== "running" && (r.project ?? "") === project).sort((a, b) => a.id - b.id).at(-1);
  const line = run?.output.trim().split("\n").at(-1)?.slice(0, 300);
  return run && line ? { failed: run.status !== "ok", text: line } : null;
}

/** The typed number when it is a whole number within the setting's limits, else null. */
export function limitValue(key: keyof typeof MEMORY_LIMITS, text: string): number | null {
  const n = text.trim() ? Number(text) : NaN, [min, max] = MEMORY_LIMITS[key];
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export const emptyText = (q: string, status: "active" | "stale", project: string): string =>
  q ? t("memory.emptySearch") : status === "stale" ? t("memory.emptyStale") : project ? t("memory.empty") : t("memory.emptyGeneral");

/** Shared notes, newest first. */
export const sortedNotes = (notes: Record<string, Note>): [string, Note][] =>
  Object.entries(notes).sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt));
