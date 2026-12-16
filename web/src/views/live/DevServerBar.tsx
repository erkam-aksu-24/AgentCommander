import { useState } from "react";
import type { DevServer } from "./useDevServer";
import { t } from "../../i18n";

const STATE_LABEL = { starting: "live.dev.starting", running: "live.dev.running", exited: "live.dev.exited", error: "live.dev.error" } as const;
const STATE_TONE = { starting: "warn", running: "ok", exited: "", error: "bad" } as const;

// Card under the live panes: start/stop the project's dev command, its port and its output.
export function DevServerBar({ dev }: { dev: DevServer }) {
  const { detect, status, error, busy } = dev;
  // The picked script follows the detected default whenever that default changes.
  const [script, setScript] = useState(detect?.script ?? "");
  const [shownDefault, setShownDefault] = useState(detect?.script);
  if (shownDefault !== detect?.script) {
    setShownDefault(detect?.script);
    setScript(detect?.script ?? "");
  }

  if (!detect) return null;
  const live = status && (status.state === "starting" || status.state === "running");
  if (!detect.ok && !status) return <div className="devbar box"><div className="devh"><h3>{t("live.dev.heading")}</h3><span className="empty">{detect.reason}</span></div></div>;

  return (
    <div className="devbar box">
      <div className="devh">
        <h3>{t("live.dev.heading")}</h3>
        {status && (
          <span className={"bdg " + STATE_TONE[status.state]}>
            <i className="dt" />{t(STATE_LABEL[status.state])}
            {status.port > 0 && t("live.dev.port", { port: status.port })}
            {status.state === "exited" && status.exitCode !== null && t("live.dev.exitCode", { code: status.exitCode })}
          </span>
        )}
        {status?.url && status.state === "running" && <a className="devurl" href={status.url} target="_blank" rel="noreferrer">{status.url}</a>}
        <div className="devacts">
          {!live && detect.scripts.length > 0 && (
            <select className="sel devscript" aria-label={t("live.dev.script")} value={script} onChange={e => setScript(e.target.value)}>
              {detect.scripts.map(s => <option key={s} value={s}>{(detect.pm ?? "npm") + " run " + s}</option>)}
            </select>
          )}
          <button type="button" className="btn pri" disabled={busy || !detect.ok || !!live} onClick={() => dev.start(script)}><img src="/assets/play-light.svg" alt="" width={10} height={12} />{t("live.dev.start")}</button>
          <button type="button" className="btn bad" disabled={busy || !live} onClick={dev.stop}><span className="sq" />{t("live.dev.stop")}</button>
        </div>
      </div>
      {detect.needsInstall && !live && <div className="empty">{t("live.dev.needsInstall")}</div>}
      {error && <div className="empty err">{error}</div>}
      {status && <pre className="devlog">{status.command + "\n\n" + (status.log || t("live.dev.noOutput"))}</pre>}
    </div>
  );
}
