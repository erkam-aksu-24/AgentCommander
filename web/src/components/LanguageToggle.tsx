import { useApp } from "../api/AppState";
import { changeLanguage } from "../lib/language";
import { locale, LOCALE_NAMES, LOCALES, setLocale, t } from "../i18n";

/**
 * UI language selector (dashboard + server messages). Not the agents' output language (settings.language), which has
 * its own select. Each option is named in its own language. Switching saves settings.uiLanguage and reloads the page.
 */
export function LanguageToggle() {
  const { act } = useApp();
  const current = locale();
  return (
    <div className="set-field">
      <b className="set-title">{t("shell.uiLanguage.title")}</b>
      <div className="set-below6">
        <select className="sel set-lang" aria-label={t("shell.uiLanguage.title")} value={current}
          onChange={e => void changeLanguage(e.target.value, current, l => act("/api/settings", { uiLanguage: l }, { quiet: true }), setLocale)}>
          {LOCALES.map(l => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
        </select>
      </div>
      <div className="hint set-hint-top6">{t("shell.uiLanguage.hint")}</div>
    </div>
  );
}
