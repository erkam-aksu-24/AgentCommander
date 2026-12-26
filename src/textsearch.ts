/**
 * Word search that works for Turkish and English without a language model: letters are folded (İ, I, ı → i, ş → s, …) and words are
 * compared by their first letters, because Turkish puts its endings after the stem ("kontrol", "kontrolü", "kontrollerin").
 */
const STEM = 5;
const MAX_STEMS = 40;

const STOP = new Set((
  "ve ile bir bu su icin gibi ama veya ya da de ki mi ne her cok daha en olarak olan var yok gore kadar sonra once ise hem " +
  "the and for with that this from are was were not but you your can will all any into out has have its when than then"
).split(" "));

/** Lower case, without accents and with one kind of "i". */
export function foldText(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replace(/\u0131/g, "i");
}

/** The distinct word stems of a query, in order, without filler words. */
export function queryStems(query: string): string[] {
  const words = foldText(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter(w => w.length >= 3 && !STOP.has(w)).map(w => w.slice(0, STEM)))].slice(0, MAX_STEMS);
}

/** Roots shorter than a full stem, whose endings fill it up ("kartl" from "kartların" → "kar", "kart"). They match whole words only. */
const shortRoots = (stem: string): string[] => stem.length < STEM ? [] : [stem.slice(0, 3), stem.slice(0, 4)].filter(r => !STOP.has(r));

/** An FTS5 query that finds texts with any of the stems. The stems hold letters and digits only, so quoting them is enough. */
export const ftsQuery = (stems: string[]): string => stems.flatMap(s => [`"${s}"*`, ...shortRoots(s).map(r => `"${r}"`)]).join(" OR ");

/** How many of the stems are found in `text`. */
export function matchCount(stems: string[], text: string): number {
  const words = foldText(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  return stems.filter(s => {
    const roots = shortRoots(s);
    return words.some(w => w.startsWith(s) || roots.includes(w));
  }).length;
}

/** One shared word says little about a long query: from three stems on, two must match. */
export const matches = (stems: string[], text: string): boolean =>
  stems.length > 0 && matchCount(stems, text) >= (stems.length >= 3 ? 2 : 1);
