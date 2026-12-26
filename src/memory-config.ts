/** Kinds, limits and default settings of the memory records. Free of Node imports: the panel uses them too. */
import type { Memory, MemoryKind, MemorySettings, Settings } from "./store.js";

export const MEMORY_KINDS: readonly MemoryKind[] = ["preference", "request", "decision", "constraint", "fact", "result", "module", "profile", "summary"];
/** Records that describe more than one fact may be longer. */
const LONG_KINDS: readonly MemoryKind[] = ["module", "profile", "summary"];
export const MEMORY_TEXT_MAX = 600;
export const MEMORY_LONG_MAX = 3000;
/** Preferences go into every prompt, so they are short. */
export const PREFERENCE_MAX = 300;
/** What the memory agent may let all preferences grow to; every prompt has room for them (memory.ts). */
export const PREFERENCES_MAX = 1800;
export const memoryTextMax = (kind: MemoryKind) => (kind === "preference" ? PREFERENCE_MAX : LONG_KINDS.includes(kind) ? MEMORY_LONG_MAX : MEMORY_TEXT_MAX);

export const MEMORY_DEFAULTS: MemorySettings = { enabled: true, everyMessages: 10, idleMinutes: 10, minIntervalMinutes: 30 };
export const MEMORY_LIMITS = { everyMessages: [1, 200], idleMinutes: [1, 1440], minIntervalMinutes: [0, 1440] } as const;
export const memorySettings = (s: Pick<Settings, "memory">): MemorySettings => ({ ...MEMORY_DEFAULTS, ...s.memory });

/** GET /api/memory: one conversation's records, newest first. */
export interface MemoryView {
  records: Memory[];
  /** Active and stale records of this conversation; `records` holds at most the newest 300 of the asked status. */
  counts: { active: number; stale: number; pinned: number };
  /** Raw records nobody has looked at yet. */
  waiting: number;
  agentRunning: boolean;
}
