import { useEffect } from "react";
import { useApp } from "../api/AppState";
import { postJson } from "../api/client";
import { agentNames, isOnline, navCounts, runsActive, validProjectFilter } from "../lib/derive";
import { VIEWS, type ViewId } from "../lib/views";

type Props = {
  view: ViewId;
  onView: (v: ViewId) => void;
  projFilter: string;
  onProjFilter: (f: string) => void;
  onStopped: () => void;
};

export function Sidebar({ view, onView, projFilter, onProjFilter, onStopped }: Props) {
  const { state: s, latencyMs, connected } = useApp();
  const filter = s ? validProjectFilter(s, projFilter) : projFilter;
  useEffect(() => { if (filter !== projFilter) onProjFilter(filter); }, [filter, projFilter, onProjFilter]);

  const stop = async () => {
    if (!confirm("Sunucu durdurulsun mu? Çalışan ajanlar da durur. Yeniden açmak için masaüstü kısayolunu kullanın.")) return;
    await postJson("/api/shutdown", {});
    onStopped();
  };

  const counts = s ? navCounts(s) : {};
  const active = s ? runsActive(s) : [];
  const mgr = active.find(r => r.kind !== "worker");
  const workers = active.filter(r => r.kind === "worker");

  return (
    <aside className="left">
      <div className="top">
        <div className="brand">
          <div className="logo"><img src="/assets/logo.svg" alt="" width={18} height={17.25} /></div>
          <div>
            <h1>Ajan Komuta Merkezi</h1>
            <div className="sub"><span className="dot g"></span><span>{s ? "Hub v" + s.version : "Hub"}</span></div>
          </div>
        </div>
        <div className="pick">
          <div className="cap">ÇALIŞMA ALANI</div>
          <div className="pickbtn">
            <div className="l"><i></i><span>{filter || "Tüm projeler"}</span></div>
            <img src="/assets/chevron-updown.svg" alt="" width={6} height={11.9} />
            <select aria-label="Çalışma alanı" value={filter} onChange={e => onProjFilter(e.target.value)}>
              <option value="">Tüm projeler</option>
              {s && Object.keys(s.projects).map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
        <nav className="nav">
          <div className="cap">MENÜ</div>
          <div className="navlinks">
            {VIEWS.map(v => (
              <button key={v.id} type="button" className={"link" + (v.id === view ? " on" : "")} onClick={() => onView(v.id)}>
                <span className="ic">
                  <img src={"/assets/" + v.icon} alt="" width={v.id === "board" ? 13.5 : 16.5} height={v.id === "board" ? 13.5 : 14.25} />
                </span>
                {v.label}
                {counts[v.id] ? <span className="n">{counts[v.id]}</span> : null}
              </button>
            ))}
          </div>
        </nav>
        <div className="agw">
          <div className="h"><span className="cap">TAKIM DURUMU</span><span className="on"><span className="dot g"></span>Canlı</span></div>
          {s && (
            <div className="aglist">
              <div className="agrow">
                <div className="nm"><span className={"dot " + (mgr ? "a" : "g")}></span><span>Üst ajan</span></div>
                <div className="md" title={"Claude " + s.settings.manager.model}>
                  {mgr ? (mgr.kind === "plan" ? "planlıyor" : "inceliyor") : "claude-" + s.settings.manager.model}
                </div>
              </div>
              {workers.map(r => (
                <div className="agrow" key={r.id}>
                  <div className="nm"><span className="dot s"></span><span>{"#" + r.taskId + " " + r.agent}</span></div>
                  <div className="md" title={r.model}>{r.engine === "claude" ? "claude" : "agy"}</div>
                </div>
              ))}
              {agentNames(s).map(n => {
                const a = s.agents[n], p = s.profiles[n], on = !!a && isOnline(s, a);
                return (
                  <div className={"agrow" + (on ? "" : " off")} key={n}>
                    <div className="nm"><span className={"dot" + (on ? " g" : "")}></span><span>{n}</span></div>
                    <div className="md" title={p ? p.model : ""}>{p ? p.model : "IDE"}</div>
                  </div>
                );
              })}
              {!active.length && <div className="empty">Şu an çalışan işçi yok.</div>}
            </div>
          )}
        </div>
      </div>
      <div className="bot">
        <div className={"conn" + (connected ? "" : " bad")}>
          <div className="l"><img src="/assets/wifi.svg" alt="" width={14} height={9.3} /><span>{connected && latencyMs !== null ? latencyMs + "ms" : "—"}</span></div>
          <div className="r">{connected ? "Bağlantı OK" : "Bağlantı yok"}</div>
        </div>
        <div className="me">
          <div className="av"><img src="/assets/user-avatar.png" alt="" /></div>
          <div className="t"><b>{s ? s.displayName : "—"}</b><span>Lead Operator</span></div>
          <button className="pwr" type="button" title="Sunucuyu kapat" aria-label="Sunucu" aria-pressed="true" onClick={stop}>
            <span className="pwr-on">ON</span><span className="pwr-off">OFF</span><span className="pwr-k"></span>
          </button>
        </div>
      </div>
    </aside>
  );
}
