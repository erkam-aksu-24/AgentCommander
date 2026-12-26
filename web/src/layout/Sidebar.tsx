import { useEffect } from "react";
import { useApp } from "../api/AppState";
import { useEngines } from "../api/useEngines";
import { agentRuns, filteredTaskCount, runsActive, validProjectFilter } from "../lib/derive";
import { engineLabel } from "../lib/models";
import { t } from "../i18n";

type Props = { projFilter: string; onProjFilter: (f: string) => void };

const MANAGER_BUSY: Record<string, string> = {
  plan: t("shell.sidebar.managerBusy.plan"), interview: t("shell.sidebar.managerBusy.interview"), review: t("shell.sidebar.managerBusy.review"),
  triage: t("shell.sidebar.managerBusy.triage"), chat: t("shell.sidebar.managerBusy.chat"),
};

export function Sidebar({ projFilter, onProjFilter }: Props) {
  const { state: s } = useApp();
  const { engines } = useEngines();
  const filter = s ? validProjectFilter(s, projFilter) : projFilter;
  useEffect(() => { if (filter !== projFilter) onProjFilter(filter); }, [filter, projFilter, onProjFilter]);

  const { manager: mgr, memory, workers } = agentRuns(s ? runsActive(s) : []);
  const taskCount = (name: string) => (s ? filteredTaskCount(s, name) : 0);

  return (
    <aside className="left">
      <div className="pick">
        <div className="cap">{t("shell.sidebar.workspace")}</div>
        <div className="pickbtn">
          <span>{(filter || t("shell.sidebar.allProjects")) + (s ? t("shell.sidebar.taskCount", { count: taskCount(filter) }) : "")}</span>
          <img src="/assets/chevron-down-form.svg" alt="" width={16.5} height={16.5} />
          <select aria-label={t("shell.sidebar.workspaceLabel")} value={filter} onChange={e => onProjFilter(e.target.value)}>
            <option value="">{t("shell.sidebar.allProjects") + (s ? t("shell.sidebar.taskCount", { count: taskCount("") }) : "")}</option>
            {s && Object.keys(s.projects).map(n => <option key={n} value={n}>{n + t("shell.sidebar.taskCount", { count: taskCount(n) })}</option>)}
          </select>
        </div>
      </div>
      <section className="agw" aria-label={t("shell.sidebar.teamStatus")}>
        <div className="h"><span className="cap">{t("shell.sidebar.teamStatusCap")}</span><span className="n">{t("shell.sidebar.agentCount", { count: 1 + (memory ? 1 : 0) + workers.length })}</span></div>
        {s && (
          <div className="aglist">
            <div className="agcard">
              <div className="r1">
                <b>{t("shell.sidebar.manager")}</b>
                <span className={"st " + (mgr ? "busy" : "ready")}><i />{mgr ? MANAGER_BUSY[mgr.kind ?? ""] ?? t("shell.sidebar.busy") : t("shell.sidebar.ready")}</span>
              </div>
              <div className="md">{engineLabel(engines, s.settings.manager.engine) + " · " + s.settings.manager.model}</div>
            </div>
            {memory && (
              <div className="agcard">
                <div className="r1">
                  <b>{t("memory.agentCard")}</b>
                  <span className="st run"><i />{t("shell.sidebar.running")}</span>
                </div>
                <div className="md">{engineLabel(engines, memory.engine) + " · " + memory.model}</div>
              </div>
            )}
            {workers.map((r, i) => (
              <div className="agcard" key={r.id} title={"#" + r.taskId + " " + r.agent}>
                <div className="r1">
                  <b>{t("shell.sidebar.worker", { n: i + 1 })}</b>
                  <span className="st run"><i />{t("shell.sidebar.running")}</span>
                </div>
                <div className="md">{engineLabel(engines, r.engine) + " · " + r.model}</div>
              </div>
            ))}
            {!workers.length && <div className="empty">{t("shell.sidebar.noWorkers")}</div>}
          </div>
        )}
      </section>
    </aside>
  );
}
