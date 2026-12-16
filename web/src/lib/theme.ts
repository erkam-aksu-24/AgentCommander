import { t } from "../i18n";
/** Theme preference: "system" follows the OS, "dark"/"light" force one. Stored in localStorage; index.html applies it before first paint. */
export type ThemePref = "system" | "dark" | "light";
export const THEME_KEY = "ac-theme";
export const THEME_OPTIONS: { id: ThemePref; label: string }[] = [
  { id: "system", label: t("common.system") },
  { id: "dark", label: t("shell.theme.dark") },
  { id: "light", label: t("shell.theme.light") },
];

/** Unknown, missing or corrupt stored values fall back to "system". */
export function parseThemePref(raw: unknown): ThemePref {
  return raw === "dark" || raw === "light" ? raw : "system";
}

/** The theme actually shown for a preference, given whether the OS prefers light. */
export function resolveTheme(pref: ThemePref, osPrefersLight: boolean): "dark" | "light" {
  if (pref === "system") return osPrefersLight ? "light" : "dark";
  return pref;
}

/** Value for the root data-theme attribute; null = no attribute, so the CSS media query decides. */
export function themeAttr(pref: ThemePref): "dark" | "light" | null {
  return pref === "system" ? null : pref;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readThemePref(store: Store | undefined = safeStorage()): ThemePref {
  try { return parseThemePref(store?.getItem(THEME_KEY)); } catch { return "system"; }
}

export function applyThemePref(pref: ThemePref, root: HTMLElement = document.documentElement, store: Store | undefined = safeStorage()): void {
  const attr = themeAttr(pref);
  if (attr) root.setAttribute("data-theme", attr); else root.removeAttribute("data-theme");
  try { if (pref === "system") store?.removeItem(THEME_KEY); else store?.setItem(THEME_KEY, pref); } catch { /* private mode: preference lasts for this page only */ }
}

function safeStorage(): Store | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}
