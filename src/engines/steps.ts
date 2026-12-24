/** One-line summaries of the tool calls an engine reports while it works ("→ Edit src/a.ts"), shared by the engines that stream events. */

const TOOL_INPUT_CAP = 120;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const compact = (s: string, cap = TOOL_INPUT_CAP): string => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > cap ? `${one.slice(0, cap - 1)}…` : one;
};

/** The part of a tool's input that says what it does. `root`: the working folder, left out of paths inside it. */
export function summarizeToolInput(input: unknown, root?: string): string {
  const short = (s: string) => compact(root ? s.replaceAll(`${root}/`, "").replaceAll(`${root}\\`, "") : s);
  if (typeof input === "string") return short(input);
  if (!isRecord(input)) return "";
  for (const key of ["command", "code", "filePath", "file_path", "path", "url", "pattern", "query"]) {
    const val = input[key];
    if (typeof val === "string" && val.trim()) return short(val);
  }
  for (const val of Object.values(input)) {
    if (typeof val === "string" && val.trim()) return short(val);
  }
  try {
    const json = JSON.stringify(input);
    return json && json !== "{}" ? short(json) : "";
  } catch {
    return "";
  }
}
