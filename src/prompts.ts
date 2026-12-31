/** Prompt builders for the manager (headless, on any engine that can manage) and the workers. Pure functions: no I/O. */
import { COLLAB_DIR, LEVELS, LEVEL_LABELS, type AgentProfile, type Interview, type Note, type Project, type Settings, type Task, type Team } from "./store.js";

import { CONTEXT7_PROMPT } from "./context7.js";
import { getEngine } from "./engines/index.js";
import { MAX_OPTIONS, MAX_QUESTIONS, MIN_OPTIONS, MIN_QUESTIONS, transcript } from "./interview.js";
import { MEMORY_BUDGET } from "./memory-config.js";
import { agentProfile, levelSlot } from "./profiles.js";
import type { SkillIndexEntry } from "./skills.js";

type SkillText = { name: string; content: string };

/** What a worker needs to know about one team it shares a bridge folder with. */
export interface BridgeCtx { peer: string; dir: string; owner: string; api: string; channel: string; peerPath?: string }
export interface WorkerTeamCtx { profile?: Pick<AgentProfile, "name" | "description" | "instructions">; team?: Team; index: SkillIndexEntry[]; skillsDir: string; bridges: BridgeCtx[] }

/** The teams of the board, for the manager: who exists, who waits for whom, who owns the API. */
export function teamsBlock(teams: Record<string, Team>): string {
  const list = Object.values(teams);
  if (!list.length) return "";
  const lines = list.map(t => [
    `- Team "${t.name}"${t.description ? `: ${t.description}` : ""}`,
    t.project ? `  project: ${t.project}` : "",
    t.profile ? `  its workers run as the agent profile "${t.profile}", whatever the task's level` : "",
    t.startAfter.length ? `  starts only after these teams are completely done: ${t.startAfter.join(", ")}` : "  starts right away, side by side with other teams",
    t.talksTo.length ? `  shares an API contract (API.md) and a message board (CHANNEL.md) with: ${t.talksTo.join(", ")}${t.ownsApi ? " — this team OWNS the contract and writes API.md" : ""}` : "",
    t.skills.length ? `  its workers automatically get ${t.skills.length} team skills (do not attach them to tasks again)` : ""
  ].filter(Boolean).join("\n")).join("\n");
  return `\n## Teams (every task belongs to one team: pass team="<name>" to collab_create_task; the team's project is the default)\n${lines}\n` +
    `Team rules: tasks of a team that must wait for other teams are held automatically until those teams are done. When two teams run in parallel and share an API, make the API owner's FIRST task "Design the API contract and write it to API.md" and make the other team's tasks that call the API depend on it (dependsOn). Put each piece of work in the team that owns that area.`;
}

function teamWorkerBlock(tc: WorkerTeamCtx, taskId: number): string {
  const parts: string[] = [];
  const role = tc.profile;
  if (role && (role.description || role.instructions?.trim())) {
    parts.push(`\n## Your role: "${role.name}"${role.description ? ` — ${role.description}` : ""}`);
    if (role.instructions?.trim()) parts.push(role.instructions.trim());
  }
  const t = tc.team;
  if (t) {
    parts.push(`\n## Your team: "${t.name}"${t.description ? ` — ${t.description}` : ""}`);
    if (t.instructions?.trim()) parts.push(t.instructions.trim());
  }
  for (const b of tc.bridges) {
    const owns = !!t && b.owner === t.name;
    parts.push(
      `\n## Working with team "${b.peer}" (shared folder: ${b.dir})`,
      owns
        ? `You OWN the API contract ${b.dir}\\API.md: keep it accurate and complete (base URL, auth, every endpoint with method, path, request and response JSON, status codes, errors). Update it BEFORE or together with any code that changes the API.`
        : `API.md is written by team "${b.peer}". Do NOT edit it; build against it. If something is missing or wrong, or you need a change, say so in CHANNEL.md.`,
      `CHANNEL.md is the message board between your teams. To talk to team "${b.peer}", APPEND one line to ${b.dir}\\CHANNEL.md (never rewrite the file): [${t?.name ?? "worker"} · task #${taskId}] your message. Answer open questions addressed to your team. Keep messages short and concrete.`,
      b.peerPath ? `The other team's project folder (read it for reference; never edit it): ${b.peerPath}` : "",
      `\n### API.md now\n${b.api.trim() || "(empty)"}`,
      `\n### Recent CHANNEL.md\n${b.channel.trim() || "(no messages yet)"}`);
  }
  return parts.filter(Boolean).join("\n");
}

function skillIndexBlock(tc: WorkerTeamCtx): string {
  if (!tc.index.length) return "";
  const rows: string[] = [], bare: string[] = [];
  let used = 0;
  for (const e of tc.index) { // described rows first; once the budget is used up, the rest are listed by file name only
    const row = `- ${e.file}${e.description ? `: ${e.description}` : ""}`;
    if (used + row.length > 5000) { bare.push(e.file); continue; }
    used += row.length; rows.push(row);
  }
  return `\n## More skills for you (read the relevant ones BEFORE you start, with your file-read tool; folder: ${tc.skillsDir})\n${rows.join("\n")}${bare.length ? `\nAlso in that folder (names only): ${bare.join(", ")}` : ""}`;
}

const PROMPT_CAP = 28_000; // Windows command lines max out near 32K characters
const cap = (s: string) => (s.length > PROMPT_CAP ? s.slice(0, PROMPT_CAP) + "\n…[prompt truncated at the command-line limit]" : s);
const INTERVIEW_PROMPT_CAP = 120_000; // interview runs send the prompt via stdin, bypassing the command-line limit
const capInterview = (s: string) => (s.length > INTERVIEW_PROMPT_CAP ? s.slice(0, INTERVIEW_PROMPT_CAP) + "\n…[prompt truncated at the interview limit]" : s);

export function teamTable(s: Settings): string {
  return LEVELS.map(l => {
    const slot = levelSlot(s, l), p = agentProfile(s, slot?.profile);
    return `- Level ${l} (${LEVEL_LABELS[l]}): ${slot ? `${getEngine(slot.engine)?.label ?? slot.engine} / ${slot.model}` : "unset"}${p ? ` — agent profile "${p.name}"${p.description ? `: ${p.description}` : ""}` : ""}`;
  }).join("\n");
}

const COMMAND_HINT = " Use the Bash tool (PowerShell is disabled) and run ONE plain command per call, with absolute paths: no cd, no pipes, no && or ;, no echo of exit codes (use git -C <dir> and dotnet build <dir>); compound commands are refused.";
const langName = (s: Settings) => (s.language === "en" ? "English" : "Turkish");

/** Skills the manager must follow while planning/reviewing. */
export function skillsBlock(skills: SkillText[]): string {
  return skills.length ? `\n## Working skills (follow them)\n${skills.map(k => `### ${k.name}\n${k.content}`).join("\n\n")}` : "";
}

/** Binding project rules, phrased so they win over conflicting names/details written inside task text. */
export function conventionsBlock(c?: string): string {
  return c && c.trim() ? `\n## Project conventions (BINDING — they override any conflicting file/class names or details in task text)\n${c.trim()}` : "";
}

/** Recent chat messages from the human operator to the manager, as standing instructions. */
export function userNotesBlock(notes: string[]): string {
  return notes.length ? `\n## Instructions from the user (chat; treat as binding, newest last)\n${notes.map(n => `- ${n}`).join("\n")}` : "";
}

/** Records from earlier work (memory.ts memoryText, which picks them to fit; the cut here is only the last guard). */
export function memoryBlock(records?: string): string {
  return records?.trim() ? "\n## Memory (from earlier work; it may be out of date: the files, the task text and the user's newest words come first)\n" + records.trim().slice(0, MEMORY_BUDGET) : "";
}

/** Skills the user invoked with /skill-name in the message box: the manager applies them as the coordinator and attaches them to the tasks it creates. */
export function invokedSkillsBlock(items: { name: string; content: string }[], skillsDir: string): string {
  if (!items.length) return "";
  return "\n## Skills the user invoked for this request (the message starts with /<skill-name>)\n" +
    "Apply each skill as the MANAGER: use its method to plan and coordinate the work (choose teams and tasks, write precise task descriptions and acceptance criteria) and attach the skill to the tasks you create (collab_create_task skills=[\"<name>\"]; a team's own skills are added automatically) so the workers read it. You do not implement product code yourself. Companion files of a skill are in " + skillsDir + " (file names are <skill-name>.md).\n" +
    items.map(k => "\n### /" + k.name + "\n" + k.content).join("\n");
}

/** Tells the chat manager where the full skill texts are, so it can read a library skill it found with collab_list_skills. */
export function skillFolderBlock(skillsDir: string): string {
  return "\n## Skill files\nThe full text of every library skill is in " + skillsDir + " (file names are <skill-name>.md; find names with collab_list_skills). Read the ones you need there with your file-read tool; do not edit them.\n";
}

/** Shown to the manager when Figma access is switched on: which tools exist and which skill to read before using them. */
export function figmaBlock(skillsDir: string): string {
  return "\n## Figma tools are available to you\n" +
    "The Figma MCP server is connected: its tools are named mcp__plugin_design_figma__* (use_figma, get_design_context, get_screenshot, get_metadata, generate_diagram, whoami, search_design_system …). Use them only when the request involves Figma. " +
    "Before calling use_figma read the skill file " + skillsDir + "/figma-use.md and follow it; before turning a Figma design into code read " + skillsDir + "/figma-design-to-code.md. " +
    "Figma tools can change files in the user's Figma account: do only what the request asks, and say exactly what you changed.";
}

export const LEVEL_GUIDE = `Difficulty levels (rate every task; always pick the LOWEST level that can do it well — cheaper models do the lower levels):
1 trivial: rename, one-line config, copy text, tiny doc edit
2 simple: one small function/file, straightforward UI text/markup, simple script
3 medium: a normal feature or bug fix across a few files, clear spec
4 hard: non-trivial logic, integration of several parts, debugging a tricky failure
5 very hard: architecture-sensitive work, concurrency, security-sensitive code, performance
6 hardest: open-ended design, deep refactors, work where mistakes are costly
Split big work into many small tasks so most land on levels 1–3.`;

export function planPrompt(project: Project, files: { path: string; kind: string }[], s: Settings, skillCount = 0, userNotes: string[] = [], skills: SkillText[] = [], teams: Record<string, Team> = {}, memory = ""): string {
  const roadmap = ".agentcommander/ROADMAP.md"; // relative to the working directory: mixed-slash absolute paths are treated as outside the project and need manual approval
  return cap([
    `You are the MANAGER (top agent) of a team of cheaper worker agents. Plan the project "${project.name}" and hand the work to the team. You do NOT implement the code yourself.`,
    `Project folder (your working directory): ${project.path}${project.git ? " (git repository)" : ""}`,
    project.brief ? `\n## What the user wants (their words)\n${project.brief}` : "",
    conventionsBlock(project.conventions),
    userNotesBlock(userNotes),
    memoryBlock(memory),
    teamsBlock(teams),
    skillsBlock(skills),
    s.context7 ? `\n${CONTEXT7_PROMPT}` : "",
    `\nWrite everything you produce (roadmap, task titles and descriptions, messages) in ${langName(s)}. Code identifiers, file and class names must follow the project conventions above, otherwise use English identifiers.`,
    files.length
      ? `\n## Requirement files — read ALL of them first (use the Read tool; for PDFs pass the pages parameter, up to 20 pages per call)\n${files.map(f => `- ${f.path} (${f.kind})`).join("\n")}`
      : `\n## Requirement files\nNone were found. Inspect the project folder yourself (README, docs, *.md) and rely on the brief above.`,
    `\n## Team (difficulty level → who does it)\n${teamTable(s)}`,
    `\n${LEVEL_GUIDE}`,
    skillCount ? `\n## Skill library\n${skillCount} skills are installed (design systems, security testing, documents, writing, tooling…). When a task clearly benefits from one, find it with collab_list_skills (search by keyword) and attach at most 2 per task via the skills parameter of collab_create_task — e.g. a design skill for UI work, a testing skill for test writing. Workers read only the skills attached to their task. Do not attach skills to trivial tasks.` : "",
    `\n## Your job`,
    `1. Understand the requirements. If something essential is ambiguous, make the most reasonable assumption and write it down in the roadmap — do not stop to ask.`,
    `2. Write the roadmap/workbook to the relative path ${roadmap} (relative to your working directory; use the Write tool with exactly this relative path), with: Özet · Varsayımlar · Aşamalar (phases, in order) · a Görev tablosu (id, başlık, seviye 1–6, seviye gerekçesi, bağımlılık, kabul kriteri) · Takım planı (how many tasks per level, which models, why this is cheaper) · Riskler.`,
    `3. Create every task with the collab_create_task tool: title, a self-contained description (what, which files, acceptance criteria, how to verify), project="${project.name}", level (1–6) and dependsOn (ids returned by earlier collab_create_task calls) so phases run in order. Do not set assignee.`,
    `4. When done, call collab_send_message (to "all") with a short summary: number of tasks per level and the first phase.`,
    `Do not write product code. Your deliverables are the roadmap file and the tasks on the board.`
  ].filter(Boolean).join("\n"));
}

export function reviewPrompt(tasks: Task[], s: Settings, projects: Record<string, Project>, userNotes: string[] = [], skills: SkillText[] = [], teams: Record<string, Team> = {}, memory = "", checks: Record<number, string> = {}): string {
  const conv = [...new Set(tasks.map(t => (t.project ? projects[t.project]?.conventions : undefined)).filter((c): c is string => !!c))].join("\n");
  const list = tasks.map(t => {
    const p = t.project ? projects[t.project] : undefined;
    return `- #${t.id} "${t.title}" (level ${t.level ?? 3}${p ? `, project ${p.name}: ${p.path}${p.git ? " [git]" : ""}` : ""})${checks[t.id] ? ` — ${checks[t.id]}` : ""}`;
  }).join("\n");
  const finalApproval = tasks.some(t => t.project && projects[t.project]?.finalApproval); // a batch comes from one project
  return cap([
    `You are the MANAGER (top agent). Workers finished the tasks below and put them in review. Check each one for real, then decide.`,
    `\n## Tasks in review\n${list}`,
    conventionsBlock(conv),
    userNotesBlock(userNotes),
    memoryBlock(memory),
    teamsBlock(teams),
    Object.keys(teams).length ? `Teams talk through bridge folders under ${COLLAB_DIR}\\bridges\\ (API.md = the contract, CHANNEL.md = messages). While reviewing, also check the CHANNEL.md of the teams involved: if one team asked the other for an API change or reported a mismatch and nothing was done about it, create a task for the responsible team (collab_create_task team=...). Reject work that contradicts API.md.` : "",
    skillsBlock(skills),
    s.context7 ? `\n${CONTEXT7_PROMPT}` : "",
    `\nWrite notes, messages and reports in ${langName(s)}. Run builds/tests with the commands you are allowed to use (${s.managerCommands.join(", ") || "none"}); if you need a command that is not allowed, say exactly which one in the task note instead of leaving the task unreviewed.${COMMAND_HINT}`,
    `Reject work that violates the project conventions (for example wrong naming) even if it runs.`,
    `\n## Team\n${teamTable(s)}`,
    `\n## For each task`,
    `1. Read it with collab_list_tasks (status "review") — the log says what the worker did and, for git projects, the branch (collab/…) and worktree folder.`,
    `2. Inspect the actual result: read the changed files (use git diff / git log on the branch for git projects). Check the acceptance criteria in the task description. Do not trust the worker's summary.`,
    finalApproval ? `3. If it is correct: the USER gives the final approval in this project. Do NOT merge the branch and do not change the project's main branch. Call collab_update_task status="done" with a note of what you verified and what the user should look at: it is recorded as your recommendation and the task stays in review until the user approves and merges it.` : `3. If it is correct: for a git project merge the branch into the project's main branch (git merge --no-ff <branch>); if the merge conflicts or fails, abort it and send the task back instead. Then collab_update_task status="done" with a note of what you verified.`,
    `4. If it is wrong or incomplete: collab_update_task status="todo" with a note saying exactly what to fix. If the worker clearly lacked capability, also raise its level by one (collab_update_task level=N+1, max 6) so a stronger model retries it.`,
    `5. Never mark done something you did not inspect. You may fix a tiny issue yourself if faster than sending it back, but say so in the note.`,
    `6. When ALL tasks of a project are done, write its .agentcommander/REPORT.md (what was built, how to run it, open issues; use a path relative to that project's folder when it is your working directory, otherwise the absolute path with backslashes only) and send a short collab_send_message to "all".`,
    `Be concise. Do not create new tasks unless a review finds missing work.`
  ].join("\n"));
}

export function chatPrompt(pending: string[], recent: string[], tasks: Task[], s: Settings, projects: Record<string, Project>, skills: SkillText[] = [], teams: Record<string, Team> = {}, memory = "", invoked = ""): string {
  const counts = (["todo", "in_progress", "review", "blocked", "done"] as const).map(k => k + ": " + tasks.filter(t => t.status === k).length).join(", ");
  const proj = Object.values(projects).map(p => "- " + p.name + ": " + p.path + (p.finalApproval ? " (the user gives the final approval here: never merge its collab/ branches or finish its tasks yourself)" : "")).join("\n");
  return cap([
    "You are the MANAGER (top agent) of a team of cheaper worker agents. The user wrote to you in the dashboard chat and is waiting for an answer.",
    "\n## New message(s) from the user — answer these",
    pending.map(n => "- " + n).join("\n"),
    recent.length ? "\n## Recent chat (context, oldest first)\n" + recent.map(n => "- " + n).join("\n") : "",
    proj ? "\n## Projects\n" + proj : "",
    "\n## Board: " + counts + (s.paused ? " (the system is PAUSED: no new work starts until the user resumes)" : ""),
    conventionsBlock([...new Set(Object.values(projects).map(p => p.conventions).filter((c): c is string => !!c))].join("\n")),
    teamsBlock(teams),
    skillsBlock(skills),
    s.context7 ? "\n" + CONTEXT7_PROMPT : "",
    memoryBlock(memory),
    invoked,
    "\n## How to respond",
    "1. Do what the user asks: read files, check the board (collab_list_tasks), create or update tasks (collab_create_task / collab_update_task) or run allowed commands (" + (s.managerCommands.join(", ") || "none") + "). Do not implement product code yourself; delegate it as tasks." + COMMAND_HINT,
    "2. ALWAYS finish with exactly one reply to the user, in " + langName(s) + ": collab_send_message (to \"all\") with a short, concrete answer (what you found or did, and anything you need), OR collab_ask_user, OR collab_propose_project. Never end without replying.",
    "3. When you need decisions from the user, prefer collab_ask_user: 1-4 questions, each with only as many real options as exist (2-4; a yes/no question gets 2). Never add an \"Other\" option: the user can always type a free answer. Do not ask what the user already told you.",
    "4. If the user wants to start a NEW project: let them describe the idea in their own words first, then ask only about what is missing (collab_ask_user), including the absolute folder path if they gave none. When you know enough, call collab_propose_project with the name, folder, brief and conventions; include requirements + agents (and teams with exact skill names from the library) when you can write a solid draft. The user creates it by clicking the card: never create the folder or project files yourself.",
    "5. If the request is unclear, ask the one question you need answered. Be concise."
  ].filter(Boolean).join("\n"));
}

const NOTES_CAP = 8_000; // all shared notes together
const NOTE_CAP = 4_000;  // one note

/**
 * Shared notes the manager wrote with collab_write_note (plans, API contracts, decisions). Workers have no collab tools, so the notes
 * they must follow are put into their prompt. The manager's own memory and summaries (manager/*, hafiza/*) are not for workers. Newest notes first.
 */
export function sharedNotesBlock(notes: Record<string, Note>): string {
  const entries = Object.entries(notes)
    .filter(([key]) => !key.startsWith("manager/") && !key.startsWith("hafiza/"))
    .sort(([, a], [, b]) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  if (!entries.length) return "";
  const parts: string[] = [];
  let used = 0;
  for (let i = 0; i < entries.length; i++) {
    const [key, n] = entries[i]!;
    const text = n.content.trim();
    const room = Math.min(NOTE_CAP, NOTES_CAP - used);
    if (room < 200) { parts.push(`(${entries.length - i} more note(s) not shown: size limit reached)`); break; }
    const body = text.slice(0, room);
    const block = `\n### ${key} (by ${n.updatedBy}, ${n.updatedAt})\n${body}${body.length < text.length ? "\n…[note cut at the size limit]" : ""}`;
    used += block.length;
    parts.push(block);
  }
  return `\n## Shared notes from the manager (follow them; they are the current plan, contracts and decisions)${parts.join("\n")}`;
}

export function workerPrompt(
  workerName: string, task: Task, workdir: string, skills: SkillText[], extra: string, conventions?: string, language: "tr" | "en" = "tr", context7 = false, tc?: WorkerTeamCtx, sandbox = false, notes: Record<string, Note> = {},
  /** Shell commands (prefixes) the run may use; empty = the engine decides. */
  commands: readonly string[] = [],
  memory = ""
): string {
  // The task comes first: the command-line cap trims the END of the prompt, so skills and bridge text are what gets cut, never the task.
  return cap([
    `You are a worker agent "${workerName}" on a team coordinated by a manager agent. Complete exactly the task below, nothing more.`,
    `Work inside this directory: ${workdir}${tc?.bridges.length ? " (plus the shared bridge folders named below)" : ""}`,
    sandbox ? `Terminal note: your terminal starts in a neutral read-only folder and every command starts fresh (cd does not persist). Always use absolute paths inside ${workdir}: for example git -C <dir> status, dotnet build <dir>/App, or chain in ONE command: Set-Location <dir>; npm install. Never try to write outside ${workdir} and the shared folders named in this prompt.` : "",
    commands.length ? `Shell commands you may run: ${commands.map(c => `\`${c}\``).join(", ")} (each also with arguments; use the Bash tool). Everything else, and publishing or pushing, is refused. Run them one at a time from the working directory and check your work with them before you finish.` : "",
    `You may edit files freely; if a shell command is denied, do not look for a way around it — say so in your summary.`,
    `Shell note: on Windows your terminal may be PowerShell 5.1, where \`&&\` and \`||\` are not valid; run commands one at a time or separate them with \`;\`.`,
    extra ? `\n## Instructions\n${extra}` : "",
    conventionsBlock(conventions),
    context7 ? `\n${CONTEXT7_PROMPT}` : "",
    `\n## Task #${task.id}: ${task.title}${task.level ? ` (difficulty ${task.level}/6)` : ""}\n${task.description || "(no description)"}`,
    task.log.length ? `\n## Notes so far\n${task.log.slice(-6).map(l => `- ${l.by}: ${l.note.slice(0, 500)}`).join("\n")}` : "",
    sharedNotesBlock(notes),
    memoryBlock(memory),
    `\nWhen finished, reply with a SHORT summary in ${language === "en" ? "English" : "Turkish"}: what you changed (files), how you checked it, and anything the reviewer must know.`,
    tc ? teamWorkerBlock(tc, task.id) : "",
    ...skills.map(k => `\n## Skill: ${k.name}\n${k.content}`),
    tc ? skillIndexBlock(tc) : ""
  ].filter(Boolean).join("\n"));
}

/** Manager run on blocked tasks: diagnose the cause, then reopen with a fix, or leave the task blocked with a clear reason. */
export function triagePrompt(items: { task: Task; lastOut: string }[], s: Settings, projects: Record<string, Project>, teams: Record<string, Team>, memory = ""): string {
  const blocks = items.map(({ task: t, lastOut }) => {
    const p = t.project ? projects[t.project] : undefined;
    const tm = t.team ? teams[t.team] : undefined;
    const log = t.log.slice(-5).map(l => "- " + l.by + ": " + l.note.slice(0, 300)).join("\n");
    return [
      "\n## Task #" + t.id + ": " + t.title + " (level " + (t.level ?? 3) + (t.model ? ", model override " + t.model : "") + (tm ? ", team " + tm.name : "") + (p ? ", project " + p.name + ": " + p.path : "") + ")",
      "Description:\n" + (t.description || "(none)").slice(0, 700),
      "Log (latest last):\n" + (log || "(empty)"),
      "Last worker output (tail):\n" + (lastOut ? lastOut.slice(-700) : "(no output)")
    ].join("\n");
  }).join("\n");
  return cap([
    "You are the MANAGER (top agent). The tasks below are BLOCKED: a worker failed or the dispatcher stopped them. For each one, find out WHY and decide what to do. Do not implement product code yourself.",
    "\nChoose exactly one action per task:",
    "A. External cause (quota or rate limit such as 429 / RESOURCE_EXHAUSTED, login or auth failure, a service outside the project is down): do NOT reopen. Add a note saying what blocks it and when it can resume; leave it blocked.",
    "B. The task text was the problem (unclear or wrong file/class names that do not follow the project conventions, missing acceptance criteria, a command the worker was not allowed to run, a step that cannot succeed as written): rewrite the description with collab_update_task description=... so a worker can succeed, then reopen it with retry=true.",
    "C. The worker was not capable enough (real compile or test failures of some complexity, the same wrong approach repeated): raise the level by one (level=N+1, max 6) or set a stronger model (model=\"<engine>:<model>\" from collab_list_models, e.g. agy:, claude:, codex:), then reopen with retry=true.",
    "D. Environment or bookkeeping (project folder missing, git worktree or branch problem, a stale lock): fix it if it is safe and within your allowed commands, then reopen with retry=true. If you cannot fix it, leave it blocked with a precise note for the user.",
    "\nRules:",
    "- Reopen = collab_update_task status=\"todo\" retry=true, with a note stating the diagnosis and the exact change you made.",
    "- Never mark a blocked task done. Never delete anything.",
    "- If the cause is unclear, leave it blocked and say exactly what you need from the user.",
    "- Keep every note to 2-3 sentences.",
    "- At the end send ONE collab_send_message to \"all\" listing each task: id, cause (A/B/C/D) and the action taken.",
    "- Write notes and the summary in " + langName(s) + ".",
    memoryBlock(memory),
    "\n## Team\n" + teamTable(s),
    blocks
  ].join("\n"));
}

/** Discovery interview with the user for a new project: produces questions, a ready signal, or the final draft with teams. */
export function interviewPrompt(p: Project, iv: Interview, s: Settings, mustDraft: boolean, retryNote?: string, catalog = ""): string {
  const lang = langName(s);
  const brief = p.brief?.trim() ? p.brief.trim().slice(0, 8000) : "";
  const tx = transcript(iv);
  const trimmedCatalog = catalog.trim();
  const teamRules = mustDraft
    ? [
      `- teams (1 to 6 teams): split the project into 1–6 teams, each owning one responsibility area (e.g. backend/sunucu, frontend/arayuz, data, test/security). A single team is enough for a small project.`,
      `  - name: short, lowercase, may be in ${lang} (e.g. sunucu, arayuz); max 40 characters, only letters, digits, spaces, _ . -; unique within the draft.`,
      `  - description (max 300 characters): short summary of what the team owns, in ${lang}.`,
      `  - instructions (max 4000 characters): binding rules for this team's agents (tech stack, folders, tests, quality) without repeating the project-wide conventions, in ${lang}.`,
      `  - startAfter: names of other draft teams that must finish before this team starts (no cycles). talksTo: draft teams sharing an API or data contract; set ownsApi: true only on the team that owns the shared API.`,
      `  - skills: at most 12 entries from the skill library below, each { name, why } with a one-sentence why in ${lang} (max 200 characters). Choose only exact names from the catalog; do not add anything you are unsure about.`
    ]
    : [];
  const catalogSection = mustDraft
    ? (trimmedCatalog
      ? `\n## Skill library (choose only from these names)\n${trimmedCatalog}`
      : `\n## Skill library\nNo skills are installed; leave skills empty.`)
    : "";
  // Instructions come before brief, transcript and catalog: capInterview() trims the END of the prompt, so long transcripts never drop the schema rules, next step or retry note.
  return capInterview([
    `You are the MANAGER (top agent) interviewing the user to clarify a new project before planning begins.`,
    `Project "${p.name}" (${p.path}) is starting from an empty folder with no existing codebase. Do not run tools or inspect files; rely only on the brief and answers below.`,
    `The user has already described their idea in their own words (see "The user's idea" below). Start from that idea: understand what they want, then ask only about what is missing, unclear or a real decision for them. Never ask generic questions whose answer is already in the idea.`,
    `Write all user-facing content (question headers, question text, option labels and descriptions, draft fields, and team descriptions/instructions/skill reasons) in ${lang}. Keep JSON property names and "kind" values in English.`,
    `\n## Areas to cover`,
    `- Purpose, problem being solved and target users`,
    `- First-version (MVP) scope and what is explicitly out of scope`,
    `- Core user flows, features and interface/UX expectations`,
    `- Platform, architecture, tech stack, storage and external integrations`,
    `- Non-functional requirements (auth/security, performance, local vs. cloud, deployment)`,
    `- Coding conventions, testing expectations and acceptance criteria`,
    `\n## Question rules`,
    `- Ask ${MIN_QUESTIONS} to ${MAX_QUESTIONS} questions per turn, only as many as the open points need, ordered with the most important decisions first.`,
    `- Give each question only as many concrete, distinct options as there are real choices (${MIN_OPTIONS} to ${MAX_OPTIONS}, unique labels within the question). A yes/no style question gets 2 options; never pad with filler options to reach ${MAX_OPTIONS}.`,
    `- Do not add an "Other" or "Diğer" option: the user can always type a free answer under every question.`,
    `- Mark at most one option per question with recommended: true. On technology or architecture questions, recommend the best fit and briefly explain why in its description.`,
    `- Set multi: true only when multiple options can apply together; otherwise multi: false.`,
    `- Keep each header short (at most 12 characters) and each question id unique within the turn.`,
    `- Never re-ask something already answered in the brief or earlier turns; build on prior answers and skip irrelevant areas.`,
    ...(mustDraft
      ? [
        `\n## Draft format (when kind is "draft")`,
        `All four text fields must be non-empty strings written in ${lang}:`,
        `- brief (max 8000 characters): written from the user's perspective, clearly summarizing what they want, who uses it, core workflows and scope.`,
        `- conventions (max 4000 characters): short, binding bullet points for every agent (naming, language, architecture/style, testing and verification rules).`,
        `- requirements (saved as GEREKSINIMLER.md): structured Markdown with sections for purpose, target users, first-version scope, out of scope, numbered functional requirements, non-functional requirements, acceptance criteria, and open questions & assumptions.`,
        `- agents (saved as AGENTS.md): structured Markdown guide with project summary, tech stack, proposed folder structure, setup/run/test commands, code conventions, and working style.`,
        ...teamRules,
        `Do not mention CLAUDE.md; it is written for you.`
      ]
      : []),
    `\n## Next step`,
    mustDraft
      ? `Now produce the draft (kind: draft). Make reasonable assumptions for any remaining minor details and record them under open questions & assumptions.`
      : `Ask the next questions, or reply {"kind":"ready"} when the idea and answers already give enough to write the full draft (this may be right after the idea). Do not write the draft in this turn.`,
    retryNote ? `\nYour previous reply was invalid: ${retryNote}. Follow the schema exactly.` : "",
    `\nReply only with the JSON object.`,
    brief || tx ? `\n## Context (brief and interview so far)` : "",
    brief ? `\n### The user's idea\n${brief}` : "",
    tx ? `\n### Interview transcript\n${tx}` : "",
    catalogSection
  ].filter(Boolean).join("\n"));
}
