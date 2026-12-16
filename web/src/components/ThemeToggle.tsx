import { useState } from "react";
import { applyThemePref, parseThemePref, readThemePref, THEME_OPTIONS } from "../lib/theme";

/** Sistem / Koyu / Açık selector; the choice is stored in localStorage and applied to <html data-theme>. */
export function ThemeToggle() {
  const [pref, setPref] = useState(() => readThemePref());
  return (
    <div className="set-field">
      <b className="set-title">Tema</b>
      <div className="set-below6">
        <select className="sel set-lang" aria-label="Tema" value={pref} onChange={e => { const p = parseThemePref(e.target.value); setPref(p); applyThemePref(p); }}>
          {THEME_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>
      <div className="hint set-hint-top6">Sistem, işletim sisteminin açık/koyu ayarını izler.</div>
    </div>
  );
}
