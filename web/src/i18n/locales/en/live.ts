import type { Shape } from "../../core";
import type tr from "../tr/live";

/** English messages for live. */
export default {
  sources: {
    none: "No sources: add a project first",
    running: "● Running: #{taskId} {title} ({agent})",
    project: "Project: {name} (working directory)",
    last: "Last: #{taskId} {title} · run {run}",
  },
  changes: {
    heading: "Changes",
    empty: "No changes yet. They appear here as agents write files.",
    truncated: "… diff truncated",
    summary: { one: "{count} file · +{add} −{del}", other: "{count} files · +{add} −{del}" },
    summaryLive: { one: "{count} file · +{add} −{del} · live", other: "{count} files · +{add} −{del} · live" },
  },
  preview: {
    heading: "Preview",
    ownOrigin: "The dashboard's own address can't be previewed; enter the address of the running app",
    urlScheme: "The address must start with http:// or https://",
    suggested: "suggested: {url} (while the app is running)",
    orType: "or enter an address: http://localhost:5173",
    noStatic: "No static page. Run the app and enter this address: {url}",
    cannotOpen: "Couldn't open the preview",
    unreachable: "Couldn't reach the preview server",
  },
  locks: {
    heading: "Active file locks",
    count: { one: "{count} lock", other: "{count} locks" },
  },
  dev: {
    starting: "Starting…",
    running: "Running",
    exited: "Stopped",
    error: "Error",
    heading: "Dev server",
    port: " · Port {port}",
    exitCode: " (exit code {code})",
    script: "Script",
    start: "Start",
    stop: "Stop",
    needsInstall: "node_modules is missing; you may need to install dependencies first.",
    noOutput: "(no output yet)",
    unreachable: "Couldn't reach the server",
  },
  view: {
    modeChanges: "Changes",
    modePreview: "Preview",
    modeBoth: "Both",
    sourceRun: "Source run",
    viewGroup: "View",
    autoRefresh: "Refresh on change",
    urlLabel: "Preview address",
    open: "Open",
    refresh: "Refresh",
  },
} satisfies Shape<typeof tr>;
