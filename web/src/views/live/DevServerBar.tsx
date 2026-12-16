import { useState } from "react";
import type { DevServer } from "./useDevServer";

const STATE_LABEL = { starting: "Başlatılıyor…", running: "Çalışıyor", exited: "Durdu", error: "Hata" } as const;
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
  if (!detect.ok && !status) return <div className="devbar box"><div className="devh"><h3>Dev sunucusu</h3><span className="empty">{detect.reason}</span></div></div>;

  return (
    <div className="devbar box">
      <div className="devh">
        <h3>Dev sunucusu</h3>
        {status && (
          <span className={"bdg " + STATE_TONE[status.state]}>
            <i className="dt" />{STATE_LABEL[status.state]}
            {status.port > 0 && " · Port " + status.port}
            {status.state === "exited" && status.exitCode !== null && " (çıkış kodu " + status.exitCode + ")"}
          </span>
        )}
        {status?.url && status.state === "running" && <a className="devurl" href={status.url} target="_blank" rel="noreferrer">{status.url}</a>}
        <div className="devacts">
          {!live && detect.scripts.length > 0 && (
            <select className="sel devscript" aria-label="Betik" value={script} onChange={e => setScript(e.target.value)}>
              {detect.scripts.map(s => <option key={s} value={s}>{(detect.pm ?? "npm") + " run " + s}</option>)}
            </select>
          )}
          <button type="button" className="btn pri" disabled={busy || !detect.ok || !!live} onClick={() => dev.start(script)}><img src="/assets/play-light.svg" alt="" width={10} height={12} />Başlat</button>
          <button type="button" className="btn bad" disabled={busy || !live} onClick={dev.stop}><span className="sq" />Durdur</button>
        </div>
      </div>
      {detect.needsInstall && !live && <div className="empty">node_modules yok; önce bağımlılıkları kurmanız gerekebilir.</div>}
      {error && <div className="empty err">{error}</div>}
      {status && <pre className="devlog">{status.command + "\n\n" + (status.log || "(henüz çıktı yok)")}</pre>}
    </div>
  );
}
