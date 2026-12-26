import type { ApiState, ChangedFile } from "../api/types";
import { t } from "../i18n";
import { isArchived } from "../../../src/projects";
import { projectNames } from "./derive";

export type LiveMode = "both" | "changes" | "preview";
/** `running` marks a worker that is running now: pickSource prefers it (data, so it does not depend on label text). */
export type Source = { id: string; label: string; running?: true };

export const NO_SOURCE_LABEL = t("live.sources.none");
export const EMPTY_CHANGES = t("live.changes.empty");

/** Sources in display order: running workers, active projects, then the last 12 finished runs (newest first). */
export function watchSources(s: ApiState): Source[] {
  const name = (id: number) => s.tasks.find(x => x.id === id)?.title.slice(0, 46) ?? "";
  const out: Source[] = [];
  for (const r of s.runs) {
    if (r.kind === "worker" && r.status === "running" && s.running.includes(r.id)) {
      out.push({ id: "run:" + r.id, label: t("live.sources.running", { taskId: r.taskId, title: name(r.taskId), agent: r.agent }), running: true });
    }
  }
  for (const n of projectNames(s).active) out.push({ id: "proj:" + n, label: t("live.sources.project", { name: n }) });
  const done = s.runs.filter(r => r.kind === "worker" && r.status !== "running" && (r.baseCommit || r.branch) && !isArchived(s.projects, r.project)).slice(-12).reverse();
  for (const r of done) out.push({ id: "run:" + r.id, label: t("live.sources.last", { taskId: r.taskId, title: name(r.taskId), run: r.id }) });
  return out;
}

export function pickSource(srcs: Source[], cur: string): string {
  if (srcs.some(x => x.id === cur)) return cur;
  const live = srcs.find(x => x.running);
  return live?.id ?? srcs[0]?.id ?? "";
}

export type DiffRow = { cls: "meta" | "add" | "del" | "hunk" | "ctx"; text: string };

const MAX_DIFF_ROWS = 1500;

export function diffRows(text: string, truncated: boolean): DiffRow[] {
  const lines = text.split("\n");
  const rows: DiffRow[] = lines.slice(0, MAX_DIFF_ROWS).map(l => {
    const txt = l === "" ? " " : l;
    if (/^(\+\+\+|---|diff |index )/.test(l)) return { cls: "meta", text: txt };
    const c = l[0];
    return { cls: c === "+" ? "add" : c === "-" ? "del" : c === "@" ? "hunk" : "ctx", text: txt };
  });
  if (lines.length > MAX_DIFF_ROWS || truncated) rows.push({ cls: "meta", text: t("live.changes.truncated") });
  return rows;
}

export function changesSummary(files: ChangedFile[], live: boolean): string {
  const add = files.reduce((a, f) => a + f.add, 0);
  const del = files.reduce((a, f) => a + f.del, 0);
  return t(live ? "live.changes.summaryLive" : "live.changes.summary", { count: files.length, add, del });
}

export function fileTag(status: string): { cls: string; tag: string } {
  return status === "?" ? { cls: "q", tag: "U" } : { cls: status, tag: status };
}

export function changesSig(files: ChangedFile[]): string {
  return JSON.stringify(files.map(f => [f.path, f.status, f.add, f.del, f.mtime]));
}

export function nextFile(files: ChangedFile[], cur: string): string {
  return files.some(f => f.path === cur) ? cur : files[0]?.path ?? "";
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

function hostKey(u: URL): string {
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return (LOOPBACK.has(u.hostname) ? "loopback" : u.hostname) + ":" + port;
}

/**
 * True when `url` points at the dashboard itself (same origin, or the same port under another loopback name).
 * A page framed with allow-same-origin from there could call the dashboard API, so it must never be previewed.
 */
export function isOwnOrigin(url: string, own: string = typeof location !== "undefined" ? location.origin : ""): boolean {
  if (!own) return false;
  try {
    return hostKey(new URL(url, own)) === hostKey(new URL(own));
  } catch { return false; }
}

export const OWN_ORIGIN_ERROR = t("live.preview.ownOrigin");

export function checkUrl(v: string, own?: string): string {
  if (!/^https?:\/\//i.test(v)) return t("live.preview.urlScheme");
  return isOwnOrigin(v, own) ? OWN_ORIGIN_ERROR : "";
}

export function urlPlaceholder(suggested: string): string {
  return suggested ? t("live.preview.suggested", { url: suggested }) : t("live.preview.orType");
}

export function previewNote(hasIndex: boolean, suggested: string): string {
  return !hasIndex && suggested ? t("live.preview.noStatic", { url: suggested }) : "";
}
