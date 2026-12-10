import { useApp } from "../api/AppState";
import { usageWarnings, useUsage } from "../api/useUsage";
import { PERMISSION_LABEL, navCounts } from "../lib/derive";
import { VIEWS, type ViewId } from "../lib/views";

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
        <img src="/assets/plus-dark.svg" alt="" width={10} height={10} />Yeni proje ekle
      </button>
      <nav className="tabs" aria-label="Ana sekmeler">
        <div className="tablist" role="tablist">
          {VIEWS.map(v => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === view}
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
          <span className={"permbadge p-" + perm} title="İzin modu (Modeller sekmesinden değiştirilir)">
            <i />{PERMISSION_LABEL[perm]}
          </span>
        )}
        <span className="bname">AgentCommander</span>
        <span className="avatar" title={s ? s.displayName + (s.version ? " · v" + s.version : "") : undefined}>AC</span>
      </div>
    </header>
  );
}
