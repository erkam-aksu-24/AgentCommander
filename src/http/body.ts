import type { HttpBindings } from "@hono/node-server";
import type { Context } from "hono";
import type { StatusCode } from "hono/utils/http-status";
import * as z from "zod/v4";

export type Env = { Bindings: HttpBindings };

export class HttpError extends Error {
  constructor(readonly status: 400 | 413, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

export const json = (c: Context, status: number, v: unknown): Response =>
  c.newResponse(JSON.stringify(v), status as StatusCode, { "Content-Type": "application/json; charset=utf-8" });

export const bad = (c: Context, msg: string): Response => json(c, 400, { error: msg });

export const text = (c: Context, status: number, body: string, type = "text/plain"): Response =>
  c.newResponse(status === 204 ? null : body, status as StatusCode, { "Content-Type": type });

export const trimText = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Reads a JSON object body up to `limit` bytes and parses it with `schema`. Empty body becomes `{}`. */
export async function readJson<S extends z.ZodType>(c: Context, schema: S, limit = 400_000): Promise<z.output<S>> {
  const cl = Number(c.req.header("content-length"));
  if (Number.isFinite(cl) && cl > limit) throw new HttpError(413, "body too large");
  let raw = "";
  const body = c.req.raw.body;
  if (body) {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > limit) {
          void reader.cancel().catch(() => undefined);
          throw new HttpError(413, "body too large");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (chunks.length) raw = Buffer.concat(chunks, total).toString("utf8");
  }
  let parsed: unknown = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, "expected a JSON object");
  }
  return schema.parse(parsed);
}

/** Lenient field parsers for z.object(...) schemas (never throw; coerce missing/wrong-type inputs to defaults). */
export const f = {
  text: (max: number) => z.unknown().optional().transform(v => trimText(v, max)),
  raw: (max: number) => z.unknown().optional().transform(v => (typeof v === "string" ? v.slice(0, max) : "")),
  list: () => z.unknown().optional().transform(v =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean))]
      : undefined
  ),
  flag: () => z.unknown().optional().transform(v => v === true),
  bool: () => z.unknown().optional().transform(v => (typeof v === "boolean" ? v : undefined)),
  any: () => z.unknown().optional().transform(v => v)
};
