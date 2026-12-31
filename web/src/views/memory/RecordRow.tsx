import { useState } from "react";
import { isRule, memoryTextMax, type Replacement } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import type { Memory, RuleTarget } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { t } from "../../i18n";
import { KIND_LABEL, sourceText, targetReady } from "../../lib/memory";
import { RuleBadges } from "./RuleBadges";
import { TargetPicker } from "./TargetPicker";

interface Draft { text: string; target?: RuleTarget }

// Unsaved corrections by record id: a row unmounts on view switches and when a refresh drops it from the list.
const drafts = new Map<number, Draft>();

/** `replacedBy` = for a general rule: the project rules that take its place somewhere. */
export function RecordRow({ record: m, replacedBy, onChanged }: { record: Memory; replacedBy?: Replacement[]; onChanged(): void }) {
  const { act } = useApp();
  const confirm = useConfirm();
  const [draft, setDraftState] = useState<Draft | null>(() => drafts.get(m.id) ?? null);
  const rule = isRule(m);
  const setDraft = (v: Draft | null) => {
    if (v === null) drafts.delete(m.id); else drafts.set(m.id, v);
    setDraftState(v);
  };
  const change = async (patch: { text?: string; pinned?: boolean; stale?: boolean; target?: RuleTarget | null }) => {
    const ok = await act("/api/memory/change", { id: m.id, ...patch });
    if (ok) onChanged();
    return !!ok;
  };
  const save = async () => {
    const sent = draft;
    // Kept when more was typed while the save was in flight.
    if (sent?.text.trim() && await change({ text: sent.text, ...(rule ? { target: sent.target ?? null } : {}) }) && drafts.get(m.id) === sent) setDraft(null);
  };
  const makeGeneral = async () => { if (await act("/api/memory/scope", { id: m.id, project: "" })) onChanged(); };
  const remove = async () => {
    if (!await confirm({ title: t("memory.removeTitle"), message: t("memory.removeMessage", { id: m.id }), confirmLabel: t("memory.remove"), danger: true })) return;
    if (await act("/api/memory/delete", { id: m.id })) { drafts.delete(m.id); onChanged(); }
  };

  return (
    <li className="memrec">
      <div className="row">
        <span className="bdg info">{KIND_LABEL[m.kind]}</span>
        {m.topic ? <b className="memtopic">{m.topic}</b> : null}
        <span className={"bdg" + (m.origin === "user" ? " ok" : "")}>{t(m.origin === "user" ? "memory.origin.user" : "memory.origin.agent")}</span>
        {m.pinned ? <span className="bdg warn">{t("memory.pinned")}</span> : null}
        {m.edited ? <span className="bdg">{t("memory.corrected")}</span> : null}
        <RuleBadges rule={m} />
        {replacedBy?.length ? <span className="bdg warn">{t("memory.replacedIn", { count: replacedBy.length })}</span> : null}
        {m.mergedInto ? <span className="bdg">{t("memory.mergedInto", { id: m.mergedInto })}</span> : null}
        <span className="memid">#{m.id}</span>
      </div>
      {draft === null ? <div className="memtext">{m.text}</div> : (
        <>
          <textarea aria-label={t("memory.editLabel", { id: m.id })} value={draft.text} maxLength={memoryTextMax(m.kind)} onChange={e => setDraft({ ...draft, text: e.target.value })} />
          {rule ? <TargetPicker value={draft.target} onChange={target => setDraft({ ...draft, target })} /> : null}
        </>
      )}
      <ul className="memsrc">
        {m.sources.map((s, i) => (
          <li key={i}>{sourceText(s)}{s.quote ? <q>{s.quote}</q> : null}</li>
        ))}
      </ul>
      <div className="row">
        {draft === null ? (
          <>
            <button type="button" className="btn sm" aria-pressed={!!m.pinned} onClick={() => void change({ pinned: !m.pinned })}>{t(m.pinned ? "memory.unpin" : "memory.pin")}</button>
            <button type="button" className="btn sm" onClick={() => setDraft({ text: m.text, target: m.target })}>{t("memory.edit")}</button>
            <button type="button" className="btn sm" onClick={() => void change({ stale: m.status === "active" })}>{t(m.status === "active" ? "memory.retire" : "memory.restore")}</button>
            {rule && m.project !== null && m.status === "active" ? (
              <button type="button" className="btn sm" title={m.overrides ? t("memory.makeGeneralInstead", { id: m.overrides }) : t("memory.makeGeneralTitle")} onClick={() => void makeGeneral()}>{t("memory.makeGeneral")}</button>
            ) : null}
            <button type="button" className="btn sm bad" onClick={() => void remove()}>{t("memory.remove")}</button>
          </>
        ) : (
          <>
            <button type="button" className="btn sm pri" disabled={!draft.text.trim() || !targetReady(draft.target)} onClick={() => void save()}>{t("memory.save")}</button>
            <button type="button" className="btn sm" onClick={() => setDraft(null)}>{t("common.cancel")}</button>
          </>
        )}
      </div>
    </li>
  );
}
