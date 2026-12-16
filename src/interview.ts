/** Pure interview logic: schema, manager JSON parsing, turn/answer/team validation, catalog, transcript, and file output. */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { DraftTeam, Interview, InterviewAnswer, InterviewDraft, InterviewOption, InterviewQuestion } from "./store.js";
import { TEAM_NAME_RE } from "./teams.js";
import { t } from "./i18n/index.js";

export const MAX_TURNS = 8;
// Same limits as Claude Code's AskUserQuestion: 1-4 questions per turn, 2-4 options per question (free text is always offered).
export const MIN_QUESTIONS = 1;
export const MAX_QUESTIONS = 4;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const CLAUDE_MD = "@AGENTS.md\n";
export const INTERVIEW_FILES = ["GEREKSINIMLER.md", "AGENTS.md", "CLAUDE.md"] as const;

const MAX_HEADER = 12;
const MAX_TEXT = 400;
const MAX_LABEL = 120;
const MAX_DESC = 300;
const MAX_OTHER = 500;
export const MAX_BRIEF = 8000;
export const MAX_CONVENTIONS = 4000;
export const MAX_DOC = 60_000;
const MAX_TEAMS = 6;
const MAX_TEAM_SKILLS = 12;
const MAX_TEAM_INSTRUCTIONS = 4000;
const MAX_SKILL_WHY = 200;
const MAX_CATALOG_DESC = 100;

export const INTERVIEW_SCHEMA: object = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["questions", "draft", "ready"] },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          header: { type: "string" },
          text: { type: "string" },
          multi: { type: "boolean" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                description: { type: "string" },
                recommended: { type: "boolean" }
              },
              required: ["label"]
            }
          }
        },
        required: ["id", "header", "text", "multi", "options"]
      }
    },
    draft: {
      type: "object",
      properties: {
        brief: { type: "string" },
        conventions: { type: "string" },
        requirements: { type: "string" },
        agents: { type: "string" },
        teams: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              description: { type: "string" },
              instructions: { type: "string" },
              startAfter: { type: "array", items: { type: "string" } },
              talksTo: { type: "array", items: { type: "string" } },
              ownsApi: { type: "boolean" },
              skills: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    why: { type: "string" }
                  },
                  required: ["name", "why"]
                }
              }
            },
            required: ["name", "description", "instructions", "startAfter", "talksTo", "ownsApi", "skills"]
          }
        }
      },
      required: ["brief", "conventions", "requirements", "agents"]
    }
  },
  required: ["kind"]
};

export type TurnResult =
  | { kind: "questions"; questions: InterviewQuestion[] }
  | { kind: "draft"; draft: InterviewDraft }
  | { kind: "ready" };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean) : [];

/** True when the draft teams' startAfter graph contains a cycle. */
export function draftCycle(teams: DraftTeam[]): boolean {
  const byName = new Map(teams.map(t => [t.name, t.startAfter]));
  const state = new Map<string, 1 | 2>();
  const visit = (name: string): boolean => {
    const st = state.get(name);
    if (st === 1) return true;
    if (st === 2) return false;
    state.set(name, 1);
    for (const dep of byName.get(name) ?? []) {
      if (byName.has(dep) && visit(dep)) return true;
    }
    state.set(name, 2);
    return false;
  };
  for (const t of teams) if (visit(t.name)) return true;
  return false;
}

function parseDraftTeams(
  raw: unknown, skillNames: ReadonlySet<string>, strict: boolean
): { ok: true; teams: DraftTeam[] } | { ok: false; msg: string } {
  if (!Array.isArray(raw)) return { ok: false, msg: strict ? t("interview.draft.invalidTeams") : "teams must be an array" };
  if (strict ? raw.length > MAX_TEAMS : raw.length < 1 || raw.length > MAX_TEAMS) {
    return { ok: false, msg: strict ? t("interview.draft.tooManyTeams", { max: MAX_TEAMS }) : `teams must contain 1 to ${MAX_TEAMS} items` };
  }
  const seenNames = new Set<string>();
  const teams: DraftTeam[] = [];
  for (const rawT of raw) {
    if (!isRecord(rawT)) return { ok: false, msg: strict ? t("interview.draft.invalidTeam") : "each team must be an object" };
    const name = typeof rawT.name === "string" ? rawT.name.trim() : "";
    if (!TEAM_NAME_RE.test(name)) {
      return { ok: false, msg: strict ? t("interview.draft.invalidTeamName", { name }) : `invalid team name: ${name}` };
    }
    if (seenNames.has(name)) {
      return { ok: false, msg: strict ? t("interview.draft.duplicateTeam", { name }) : `duplicate team name: ${name}` };
    }
    seenNames.add(name);
    const description = typeof rawT.description === "string" ? rawT.description.trim().slice(0, MAX_DESC) : "";
    const instructions = typeof rawT.instructions === "string" ? rawT.instructions.trim().slice(0, MAX_TEAM_INSTRUCTIONS) : "";
    const ownsApi = rawT.ownsApi === true;
    const seenSkills = new Set<string>();
    const skills: { name: string; why: string }[] = [];
    if (Array.isArray(rawT.skills)) {
      for (const rawS of rawT.skills) {
        if (!isRecord(rawS) || typeof rawS.name !== "string" || !rawS.name.trim()) {
          if (strict) return { ok: false, msg: t("interview.draft.invalidSkill") };
          continue;
        }
        const sName = rawS.name.trim();
        if (!skillNames.has(sName)) {
          if (strict) return { ok: false, msg: t("interview.draft.unknownSkill", { name: sName }) };
          continue;
        }
        if (seenSkills.has(sName)) continue;
        seenSkills.add(sName);
        if (skills.length >= MAX_TEAM_SKILLS) {
          if (strict) return { ok: false, msg: t("interview.draft.tooManySkills", { max: MAX_TEAM_SKILLS }) };
          break;
        }
        const why = typeof rawS.why === "string" ? rawS.why.trim().slice(0, MAX_SKILL_WHY) : "";
        skills.push({ name: sName, why });
      }
    }
    teams.push({
      name,
      description,
      instructions,
      startAfter: stringList(rawT.startAfter),
      talksTo: stringList(rawT.talksTo),
      ownsApi,
      skills
    });
  }
  const allNames = new Set(teams.map(t => t.name));
  for (const t of teams) {
    t.startAfter = [...new Set(t.startAfter.filter(n => n !== t.name && allNames.has(n)))];
    t.talksTo = [...new Set(t.talksTo.filter(n => n !== t.name && allNames.has(n)))];
  }
  if (draftCycle(teams)) {
    return { ok: false, msg: strict ? t("interview.draft.startCycle") : "startAfter cycle" };
  }
  return { ok: true, teams };
}

/** Normalizes and validates model-proposed draft teams (unknown/duplicate skills dropped, capped at 12). */
export function normalizeDraftTeams(
  raw: unknown, skillNames: ReadonlySet<string>
): { ok: true; teams: DraftTeam[] } | { ok: false; reason: string } {
  const r = parseDraftTeams(raw, skillNames, false);
  return r.ok ? r : { ok: false, reason: r.msg };
}

/** Strictly validates user-edited draft teams before apply (unknown skills or >12 skills return Turkish errors). */
export function checkDraftTeams(
  teams: unknown, skills: Record<string, unknown>
): { ok: true; teams: DraftTeam[] } | { ok: false; error: string } {
  const names = new Set(Object.entries(skills).filter(([, v]) => v !== undefined).map(([k]) => k));
  const r = parseDraftTeams(teams, names, true);
  return r.ok ? r : { ok: false, error: r.msg };
}

/** Draft team names that already exist in state and are not listed in `overwrite`. */
export function conflictingTeams(existing: Record<string, unknown>, teams: DraftTeam[], overwrite: string[]): string[] {
  const allow = new Set(overwrite);
  return teams.map(t => t.name).filter(n => Object.hasOwn(existing, n) && existing[n] !== undefined && !allow.has(n));
}

/** Formats library skills as sorted catalog lines ("name — first 100 chars of description", or bare name). */
export function skillCatalog(skills: Record<string, { name: string; description?: string }>): string {
  return Object.values(skills)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(k => {
      const desc = (k.description ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CATALOG_DESC);
      return desc ? `${k.name} — ${desc}` : k.name;
    })
    .join("\n");
}

function extractObjectAt(text: string, start: number): { end: number; value: unknown } | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try { return { end: i, value: JSON.parse(text.slice(start, i + 1)) }; }
        catch { return null; }
      }
    }
  }
  return null;
}

function lastBalancedObject(text: string): unknown {
  let last: unknown = null;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    if (text.indexOf("}", i) < 0) break;
    const found = extractObjectAt(text, i);
    if (found) {
      last = found.value;
      i = found.end;
    }
  }
  return last;
}

function parseTextPayload(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { /* fall back to the last balanced JSON object */ }
  return lastBalancedObject(trimmed);
}

function unwrapEnvelope(obj: Record<string, unknown>): unknown {
  if (obj.structured_output != null) return obj.structured_output;
  if (typeof obj.result === "string") return parseTextPayload(obj.result);
  if (obj.type === "result") return null;
  return obj;
}

/** Parses the normalized JSON payload returned by an engine's interview `result()` (also unwraps legacy Claude envelopes). */
export function readManagerJson(text: string): unknown {
  const raw = text.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (isRecord(parsed)) return unwrapEnvelope(parsed);
    return null;
  } catch { /* text is not a single JSON object; fall back to balanced-object scan */ }
  const found = lastBalancedObject(raw);
  return isRecord(found) ? unwrapEnvelope(found) : found;
}

/** Validates and normalizes 1-4 manager questions with 2-4 options each (shared by the interview and chat question cards). */
export function parseQuestions(raw: unknown): { ok: true; questions: InterviewQuestion[] } | { ok: false; reason: string } {
  if (!Array.isArray(raw) || raw.length < MIN_QUESTIONS || raw.length > MAX_QUESTIONS) {
    return { ok: false, reason: `questions must contain ${MIN_QUESTIONS} to ${MAX_QUESTIONS} items` };
  }
  const seenIds = new Set<string>();
  const questions: InterviewQuestion[] = [];
  for (const rawQ of raw) {
    if (!isRecord(rawQ)) return { ok: false, reason: "each question must be an object" };
    if (typeof rawQ.id !== "string" || !rawQ.id.trim()) return { ok: false, reason: "question id must be a non-empty string" };
    const id = rawQ.id.trim();
    if (seenIds.has(id)) return { ok: false, reason: "question ids must be unique" };
    seenIds.add(id);
    if (typeof rawQ.header !== "string" || !rawQ.header.trim()) return { ok: false, reason: "question header must be a non-empty string" };
    const header = rawQ.header.trim().slice(0, MAX_HEADER);
    if (typeof rawQ.text !== "string" || !rawQ.text.trim()) return { ok: false, reason: "question text must be a non-empty string" };
    const text = rawQ.text.trim().slice(0, MAX_TEXT);
    if (typeof rawQ.multi !== "boolean") return { ok: false, reason: "question multi must be a boolean" };
    if (!Array.isArray(rawQ.options) || rawQ.options.length < MIN_OPTIONS || rawQ.options.length > MAX_OPTIONS) {
      return { ok: false, reason: `each question must have ${MIN_OPTIONS} to ${MAX_OPTIONS} options` };
    }
    const seenLabels = new Set<string>();
    let recCount = 0;
    const options: InterviewOption[] = [];
    for (const rawO of rawQ.options) {
      if (!isRecord(rawO)) return { ok: false, reason: "each option must be an object" };
      if (typeof rawO.label !== "string" || !rawO.label.trim()) return { ok: false, reason: "option label must be a non-empty string" };
      const label = rawO.label.trim().slice(0, MAX_LABEL);
      if (seenLabels.has(label)) return { ok: false, reason: "option labels must be unique within a question" };
      seenLabels.add(label);
      if (rawO.description !== undefined && rawO.description !== null && typeof rawO.description !== "string") {
        return { ok: false, reason: "option description must be a string" };
      }
      if (rawO.recommended !== undefined && rawO.recommended !== null && typeof rawO.recommended !== "boolean") {
        return { ok: false, reason: "option recommended must be a boolean" };
      }
      const opt: InterviewOption = { label };
      const desc = typeof rawO.description === "string" ? rawO.description.trim().slice(0, MAX_DESC) : "";
      if (desc) opt.description = desc;
      if (rawO.recommended === true) { opt.recommended = true; recCount++; }
      options.push(opt);
    }
    if (recCount > 1) return { ok: false, reason: "at most one option per question may be recommended" };
    questions.push({ id, header, text, multi: rawQ.multi, options });
  }
  return { ok: true, questions };
}

/** Validates and normalizes one manager turn response (questions, ready, or the draft with optional teams). */
export function validateTurn(
  v: unknown, mustDraft: boolean, skillNames: ReadonlySet<string> = new Set()
): { ok: true; value: TurnResult } | { ok: false; reason: string } {
  if (!isRecord(v)) return { ok: false, reason: "reply must be a JSON object" };
  if (v.kind === "ready") {
    if (mustDraft) return { ok: false, reason: "taslak bekleniyordu" };
    return { ok: true, value: { kind: "ready" } };
  }
  if (v.kind === "questions") {
    if (mustDraft) return { ok: false, reason: "taslak bekleniyordu" };
    const parsed = parseQuestions(v.questions);
    return parsed.ok ? { ok: true, value: { kind: "questions", questions: parsed.questions } } : parsed;
  }
  if (v.kind === "draft") {
    if (!mustDraft) return { ok: true, value: { kind: "ready" } };
    if (!isRecord(v.draft)) return { ok: false, reason: "draft object is required" };
    const d = v.draft;
    for (const key of ["brief", "conventions", "requirements", "agents"] as const) {
      if (typeof d[key] !== "string" || !d[key].trim()) {
        return { ok: false, reason: `draft.${key} must be a non-empty string` };
      }
    }
    const draft: InterviewDraft = {
      brief: (d.brief as string).trim().slice(0, MAX_BRIEF),
      conventions: (d.conventions as string).trim().slice(0, MAX_CONVENTIONS),
      requirements: (d.requirements as string).trim().slice(0, MAX_DOC),
      agents: (d.agents as string).trim().slice(0, MAX_DOC)
    };
    // An empty list means no team proposal, like an absent field (Codex strict mode emits [] for "no teams").
    if (d.teams !== undefined && !(Array.isArray(d.teams) && d.teams.length === 0)) {
      const teams = normalizeDraftTeams(d.teams, skillNames);
      if (!teams.ok) return { ok: false, reason: teams.reason };
      draft.teams = teams.teams;
    }
    return { ok: true, value: { kind: "draft", draft } };
  }
  return { ok: false, reason: "kind must be 'questions', 'draft' or 'ready'" };
}

/** Validates user answers for the current turn; partial answers are allowed only when `finish` is true. */
export function validateAnswers(
  q: InterviewQuestion[], a: unknown, finish: boolean
): { ok: true; value: InterviewAnswer[] } | { ok: false; error: string } {
  if (!Array.isArray(a)) return { ok: false, error: t("interview.invalidAnswer") };
  const byId = new Map(q.map(item => [item.id, item]));
  const seen = new Set<string>();
  const byAnswer = new Map<string, InterviewAnswer>();
  const value: InterviewAnswer[] = [];
  for (const raw of a) {
    if (!isRecord(raw) || typeof raw.questionId !== "string") return { ok: false, error: t("interview.invalidAnswer") };
    const question = byId.get(raw.questionId);
    if (!question || seen.has(raw.questionId)) return { ok: false, error: t("interview.invalidAnswer") };
    seen.add(raw.questionId);
    if (!Array.isArray(raw.selected)) return { ok: false, error: t("interview.invalidAnswer") };
    const allowed = new Set(question.options.map(o => o.label));
    const picked = new Set<string>();
    const selected: string[] = [];
    for (const s of raw.selected) {
      if (typeof s !== "string" || !allowed.has(s) || picked.has(s)) return { ok: false, error: t("interview.invalidAnswer") };
      picked.add(s);
      selected.push(s);
    }
    if (!question.multi && selected.length > 1) return { ok: false, error: t("interview.invalidAnswer") };
    let other: string | undefined;
    if (raw.other !== undefined) {
      if (typeof raw.other !== "string") return { ok: false, error: t("interview.invalidAnswer") };
      const trimmed = raw.other.trim().slice(0, MAX_OTHER);
      if (trimmed) other = trimmed;
    }
    const ans: InterviewAnswer = { questionId: question.id, selected };
    if (other !== undefined) ans.other = other;
    byAnswer.set(question.id, ans);
    value.push(ans);
  }
  if (!finish) {
    for (const item of q) {
      const ans = byAnswer.get(item.id);
      if (!ans || (ans.selected.length === 0 && !ans.other)) return { ok: false, error: t("interview.answerAll") };
    }
  }
  return { ok: true, value };
}

/** Formats all completed and current interview turns into plain text for the next manager prompt. */
export function transcript(iv: Interview): string {
  return iv.turns.map((turn, i) => {
    const ansById = new Map((turn.answers ?? []).map(a => [a.questionId, a]));
    const lines = [`Turn ${i + 1}`];
    for (const qu of turn.questions) {
      lines.push(`- [${qu.header}] ${qu.text}${qu.multi ? " (multi)" : ""}`);
      const opts = qu.options.map(o =>
        o.label + (o.recommended ? " (recommended)" : "") + (o.description ? ` — ${o.description}` : "")
      ).join("; ");
      lines.push(`  Options: ${opts}`);
      const a = ansById.get(qu.id);
      const parts: string[] = [];
      if (a?.selected.length) parts.push(a.selected.join(", "));
      if (a?.other) parts.push(`Other: ${a.other}`);
      lines.push(`  Answer: ${parts.length ? parts.join("; ") : "(none)"}`);
    }
    return lines.join("\n");
  }).join("\n\n");
}

/** Checks target folder existence and returns interview files that already exist and are not in `overwrite`. */
export async function checkInterviewFiles(
  dir: string, overwrite: string[]
): Promise<{ ok: true } | { ok: false; missing: true } | { ok: false; exists: string[] }> {
  try {
    const st = await fs.stat(dir);
    if (!st.isDirectory()) return { ok: false, missing: true };
  } catch {
    return { ok: false, missing: true };
  }
  const allow = new Set(overwrite);
  const exists: string[] = [];
  for (const name of INTERVIEW_FILES) {
    if (allow.has(name)) continue;
    try {
      await fs.lstat(path.join(dir, name));
      exists.push(name);
    } catch { /* file does not exist */ }
  }
  if (exists.length) return { ok: false, exists };
  return { ok: true };
}

/** Checks target folder and existing files before writing GEREKSINIMLER.md, AGENTS.md and CLAUDE.md. */
export async function writeInterviewFiles(
  dir: string, d: InterviewDraft, overwrite: string[]
): Promise<{ ok: true } | { ok: false; missing: true } | { ok: false; exists: string[] }> {
  const check = await checkInterviewFiles(dir, overwrite);
  if (!check.ok) return check;
  const allow = new Set(overwrite);
  const contents: Record<(typeof INTERVIEW_FILES)[number], string> = {
    "GEREKSINIMLER.md": d.requirements,
    "AGENTS.md": d.agents,
    "CLAUDE.md": CLAUDE_MD
  };
  for (const name of INTERVIEW_FILES) {
    try {
      await fs.writeFile(path.join(dir, name), contents[name], allow.has(name) ? "utf8" : { encoding: "utf8" as const, flag: "wx" });
    } catch {
      return { ok: false, exists: [name] };
    }
  }
  return { ok: true };
}
