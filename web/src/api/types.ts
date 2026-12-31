import type { EngineInfo, EngineStatus, ManagerSetupState } from "../../../src/engines/types";
import type { ModelInfo, State } from "../../../src/store";

export type { TaskStatus, Task, ReviewComment, Message, Run, RunGate, Settings, AgentProfile, Project, ProjectGate, Budget, RunUsage, Team, Skill, Note, FileLock, Profile, Interview, InterviewQuestion, InterviewAnswer, InterviewDraft, DraftTeam, ChatCard, ChatQuestionsCard, ChatProjectCard, Memory, MemoryKind, MemorySource, MemorySettings, RuleTarget } from "../../../src/store";

import type { BudgetState } from "../../../src/budget";
import type { RunProgress } from "../../../src/dispatch/progress";
export type { RunProgress };

/** The /api/state payload: the stored state plus values the server adds per request. */
export type ApiState = State & {
  dir: string; me: string; displayName: string; version: string; buildId: number;
  cpu: number; now: number; running: number[]; managerBusy: boolean;
  /** Live worker runs by run id: phase, last output time, changed files. */
  live: Record<string, RunProgress>;
  /** Today's use of the daily budgets that are set. */
  budgets?: BudgetState[];
};
export type { ChangedFile } from "../../../src/changes";
export type { ReviewInfo } from "../../../src/review";
export type { Leftover } from "../../../src/cleanup";

/** One engine from GET /api/engines: what it is, whether it is ready, and its models. */
export type EngineView = Omit<EngineInfo, "mcp"> & EngineStatus & { models: ModelInfo[]; managerSetup?: ManagerSetupState };
