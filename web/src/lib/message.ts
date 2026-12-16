import type { Message } from "../api/types";
import { t } from "../i18n";

const MAX_FEED = 200;

/** Splits message text on backticks into plain and inline-code parts. An unclosed backtick stays plain text. */
export function splitCode(text: string): { code: boolean; text: string }[] {
  const parts = text.split("`");
  const out: { code: boolean; text: string }[] = [];
  parts.forEach((p, i) => {
    if (i % 2 === 1 && i < parts.length - 1) out.push({ code: true, text: p });
    else if (i % 2 === 1) out.push({ code: false, text: "`" + p });
    else if (p) out.push({ code: false, text: p });
  });
  return out;
}

/** Returns the last 200 messages for the selected project, or general messages when project is empty. */
export function feedFor(messages: Message[], project: string): Message[] {
  return messages.filter(m => (project ? m.project === project : !m.project)).slice(-MAX_FEED);
}

/** Header title for the message panel. */
export function feedTitle(project: string): string {
  return project ? t("shell.rightPanel.feedTitleProject", { project }) : t("shell.rightPanel.feedTitle");
}

/** Placeholder text for the message composer input. */
export function composerPlaceholder(project: string): string {
  return project ? t("shell.composer.placeholderProject", { project }) : t("shell.composer.placeholder");
}

/** Empty-state text for the message feed. */
export function emptyFeedText(project: string): string {
  return project
    ? t("shell.rightPanel.emptyProject")
    : t("shell.rightPanel.empty");
}
