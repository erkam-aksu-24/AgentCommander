import type { State } from "../../../src/store";

export type { TaskStatus, Task, Message, Run, Settings, Project, Team, Skill, Note, FileLock, Profile, Interview, InterviewQuestion, InterviewAnswer, InterviewDraft, DraftTeam } from "../../../src/store";

/** The /api/state payload: the stored state plus values the server adds per request. */
export type ApiState = State & {
  dir: string; me: string; displayName: string; version: string; buildId: number;
  cpu: number; now: number; running: number[]; managerBusy: boolean;
};
export type { ChangedFile } from "../../../src/changes";
