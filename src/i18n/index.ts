import { createT, type Shape } from "./core.js";
import { tr } from "./locales/tr/index.js";

export type { Params } from "./core.js";
export type Messages = Shape<typeof tr>;
export type Locale = "tr";

const catalogs: Record<Locale, typeof tr> = { tr };
const tags: Record<Locale, string> = { tr: "tr-TR" };
const current: Locale = "tr";

export const localeTag = (): string => tags[current];

/**
 * Translate a server message key. Text the server stores (task notes, chat messages) is rendered in the language
 * active when it was written; it is not re-translated later.
 */
export const t = createT(() => catalogs[current], localeTag, msg => console.warn(msg));
