/**
 * (Server copy of web/src/i18n/core.ts: the two builds have separate tsconfigs. Keep them identical.)
 * Minimal, dependency-free message catalog. Messages live in `locales/<lang>/<namespace>.ts`; code refers to them by a
 * dotted key ("board.empty") that TypeScript checks against the Turkish catalog, so a typo or a missing message is a
 * compile error. Adding a language later means adding `locales/en/*` typed as `Messages` (same shape as Turkish).
 *
 * Placeholders: "{name}" is replaced from params. Plurals: a message may be `{ one, other }` (optionally `zero`);
 * the form is chosen with Intl.PluralRules from params.count. Turkish only needs `other`; English will need `one`.
 */
export type Plural = { zero?: string; one?: string; other: string };
export type Leaf = string | Plural;
export interface Tree { [key: string]: Leaf | Tree }
export type Params = Record<string, string | number>;

/** True only for an object whose keys are all plural forms (a group may also contain an `other` key). */
type IsPlural<V> = V extends Plural ? (Exclude<keyof V, keyof Plural> extends never ? true : false) : false;

/** Every dotted path to a leaf message in T. */
export type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}`
    : IsPlural<T[K]> extends true ? `${P}${K}`
    : T[K] extends Tree ? Paths<T[K], `${P}${K}.`> : never;
}[keyof T & string];

/** Same shape as T with every message as a plain string/plural: the type another language's catalog must satisfy. */
export type Shape<T> = { [K in keyof T]: T[K] extends string ? string : IsPlural<T[K]> extends true ? Plural : Shape<T[K]> };

const PLURAL_KEYS = new Set(["zero", "one", "other"]);
/** A plural is an object with a string `other` and no keys besides zero/one/other (so a group may still have an `other` key). */
const isPlural = (v: unknown): v is Plural =>
  typeof v === "object" && v !== null && typeof (v as Plural).other === "string" &&
  Object.entries(v).every(([k, x]) => PLURAL_KEYS.has(k) && typeof x === "string");

export function lookup(tree: Tree, key: string): Leaf | undefined {
  let cur: Leaf | Tree | undefined = tree;
  for (const part of key.split(".")) {
    if (typeof cur !== "object" || cur === null || isPlural(cur)) return undefined;
    cur = (cur as Tree)[part];
  }
  return typeof cur === "string" || isPlural(cur) ? cur : undefined;
}

export function format(leaf: Leaf, localeTag: string, params?: Params): string {
  let text: string;
  if (typeof leaf === "string") text = leaf;
  else {
    const n = Number(params?.count ?? 0);
    if (n === 0 && leaf.zero !== undefined) text = leaf.zero;
    else text = (new Intl.PluralRules(localeTag).select(n) === "one" ? leaf.one : undefined) ?? leaf.other;
  }
  return params ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m)) : text;
}

/** Builds a typed `t` for one catalog. Unknown keys fall back to the key itself (and are reported once). */
export function createT<T extends Tree>(catalog: () => T, localeTag: () => string, warn: (msg: string) => void = () => {}) {
  const warned = new Set<string>();
  return function t(key: Paths<T>, params?: Params): string {
    const leaf = lookup(catalog(), key);
    if (leaf === undefined) {
      if (!warned.has(key)) { warned.add(key); warn(`i18n: missing message "${key}"`); }
      return key;
    }
    return format(leaf, localeTag(), params);
  };
}
