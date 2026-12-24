import { useState, type ReactNode } from "react";
import { useToast } from "../../components/Toast";
import { Loading } from "../../components/Loading";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { managerDefaultModel, managerEngines, permFallbackNote, splitList, stateBadge } from "../../lib/models";
import type { Settings } from "../../api/types";
import { WORKER_PRESETS } from "../../../../src/commands";
import { ModelPicker } from "./ModelPicker";
import { ThemeToggle } from "../../components/ThemeToggle";
import { LanguageToggle } from "../../components/LanguageToggle";
import { ownPermission } from "../../lib/profiles";
import { t } from "../../i18n";

/** Saves a settings patch; a server warning (e.g. Context7 without agy) is shown like the old UI did. */
function useSave() {
  const { act } = useApp();
  const toast = useToast();
  return async (patch: Record<string, unknown>) => {
    const j = await act("/api/settings", patch);
    if (j && j.warning) toast(String(j.warning), { tone: "warn" });
    return j;
  };
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange(v: boolean): void }) {
  return (
    <div className="set-toggle">
      <label className="chk">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />{label}
      </label>
      {hint ? <div className="hint set-toggle-hint">{hint}</div> : null}
    </div>
  );
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="set-field"><b className="set-title">{title}</b>{children}</div>;
}

export function ManagerBox() {
  const { state } = useApp();
  const save = useSave();
  const { engines } = useEngines();
  if (!state) return <Loading />;
  const st = state.settings;
  const eng = engines.find(e => e.id === st.manager.engine);
  // Engines that can manage, with their state; the stored engine stays visible even when it is not listed (yet).
  const choices = managerEngines(engines).map(e => ({
    id: e.id,
    label: e.state === "ready" ? e.label : t("models.manager.engineLabel", { label: e.label, state: stateBadge(e.state).text }),
    disabled: !e.models.length,
  }));
  if (!choices.some(c => c.id === st.manager.engine)) {
    choices.push({ id: st.manager.engine, label: eng?.label ?? st.manager.engine, disabled: false });
  }
  const pickEngine = (id: string) => {
    const next = engines.find(e => e.id === id);
    const model = next?.models.length ? managerDefaultModel(next) : undefined;
    if (model && id !== st.manager.engine) void save({ manager: { engine: id, model } });
  };
  return (
    <div className="box">
      <div className="boxh">
        <h3>{t("models.manager.title")}</h3>
        <span className={"bd " + (state.managerBusy ? "warn" : "ok")}>{state.managerBusy ? t("models.manager.busy") : t("models.manager.idle")}</span>
      </div>
      <div className="row">
        <select className="sel set-eng" value={st.manager.engine} title={t("models.manager.engineTitle")} onChange={e => pickEngine(e.target.value)}>
          {choices.map(c => <option key={c.id} value={c.id} disabled={c.disabled}>{c.label}</option>)}
        </select>
        <ModelPicker eng={eng} value={st.manager.model} className="set-picker" effortTitle={t("models.manager.effortTitle")}
          onChange={m => void save({ manager: { engine: st.manager.engine, model: m } })} />
      </div>
      {eng && eng.state !== "ready" ? <div className="warnbox set-eng-warn">{t("models.manager.notReady", { label: eng.label, state: stateBadge(eng.state).text })}</div> : null}
      {eng?.managerSetup && eng.managerSetup.state !== "ok" ? <div className="warnbox set-eng-warn">{t("models.manager.notLinked", { label: eng.label })}</div> : null}
      {eng?.managerCommands === "sandboxed" ? (
        <div className="hint set-hint-top8">
          {st.permission === "full"
            ? t("models.manager.sandboxedFull", { label: eng.label })
            : t("models.manager.sandboxedOther", { label: eng.label })}
        </div>
      ) : null}
      {eng?.managerNote ? <div className="hint set-hint-top8">{eng.managerNote}</div> : null}
      <div className="hint set-hint-top8">{t("models.manager.about") + (eng ? t("models.manager.usesQuota", { label: eng.label }) : "")}</div>
      <Toggle label={t("models.manager.autoReview")} hint={t("models.manager.autoReviewHint")} checked={st.autoReview} onChange={v => void save({ autoReview: v })} />
    </div>
  );
}

const PERMS: { id: Settings["permission"]; label: string; desc: string }[] = [
  { id: "edits", label: t("models.perm.edits.label"), desc: t("models.perm.edits.desc") },
  { id: "sandbox", label: t("models.perm.sandbox.label"), desc: t("models.perm.sandbox.desc") },
  { id: "full", label: t("models.perm.full.label"), desc: t("models.perm.full.desc") },
];

// Unsaved edits live outside the component because the view unmounts on every view switch (the old UI only hid it).
let draftRules: string | null = null;
let draftCmds: string | null = null;
let draftWorkerCmds: string | null = null;
const keepWorkerCmds = (v: string | null) => { draftWorkerCmds = v; };

/** Commands workers may run on engines without a sandbox of their own. */
function WorkerCommands({ st }: { st: Settings }) {
  const save = useSave();
  const [draft, setDraftState] = useState(draftWorkerCmds);
  const setDraft = (v: string | null) => { keepWorkerCmds(v); setDraftState(v); };
  const text = draft ?? (st.workerCommands ?? []).join("\n");
  const add = (commands: readonly string[]) => setDraft([...new Set([...splitList(text, "lines"), ...commands])].join("\n"));
  const submit = async () => {
    if (await save({ workerCommands: splitList(text, "lines") }) && draftWorkerCmds === draft) setDraft(null);
  };
  return (
    <Field title={t("models.work.workerCommands")}>
      <div className="hint set-hint-top6">{t("models.work.workerCommandsHint")}</div>
      <div className="set-below6">
        <textarea className="set-rules" aria-label={t("models.work.workerCommands")} placeholder="npm test" value={text} onChange={e => setDraft(e.target.value)} />
      </div>
      <div className="row set-below6 set-wrap">
        <span className="hint">{t("models.work.workerCommandsAdd")}</span>
        {WORKER_PRESETS.map(p => <button key={p.id} type="button" className="btn sm" title={p.commands.join(", ")} onClick={() => add(p.commands)}>{p.label}</button>)}
      </div>
      <div className="hint set-hint-top6">{t("models.work.workerCommandsRisk")}</div>
      <div className="set-below6"><button type="button" className="btn sm" disabled={draft === null} onClick={() => void submit()}>{t("models.work.workerCommandsSave")}</button></div>
      {st.permission !== "sandbox" ? <div className="hint set-hint-top6">{t("models.work.workerCommandsNotSandbox")}</div> : null}
    </Field>
  );
}

export function WorkBox() {
  const { state } = useApp();
  const confirm = useConfirm();
  const save = useSave();
  const { engines } = useEngines();
  const [rules, setRulesState] = useState(draftRules);
  const [cmds, setCmdsState] = useState(draftCmds);
  const setRules = (v: string | null | ((r: string | null) => string | null)) => {
    draftRules = typeof v === "function" ? v(draftRules) : v;
    setRulesState(draftRules);
  };
  const setCmds = (v: string | null | ((c: string | null) => string | null)) => {
    draftCmds = typeof v === "function" ? v(draftCmds) : v;
    setCmdsState(draftCmds);
  };
  if (!state) return <Loading />;
  const st = state.settings;
  const eng = engines.find(e => e.id === st.manager.engine);
  const perm = PERMS.find(p => p.id === st.permission) ?? PERMS[1];
  const fallbackNote = permFallbackNote(engines, perm.id);
  const own = ownPermission(state);

  const choosePerm = async (id: Settings["permission"]) => {
    if (id === st.permission) return;
    if (id === "full" && !await confirm({ title: t("models.perm.full.label"), message: t("models.perm.fullConfirm"), confirmLabel: t("models.perm.fullConfirmLabel"), danger: true })) return;
    void save({ permission: id });
  };
  // A draft is cleared after a save only if it was not edited while the save was in flight.
  const saveRules = async () => {
    const sent = rules;
    if (await save({ sandboxAllow: splitList(sent ?? (st.sandboxAllow ?? []).join("\n"), "lines") })) setRules(r => (r === sent ? null : r));
  };
  const saveCmds = async () => {
    const sent = cmds;
    if (sent === null) return;
    const list = splitList(sent, "commas");
    if (JSON.stringify(list) === JSON.stringify(st.managerCommands)) { setCmds(null); return; }
    if (await save({ managerCommands: list })) setCmds(c => (c === sent ? null : c));
  };

  return (
    <div className="box">
      <div className="boxh"><h3>{t("models.work.title")}</h3></div>
      <div className="set-cols">
        <div className="set-col">
          <div className="row set-between">
            <div>
              <b className="set-title">{t("models.work.parallel")}</b>
              <div className="hint set-hint-plain">{t("models.work.parallelHint")}</div>
            </div>
            <div className="stepper">
              <button className="btn sm" disabled={st.parallel <= 0} onClick={() => void save({ parallel: st.parallel - 1 })}>−</button>
              <b>{st.parallel === 0 ? t("models.work.stopped") : st.parallel}</b>
              <button className="btn sm" disabled={st.parallel >= 6} onClick={() => void save({ parallel: st.parallel + 1 })}>+</button>
            </div>
        </div>
          <Toggle label={t("models.work.worktrees")} hint={t("models.work.worktreesHint")} checked={st.worktrees} onChange={v => void save({ worktrees: v })} />
          <Toggle label={t("models.work.context7")} hint={t("models.work.context7Hint")} checked={st.context7} onChange={v => void save({ context7: v })} />
          <Toggle label={t("models.work.figma")}
            hint={eng?.figma ? t("models.work.figmaHint") : t("models.work.figmaUnsupported")}
            checked={!!st.managerFigma} disabled={!eng?.figma} onChange={v => void save({ managerFigma: v })} />

          <Field title={t("models.work.language")}>
            <div className="set-below6">
              <select className="sel set-lang" aria-label={t("models.work.language")} value={st.language} onChange={e => void save({ language: e.target.value as typeof st.language })}>
                <option value="tr">{t("models.work.langTr")}</option>
                <option value="en">{t("models.work.langEn")}</option>
              </select>
            </div>
            <div className="hint set-hint-top6">{t("models.work.languageHint")}</div>
          </Field>

          <LanguageToggle />

          <ThemeToggle />

          <Field title={t("models.work.commands")}>
            <div className="set-below6">
              <input className="inp set-full" value={cmds ?? st.managerCommands.join(", ")} onChange={e => setCmds(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={() => void saveCmds()} />
            </div>
            <div className="hint set-hint-top6">{t("models.work.commandsHint")}</div>
          </Field>
        </div>
        <div className="set-col">
          <div className={"set-field" + (st.permission === "full" ? " warnbox" : "")}>
            <b className="set-title">{t("models.work.permission")}</b>
            <div className="set-below6">
              <div className="seg set-wrap">
                {PERMS.map(p => <button key={p.id} type="button" className={st.permission === p.id ? "on" : ""} onClick={() => choosePerm(p.id)}>{p.label}</button>)}
              </div>
            </div>
            <div className="hint set-hint-top6">{perm.desc}</div>
            {fallbackNote ? <div className="hint set-hint-top6">{fallbackNote}</div> : null}
            {own.length ? <div className="hint set-hint-top6">{t("models.work.permissionProfiles", { names: own.map(p => `${p.name} (${PERMS.find(x => x.id === p.permission)?.label ?? ""})`).join(", ") })}</div> : null}
          </div>

          <WorkerCommands st={st} />

          <Field title={t("models.work.sandboxExtra")}>
            <div className="hint set-hint-top6">{t("models.work.sandboxExtraHint")}</div>
            <div className="set-below6">
              <textarea className="set-rules" placeholder={t("models.work.rulesPlaceholder")} value={rules ?? (st.sandboxAllow ?? []).join("\n")} onChange={e => setRules(e.target.value)} />
            </div>
            <div className="set-below6"><button className="btn sm" onClick={() => void saveRules()}>{t("models.work.saveRules")}</button></div>
            {st.permission !== "sandbox" ? <div className="hint set-hint-top6">{t("models.work.rulesNotSandbox")}</div> : null}
          </Field>
        </div>
      </div>
    </div>
  );
}
