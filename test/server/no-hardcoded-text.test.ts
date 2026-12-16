import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Guard for the i18n catalog: user-visible text lives in i18n/locales, not in code. Any Turkish letter in code
 * (outside comments) is reported. Turkish *language data* that is not UI text is allowed below, with a reason.
 */
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;
const ROOTS = ["web/src"];
const ALLOW: Record<string, string> = {
  "web/src/features/mic/textfix.ts": "speech-to-text correction data for Turkish dictation, not UI text",
  "web/src/lib/projects.ts": "TR_ASCII transliteration table for folder names",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return n === "i18n" ? [] : files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Removes block and line comments (good enough for this check: strings containing "//" are rare and harmless here). */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

describe("no hardcoded UI text", () => {
  it("keeps Turkish text in the i18n catalog", () => {
    const hits: string[] = [];
    for (const f of ROOTS.flatMap(r => files(r)).map(f => f.split(path.sep).join("/"))) {
      if (ALLOW[f]) continue;
      stripComments(readFileSync(f, "utf8")).split("\n").forEach((line, i) => { if (TURKISH.test(line)) hits.push(`${f}:${i + 1}: ${line.trim()}`); });
    }
    expect(hits, "Move these strings to web/src/i18n/locales/tr/*.ts and use t():\n" + hits.join("\n")).toEqual([]);
  });
});
