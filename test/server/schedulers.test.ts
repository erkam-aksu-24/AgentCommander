import { expect, it } from "vitest";
import { batchScope } from "../../src/dispatch/schedulers.js";
import type { Project, Team } from "../../src/store.js";

const projects = { a: { name: "a" }, b: { name: "b", archivedAt: "2026-12-26T10:00:00.000Z" } } as unknown as Record<string, Project>;
const teams = { ta: { project: "a" }, tb: { project: "b" }, free: {} } as unknown as Record<string, Team>;

it("tells the review of tasks without a project nothing about archived projects", () => {
  const scope = batchScope(undefined, [], projects, teams);
  expect([Object.keys(scope.projects), Object.keys(scope.teams)]).toEqual([["a"], ["ta", "free"]]);
});
