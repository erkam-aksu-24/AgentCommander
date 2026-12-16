import { useApp } from "../api/AppState";
import { pauseHint, runsActive } from "../lib/derive";
import { hm } from "../lib/format";
import { t } from "../i18n";

export function PauseBar() {
  const { state: s } = useApp();
  const paused = !!s && s.settings.paused;
  return (
    <div className={"pausebar" + (paused ? " on" : "")}>
      {paused && (
        <>
          <span>{t("shell.pauseBar.paused") + (s.settings.pausedAt ? t("shell.pauseBar.since", { time: hm(s.settings.pausedAt) }) : "")}</span>
          <span className="hint">{pauseHint(s.tasks.filter(t => t.status === "todo").length, runsActive(s).length)}</span>
        </>
      )}
    </div>
  );
}
