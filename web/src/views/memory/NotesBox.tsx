import { useApp } from "../../api/AppState";
import { useConfirm } from "../../components/Confirm";
import { t } from "../../i18n";
import { who } from "../../lib/derive";
import { sortedNotes, whenText } from "../../lib/memory";

/** Notes the agents share with each other (collab_write_note). */
export function NotesBox() {
  const { state, act } = useApp();
  const confirm = useConfirm();
  const notes = state ? sortedNotes(state.notes) : [];
  if (!state || !notes.length) return null;
  const remove = async (key: string) => {
    if (await confirm({ title: t("memory.notes.removeTitle"), message: t("memory.notes.removeMessage", { key }), confirmLabel: t("memory.remove"), danger: true })) await act("/api/memory/note/delete", { key });
  };
  return (
    <div className="box">
      <div className="boxh"><h3>{t("memory.notes.title")}</h3></div>
      <ul className="memlist">
        {notes.map(([key, note]) => (
          <li key={key} className="memrec">
            <div className="row">
              <b className="memtopic">{key}</b>
              <span className="memid">{t("memory.notes.by", { who: who(state, note.updatedBy), when: whenText(note.updatedAt) })}</span>
              <button type="button" className="btn sm bad" onClick={() => void remove(key)}>{t("memory.remove")}</button>
            </div>
            <details>
              <summary>{t("memory.notes.content")}</summary>
              <pre>{note.content}</pre>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
