import type { ApiState, Profile, Run } from "../api/types";
import type { ModelOption } from "../api/useModelCatalog";

const EFFORT_LABEL: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max" };

/** Effort choices for a Claude model; "" = the model's default effort. */
export const EFFORT_OPTIONS: { id: string; label: string }[] = [
  { id: "", label: "Varsayılan efor" },
  ...Object.entries(EFFORT_LABEL).map(([id, label]) => ({ id, label: label + " efor" })),
];

/** "opus-high" -> { base: "opus", effort: "high" }; an alias without a known effort suffix is all base. */
export function splitAlias(alias: string): { base: string; effort: string } {
  const m = /^(.+)-(low|medium|high|xhigh|max)$/.exec(alias);
  return m ? { base: m[1], effort: m[2] } : { base: alias, effort: "" };
}

export function joinClaude(base: string, effort: string): string {
  return effort ? base + "-" + effort : base;
}

/** The distinct base models (haiku, sonnet, opus…) of the catalog; the current one stays selectable. */
export function claudeBaseOptions(catalog: string[], current: string): string[] {
  const bases = [...new Set(catalog.map(a => splitAlias(a).base))];
  const cur = splitAlias(current).base;
  return bases.includes(cur) ? bases : [...bases, cur];
}

/** "opus-high" -> "Claude Opus (High)"; an alias that does not fit the pattern is kept as is. */
export function claudeLabel(alias: string): string {
  const m = /^([a-z]+)(?:-(low|medium|high|xhigh|max))?$/.exec(alias);
  if (!m) return "Claude " + alias;
  return "Claude " + m[1].charAt(0).toUpperCase() + m[1].slice(1) + (m[2] ? " (" + EFFORT_LABEL[m[2]] + ")" : "");
}

export const DEF_AGY: Record<number, string> = {
  1: "gemini-3.8-flash-low", 2: "gemini-3.8-flash-medium", 3: "gemini-4-hydrogen-high",
  4: "gemini-4-neon-high", 5: "gemini-4-neon-xhigh", 6: "gemini-4-neon-xhigh",
};
export const DEF_CLAUDE: Record<number, string> = {
  1: "haiku-low", 2: "haiku-medium", 3: "sonnet-medium", 4: "sonnet-high", 5: "opus-high", 6: "opus-xhigh",
};
export const LEVEL_DESCRIPTIONS: Record<number, string> = {
  1: "Yeniden adlandırma, tek satır, metin",
  2: "Küçük bir fonksiyon veya dosya",
  3: "Birkaç dosyalık normal özellik / hata",
  4: "Zor mantık, entegrasyon, hata ayıklama",
  5: "Mimari, eşzamanlılık, güvenlik, performans",
  6: "Açık uçlu tasarım, derin yeniden yapılandırma",
};

export function defaultModel(engine: "agy" | "claude", level: number, agy: { id: string }[]): string {
  if (engine === "claude") return DEF_CLAUDE[level] ?? "sonnet";
  const want = DEF_AGY[level];
  return agy.some(m => m.id === want) || !agy.length ? want : agy[0].id;
}

/** Choices for a level's model select; a current model missing from the list stays selectable. */
export function levelModelOptions(engine: "agy" | "claude", current: string, agy: ModelOption[], claude: string[]): ModelOption[] {
  if (engine === "claude") {
    const ids = !current || claude.includes(current) ? claude : [...claude, current];
    return ids.map(id => ({ id, name: claudeLabel(id) }));
  }
  return agy.some(m => m.id === current) ? agy : [...agy, { id: current, name: current }];
}

export function levelUsage(s: ApiState, level: number): { open: number; total: number; skills: number } {
  const ts = s.tasks.filter(t => (t.level || 3) === level);
  return {
    open: ts.filter(t => t.status !== "done").length,
    total: ts.length,
    skills: Object.values(s.skills).filter(k => (k.levels || []).includes(level)).length,
  };
}

/** What a worker of this level reads each task: level skills plus global ones; the prompt limit is about 14 KB. */
export function levelSkillInfo(s: ApiState, level: number): { applied: number; globals: number; kb: number; over: boolean } {
  const all = Object.values(s.skills);
  const applied = all.filter(k => (k.levels || []).includes(level));
  const globals = all.filter(k => k.global);
  const kb = Math.round([...applied, ...globals].reduce((n, k) => n + (k.size || 0), 0) / 1024);
  return { applied: applied.length, globals: globals.length, kb, over: kb > 14 };
}

export function nextLevels(levels: number[] | undefined, level: number, on: boolean): number[] {
  const cur = (levels || []).filter(x => x !== level);
  return (on ? [...cur, level] : cur).sort((a, b) => a - b);
}

export function runLabel(s: ApiState, run: Run): string {
  if (run.kind === "plan") return "Plan: " + (run.project ?? "");
  if (run.kind === "interview") return "Tanımlama: " + (run.project ?? "");
  if (run.kind === "chat") return "Mesaja yanıt";
  if (run.kind === "review") return "İnceleme";
  const t = s.tasks.find(x => x.id === run.taskId);
  return t ? "#" + t.id + " " + t.title : "Görev";
}

export function runKindTag(kind: Run["kind"]): string {
  return kind === "plan" ? "PLAN" : kind === "review" ? "İNCELEME" : kind === "chat" ? "SOHBET" : kind === "triage" ? "TRİYAJ" : kind === "interview" ? "TANIMLAMA" : "İŞÇİ";
}

export function splitList(text: string, by: "lines" | "commas"): string[] {
  return text.split(by === "lines" ? "\n" : /[, ]+/).map(x => x.trim()).filter(Boolean);
}

type ProfileBody = { name: string; model: string; project: string; enabled: boolean; extraInstructions: string; skills: string[] };
export function profileBody(p: Profile, over: Partial<ProfileBody>): ProfileBody {
  return { name: p.name, model: p.model, enabled: p.enabled, skills: p.skills, project: p.project || "", extraInstructions: p.extraInstructions || "", ...over };
}
