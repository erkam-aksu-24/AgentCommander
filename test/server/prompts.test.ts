import { describe, expect, it } from "vitest";
import {
  chatPrompt, conventionsBlock, interviewPrompt, invokedSkillsBlock, LEVEL_GUIDE, memoryBlock, planPrompt, reviewPrompt,
  sharedNotesBlock, skillFolderBlock, skillsBlock, teamsBlock, teamTable, triagePrompt, userNotesBlock, workerPrompt
} from "../../src/prompts.js";
import { defaultSettings, type Interview, type Note, type Project, type Task, type Team } from "../../src/store.js";

const settings = defaultSettings();
const project: Project = { name: "Shop", path: "/work/shop", git: true, brief: "An online shop", conventions: "snake_case only" };
const task = (id: number, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, description: "Do the thing", status: "todo", assignee: null, createdBy: "m", createdAt: "", updatedAt: "", log: [], ...extra
});
const team = (name: string, extra: Partial<Team> = {}): Team => ({ name, skills: [], startAfter: [], talksTo: [], createdAt: "", ...extra });
const note = (content: string, updatedAt: string, updatedBy = "mgr"): Note => ({ content, updatedAt, updatedBy });

describe("small blocks", () => {
  it("are empty for empty input", () => {
    expect(conventionsBlock()).toBe("");
    expect(conventionsBlock("  ")).toBe("");
    expect(userNotesBlock([])).toBe("");
    expect(memoryBlock("")).toBe("");
    expect(skillsBlock([])).toBe("");
    expect(teamsBlock({})).toBe("");
    expect(invokedSkillsBlock([], "/s")).toBe("");
  });
  it("conventions are marked binding", () => {
    expect(conventionsBlock(" no tabs ")).toContain("BINDING");
    expect(conventionsBlock(" no tabs ")).toContain("no tabs");
  });
  it("memory is capped at 4000 characters", () => {
    expect(memoryBlock("m".repeat(9000)).length).toBeLessThan(4200);
  });
  it("user notes and skills are listed", () => {
    expect(userNotesBlock(["a", "b"])).toContain("- a\n- b");
    expect(skillsBlock([{ name: "sk", content: "BODY" }])).toContain("### sk\nBODY");
    const inv = invokedSkillsBlock([{ name: "plan", content: "X" }], "/skills");
    expect(inv).toContain("### /plan\nX");
    expect(inv).toContain("/skills");
    expect(skillFolderBlock("/skills")).toContain("/skills");
  });
  it("teamTable lists all six levels", () => {
    const t = teamTable(settings);
    for (let l = 1; l <= 6; l++) expect(t).toContain(`Level ${l} `);
    expect(teamTable({ ...settings, team: {} })).toContain("unset");
  });
  it("teamsBlock describes start order, API ownership and skills", () => {
    const b = teamsBlock({
      api: team("api", { talksTo: ["web"], ownsApi: true, skills: ["s1"], description: "backend" }),
      web: team("web", { startAfter: ["api"], project: "Shop" })
    });
    expect(b).toContain('Team "api": backend');
    expect(b).toContain("OWNS the contract");
    expect(b).toContain("starts only after these teams are completely done: api");
    expect(b).toContain("starts right away");
    expect(b).toContain("1 team skills");
    expect(b).toContain("project: Shop");
  });
});

describe("LEVEL_GUIDE", () => {
  it("documents all six levels", () => {
    for (let l = 1; l <= 6; l++) expect(LEVEL_GUIDE).toMatch(new RegExp(`(^|\\n)${l} `));
  });
});

describe("planPrompt", () => {
  const p = planPrompt(project, [{ path: "/work/shop/spec.pdf", kind: "pdf" }], settings, 12, ["use postgres"], [], { api: team("api") }, "remember X");
  it("has the manager role, project, brief and conventions", () => {
    expect(p).toContain("MANAGER");
    expect(p).toContain('"Shop"');
    expect(p).toContain("/work/shop (git repository)");
    expect(p).toContain("An online shop");
    expect(p).toContain("snake_case only");
  });
  it("lists requirement files, team table, level guide and skill library", () => {
    expect(p).toContain("/work/shop/spec.pdf (pdf)");
    expect(p).toContain("## Team (difficulty level");
    expect(p).toContain("Difficulty levels");
    expect(p).toContain("12 skills are installed");
  });
  it("tells the manager to write the roadmap and create tasks", () => {
    expect(p).toContain(".agentcommander/ROADMAP.md");
    expect(p).toContain("collab_create_task");
    expect(p).toContain("project=\"Shop\"");
    expect(p).toContain("use postgres");
    expect(p).toContain("remember X");
    expect(p).toContain("Turkish");
  });
  it("handles no files, english and context7", () => {
    const q = planPrompt({ ...project, git: false }, [], { ...settings, language: "en", context7: true });
    expect(q).toContain("None were found");
    expect(q).toContain("English");
    expect(q).not.toContain("(git repository)");
    expect(q.toLowerCase()).toContain("context7");
    expect(q).not.toContain("Skill library");
  });
  it("is capped below the command-line limit", () => {
    const q = planPrompt({ ...project, brief: "b".repeat(60_000) }, [], settings);
    expect(q.length).toBeLessThan(28_200);
    expect(q).toContain("prompt truncated");
  });
});

describe("reviewPrompt", () => {
  const p = reviewPrompt([task(4, { project: "Shop", level: 2 }), task(5)], settings, { Shop: project }, [], [], { a: team("a") });
  it("lists tasks and the review procedure", () => {
    expect(p).toContain('#4 "Task 4" (level 2, project Shop: /work/shop [git])');
    expect(p).toContain('#5 "Task 5" (level 3)');
    expect(p).toContain("git merge --no-ff");
    expect(p).toContain('status="done"');
    expect(p).toContain('status="todo"');
    expect(p).toContain("REPORT.md");
    expect(p).toContain("snake_case only");
  });
  it("leaves the merge to the user when they give the final approval", () => {
    const own = reviewPrompt([task(4, { project: "Shop" })], settings, { Shop: { ...project, finalApproval: true } });
    expect(own).toContain("Do NOT merge the branch");
    expect(own).not.toContain("git merge --no-ff <branch>");
    expect(chatPrompt([], [], [], settings, { Shop: { ...project, finalApproval: true } })).toContain("never merge its collab/ branches");
  });
  it("mentions bridge channels only when teams exist", () => {
    expect(p).toContain("CHANNEL.md");
    expect(reviewPrompt([task(1)], settings, {})).not.toContain("CHANNEL.md");
  });
  it("lists the allowed manager commands", () => {
    expect(p).toContain("git, dotnet, npm");
    expect(reviewPrompt([task(1)], { ...settings, managerCommands: [] }, {})).toContain("(none)");
  });
});

describe("chatPrompt", () => {
  const p = chatPrompt(["hello"], ["user: hi"], [task(1, { status: "done" }), task(2, { status: "blocked" })], { ...settings, paused: true }, { Shop: project });
  it("shows the pending message, board counts and pause state", () => {
    expect(p).toContain("- hello");
    expect(p).toContain("user: hi");
    expect(p).toContain("done: 1");
    expect(p).toContain("blocked: 1");
    expect(p).toContain("PAUSED");
    expect(p).toContain("- Shop: /work/shop");
  });
  it("requires exactly one reply through a collab tool", () => {
    expect(p).toContain("collab_send_message");
    expect(p).toContain("collab_ask_user");
    expect(p).toContain("collab_propose_project");
    expect(p).toContain("Never end without replying");
  });
});

describe("workerPrompt", () => {
  const t = task(9, { level: 4, description: "Implement login", log: [{ by: "m", at: "", note: "careful" }] });
  const p = workerPrompt("w1", t, "/work/shop", [{ name: "tdd", content: "Write tests first" }], "extra rules", "snake_case only", "tr", false, undefined, false, {
    "plan/api": note("API v1", "2026-01-02"), "manager/hafiza": note("PRIVATE", "2026-01-03")
  });
  it("contains the task, directory and summary instruction", () => {
    expect(p).toContain('worker agent "w1"');
    expect(p).toContain("/work/shop");
    expect(p).toContain("## Task #9: Task 9 (difficulty 4/6)");
    expect(p).toContain("Implement login");
    expect(p).toContain("- m: careful");
    expect(p).toContain("extra rules");
    expect(p).toContain("snake_case only");
    expect(p).toContain("Turkish");
    expect(p).toContain("## Skill: tdd\nWrite tests first");
  });
  it("includes shared notes but never the manager's memory", () => {
    expect(p).toContain("API v1");
    expect(p).not.toContain("PRIVATE");
  });
  it("puts the task before skills so truncation cuts skills first", () => {
    expect(p.indexOf("## Task #9")).toBeLessThan(p.indexOf("## Skill: tdd"));
    const big = workerPrompt("w", t, "/d", [{ name: "huge", content: "z".repeat(40_000) }], "");
    expect(big).toContain("## Task #9");
    expect(big).toContain("prompt truncated");
  });
  it("adds the sandbox note, english summary and no description fallback", () => {
    const q = workerPrompt("w", task(1, { description: "" }), "/d", [], "", undefined, "en", false, undefined, true);
    expect(q).toContain("neutral read-only folder");
    expect(q).toContain("(no description)");
    expect(q).toContain("English");
  });
  it("names the allowed commands only when there are some", () => {
    const q = workerPrompt("w", t, "/d", [], "", undefined, "tr", false, undefined, false, {}, ["npm test", "git"]);
    expect(q).toContain("Shell commands you may run: `npm test`, `git`");
    expect(p).not.toContain("Shell commands you may run");
  });
  it("renders team instructions and bridges for owners and consumers", () => {
    const tc = {
      team: team("api", { instructions: "Use hono", description: "backend" }), index: [{ name: "a", file: "a.md", description: "does a" }], skillsDir: "/skills",
      bridges: [{ peer: "web", dir: "/b/api__web", owner: "api", api: "GET /x", channel: "", peerPath: "/work/web" }]
    };
    const own = workerPrompt("w", t, "/d", [], "", undefined, "tr", false, tc);
    expect(own).toContain('Your team: "api" — backend');
    expect(own).toContain("Use hono");
    expect(own).toContain("You OWN the API contract");
    expect(own).toContain("GET /x");
    expect(own).toContain("(no messages yet)");
    expect(own).toContain("/work/web");
    expect(own).toContain("- a.md: does a");
    const other = workerPrompt("w", t, "/d", [], "", undefined, "tr", false, { ...tc, team: team("web"), bridges: [{ ...tc.bridges[0]!, owner: "api" }] });
    expect(other).toContain("Do NOT edit it");
  });
});

describe("sharedNotesBlock", () => {
  it("is empty without shareable notes", () => {
    expect(sharedNotesBlock({})).toBe("");
    expect(sharedNotesBlock({ "manager/x": note("a", "1"), "hafiza/y": note("b", "1") })).toBe("");
  });
  it("sorts newest first and cuts a single note at 4000 characters", () => {
    const b = sharedNotesBlock({ old: note("OLD", "2026-01-01"), new: note("N".repeat(5000), "2026-02-01") });
    expect(b.indexOf("### new")).toBeLessThan(b.indexOf("### old"));
    expect(b).toContain("note cut at the size limit");
  });
  it("reports notes dropped by the total size limit", () => {
    const notes = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`n${i}`, note("x".repeat(3900), `2026-01-0${i + 1}`)]));
    expect(sharedNotesBlock(notes)).toMatch(/\d+ more note\(s\) not shown/);
  });
});

describe("triagePrompt", () => {
  const p = triagePrompt([{ task: task(7, { level: 5, model: "claude:opus-high", team: "api", project: "Shop", log: [{ by: "dispatcher", at: "", note: "failed" }] }), lastOut: "boom\n429" }], settings, { Shop: project }, { api: team("api") }, "mem");
  it("offers the four diagnoses and describes each task", () => {
    for (const k of ["A.", "B.", "C.", "D."]) expect(p).toContain(`\n${k} `);
    expect(p).toContain("## Task #7: Task 7 (level 5, model override claude:opus-high, team api, project Shop: /work/shop)");
    expect(p).toContain("boom\n429");
    expect(p).toContain("dispatcher: failed");
    expect(p).toContain("retry=true");
    expect(p).toContain("Never mark a blocked task done");
  });
  it("copes with missing output and log", () => {
    const q = triagePrompt([{ task: task(1), lastOut: "" }], settings, {}, {});
    expect(q).toContain("(no output)");
    expect(q).toContain("(empty)");
  });
});

describe("interviewPrompt", () => {
  const iv: Interview = { status: "thinking", startedAt: "", updatedAt: "", turns: [{ questions: [{ id: "a", header: "Dil", text: "Which?", multi: false, options: [{ label: "TS" }, { label: "Go" }] }], answers: [{ questionId: "a", selected: ["TS"] }] }] };
  it("question turn: rules, transcript, no draft format", () => {
    const p = interviewPrompt(project, iv, settings, false);
    expect(p).toContain("interviewing the user");
    expect(p).toContain("Ask 1 to 4 questions");
    expect(p).toContain("2 to 4");
    expect(p).toContain('{"kind":"ready"}');
    expect(p).toContain("Answer: TS");
    expect(p).toContain("An online shop");
    expect(p).not.toContain("Draft format");
    expect(p).not.toContain("Skill library");
    expect(p).toContain("Reply only with the JSON object.");
  });
  it("draft turn: format, team rules and the skill catalog", () => {
    const p = interviewPrompt(project, iv, settings, true, "kind was wrong", "alpha — does a");
    expect(p).toContain("Draft format");
    expect(p).toContain("GEREKSINIMLER.md");
    expect(p).toContain("teams (1 to 6 teams)");
    expect(p).toContain("alpha — does a");
    expect(p).toContain("Your previous reply was invalid: kind was wrong");
    expect(interviewPrompt(project, iv, settings, true)).toContain("No skills are installed");
  });
  it("keeps instructions before the transcript so long transcripts are what gets cut", () => {
    const long: Interview = { ...iv, turns: Array.from({ length: 1 }, () => ({ questions: [{ id: "a", header: "H", text: "t".repeat(300), multi: false, options: [{ label: "x".repeat(100) }, { label: "y" }] }] })) };
    const p = interviewPrompt({ ...project, brief: "b".repeat(8000) }, long, settings, true, undefined, "c".repeat(130_000));
    expect(p).toContain("prompt truncated at the interview limit");
    expect(p).toContain("Reply only with the JSON object.");
  });
});
