import type { Skill } from "../../api/types";
import { t } from "../../i18n";

/** [name, argument hint, argument required, description] */
export const CMDS: [string, string, boolean, string][] = [
  ["/yardim", "", false, t("commands.help")],
  ["/durum", "", false, t("commands.status")],
  ["/duraklat", "[simdi]", false, t("commands.pause")],
  ["/devam", "", false, t("commands.resume")],
  ["/planla", "<proje>", true, t("commands.plan")],
  ["/triyaj", "", false, t("commands.triage")],
  ["/yeniden", "<görev no>", true, t("commands.reopen")],
  ["/not", "<görev no> <metin>", true, t("commands.note")],
  ["/model", "[<motor>:]<model>", true, t("commands.model")],
  ["/dil", "<tr|en>", true, t("commands.lang")],
  ["/temizle", "", false, t("commands.clear")],
  ["/compact", "", false, t("commands.compact")],
  ["/senkronla", "[liste]", false, t("commands.sync")],
];

export function commandHints(input: string, skills: Record<string, Skill>): { insert: string; label: string; hint: string; skill: boolean }[] {
  if (!input.startsWith("/") || input.includes(" ")) return [];
  const q = input.slice(1).toLowerCase();
  const cmds = CMDS.filter(c => c[0].slice(1).startsWith(q))
    .map(c => ({ insert: c[2] ? c[0] + " " : c[0], label: c[0] + (c[1] ? " " + c[1] : ""), hint: c[3], skill: false }));
  const sk = Object.keys(skills).sort()
    .filter(n => !(skills[n].description ?? "").includes(" reference: ") && (q === "" || n.toLowerCase().includes(q)))
    .slice(0, 40)
    .map(n => ({ insert: "/" + n + " ", label: "/" + n, hint: t("commands.skillHint", { description: (skills[n].description ?? "").slice(0, 70) }), skill: true }));
  return [...cmds, ...sk];
}
