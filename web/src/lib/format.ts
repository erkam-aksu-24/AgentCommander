import { localeTag } from "../i18n";

/** Whole percent in the UI language: "%13" in Turkish, "13%" in English. */
export const pct = (n: number): string =>
  new Intl.NumberFormat(localeTag(), { style: "percent", maximumFractionDigits: 0 }).format(n / 100);

export const hms = (iso: string): string =>
  new Date(iso).toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export const hm = (iso: string): string =>
  new Date(iso).toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit", hour12: false });

/** Elapsed time as m:ss; negative values count as zero. */
export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

/** Stable 0-5 index (the pal-N class) for an agent name. */
export function paletteIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 6;
}
