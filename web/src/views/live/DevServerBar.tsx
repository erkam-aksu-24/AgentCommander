import { useEffect, useState } from "react";
import type { DevServer } from "./useDevServer";

const STATE_LABEL = { starting: "başlatılıyor…", running: "çalışıyor", exited: "durdu", error: "hata" } as const;

// Toolbar row: start/stop the project's dev command and show the port it serves on.
export function DevServerBar({ dev }: { dev: DevServer }) {
  const { detect, status, error, busy } = dev;
  const [script, setScript] = useState("");
  const [showLog, setShowLog] = useState(false);
  useEffect(() => { setScript(detect?.script ?? ""); }, [detect?.script]);

  if (!detect) return null;
  const live = status && (status.state === "starting" || status.state === "running");
  if (!detect.ok && !status) return <div className="devbar"><span className="empty">Dev sunucusu: {detect.reason}</span></div>;

  return (
    <div className="devbar">
      <span className="devlbl">Dev sunucusu</span>
      {!live && detect.scripts.length > 0 && (
        <select className="sel devscript" aria-label="Betik" value={script} onChange={e => setScript(e.target.value)}>
          {detect.scripts.map(s => <option key={s} value={s}>{(detect.pm ?? "npm") + " run " + s}</option>)}
        </select>
      )}
      {live
        ? <button type="button" className="btn sm" disabled={busy} onClick={dev.stop}>Durdur</button>
        : <button type="button" className="btn sm pri" disabled={busy || !detect.ok} onClick={() => dev.start(script)}>Başlat</button>}
      {status && (
        <span className={"devstate " + status.state}>
          ● {STATE_LABEL[status.state]}
          {status.port > 0 && <> · port <b>{status.port}</b></>}
          {status.url && status.state === "running" && <> · <a href={status.url} target="_blank" rel="noreferrer">{status.url}</a></>}
          {status.state === "exited" && status.exitCode !== null && <> (çıkış kodu {status.exitCode})</>}
        </span>
      )}
      {detect.needsInstall && !live && <span className="empty">node_modules yok; önce bağımlılıkları kurmanız gerekebilir.</span>}
      {error && <span className="empty err">{error}</span>}
      {status && <button type="button" className="btn sm" onClick={() => setShowLog(v => !v)}>{showLog ? "Çıktıyı gizle" : "Çıktı"}</button>}
      {showLog && status && <pre className="devlog">{status.command + "\n\n" + (status.log || "(henüz çıktı yok)")}</pre>}
    </div>
  );
}
