import { useState } from "react";
import { memoryTextMax } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import type { Memory } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { t } from "../../i18n";
import { KIND_LABEL, sourceText } from "../../lib/memory";

// Unsaved corrections by record id: a row unmounts on view switches and when a refresh drops it from the list.
const drafts = new Map<number, string>();

export function RecordRow({ record: m, onChanged }: { record: Memory; onChanged(): void }) {
  const { act } = useApp();
  const confirm = useConfirm();
  const [draft, setDraftState] = useState<string | null>(() => drafts.get(m.id) ?? null);
  const setDraft = (v: string | null) => {
    if (v === null) drafts.delete(m.id); else drafts.set(m.id, v);
    setDraftState(v);
  };
  const change = async (patch: { text?: string; pinned?: boolean; stale?: boolean }) => {
    const ok = await act("/api/memory/change", { id: m.id, ...patch });
    if (ok) onChanged();
    return !!ok;
  };
  const save = async () => {
    const sent = draft;
    // Kept when more was typed while the save was in flight.
    if (sent?.trim() && await change({ text: sent }) && drafts.get(m.id) === sent) setDraft(null);
  };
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
        {m.mergedInto ? <span className="bdg">{t("memory.mergedInto", { id: m.mergedInto })}</span> : null}
        <span className="memid">#{m.id}</span>
      </div>
      {draft === null ? <div className="memtext">{m.text}</div> : (
        <textarea aria-label={t("memory.editLabel", { id: m.id })} value={draft} maxLength={memoryTextMax(m.kind)} onChange={e => setDraft(e.target.value)} />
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
            <button type="button" className="btn sm" onClick={() => setDraft(m.text)}>{t("memory.edit")}</button>
            <button type="button" className="btn sm" onClick={() => void change({ stale: m.status === "active" })}>{t(m.status === "active" ? "memory.retire" : "memory.restore")}</button>
            <button type="button" className="btn sm bad" onClick={() => void remove()}>{t("memory.remove")}</button>
          </>
        ) : (
          <>
            <button type="button" className="btn sm pri" disabled={!draft.trim()} onClick={() => void save()}>{t("memory.save")}</button>
            <button type="button" className="btn sm" onClick={() => setDraft(null)}>{t("common.cancel")}</button>
          </>
        )}
      </div>
    </li>
  );
}
