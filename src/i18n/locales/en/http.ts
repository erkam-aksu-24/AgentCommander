import type { Shape } from "../../core.js";
import type tr from "../tr/http.js";

/** English server messages for http. */
export default {
  serverError: "Server error (details in the server log).",
  tokenInvalid: "Session token is invalid (the server may have restarted). Refresh the page and try again.",
  folderNotFound: "Folder not found: {dir}",
  notAFolder: "This is not a folder.",
  notFoundPage: {
    title: "Page not found · Agent Command Center",
    heading: "Page not found",
    body: "This address does not exist in the panel.",
    back: "Back to the board"
  },
  uiNotBuilt: "The UI is not built: npm run build",
  unknownTeam: "Unknown team: {names}",
  unknownModel: "Unknown model: {model}",
  unknownSkill: "Unknown skill: {names}",
  unknownProject: "Unknown project: {name}",
  projectArchived: "{name} is archived. Restore it first.",
  unknownEngine: "Unknown engine",
  tasks: {
    /** Task log note: persisted, rendered once in the language active when written. */
    approvedNote: "Approved: can run automatically.",
    tooManySkills: "A task can have at most {max} skills assigned.",
    unknownTasks: "Unknown task: #{ids}",
    selfDependency: "A task cannot depend on itself.",
    dependencyCycle: "This dependency would create a cycle (#{id})."
  },
  skills: {
    nameRule: "Skill name: letters, digits, spaces, . _ -",
    contentEmpty: "Content is empty."
  },
  projects: {
    fileNotYet: "{file} does not exist yet",
    nameRule: "Project name: letters, digits, spaces, . _ - (cannot consist of dots only)",
    interviewRunning: "The interview is already in progress.",
    archiveBusy: "Work is running in {name}. Wait for it to finish or stop it, then archive the project.",
    ideaFirst: "Write your idea first.",
    interviewStartFailed: "Could not start the interview.",
    noAnswerExpected: "No answer is expected right now.",
    interviewTurnFailed: "Could not start the interview turn.",
    nothingToRetry: "There is no error to retry.",
    retryFailed: "Could not start the retry.",
    noDraft: "There is no draft to apply.",
    draftMissing: "The draft is incomplete.",
    folderNotFound: "Project folder not found: {path}",
    alreadyExist: "These files/teams already exist: {names}",
    uploadTypes: "Supported files: .md .txt .pdf .json .yaml .csv (name: letters, digits, spaces, . _ - ( ))",
    fileEmpty: "The file is empty.",
    fileTooBig: "The file is larger than 25 MB.",
    planStartFailed: "Could not start the plan.",
    gateInvalid: "Invalid check commands: at most {max} commands, each on one line and at most {len} characters.",
    gateEmpty: "Write at least one command to turn the checks on."
  },
  engines: {
    toolMissing: "Tool is not installed",
    loginOpen: "The login window is already open",
    noManagerSetup: "This engine does not need a separate connection",
    managerSetupFailed: "Could not set up the manager agent connection",
    /** Status lines shown in the Models panel (codex login status). */
    codexChatGpt: "Logged in with a ChatGPT account",
    codexApiKey: "Logged in with an API key",
    codexLoggedIn: "Logged in",
    /** Title of the login terminal window opened on Windows. */
    loginTitle: "AgentCommander login",
    agyMcpAddFailed: "agy mcp add failed",
    opencodeManagerNote: "OpenCode command rules only look at the start of the command; they do not block additions such as redirection (>)."
  },
  live: {
    previewDown: "The preview server is not running (port {port} may be in use).",
    previewGone: "This run's folder no longer exists; preview is not possible.",
    devGone: "This run's folder no longer exists; the dev server cannot be started.",
    previewNoSource: "No preview source has been chosen yet. Choose one from the Live tab in the panel."
  },
  cards: {
    questionsClosed: "These questions are now closed.",
    questionNotFound: "Question not found.",
    proposalNotFound: "Project proposal not found.",
    proposalSettled: "This proposal has already been resolved.",
    projectExists: "A project with this name already exists: {name}",
    folderCreateFailed: "Could not create the folder: {error}"
  },
  memory: {
    empty: "A record cannot be empty.",
    kind: "Unknown kind of record.",
    full: "No room for another general rule (at most {count} rules and {chars} characters). Shorten, combine or retire one first.",
    target: "Invalid target: only rules have one (the manager, the workers, or levels 1–6).",
    overrides: "Only a project rule can take the place of an active general rule.",
    move: {
      notRule: "Only an active general rule, or a project rule in your own words, can be moved.",
      long: "A general rule can have at most {max} characters. Shorten it first.",
      namesProject: "The text names a project, its folder or a task number. Correct it before you make the rule general.",
    },
    engineCannot: "{engine} cannot be the memory agent.",
    unknownModel: "Unknown model for the memory agent: {model}",
    range: "Invalid value: messages must be 1–200, idle time 1–1440 min, minimum interval 0–1440 min.",
  },
  profiles: {
    nameRule: "Profile name: at most 40 characters (letters, digits, spaces, . _ -).",
    unknown: "Unknown profile: {name}",
    unknownModel: "This engine has no such model: {model}",
    max: "At most {max} profiles can be created.",
    maxSkills: "A profile can have at most {max} skills."
  },
  teams: {
    missing: "Teams or message missing.",
    /** Author of a message the user writes into a team channel (CHANNEL.md): persisted. */
    userAuthor: "{name} (user)",
    nameRule: "Team name: at most 40 characters (letters, digits, spaces, . _ -).",
    startCycle: "The start order creates a cycle (A waits for B, and B waits for A)."
  },
  system: {
    recordingTooLong: "recording is too long",
    commandSlash: "A command must start with /.",
    maxRules: "At most 60 rules.",
    badRule: "Invalid rule: {rule} — format: read_url(address), read_file(path), write_file(path), command(command)",
    levelUnknownModel: "Level {level}: unknown model \"{model}\"",
    fallbackUnknownEngine: "Level {level} fallback: unknown engine",
    fallbackUnknownModel: "Level {level} fallback: unknown model \"{model}\"",
    managerModelRequired: "A model must also be chosen when changing the manager agent's engine.",
    managerCannot: "{engine} cannot be the manager agent.",
    managerUnknownModel: "Manager agent: unknown model \"{model}\"",
    parallelRange: "The number of parallel workers must be 0–6 (0 = pause).",
    budgetInvalid: "The budget must be a number: 0–{usd} USD and 0–{tokens} tokens (empty = no limit).",
    cleanupDays: "The age limit must be 0–{max} days (0 = off).",
    workerCommands: {
      form: "Invalid command: \"{command}\". Enter only the program and subcommand (e.g. npm test); quotes, *, && and similar are not allowed.",
      shell: "\"{command}\" cannot be on the list: it can run any command, which is the same as Full access.",
      denied: "\"{command}\" cannot be on the list: it publishes work or changes shared settings.",
      count: "At most {max} commands can be added.",
    },
    commandsRule: "Commands: at most 20, letters/digits/. _ - only (e.g. dotnet, npm).",
    permissionMode: "Permission mode: edits, sandbox or full.",
    limitsInvalid: "Daily limits are invalid.",
    limitRange: "The daily limit must be an integer between 0 and 10000 (0 = no limit).",
    context7Warning: "Context7 is enabled for Claude agents; Antigravity side: {error}",
    pickFolderBusy: "The folder picker is already open."
  },
  folderPicker: {
    dialogTitle: "Choose the project folder",
    windowsOnly: "The folder picker only works on Windows.",
    timeout: "The folder picker timed out.",
    failed: "Could not open the folder picker."
  },
  stt: {
    modelLoadFailed: "model could not be loaded",
    startFailed: "could not be started",
    closed: "the speech recognition process closed",
    notReady: "speech recognition is not ready",
    timeout: "speech recognition timed out"
  },
  context7: {
    agyListFailed: "agy not found or the MCP list could not be retrieved: {out}",
    agyDisableFailed: "Could not disable Context7 in agy: {out}",
    agyAddFailed: "Could not add Context7 to agy: {out}"
  },
  usage: {
    quotaHit: "The last run ended with a quota / rate-limit error. This engine's credit may have run out.",
    limitReached: "Today's limit has been reached ({runs}/{limit} runs).",
    limitNear: "Today's limit is close ({runs}/{limit} runs)."
  }
} satisfies Shape<typeof tr>;
