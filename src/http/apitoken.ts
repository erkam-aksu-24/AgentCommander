/**
 * Per-process secret for state-changing dashboard requests (approve a task, change the permission mode, start runs...).
 *
 * Why: Host/Origin checks stop other web sites, but a worker agent with a shell can forge those headers with curl and, for
 * example, approve its own task that waits behind the "Tam izin" gate. Every POST/PUT/PATCH/DELETE must therefore carry this
 * token in the X-AC-Token header.
 *
 * Delivery: the token lives only in this process's memory (never on disk, in env, MCP config files or logs, so engine child
 * processes cannot inherit it). The browser gets it inside the served index.html (<meta name="ac-token">), and only for a
 * top-level page load (Sec-Fetch-Mode: navigate + Sec-Fetch-Dest: document). A header (not a cookie) is used because cookies are
 * not port-scoped: an HttpOnly cookie for 127.0.0.1 would also be sent to the preview server and to any dev server a worker
 * starts on another 127.0.0.1 port, handing the token to worker-controlled code.
 *
 * Limit (see README "Güvenceler"): Sec-Fetch-* are only browser hints; a same-user process that imitates a navigation can still
 * read the page. This raises the bar for a misbehaving agent; the real boundary is sandbox mode.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";

export const TOKEN_HEADER = "x-ac-token";
const TOKEN = randomBytes(32).toString("hex");
const TOKEN_BUF = Buffer.from(TOKEN, "utf8");

/** Shown by the panel (postJson): after a server restart the open page still holds the old token. */
export const TOKEN_ERROR = "Oturum anahtarı geçersiz (sunucu yeniden başlamış olabilir). Sayfayı yenileyip tekrar deneyin.";

/** Methods that change state and therefore need the token. */
export const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Paths a browser reaches without being able to set a header: navigator.sendBeacon on pagehide. Its only effect is "the panel
 * window closed" (new work is held; the server exits later if nothing runs), which the panel's next poll undoes.
 */
export const TOKEN_EXEMPT = new Set(["/api/viewer/bye"]);

export function tokenMatches(given: string | undefined): boolean {
  if (!given) return false;
  const b = Buffer.from(given, "utf8");
  return b.length === TOKEN_BUF.length && timingSafeEqual(b, TOKEN_BUF);
}

/** A browser's top-level page load (not fetch/XHR, not an <iframe>, not a script without these headers). */
export function isNavigation(h: (name: string) => string | undefined): boolean {
  return h("sec-fetch-mode") === "navigate" && h("sec-fetch-dest") === "document";
}

/** Adds the token as <meta name="ac-token"> right after <head>. */
export function injectToken(html: string): string {
  return html.replace(/<head(\s[^>]*)?>/i, m => `${m}<meta name="ac-token" content="${TOKEN}">`);
}
