import type { FormEvent, RefObject } from "react";
import { isRule, memoryTextMax } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import type { MemoryKind } from "../../api/types";
import { t } from "../../i18n";
import { ADD_KINDS, KIND_LABEL, targetReady } from "../../lib/memory";
import { TargetPicker } from "./TargetPicker";
import type { useAddDraft } from "./useAddDraft";

export function AddForm({ project, form, textRef, onAdded }: { project: string; form: ReturnType<typeof useAddDraft>; textRef: RefObject<HTMLTextAreaElement | null>; onAdded(): void }) {
  const { act } = useApp();
  const { draft, setDraft, sentDraft } = form;
  const max = memoryTextMax(draft.kind);
  const rule = isRule({ kind: draft.kind, origin: "user", project: project || null });
  const overrides = rule && draft.kind === "constraint" ? draft.overrides : undefined;
  const target = rule ? draft.target : undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const sent = draft;
    if (!await act("/api/memory", { project, kind: sent.kind, text: sent.text, target, overrides })) return;
    sentDraft(sent);
    onAdded();
  };

  return (
    <form className="box memadd" onSubmit={e => void submit(e)}>
      <div className="boxh"><h3>{t("memory.add.title")}</h3><span className="sub">{draft.kind === "preference" ? t("memory.add.everywhere") : project || t("memory.general")}</span></div>
      <label className="fld">
        <span>{t("memory.add.kind")}</span>
        <select className="sel memkind" value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as MemoryKind })}>
          {ADD_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </label>
      {overrides ? (
        <div className="row">
          <span className="bdg warn">{t("memory.insteadOf", { id: overrides })}</span>
          <button type="button" className="btn sm" onClick={() => setDraft({ ...draft, overrides: undefined })}>{t("memory.add.keepGeneral")}</button>
        </div>
      ) : null}
      {rule ? <TargetPicker value={target} onChange={v => setDraft({ ...draft, target: v })} /> : null}
      <label className="fld">
        <span>{t("memory.add.text")}</span>
        <textarea ref={textRef} value={draft.text} placeholder={t("memory.add.placeholder")} onChange={e => setDraft({ ...draft, text: e.target.value })} />
      </label>
      <div className="row">
        <button type="submit" className="btn sm pri" disabled={!draft.text.trim() || draft.text.length > max || !targetReady(target)}>{t("memory.add.button")}</button>
        <span className={"memlen" + (draft.text.length > max ? " over" : "")}>{draft.text.length + " / " + max}</span>
      </div>
    </form>
  );
}
