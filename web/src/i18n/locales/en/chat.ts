import type { Shape } from "../../core";
import type tr from "../tr/chat";

/** English messages for chat. */
export default {
  questions: {
    recommended: " (Recommended)",
    otherPlaceholder: "Or write your own answer…",
    freeText: "Or write freely below.",
    unanswered: "Not answered: your next message was sent to the manager agent.",
  },
  proposal: {
    title: "Project proposal: {name}",
    brief: "Brief",
    created: "Created",
    goToProjects: "Go to Projects",
    draftHint: "Review the draft in the project with \"Back to conversation\" and apply it.",
    dismissed: "Dismissed.",
    summary: "Folder and project record",
    summaryDraft: "Folder, project record and draft: GEREKSINIMLER.md, AGENTS.md",
    summaryTeams: " and teams: {count}",
  },
} satisfies Shape<typeof tr>;
