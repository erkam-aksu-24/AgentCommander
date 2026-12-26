import { useCallback, useRef, useState } from "react";
import { useApp } from "../api/AppState";
import { useEngines } from "../api/useEngines";
import { agentRuns, runsActive } from "../lib/derive";
import { engineLabel } from "../lib/models";
import { useDismiss } from "../lib/useDismiss";
import { t } from "../i18n";

const MANAGER_BUSY: Record<string, string> = {
  plan: t("shell.agents.managerBusy.plan"), interview: t("shell.agents.managerBusy.interview"), review: t("shell.agents.managerBusy.review"),
  triage: t("shell.agents.managerBusy.triage"), chat: t("shell.agents.managerBusy.chat"),
};

/** Cards of the agents at work: the manager, the memory agent beside it, and the workers. */
export function AgentList() {
  const { state: s } = useApp();
  const { engines } = useEngines();
  if (!s) return null;
  const { manager: mgr, memory, workers } = agentRuns(runsActive(s));
  return (
    <div className="aglist">
      <div className="agcard">
        <div className="r1">
          <b>{t("shell.agents.manager")}</b>
          <span className={"st " + (mgr ? "busy" : "ready")}><i />{mgr ? MANAGER_BUSY[mgr.kind ?? ""] ?? t("shell.agents.busy") : t("shell.agents.ready")}</span>
        </div>
        <div className="md">{engineLabel(engines, s.settings.manager.engine) + " · " + s.settings.manager.model}</div>
      </div>
      {memory && (
        <div className="agcard">
          <div className="r1">
            <b>{t("memory.agentCard")}</b>
            <span className="st run"><i />{t("shell.agents.running")}</span>
          </div>
          <div className="md">{engineLabel(engines, memory.engine) + " · " + memory.model}</div>
        </div>
      )}
      {workers.map((r, i) => (
        <div className="agcard" key={r.id} title={"#" + r.taskId + " " + r.agent}>
          <div className="r1">
            <b>{t("shell.agents.worker", { n: i + 1 })}</b>
            <span className="st run"><i />{t("shell.agents.running")}</span>
          </div>
          <div className="md">{engineLabel(engines, r.engine) + " · " + r.model}</div>
        </div>
      ))}
      {!workers.length && <div className="empty">{t("shell.agents.noWorkers")}</div>}
    </div>
  );
}

/** Dock button with the manager's status and the worker count; opens the agent cards. */
export function AgentsMenu() {
  const { state: s } = useApp();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    if (wrap.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);
  useDismiss(wrap, open, close);
  const { manager, workers } = agentRuns(s ? runsActive(s) : []);
  const label = t("shell.agents.button");
  const full = workers.length ? label + " · " + t("shell.agents.workers", { count: workers.length }) : undefined;

  return (
    <div className="agents" ref={wrap}>
      <button type="button" ref={trigger} className="btn" aria-expanded={open} aria-controls={open ? "agents-box" : undefined} aria-label={full} title={full} onClick={() => setOpen(!open)}>
        <span className={"dot " + (manager ? "a" : "g")} />{label}
        {workers.length > 0 && <span className="tc info">{workers.length}</span>}
      </button>
      {open && <div className="agbox" id="agents-box" role="group" aria-label={label}><AgentList /></div>}
    </div>
  );
}
