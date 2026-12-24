import type { ApiState, Project, Run, Task, TaskStatus } from "../api/types";
import { STATUSES } from "./board";
import { t } from "../i18n";

export const PLAN_BADGE: Record<"idle" | "planning" | "ready" | "error", { label: string; cls: "" | "warn" | "ok" | "bad" }> = {
  idle: { label: t("projects.planBadge.idle"), cls: "" },
  planning: { label: t("projects.planBadge.planning"), cls: "warn" },
  ready: { label: t("projects.planBadge.ready"), cls: "ok" },
  error: { label: t("projects.planBadge.error"), cls: "bad" },
};

export function projectTasks(s: ApiState, name: string): Task[] {
  return s.tasks.filter(t => t.project === name);
}

export function statusCounts(tasks: Task[]): { id: TaskStatus; label: string; count: number; pct: number }[] {
  return STATUSES
    .map(st => {
      const count = tasks.filter(t => t.status === st.id).length;
      return { id: st.id, label: st.label, count, pct: tasks.length ? (100 * count) / tasks.length : 0 };
    })
    .filter(x => x.count > 0);
}

export function levelCounts(tasks: Task[]): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  for (const t of tasks) out[(t.level || 3) - 1]++;
  return out;
}

export function barHeight(count: number, max: number): number {
  return Math.max(2, Math.round((40 * count) / (max || 1)));
}

export function latestPlanRun(s: ApiState, name: string): Run | undefined {
  return s.runs.filter(r => r.kind === "plan" && r.project === name).at(-1);
}

export function isUploaded(f: { where: string }): boolean {
  return f.where === "uploaded in the app";
}

export const MAX_UPLOAD = 25 * 1024 * 1024;
export function tooBig(size: number): boolean {
  return size > MAX_UPLOAD;
}

export function planButton(p: Project, managerBusy: boolean): { disabled: boolean; spinning: boolean; label: string } {
  const planning = p.planStatus === "planning";
  return {
    disabled: planning || managerBusy,
    spinning: planning,
    label: planning ? t("projects.planButton.planning") : p.planStatus === "ready" ? t("projects.planButton.replan") : t("projects.planButton.plan"),
  };
}

export type GateDraft = { enabled: boolean; text: string };

/** The checks form: the stored settings as text, one command per line. */
export const gateDraft = (p: Project): GateDraft => ({ enabled: !!p.gate?.enabled, text: (p.gate?.commands ?? []).join("\n") });

export const gateCommands = (text: string): string[] => text.split("\n").map(l => l.trim()).filter(Boolean);

export function planSaveBody(name: string, brief: string | null, conventions: string | null): Record<string, string> | null {
  if (brief === null && conventions === null) return null;
  const body: Record<string, string> = { name };
  if (brief !== null) body.brief = brief;
  if (conventions !== null) body.conventions = conventions;
  return body;
}

const TR_ASCII: Record<string, string> = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };

/** A project name from a folder path that fits the server's rule (ASCII letters, digits, space, . _ -; max 60). */
export function suggestProjectName(folder: string): string {
  const last = folder.split(/[\\/]/).filter(Boolean).pop() ?? "";
  if (/^[A-Za-z]:$/.test(last)) return "";
  const trim = (s: string) => s.replace(/^[-\s]+|[-\s]+$/g, "");
  const ascii = last.replace(/[çÇğĞıİöÖşŞüÜ]/g, c => TR_ASCII[c]!).replace(/[^\w. -]+/g, "-");
  return trim(trim(ascii).slice(0, 60));
}

export function shownProject(names: string[], selected: string, filter: string): string {
  if (names.includes(selected)) return selected;
  if (names.includes(filter)) return filter;
  return names[0] ?? "";
}

export function addedProject(prev: string[], next: string[]): string {
  if (!prev.length) return "";
  const seen = new Set(prev);
  return next.find(n => !seen.has(n)) ?? "";
}
