import type { Tree } from "../../core";

/** Slash-command descriptions (the command names themselves are syntax and stay in code). */
export default {
  help: "komutları listeler",
  status: "panonun özeti",
  pause: "yeni iş başlatmayı durdurur",
  resume: "devam ettirir",
  plan: "projeyi üst ajana planlatır",
  triage: "engelli görevleri yeniden inceletir",
  reopen: "görevi yeniden açar",
  note: "göreve not ekler",
  model: "üst ajanın motoru, modeli ve eforu (ör. opus-high, claude:opus)",
  lang: "çıktı dili",
  clear: "üst ajanın konuşma bağlamını sıfırlar",
  compact: "üst ajan özet yazar, bağlam temizlenir",
  sync: "Claude Code becerilerini (Figma vb.) kütüphaneye ekler",
  skillHint: "beceri · {description}",
  /** Argument placeholders shown in the hint list (inside <…>). */
  args: { project: "proje", taskNo: "görev no", text: "metin", engine: "motor" },
} satisfies Tree;
