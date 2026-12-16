import { isLocale, type Locale } from "../i18n";

/**
 * Switches the UI language: saves it as the server's `uiLanguage` (so API errors and server messages follow it), then
 * applies it locally (store + reload, see i18n setLocale). A failed save does not block the switch: the page still
 * changes language and the server keeps its previous one. Returns false when nothing changes.
 */
export async function changeLanguage(next: unknown, current: Locale, saveServer: (l: Locale) => Promise<unknown>, apply: (l: Locale) => void): Promise<boolean> {
  if (!isLocale(next) || next === current) return false;
  try { await saveServer(next); } catch { /* the server keeps its language; the UI still switches */ }
  apply(next);
  return true;
}
