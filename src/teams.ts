/**
 * Teams: named groups of workers (e.g. backend, frontend) with their own project, skill set and instructions.
 *  - startAfter: the team starts only when every task of those teams is done (otherwise teams run side by side).
 *  - talksTo: two teams that share a "bridge" folder <COLLAB_DIR>/bridges/<a>__<b>/ with API.md (the contract, written by the
 *    team that owns the API) and CHANNEL.md (an append-only message board). Workers read both in their prompt and write to them.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type State, type Task, type Team } from "./store.js";

export const TEAM_NAME_RE = /^[\p{L}\p{N}_. -]{1,40}$/u; // Unicode letters so Turkish names like "güvenlik kontrol" work
const safe = (n: string) => n.replace(/[^\w.-]/g, "_");
export const bridgeDir = (a: string, b: string) => path.join(COLLAB_DIR, "bridges", [safe(a), safe(b)].sort().join("__"));

/** Teams a team shares a bridge with (declared on either side), only those that exist. */
export function peersOf(s: Pick<State, "teams">, name: string): string[] {
  const mine = s.teams[name];
  const out = new Set<string>(mine?.talksTo ?? []);
  for (const t of Object.values(s.teams)) if (t.name !== name && t.talksTo.includes(name)) out.add(t.name);
  out.delete(name);
  return [...out].filter(n => s.teams[n]).sort();
}

/** Which of the two teams writes API.md: the one flagged ownsApi, else the one that starts first, else alphabetical. */
export function bridgeOwner(s: Pick<State, "teams">, a: string, b: string): string {
  const ta = s.teams[a], tb = s.teams[b];
  if (ta?.ownsApi && !tb?.ownsApi) return a;
  if (tb?.ownsApi && !ta?.ownsApi) return b;
  if (tb?.startAfter.includes(a)) return a;
  if (ta?.startAfter.includes(b)) return b;
  return [a, b].sort()[0]!;
}

export async function ensureBridge(a: string, b: string): Promise<string> {
  const dir = bridgeDir(a, b);
  await fs.mkdir(dir, { recursive: true });
  const init = async (file: string, text: string) => { try { await fs.access(path.join(dir, file)); } catch { await fs.writeFile(path.join(dir, file), text, "utf8"); } };
  await init("API.md", `# API contract: ${a} <-> ${b}\n\n(Not written yet. The API-owning team fills this in: base URL, auth, then every endpoint with method, path, request and response JSON, status codes and errors.)\n`);
  await init("CHANNEL.md", `# Channel: ${a} <-> ${b}\n\nAppend-only message board. One message per line: [team · task #id] text\n`);
  return dir;
}

async function tail(file: string, max: number): Promise<{ text: string; size: number }> {
  try {
    const buf = (await fs.readFile(file, "utf8")).replace(/^\uFEFF/, "");
    return { text: buf.length > max ? "…" + buf.slice(-max) : buf, size: Buffer.byteLength(buf, "utf8") };
  } catch { return { text: "", size: 0 }; }
}

export interface BridgeView { dir: string; api: string; apiSize: number; channel: string; channelSize: number }
export async function readBridge(a: string, b: string, apiCap = 4000, chanCap = 2500): Promise<BridgeView> {
  const dir = await ensureBridge(a, b);
  const api = await fs.readFile(path.join(dir, "API.md"), "utf8").catch(() => "");
  const ch = await tail(path.join(dir, "CHANNEL.md"), chanCap);
  return { dir, api: api.length > apiCap ? api.slice(0, apiCap) + "\n…[API.md truncated here; read the file for the rest]" : api, apiSize: Buffer.byteLength(api, "utf8"), channel: ch.text, channelSize: ch.size };
}

/** Appends one message line to a bridge channel. */
export async function appendChannel(a: string, b: string, from: string, text: string): Promise<void> {
  const dir = await ensureBridge(a, b);
  await fs.appendFile(path.join(dir, "CHANNEL.md"), `[${from}] ${text.replace(/\s*\n\s*/g, " ").slice(0, 1500)}\n`, "utf8");
}

/** Channel text appended after byte offset `from` (used to announce new team messages on the dashboard). */
export async function channelSince(a: string, b: string, from: number): Promise<string> {
  try {
    const buf = await fs.readFile(path.join(bridgeDir(a, b), "CHANNEL.md"));
    return buf.length > from ? buf.subarray(from).toString("utf8").trim() : "";
  } catch { return ""; }
}

/** The team's start condition: every task of each startAfter team is done. */
export function teamWaiting(s: Pick<State, "teams" | "tasks">, t: Task): string[] {
  const team = t.team ? s.teams[t.team] : undefined;
  if (!team) return [];
  return team.startAfter.filter(n => s.tasks.some(x => x.team === n && x.status !== "done"));
}

/** True when making `name` wait for `startAfter` would create a cycle (a waits for b waits for a). */
export function startCycle(teams: Record<string, Team>, name: string, startAfter: string[]): boolean {
  const seen = new Set<string>();
  const walk = (n: string): boolean => {
    if (n === name) return true;
    if (seen.has(n)) return false;
    seen.add(n);
    return (teams[n]?.startAfter ?? []).some(walk);
  };
  return startAfter.some(walk);
}

/** Validates a team's name, skill references, startAfter targets and cycle; returns a Turkish error message or null when valid. */
export function checkTeam(
  teams: Record<string, Team>,
  skills: Record<string, unknown>,
  t: { name: string; startAfter: string[]; skills: string[] }
): string | null {
  if (!TEAM_NAME_RE.test(t.name)) return "Takım adı: en fazla 40 karakter (harf, rakam, boşluk, . _ -).";
  const unknownSkill = t.skills.filter(n => !Object.hasOwn(skills, n) || skills[n] === undefined);
  if (unknownSkill.length) return "Bilinmeyen beceri: " + unknownSkill.slice(0, 5).join(", ");
  const unknownTeam = t.startAfter.filter(n => !Object.hasOwn(teams, n) || teams[n] === undefined);
  if (unknownTeam.length) return "Bilinmeyen takım: " + unknownTeam.join(", ");
  if (startCycle(teams, t.name, t.startAfter)) return "Başlama sırası döngü oluşturuyor (A, B'yi; B de A'yı bekliyor).";
  return null;
}
