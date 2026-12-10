import { useEffect } from "react";
import { useApp } from "../api/AppState";
import { useEngines } from "../api/useEngines";
import { filteredTaskCount, runsActive, validProjectFilter } from "../lib/derive";
import { engineLabel } from "../lib/models";

type Props = { projFilter: string; onProjFilter: (f: string) => void };

const MANAGER_BUSY: Record<string, string> = { plan: "Planlıyor", interview: "Soru hazırlıyor", review: "İnceliyor", triage: "İnceliyor", chat: "Yanıtlıyor" };

export function Sidebar({ projFilter, onProjFilter }: Props) {
  const { state: s } = useApp();
  const { engines } = useEngines();
  const filter = s ? validProjectFilter(s, projFilter) : projFilter;
  useEffect(() => { if (filter !== projFilter) onProjFilter(filter); }, [filter, projFilter, onProjFilter]);

  const active = s ? runsActive(s) : [];
  const mgr = active.find(r => r.kind !== "worker");
  const workers = active.filter(r => r.kind === "worker");
  const taskCount = (name: string) => (s ? filteredTaskCount(s, name) : 0);

  return (
    <aside className="left">
      <div className="pick">
        <div className="cap">ÇALIŞMA ALANI</div>
        <div className="pickbtn">
          <span>{(filter || "Tüm projeler") + (s ? " (" + taskCount(filter) + " görev)" : "")}</span>
          <img src="/assets/chevron-down-form.svg" alt="" width={16.5} height={16.5} />
          <select aria-label="Çalışma alanı" value={filter} onChange={e => onProjFilter(e.target.value)}>
            <option value="">{"Tüm projeler" + (s ? " (" + taskCount("") + " görev)" : "")}</option>
            {s && Object.keys(s.projects).map(n => <option key={n} value={n}>{n + " (" + taskCount(n) + " görev)"}</option>)}
          </select>
        </div>
      </div>
      <section className="agw" aria-label="Takım durumu">
        <div className="h"><span className="cap">TAKIM DURUMU</span><span className="n">{1 + workers.length + " ajan"}</span></div>
        {s && (
          <div className="aglist">
            <div className="agcard">
              <div className="r1">
                <b>Üst ajan</b>
                <span className={"st " + (mgr ? "busy" : "ready")}><i />{mgr ? MANAGER_BUSY[mgr.kind ?? ""] ?? "Meşgul" : "Hazır"}</span>
              </div>
              <div className="md">{engineLabel(engines, s.settings.manager.engine) + " · " + s.settings.manager.model}</div>
            </div>
            {workers.map((r, i) => (
              <div className="agcard" key={r.id} title={"#" + r.taskId + " " + r.agent}>
                <div className="r1">
                  <b>{"İşçi-" + (i + 1)}</b>
                  <span className="st run"><i />Çalışıyor</span>
                </div>
                <div className="md">{engineLabel(engines, r.engine) + " · " + r.model}</div>
              </div>
            ))}
            {!workers.length && <div className="empty">Şu an çalışan işçi yok.</div>}
          </div>
        )}
      </section>
    </aside>
  );
}
