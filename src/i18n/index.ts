import { createT, type Shape } from "./core.js";
import { tr } from "./locales/tr/index.js";
import { en } from "./locales/en/index.js";

export type { Params } from "./core.js";
export type Messages = Shape<typeof tr>;
export type Locale = "tr" | "en";

const catalogs: Record<Locale, Messages> = { tr, en };
const tags: Record<Locale, string> = { tr: "tr-TR", en: "en-US" };
let current: Locale = "tr";

/**
 * Sets the server language (settings.uiLanguage). The store calls this whenever settings are read or written
 * (src/db/sql/store.ts) and once when it opens, so `t` follows the UI language without a DB read per message.
 * Unknown values are ignored.
 */
export function setLocale(l: unknown): void {
  if (l === "tr" || l === "en") current = l;
}
export const locale = (): Locale => current;
export const localeTag = (): string => tags[current];

/**
 * Translate a server message key. Text the server stores (task notes, chat messages) is rendered in the language
 * active when it was written; it is not re-translated later.
 */
export const t = createT(() => catalogs[current], localeTag, msg => console.warn(msg));
