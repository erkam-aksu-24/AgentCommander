import { useState, type FormEvent } from "react";
import { useApp } from "../../api/AppState";
import { postJson } from "../../api/client";
import { suggestProjectName } from "../../lib/projects";

// The fields live outside the component because the projects view unmounts on every view switch;
// the old UI only hid it, so a half-typed project survived the same way.
let draft = { name: "", path: "" };

export function NewProjectForm() {
  const { act } = useApp();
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
    if (r) set({ name: "", path: "" });
  };

  // The server opens the Windows folder dialog: a browser cannot return a folder's absolute path.
  const pick = async () => {
    setPicking(true);
    const r = await postJson("/api/pick-folder", { start: path });
    setPicking(false);
    if (!r.ok) { alert(r.error); return; }
    const chosen: string | null = r.data.path;
    if (!chosen) return;
    // Read the live draft: the name may have been typed while the dialog was open.
    set({ path: chosen, ...(draft.name.trim() ? {} : { name: suggestProjectName(chosen) }) });
  };

  return (
    <form className="projform" onSubmit={e => void submit(e)}>
      <input className="inp name" name="name" placeholder="proje adı" required maxLength={60} value={name} onChange={e => set({ name: e.target.value })} />
      <input className="inp grow" name="path" placeholder="C:/Users/siz/projem" required maxLength={500} value={path} onChange={e => set({ path: e.target.value })} />
      <button type="button" className="btn" disabled={picking} onClick={() => void pick()}>{picking ? "Seçiliyor…" : "Klasör seç…"}</button>
      <button className="btn pri">Projeyi ekle</button>
    </form>
  );
}
