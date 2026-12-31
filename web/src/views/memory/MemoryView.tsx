import { useRef, useState } from "react";
import { memorySettings } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import type { Memory } from "../../api/types";
import { useMemory } from "../../api/useMemory";
import { Loading } from "../../components/Loading";
import { useToast } from "../../components/Toast";
import { t } from "../../i18n";
import { projectNames, validProjectFilter } from "../../lib/derive";
import { emptyText, generalUse, lastRun, runBlock } from "../../lib/memory";
import { engineLabel } from "../../lib/models";
import { AddForm } from "./AddForm";
import { GeneralRules } from "./GeneralRules";
import { NotesBox } from "./NotesBox";
import { RecordRow } from "./RecordRow";
import { useAddDraft } from "./useAddDraft";

export function MemoryView({ projFilter }: { projFilter: string }) {
  const { state, act } = useApp();
  const { engines } = useEngines();
  const toast = useToast();
  // The scope starts at the project picked in the left list and follows it when it changes.
  const [scope, setScope] = useState(projFilter);
  const [seenFilter, setSeenFilter] = useState(projFilter);
  if (seenFilter !== projFilter) { setSeenFilter(projFilter); setScope(projFilter); }
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"active" | "stale">("active");
  const project = state ? validProjectFilter(state, scope) : scope;
  const { view, error, q, reload } = useMemory(project, search, status);
  const form = useAddDraft();
  const addText = useRef<HTMLTextAreaElement>(null);
  if (!state) return <Loading />;

  const memory = memorySettings(state.settings);
  const block = view ? runBlock(memory, view) : null;
  const last = memory.agent ? lastRun(state.runs, project) : null;
  const recorder = memory.agent ? engineLabel(engines, memory.agent.engine) + " · " + memory.agent.model : t("memory.fixedRules");
  const run = async () => {
    if (!await act("/api/memory/run", { project }, { quiet: true })) return;
    toast(t("memory.run.started"));
    await reload();
  };

  /** Starts a rule of this project that takes the place of a general one. */
  const replace = (rule: Memory) => {
    form.setDraft({ kind: "constraint", text: rule.text, target: rule.target, overrides: rule.id });
    addText.current?.focus();
  };

  return (
    <div className="scroll">
      <section className="view on">
        {!memory.enabled ? (
          <div className="warnbox row">
            <span>{t("memory.off")}</span>
            <button type="button" className="btn sm" onClick={() => { location.hash = "team"; }}>{t("memory.openModels")}</button>
          </div>
        ) : null}
        <div className="box">
          <div className="row membar">
            <select className="sel" aria-label={t("memory.scope")} value={project} onChange={e => setScope(e.target.value)}>
              <option value="">{t("memory.general")}</option>
              {projectNames(state).active.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <input className="inp memsearch" type="search" aria-label={t("memory.search")} placeholder={t("memory.searchPlaceholder")} value={search} onChange={e => setSearch(e.target.value)} />
            <div className="seg" role="group" aria-label={t("memory.status")}>
              {(["active", "stale"] as const).map(s => (
                <button key={s} type="button" className={status === s ? "on" : ""} aria-pressed={status === s} onClick={() => setStatus(s)}>
                  {t(s === "active" ? "memory.active" : "memory.stale", { count: view?.counts[s] ?? "…" })}
                </button>
              ))}
            </div>
          </div>
          {view ? (
            <div className="row memsum">
              <span>{t("memory.summary", { ...view.counts, waiting: view.waiting })}</span>
              <span>{t("memory.recorder", { who: recorder })}</span>
              {project ? null : <span>{t("memory.rules.general", { use: generalUse(view.general) })}</span>}
              {view.agentRunning ? <span className="bdg info">{t("memory.running")}</span> : null}
              {/* The title sits on the wrapper: a disabled button shows none. */}
              <span title={t(block ? `memory.run.${block}` : "memory.run.ready")}>
                <button type="button" className="btn sm" disabled={!!block} onClick={() => void run()}>{t("memory.run.now")}</button>
              </span>
            </div>
          ) : null}
          {last && !view?.agentRunning ? <div className={last.failed ? "warnbox memlast" : "hint memsum"}>{t(last.failed ? "memory.run.lastFailed" : "memory.run.last", { text: last.text })}</div> : null}
          {error ? <div className="warnbox">{t("memory.loadFailed", { error })}</div> : null}
          {!view ? (error ? null : <Loading />) : view.records.length ? (
            <>
              <ul className="memlist">
                {view.records.map(m => <RecordRow key={m.id} record={m} replacedBy={view.replacedBy[m.id]} onChanged={() => void reload()} />)}
              </ul>
              {!q && view.records.length < view.counts[status] ? <div className="hint memsum">{t("memory.truncated", { count: view.records.length })}</div> : null}
            </>
          ) : <div className="empty">{emptyText(q, status, project)}</div>}
        </div>
        {view && project ? <GeneralRules rules={view.general} replacedBy={view.replacedBy} project={project} onReplace={replace} onChanged={() => void reload()} /> : null}
        <AddForm project={project} form={form} textRef={addText} onAdded={() => void reload()} />
        <NotesBox />
      </section>
    </div>
  );
}
