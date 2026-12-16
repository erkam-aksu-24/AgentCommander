import type { Tree } from "../../core";

/** Messages for the chat cards (manager questions and project proposals). */
export default {
  questions: {
    recommended: " (Önerilen)",
    otherPlaceholder: "Ya da kendi cevabını yaz…",
    freeText: "Ya da aşağıya serbestçe yaz.",
    unanswered: "Cevaplanmadı: sonraki mesajın üst ajana iletildi.",
  },
  proposal: {
    title: "Proje önerisi: {name}",
    brief: "Özet",
    created: "Oluşturuldu",
    goToProjects: "Projelere git",
    draftHint: "Taslağı projede \"Konuşmaya dön\" ile inceleyip uygula.",
    dismissed: "Vazgeçildi.",
    summary: "Klasör ve proje kaydı",
    summaryDraft: "Klasör, proje kaydı ve taslak: GEREKSINIMLER.md, AGENTS.md",
    summaryTeams: " ve {count} takım",
  },
} satisfies Tree;
