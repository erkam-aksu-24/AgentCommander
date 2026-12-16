import { t } from "../i18n";
/** Turns raw transport / server failures into short Turkish messages; the raw text stays in `detail`. */
export type FriendlyError = { message: string; detail?: string };

export function httpStatusMessage(status: number): string {
  if (status === 400 || status === 422) return t("errors.http.badRequest");
  if (status === 401 || status === 403) return t("errors.http.forbidden");
  if (status === 404) return t("errors.http.notFound");
  if (status === 408 || status === 504) return t("errors.http.timeout");
  if (status === 409) return t("errors.http.conflict");
  if (status === 413) return t("errors.http.tooLarge");
  if (status === 429) return t("errors.http.tooMany");
  if (status >= 500) return t("errors.http.server");
  return t("errors.http.failed");
}

const STATUS_ONLY = /^(?:HTTP\s*)?(\d{3})$/i;
const NETWORK = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;

/** `raw` may be an Error, a message string, or a bare status like "500" / "HTTP 500". */
export function friendlyError(raw: unknown, status?: number): FriendlyError {
  if (raw instanceof Error) {
    if (raw.name === "TimeoutError" || raw.name === "AbortError") return { message: t("errors.requestTimeout"), detail: raw.message };
    if (NETWORK.test(raw.message)) return { message: t("errors.offline"), detail: raw.message };
    return friendlyError(raw.message, status);
  }
  const text = typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw);
  const m = STATUS_ONLY.exec(text);
  if (m) return { message: httpStatusMessage(Number(m[1])), detail: "HTTP " + m[1] };
  if (!text) return status ? { message: httpStatusMessage(status), detail: "HTTP " + status } : { message: t("errors.unknown") };
  if (NETWORK.test(text)) return { message: t("errors.offline"), detail: text };
  // A message the server wrote itself is already meant for people.
  return { message: text };
}
