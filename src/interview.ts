/** Pure interview logic: schema, manager JSON parsing, turn/answer validation, transcript formatting, and file output. */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Interview, InterviewAnswer, InterviewDraft, InterviewOption, InterviewQuestion } from "./store.js";

export const MAX_TURNS = 8;
export const CLAUDE_MD = "@AGENTS.md\n";
export const INTERVIEW_FILES = ["GEREKSINIMLER.md", "AGENTS.md", "CLAUDE.md"] as const;

const MAX_HEADER = 12;
const MAX_TEXT = 400;
const MAX_LABEL = 120;
const MAX_DESC = 300;
const MAX_OTHER = 500;
const MAX_BRIEF = 8000;
const MAX_CONVENTIONS = 4000;
const MAX_DOC = 60_000;
const ERR_INCOMPLETE = "Bütün soruları cevaplayın.";
const ERR_INVALID = "Geçersiz cevap.";

export const INTERVIEW_SCHEMA: object = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["questions", "draft"] },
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
        agents: { type: "string" }
      },
      required: ["brief", "conventions", "requirements", "agents"]
    }
  },
  required: ["kind"]
};

export type TurnResult =
  | { kind: "questions"; questions: InterviewQuestion[] }
  | { kind: "draft"; draft: InterviewDraft };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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

/** Extracts the model's JSON payload from `claude -p --output-format json` stdout (with raw-text fallback). */
export function readManagerJson(stdout: string): unknown {
  const raw = stdout.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (isRecord(parsed)) return unwrapEnvelope(parsed);
    return null;
  } catch { /* stdout is not a single JSON envelope; fall back to balanced-object scan */ }
  const found = lastBalancedObject(raw);
  return isRecord(found) ? unwrapEnvelope(found) : found;
}

/** Validates and normalizes one manager turn response (either 2–4 questions or the 4-field draft). */
export function validateTurn(v: unknown, mustDraft: boolean): { ok: true; value: TurnResult } | { ok: false; reason: string } {
  if (!isRecord(v)) return { ok: false, reason: "reply must be a JSON object" };
  if (v.kind === "questions") {
    if (mustDraft) return { ok: false, reason: "taslak bekleniyordu" };
    if (!Array.isArray(v.questions) || v.questions.length < 2 || v.questions.length > 4) {
      return { ok: false, reason: "questions must contain 2 to 4 items" };
    }
    const seenIds = new Set<string>();
    const questions: InterviewQuestion[] = [];
    for (const rawQ of v.questions) {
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
      if (!Array.isArray(rawQ.options) || rawQ.options.length < 2 || rawQ.options.length > 4) {
        return { ok: false, reason: "each question must have 2 to 4 options" };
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
    return { ok: true, value: { kind: "questions", questions } };
  }
  if (v.kind === "draft") {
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
    return { ok: true, value: { kind: "draft", draft } };
  }
  return { ok: false, reason: "kind must be 'questions' or 'draft'" };
}

/** Validates user answers for the current turn; partial answers are allowed only when `finish` is true. */
export function validateAnswers(
  q: InterviewQuestion[], a: unknown, finish: boolean
): { ok: true; value: InterviewAnswer[] } | { ok: false; error: string } {
  if (!Array.isArray(a)) return { ok: false, error: ERR_INVALID };
  const byId = new Map(q.map(item => [item.id, item]));
  const seen = new Set<string>();
  const byAnswer = new Map<string, InterviewAnswer>();
  const value: InterviewAnswer[] = [];
  for (const raw of a) {
    if (!isRecord(raw) || typeof raw.questionId !== "string") return { ok: false, error: ERR_INVALID };
    const question = byId.get(raw.questionId);
    if (!question || seen.has(raw.questionId)) return { ok: false, error: ERR_INVALID };
    seen.add(raw.questionId);
    if (!Array.isArray(raw.selected)) return { ok: false, error: ERR_INVALID };
    const allowed = new Set(question.options.map(o => o.label));
    const picked = new Set<string>();
    const selected: string[] = [];
    for (const s of raw.selected) {
      if (typeof s !== "string" || !allowed.has(s) || picked.has(s)) return { ok: false, error: ERR_INVALID };
      picked.add(s);
      selected.push(s);
    }
    if (!question.multi && selected.length > 1) return { ok: false, error: ERR_INVALID };
    let other: string | undefined;
    if (raw.other !== undefined) {
      if (typeof raw.other !== "string") return { ok: false, error: ERR_INVALID };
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
      if (!ans || (ans.selected.length === 0 && !ans.other)) return { ok: false, error: ERR_INCOMPLETE };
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

/** Checks target folder and existing files before writing GEREKSINIMLER.md, AGENTS.md and CLAUDE.md. */
export async function writeInterviewFiles(
  dir: string, d: InterviewDraft, overwrite: string[]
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
