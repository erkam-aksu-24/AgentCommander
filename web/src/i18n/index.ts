import { createT, type Shape } from "./core";
import { tr } from "./locales/tr";

export type { Params } from "./core";
/** The shape every language's catalog must have (Turkish is the source). */
export type Messages = Shape<typeof tr>;
export type Locale = "tr";

const catalogs: Record<Locale, typeof tr> = { tr };
const tags: Record<Locale, string> = { tr: "tr-TR" };
const current: Locale = "tr";

export const locale = (): Locale => current;
/** BCP 47 tag for Intl / toLocale* calls (dates, numbers, plurals). */
export const localeTag = (): string => tags[current];

/** Translate a message key. Usable anywhere (components, lib helpers); the UI language is fixed per page load. */
export const t = createT(() => catalogs[current], localeTag, msg => console.warn(msg));
