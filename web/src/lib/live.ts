import type { ApiState, ChangedFile } from "../api/types";

export type LiveMode = "both" | "changes" | "preview";
export type Source = { id: string; label: string };

export const NO_SOURCE_LABEL = "Kaynak yok: önce bir proje ekleyin";
export const EMPTY_CHANGES = "Henüz değişiklik yok. Ajan dosya yazdıkça burada görünür.";

/** Sources in the old order: running workers, projects, then the last 12 finished runs (newest first). */
export function watchSources(s: ApiState): Source[] {
  const name = (id: number) => s.tasks.find(t => t.id === id)?.title.slice(0, 46) ?? "";
  const out: Source[] = [];
  for (const r of s.runs) {
    if (r.kind === "worker" && r.status === "running" && s.running.includes(r.id)) {
      out.push({ id: "run:" + r.id, label: "● Çalışıyor: #" + r.taskId + " " + name(r.taskId) + " (" + r.agent + ")" });
    }
  }
  for (const n of Object.keys(s.projects)) out.push({ id: "proj:" + n, label: "Proje: " + n + " (çalışma dizini)" });
  const done = s.runs.filter(r => r.kind === "worker" && r.status !== "running" && (r.baseCommit || r.branch)).slice(-12).reverse();
  for (const r of done) out.push({ id: "run:" + r.id, label: "Son: #" + r.taskId + " " + name(r.taskId) + " · çalışma " + r.id });
  return out;
}

export function pickSource(srcs: Source[], cur: string): string {
  if (srcs.some(x => x.id === cur)) return cur;
  const live = srcs.find(x => x.id.startsWith("run:") && x.label.startsWith("●"));
  return live?.id ?? srcs[0]?.id ?? "";
}

export type DiffRow = { cls: "meta" | "add" | "del" | "hunk" | "ctx"; text: string };

const MAX_DIFF_ROWS = 1500;

export function diffRows(text: string, truncated: boolean): DiffRow[] {
  const lines = text.split("\n");
  const rows: DiffRow[] = lines.slice(0, MAX_DIFF_ROWS).map(l => {
    const t = l === "" ? " " : l;
    if (/^(\+\+\+|---|diff |index )/.test(l)) return { cls: "meta", text: t };
    const c = l[0];
    return { cls: c === "+" ? "add" : c === "-" ? "del" : c === "@" ? "hunk" : "ctx", text: t };
  });
  if (lines.length > MAX_DIFF_ROWS || truncated) rows.push({ cls: "meta", text: "… diff kısaltıldı" });
  return rows;
}

export function changesSummary(files: ChangedFile[], live: boolean): string {
  const add = files.reduce((a, f) => a + f.add, 0);
  const del = files.reduce((a, f) => a + f.del, 0);
  return files.length + " dosya · +" + add + " \u2212" + del + (live ? " · canlı" : "");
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

export const OWN_ORIGIN_ERROR = "Panelin kendi adresi önizlenemez; çalışan uygulamanın adresini yazın";

export function checkUrl(v: string, own?: string): string {
  if (!/^https?:\/\//i.test(v)) return "Adres http:// veya https:// ile başlamalı";
  return isOwnOrigin(v, own) ? OWN_ORIGIN_ERROR : "";
}

export function urlPlaceholder(suggested: string): string {
  return suggested ? "önerilen: " + suggested + " (uygulama çalışırken)" : "veya bir adres: http://localhost:5173";
}

export function previewNote(hasIndex: boolean, suggested: string): string {
  return !hasIndex && suggested ? "Statik sayfa yok. Uygulamayı çalıştırıp şu adresi yazın: " + suggested : "";
}
