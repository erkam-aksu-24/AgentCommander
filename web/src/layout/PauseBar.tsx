import { useApp } from "../api/AppState";
import { pauseHint, runsActive, visibleTasks } from "../lib/derive";
import { hm } from "../lib/format";
import { t } from "../i18n";

export function PauseBar() {
  const { state: s } = useApp();
  const paused = !!s && s.settings.paused;
  const over = s && !paused ? (s.budgets ?? []).filter(b => b.over) : [];
  return (
    <div className={"pausebar" + (paused || over.length ? " on" : "")}>
      {paused && (
        <>
          <span>{t("shell.pauseBar.paused") + (s.settings.pausedAt ? t("shell.pauseBar.since", { time: hm(s.settings.pausedAt) }) : "")}</span>
          <span className="hint">{pauseHint(visibleTasks(s).filter(t => t.status === "todo").length, runsActive(s).length)}</span>
        </>
      )}
      {over.length > 0 && (
        <>
          <span>{over.some(b => b.project === null) ? t("shell.pauseBar.budgetAll") : t("shell.pauseBar.budgetProjects", { names: over.map(b => b.project).join(", ") })}</span>
          <span className="hint">{t("shell.pauseBar.budgetHint")}</span>
        </>
      )}
    </div>
  );
}
