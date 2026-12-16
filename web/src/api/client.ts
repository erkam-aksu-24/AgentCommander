import { friendlyError } from "../lib/errors";

/**
 * The server hands this page a per-process token (<meta name="ac-token">) that every state-changing /api request must carry in
 * X-AC-Token; workers calling the API without it are refused. Installed once, here, for every same-origin POST/PUT/PATCH/DELETE
 * fetch in the panel (postJson and the views that call fetch directly). navigator.sendBeacon cannot set headers; its one path
 * (/api/viewer/bye) is exempt on the server.
 */
export const API_TOKEN_HEADER = "X-AC-Token";

export function apiToken(doc: Document = document): string {
  return doc.querySelector<HTMLMetaElement>('meta[name="ac-token"]')?.content ?? "";
}

const MUTATING = /^(POST|PUT|PATCH|DELETE)$/i;

/** Wraps `f` so same-origin mutating requests carry the token. Exported for tests. */
export function withApiToken(f: typeof fetch, token: string, origin: string): typeof fetch {
  return (input, init) => {
    const req = input instanceof Request ? input : undefined;
    const method = init?.method ?? req?.method ?? "GET";
    const url = new URL(req ? req.url : String(input), origin);
    if (!token || !MUTATING.test(method) || url.origin !== origin) return f(input, init);
    const headers = new Headers(init?.headers ?? req?.headers);
    headers.set(API_TOKEN_HEADER, token);
    return f(input, { ...init, headers });
  };
}

if (typeof window !== "undefined" && typeof window.fetch === "function") {
  window.fetch = withApiToken(window.fetch.bind(window), apiToken(), window.location.origin);
}

/** `error` is a message for people; `detail` keeps the raw failure (status, network text) when it differs. */
export type PostResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string; detail?: string };

/** `T` is the caller's expectation of the success body; it is not validated. */
export async function postJson<T = unknown>(path: string, body: unknown): Promise<PostResult<T>> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, data: j as T };
    const f = friendlyError(typeof j.error === "string" ? j.error : "", r.status);
    return { ok: false, error: f.message, detail: f.detail };
  } catch (e) {
    const f = friendlyError(e);
    return { ok: false, error: f.message, detail: f.detail };
  }
}
