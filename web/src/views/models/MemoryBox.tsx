import { useState } from "react";
import { MEMORY_LIMITS, memorySettings } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { Loading } from "../../components/Loading";
import { t } from "../../i18n";
import { limitValue } from "../../lib/memory";
import { managerChoices, managerDefaultModel, stateBadge } from "../../lib/models";
import { ModelPicker } from "./ModelPicker";
import { Toggle, useSave } from "./SettingsBoxes";

function NumberField({ name, value }: { name: keyof typeof MEMORY_LIMITS; value: number }) {
  const save = useSave();
  const [draft, setDraft] = useState<string | null>(null);
  const [min, max] = MEMORY_LIMITS[name];
  const commit = async () => {
    const sent = draft;
    if (sent === null) return;
    const n = limitValue(name, sent);
    if (n === null) return;
    if (n === value || await save({ memory: { [name]: n } })) setDraft(d => (d === sent ? null : d));
  };
  return (
    <label className="fld">
      <span>{t(`memory.box.${name}`, { min, max })}</span>
      <input className="inp" type="number" min={min} max={max} value={draft ?? String(value)} aria-invalid={draft !== null && limitValue(name, draft) === null}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={() => void commit()} />
    </label>
  );
}

export function MemoryBox() {
  const { state } = useApp();
  const save = useSave();
  const { engines } = useEngines();
  if (!state) return <Loading />;
  const memory = memorySettings(state.settings);
  const agent = memory.agent;
  const eng = engines.find(e => e.id === agent?.engine);
  const pickEngine = (id: string) => {
    if (!id) { void save({ memory: { agent: null } }); return; }
    const next = engines.find(e => e.id === id);
    const model = next?.models.length ? managerDefaultModel(next) : undefined;
    if (model && id !== agent?.engine) void save({ memory: { agent: { engine: id, model } } });
  };
  return (
    <div className="box">
      <div className="boxh"><h3>{t("memory.box.title")}</h3></div>
      <Toggle label={t("memory.box.enabled")} hint={t("memory.box.enabledHint")} checked={memory.enabled} onChange={v => void save({ memory: { enabled: v } })} />
      <div className="row set-below6">
        <select className="sel set-eng" aria-label={t("memory.box.engine")} value={agent?.engine ?? ""} onChange={e => pickEngine(e.target.value)}>
          <option value="">{t("memory.box.noAgent")}</option>
          {managerChoices(engines, agent?.engine).map(c => <option key={c.id} value={c.id} disabled={c.disabled}>{c.label}</option>)}
        </select>
        {agent ? (
          <ModelPicker eng={eng} value={agent.model} className="set-picker" effortTitle={t("memory.box.effort")}
            onChange={model => void save({ memory: { agent: { engine: agent.engine, model } } })} />
        ) : null}
      </div>
      {eng && eng.state !== "ready" ? <div className="warnbox set-eng-warn">{t("memory.box.notReady", { label: eng.label, state: stateBadge(eng.state).text })}</div> : null}
      <div className="hint set-hint-top8">{agent ? t("memory.box.withAgent", { label: eng?.label ?? agent.engine }) : t("memory.box.withoutAgent")}</div>
      {/* When to run: only an agent runs, the fixed rules record at once. */}
      {agent ? (
        <div className="memnums">
          <NumberField name="everyMessages" value={memory.everyMessages} />
          <NumberField name="idleMinutes" value={memory.idleMinutes} />
          <NumberField name="minIntervalMinutes" value={memory.minIntervalMinutes} />
        </div>
      ) : null}
    </div>
  );
}
