/** Kinds, limits and default settings of the memory records. Free of Node imports: the panel uses them too. */
import type { Memory, MemoryKind, MemorySettings, Settings } from "./store.js";

export const MEMORY_KINDS: readonly MemoryKind[] = ["preference", "request", "decision", "constraint", "fact", "result", "module", "profile", "summary"];
/** Records that describe more than one fact may be longer. */
const LONG_KINDS: readonly MemoryKind[] = ["module", "profile", "summary"];
export const MEMORY_TEXT_MAX = 600;
export const MEMORY_LONG_MAX = 3000;
/** Preferences go into every prompt, so they are short. */
export const PREFERENCE_MAX = 300;
/** All general rules together: characters and number. Every prompt has room for them (memory.ts). */
export const PREFERENCES_MAX = 1800;
export const PREFERENCES_COUNT_MAX = 20;
/** Characters all records in one prompt may take. */
export const MEMORY_BUDGET = 5000;
export const memoryTextMax = (kind: MemoryKind) => (kind === "preference" ? PREFERENCE_MAX : LONG_KINDS.includes(kind) ? MEMORY_LONG_MAX : MEMORY_TEXT_MAX);

/** A record agents have to follow: what the user wants in every project (preference), or their own words on one project (constraint). */
export const isRule = (m: Pick<Memory, "kind" | "origin" | "project">): boolean =>
  m.kind === "preference" || (m.kind === "constraint" && m.origin === "user" && m.project !== null);

export const MEMORY_DEFAULTS: MemorySettings = { enabled: true, everyMessages: 10, idleMinutes: 10, minIntervalMinutes: 30 };
export const MEMORY_LIMITS = { everyMessages: [1, 200], idleMinutes: [1, 1440], minIntervalMinutes: [0, 1440] } as const;
export const memorySettings = (s: Pick<Settings, "memory">): MemorySettings => ({ ...MEMORY_DEFAULTS, ...s.memory });

/** A project rule that takes the place of a general one, for its own readers only. */
export type Replacement = Pick<Memory, "id" | "target">;

/** GET /api/memory: one conversation's records, newest first. */
export interface MemoryView {
  records: Memory[];
  /** Active and stale records of this conversation; `records` holds at most the newest 300 of the asked status. */
  counts: { active: number; stale: number; pinned: number };
  /** Raw records nobody has looked at yet. */
  waiting: number;
  agentRunning: boolean;
  /** The general rules. They apply in every project, so a project's view lists them too. */
  general: Memory[];
  /** General rule id → the project rules that take its place: this project's, or in the general view those of every listed project. */
  replacedBy: Record<number, Replacement[]>;
}
