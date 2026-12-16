import { friendlyError } from "../lib/errors";

/** `error` is a message for people; `detail` keeps the raw failure (status, network text) when it differs. */
export type PostResult = { ok: true; data: any } | { ok: false; error: string; detail?: string };

export async function postJson(path: string, body: unknown): Promise<PostResult> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, data: j };
    const f = friendlyError(typeof j.error === "string" ? j.error : "", r.status);
    return { ok: false, error: f.message, detail: f.detail };
  } catch (e) {
    const f = friendlyError(e);
    return { ok: false, error: f.message, detail: f.detail };
  }
}
