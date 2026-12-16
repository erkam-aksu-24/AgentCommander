import { useState } from "react";
import { useVisibleInterval } from "../../hooks/useVisibleInterval";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import { runsActive } from "../../lib/derive";
import { fmtDur } from "../../lib/format";
import { t } from "../../i18n";
import { runKindTag, runLabel } from "../../lib/models";

export function LiveRuns() {
  const { state, act } = useApp();
  const [now, setNow] = useState(Date.now);
  // Elapsed times tick locally every second; no request is made.
  useVisibleInterval(() => setNow(Date.now()), 1000);
  if (!state) return <Loading />;
  const live = runsActive(state);
  return (
    <div className="box">
      <div className="boxh">
        <h3>{t("models.live.title")}</h3>
        <span className="sub">{live.length ? t("models.live.running", { count: live.length }) : t("models.live.none")}</span>
      </div>
      <div>
        {live.length === 0 && <div className="empty">{t("models.live.empty")}</div>}
        {live.map(r => (
          <div key={r.id} className="runrow">
            <span className={"kind " + (r.kind || "worker")}>{runKindTag(r.kind)}</span>
            <div className="tx"><b>{r.model}</b>{" · " + runLabel(state, r)}</div>
            <span className="el">{fmtDur(now - Date.parse(r.startedAt))}</span>
            <button className="btn sm bad" onClick={() => act("/api/run/stop", { id: r.id }, { quiet: true })}>{t("models.live.stop")}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
