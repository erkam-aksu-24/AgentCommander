import { createT, type Shape } from "./core";
import { tr } from "./locales/tr";
import { en } from "./locales/en";

export type { Params } from "./core";
/** The shape every language's catalog must have (Turkish is the source). */
export type Messages = Shape<typeof tr>;
export type Locale = "tr" | "en";

/** localStorage key of the UI language; web/index.html reads it too (to set <html lang> before first paint). */
export const LANG_KEY = "ac-lang";
/** Language names for the picker, each written in its own language (data, not translated UI text). */
export const LOCALE_NAMES: Record<Locale, string> = { tr: "Türkçe", en: "English" };
export const LOCALES = Object.keys(LOCALE_NAMES) as Locale[];

const catalogs: Record<Locale, Messages> = { tr, en };
const tags: Record<Locale, string> = { tr: "tr-TR", en: "en-US" };

export const isLocale = (v: unknown): v is Locale => v === "tr" || v === "en";

/** The UI language: a stored choice wins; otherwise the browser language ("tr…" → Turkish, anything else → English). */
export function resolveLocale(stored: unknown, browserLang: string | undefined): Locale {
  if (isLocale(stored)) return stored;
  return (browserLang ?? "").toLowerCase().startsWith("tr") ? "tr" : "en";
}

function readStored(): string | null {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(LANG_KEY); } catch { return null; }
}

/**
 * Fixed for the whole page load: many modules build labels from `t` at import time, so changing the language means
 * storing the choice and reloading the page (see setLocale), not re-rendering.
 */
const current: Locale = resolveLocale(readStored(), typeof navigator === "undefined" ? undefined : navigator.language);

export const locale = (): Locale => current;
/** BCP 47 tag for Intl / toLocale* calls (dates, numbers, plurals). */
export const localeTag = (): string => tags[current];

/** Stores the UI language choice and reloads the page so every module picks it up. */
export function setLocale(next: Locale): void {
  try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode: the browser language decides after reload */ }
  location.reload();
}

/** Translate a message key. Usable anywhere (components, lib helpers); the UI language is fixed per page load. */
export const t = createT(() => catalogs[current], localeTag, msg => console.warn(msg));
