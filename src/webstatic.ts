// Resolves a request path under /yeni to a file in the built React UI (dist/web).
import path from "node:path";

export interface WebFile { file: string; type: string; cache: string }

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

/** `rel` is the raw URL path below /yeni/. Returns null for anything outside `root` or of an unknown type. */
export function resolveWebFile(root: string, rel: string): WebFile | null {
  let decoded: string;
  try { decoded = decodeURIComponent(rel); } catch { return null; }
  const ext = path.extname(decoded).toLowerCase();
  // SPA routes (no extension) get the app shell; a missing file with an extension stays a 404.
  if (!ext) return { file: path.join(root, "index.html"), type: TYPES[".html"], cache: "no-store" };
  const type = TYPES[ext];
  const file = path.resolve(root, decoded);
  if (!type || !file.startsWith(root + path.sep)) return null;
  return { file, type, cache: path.relative(root, file).startsWith("assets" + path.sep) ? "public, max-age=31536000, immutable" : "no-store" };
}
