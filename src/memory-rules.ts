/**
 * Rules: the memory records agents have to follow (memory-config.ts isRule). A general rule applies in every project, a project rule in
 * one; either can be for the manager, the workers or some task levels only. A project rule may take the place of a general one.
 */
import type { Store } from "./db/api.js";
import { isRule, PREFERENCES_COUNT_MAX, PREFERENCES_MAX } from "./memory-config.js";
import { LEVELS, type Memory, type Project, type RuleTarget } from "./store.js";
import { foldText } from "./textsearch.js";

type Memories = Pick<Store, "memories">;

/** Who reads the memory in a prompt; a worker with the level of its task. */
export type Reader = { role: "manager" } | { role: "worker"; level: number };

export const reaches = (m: Pick<Memory, "target">, r: Reader): boolean =>
  !m.target || (m.target.role === r.role && (r.role === "manager" || !m.target.levels || m.target.levels.includes(r.level)));

/** Reads a target from outside: undefined = everyone, null = not a target. */
export function parseTarget(raw: unknown): RuleTarget | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  const { role, levels } = raw as { role?: unknown; levels?: unknown };
  if (role !== "manager" && role !== "worker") return null;
  if (role === "manager" || levels === undefined) return { role };
  if (!Array.isArray(levels) || !levels.length || !levels.every(n => (LEVELS as readonly unknown[]).includes(n))) return null;
  const chosen = LEVELS.filter(n => levels.includes(n));
  return chosen.length === LEVELS.length ? { role } : { role, levels: chosen };
}

export const generalRules = (st: Memories): Memory[] => st.memories.list({ project: null, status: "active", kind: "preference" });
export const projectRules = (st: Memories, scope: string): Memory[] =>
  st.memories.list({ project: scope, status: "active", kind: "constraint" }).filter(isRule);

/** Ids of the general rules these project rules take the place of. */
export const replacedBy = (rules: Memory[]): Set<number> => new Set(rules.flatMap(m => m.overrides ?? []));

/** The rules one reader has to follow in a project (null = outside any project). */
export function rulesFor(st: Memories, scope: string | null, reader: Reader): { project: Memory[]; general: Memory[] } {
  const project = scope === null ? [] : projectRules(st, scope).filter(m => reaches(m, reader));
  const replaced = replacedBy(project);
  return { project, general: generalRules(st).filter(m => reaches(m, reader) && !replaced.has(m.id)) };
}

/** Is there room for this general rule? `instead` = active general rules it takes the place of; making them shorter always works. */
export function generalFits(st: Memories, text: string, instead: Memory[] = []): boolean {
  const size = (list: Memory[]) => list.reduce((n, m) => n + m.text.length, 0);
  if (instead.length && text.length <= size(instead)) return true;
  const rest = generalRules(st).filter(m => !instead.some(x => x.id === m.id));
  return rest.length < PREFERENCES_COUNT_MAX && size(rest) + text.length <= PREFERENCES_MAX;
}

const words = (s: string): string => ` ${(foldText(s).match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
const slashes = (s: string): string => foldText(s).replace(/\\/g, "/").replace(/\/+$/, "");

/** Does the text name something of one project: a listed project, its folder or a task? Then it cannot be a general rule. */
export function namesProject(text: string, projects: Pick<Project, "name" | "path">[]): boolean {
  const said = words(text), paths = slashes(text);
  return /#(tsk-)?\d+/i.test(text) || projects.some(p => said.includes(words(p.name)) || (!!slashes(p.path) && paths.includes(slashes(p.path))));
}

/** The general rule `from` is gone (`to` took its place, if given): project rules that replace it follow. */
export function relink(st: Memories, from: number, to?: number): void {
  for (const m of st.memories.list({ kind: "constraint" })) if (m.overrides === from) st.memories.update(m.id, { overrides: to });
}
