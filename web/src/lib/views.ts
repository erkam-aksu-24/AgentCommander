import { t } from "../i18n";

export type ViewId = "board" | "live" | "projects" | "memory" | "teams" | "team" | "skills" | "usage" | "settings";

export const VIEWS: { id: ViewId; label: string; title: string }[] = [
  { id: "board", label: t("shell.views.board.label"), title: t("shell.views.board.title") },
  { id: "live", label: t("shell.views.live.label"), title: t("shell.views.live.title") },
  { id: "projects", label: t("shell.views.projects.label"), title: t("shell.views.projects.title") },
  { id: "memory", label: t("shell.views.memory.label"), title: t("shell.views.memory.title") },
  { id: "teams", label: t("shell.views.teams.label"), title: t("shell.views.teams.title") },
  { id: "team", label: t("shell.views.team.label"), title: t("shell.views.team.title") },
  { id: "skills", label: t("shell.views.skills.label"), title: t("shell.views.skills.title") },
  { id: "usage", label: t("shell.views.usage.label"), title: t("shell.views.usage.title") },
];

/** Settings is not a tab: it opens from the gear in the top dock. */
export const SETTINGS_VIEW: { id: ViewId; label: string; title: string } = {
  id: "settings", label: t("shell.views.settings.label"), title: t("shell.views.settings.title"),
};

const ALL_VIEWS = [...VIEWS, SETTINGS_VIEW];

/** "#team" -> "team"; anything that is not a view id -> null. */
export function parseViewHash(hash: string): ViewId | null {
  const id = hash.replace(/^#/, "");
  return ALL_VIEWS.find(v => v.id === id)?.id ?? null;
}
