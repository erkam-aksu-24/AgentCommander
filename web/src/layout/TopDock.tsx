import { useApp } from "../api/AppState";
import { usageWarnings, useUsage } from "../api/useUsage";
import { PERMISSION_LABEL, navCounts } from "../lib/derive";
import { VIEWS, type ViewId } from "../lib/views";
import { t } from "../i18n";

type Props = { view: ViewId; onView: (v: ViewId) => void; onNewProject: () => void };

// Badge colours per tab, as in the design: neutral task count, blue live runs, amber usage warnings.
const BADGE_TONE: Partial<Record<ViewId, string>> = { live: "info", usage: "warn" };

export function TopDock({ view, onView, onNewProject }: Props) {
  const { state: s } = useApp();
  const { report } = useUsage(1);
  const counts = s ? navCounts(s, usageWarnings(report)) : {};
  const perm = s?.settings.permission;
  return (
    <header className="dock">
      <button type="button" className="newproj" onClick={onNewProject}>
        <img src="/assets/plus-dark.svg" alt="" width={10} height={10} />{t("shell.dock.newProject")}
      </button>
      <nav className="tabs" aria-label={t("shell.dock.nav")}>
        <div className="tablist">
          {VIEWS.map(v => (
            <button
              key={v.id}
              type="button"
              aria-current={v.id === view ? "page" : undefined}
              className={"tab" + (v.id === view ? " on" : "")}
              onClick={() => onView(v.id)}
            >
              {v.label}
              {counts[v.id] ? <span className={"tc " + (BADGE_TONE[v.id] ?? "")}>{counts[v.id]}</span> : null}
            </button>
          ))}
        </div>
      </nav>
      <div className="brandr">
        {perm && (
          <span className={"permbadge p-" + perm} title={t("shell.dock.permissionTitle")}>
            <i />{PERMISSION_LABEL[perm]}
          </span>
        )}
        <button type="button" className={"gear" + (view === "settings" ? " on" : "")} title={t("shell.dock.settings")} aria-label={t("shell.dock.settings")}
          aria-current={view === "settings" ? "page" : undefined} onClick={() => onView("settings")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
        <span className="bname">AgentCommander</span>
        <span className="avatar" title={s ? s.displayName + (s.version ? " · v" + s.version : "") : undefined}>AC</span>
      </div>
    </header>
  );
}
