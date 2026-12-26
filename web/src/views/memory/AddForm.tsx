import { useState, type FormEvent } from "react";
import { memoryTextMax } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import type { MemoryKind } from "../../api/types";
import { t } from "../../i18n";
import { ADD_KINDS, KIND_LABEL } from "../../lib/memory";

// The unsaved form lives outside the component because the view unmounts on every view switch.
let addDraft: { kind: MemoryKind; text: string } = { kind: "preference", text: "" };

export function AddForm({ project, onAdded }: { project: string; onAdded(): void }) {
  const { act } = useApp();
  const [form, setFormState] = useState(() => addDraft);
  const setForm = (v: typeof addDraft) => { addDraft = v; setFormState(v); };
  const max = memoryTextMax(form.kind);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const sent = addDraft;
    if (!await act("/api/memory", { project, ...sent })) return;
    if (addDraft === sent) setForm({ kind: sent.kind, text: "" });
    onAdded();
  };

  return (
    <form className="box memadd" onSubmit={e => void submit(e)}>
      <div className="boxh"><h3>{t("memory.add.title")}</h3><span className="sub">{form.kind === "preference" ? t("memory.add.everywhere") : project || t("memory.general")}</span></div>
      <label className="fld">
        <span>{t("memory.add.kind")}</span>
        <select className="sel memkind" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as MemoryKind })}>
          {ADD_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </label>
      <label className="fld">
        <span>{t("memory.add.text")}</span>
        <textarea value={form.text} placeholder={t("memory.add.placeholder")} onChange={e => setForm({ ...form, text: e.target.value })} />
      </label>
      <div className="row">
        <button type="submit" className="btn sm pri" disabled={!form.text.trim() || form.text.length > max}>{t("memory.add.button")}</button>
        <span className={"memlen" + (form.text.length > max ? " over" : "")}>{form.text.length + " / " + max}</span>
      </div>
    </form>
  );
}
