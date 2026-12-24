import type { Leftover } from "../../../src/cleanup";
import { t } from "../i18n";

/** Choices of the age limit in days; 0 = off. */
export const CLEANUP_DAYS = [0, 7, 14, 30, 90] as const;

export const REASON_LABEL: Record<Leftover["reason"], string> = {
  blocked: t("cleanup.reason.blocked"),
  deleted: t("cleanup.reason.deleted"),
  replaced: t("cleanup.reason.replaced"),
  unmerged: t("cleanup.reason.unmerged"),
  unknown: t("cleanup.reason.unknown"),
};

/** One selection key per branch and tip: a branch that moved is a new row and is not selected any more. */
export const leftoverKey = (l: Pick<Leftover, "project" | "branch" | "head">): string => [l.project, l.branch, l.head].join("\n");

export function ageText(at: string, now: number): string {
  const days = Math.floor((now - Date.parse(at)) / 86_400_000);
  return days > 0 ? t("cleanup.age", { count: days }) : t("cleanup.today");
}

/** What a removal of the picked branches throws away, for the confirmation. */
export function lossSummary(items: Leftover[]): { commits: number; dirty: number } {
  return { commits: items.reduce((n, l) => n + l.commits, 0), dirty: items.filter(l => l.dirty).length };
}
