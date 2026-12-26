import { useState, type FormEvent } from "react";
import { useToast } from "../../components/Toast";
import { useApp } from "../../api/AppState";
import { postJson } from "../../api/client";
import { suggestProjectName } from "../../lib/projects";
import { t as tr } from "../../i18n";

// The fields live outside the component because the dialog drops its content when closed;
// a half-typed project survives that way.
let draft = { name: "", path: "" };

export function NewProjectForm({ onAdded }: { onAdded: (name: string) => void }) {
  const { act } = useApp();
  const toast = useToast();
  const [form, setFormState] = useState(draft);
  const set = (p: Partial<typeof draft>) => {
    draft = { ...draft, ...p };
    setFormState(draft);
  };
  const { name, path } = form;
  const [picking, setPicking] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await act("/api/project", { name, path });
    if (!r) return;
    set({ name: "", path: "" });
    onAdded(name.trim()); // the server stores the trimmed name
  };

  // The server opens the Windows folder dialog: a browser cannot return a folder's absolute path.
  const pick = async () => {
    setPicking(true);
    const r = await postJson<{ path: string | null }>("/api/pick-folder", { start: path });
    setPicking(false);
    if (!r.ok) { toast(r.error, { tone: "error", detail: r.detail }); return; }
    const chosen: string | null = r.data.path;
    if (!chosen) return;
    // Read the live draft: the name may have been typed while the dialog was open.
    set({ path: chosen, ...(draft.name.trim() ? {} : { name: suggestProjectName(chosen) }) });
  };

  return (
    <form className="projform" onSubmit={e => void submit(e)}>
      <label className="fld name"><span>{tr("projects.newForm.nameLabel")}</span>
        <input id="newProjectName" className="inp" name="name" placeholder={tr("projects.newForm.namePlaceholder")} required maxLength={60} value={name} onChange={e => set({ name: e.target.value })} />
      </label>
      <label className="fld grow"><span>{tr("projects.newForm.pathLabel")}</span>
        <input className="inp" name="path" placeholder={tr("projects.newForm.pathPlaceholder")} required maxLength={500} value={path} onChange={e => set({ path: e.target.value })} />
      </label>
      <button type="button" className="btn" disabled={picking} onClick={() => void pick()}>{picking ? tr("projects.newForm.picking") : tr("projects.newForm.pick")}</button>
      <button className="btn pri">{tr("projects.newForm.submit")}</button>
    </form>
  );
}
