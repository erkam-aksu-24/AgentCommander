import { useApp } from "../api/AppState";
import { pauseHint, runsActive } from "../lib/derive";
import { hm } from "../lib/format";

export function PauseBar() {
  const { state: s } = useApp();
  const paused = !!s && s.settings.paused;
  return (
    <div className={"pausebar" + (paused ? " on" : "")}>
      {paused && (
        <>
          <span>{"⏸ Duraklatıldı" + (s.settings.pausedAt ? " · " + hm(s.settings.pausedAt) + " saatinden beri" : "")}</span>
          <span className="hint">{pauseHint(s.tasks.filter(t => t.status === "todo").length, runsActive(s).length)}</span>
        </>
      )}
    </div>
  );
}
