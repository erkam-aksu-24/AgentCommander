import { describe, expect, it } from "vitest";
import { activeProjects, isArchived, onHold } from "../../src/projects.js";

const projects = { a: {}, b: { archivedAt: "2026-12-26T10:00:00.000Z" } };

describe("archived projects", () => {
  it("holds nothing for no project or an active one", () => {
    expect([undefined, null, "", "a"].map(n => onHold(projects, n))).toEqual([false, false, false, false]);
  });
  it("holds an archived project and a name that is not on the list", () => {
    expect(["b", "gone", "constructor"].map(n => onHold(projects, n))).toEqual([true, true, true]);
  });
  it("is archived only when the record says so", () => {
    expect(["a", "b", "gone", "constructor"].map(n => isArchived(projects, n))).toEqual([false, true, false, false]);
  });
  it("keeps only the active ones", () => {
    expect(Object.keys(activeProjects(projects))).toEqual(["a"]);
  });
});
