import { useState } from "react";
import { applyThemePref, parseThemePref, readThemePref, THEME_OPTIONS } from "../lib/theme";
import { t } from "../i18n";

/** Sistem / Koyu / Açık selector; the choice is stored in localStorage and applied to <html data-theme>. */
export function ThemeToggle() {
  const [pref, setPref] = useState(() => readThemePref());
  return (
    <div className="set-field">
      <b className="set-title">{t("shell.theme.title")}</b>
      <div className="set-below6">
        <select className="sel set-lang" aria-label={t("shell.theme.title")} value={pref} onChange={e => { const p = parseThemePref(e.target.value); setPref(p); applyThemePref(p); }}>
          {THEME_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>
      <div className="hint set-hint-top6">{t("shell.theme.hint")}</div>
    </div>
  );
}
