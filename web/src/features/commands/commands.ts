import type { Skill } from "../../api/types";

/** [name, argument hint, argument required, description] */
export const CMDS: [string, string, boolean, string][] = [
  ["/yardim", "", false, "komutları listeler"],
  ["/durum", "", false, "panonun özeti"],
  ["/duraklat", "[simdi]", false, "yeni iş başlatmayı durdurur"],
  ["/devam", "", false, "devam ettirir"],
  ["/planla", "<proje>", true, "projeyi üst ajana planlatır"],
  ["/triyaj", "", false, "engelli görevleri yeniden inceletir"],
  ["/yeniden", "<görev no>", true, "görevi yeniden açar"],
  ["/not", "<görev no> <metin>", true, "göreve not ekler"],
  ["/model", "[<motor>:]<model>", true, "üst ajanın motoru, modeli ve eforu (ör. opus-high, claude:opus)"],
  ["/dil", "<tr|en>", true, "çıktı dili"],
  ["/temizle", "", false, "üst ajanın konuşma bağlamını sıfırlar"],
  ["/compact", "", false, "üst ajan özet yazar, bağlam temizlenir"],
  ["/senkronla", "[liste]", false, "Claude Code becerilerini (Figma vb.) kütüphaneye ekler"],
];

export function commandHints(input: string, skills: Record<string, Skill>): { insert: string; label: string; hint: string; skill: boolean }[] {
  if (!input.startsWith("/") || input.includes(" ")) return [];
  const q = input.slice(1).toLowerCase();
  const cmds = CMDS.filter(c => c[0].slice(1).startsWith(q))
    .map(c => ({ insert: c[2] ? c[0] + " " : c[0], label: c[0] + (c[1] ? " " + c[1] : ""), hint: c[3], skill: false }));
  const sk = Object.keys(skills).sort()
    .filter(n => !(skills[n].description ?? "").includes(" reference: ") && (q === "" || n.toLowerCase().includes(q)))
    .slice(0, 40)
    .map(n => ({ insert: "/" + n + " ", label: "/" + n, hint: "beceri · " + (skills[n].description ?? "").slice(0, 70), skill: true }));
  return [...cmds, ...sk];
}
