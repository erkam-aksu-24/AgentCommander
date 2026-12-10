import { useState, type FormEvent } from "react";
import { useApp } from "../../api/AppState";
import { LEVEL_NAMES } from "../../lib/board";

// The fields live outside the component because the board unmounts on every view switch;
// the old UI only hid it, so a half-typed task survived the same way.
let draft = { title: "", description: "", level: "", project: "" };

export function QuickTaskForm({ projFilter }: { projFilter: string }) {
  const { state, act } = useApp();
  const [form, setFormState] = useState(draft);
  const set = (p: Partial<typeof draft>) => {
    draft = { ...draft, ...p };
    setFormState(draft);
  };
  const { title, description, level, project } = form;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act("/api/task", { title, description, level, project: shownProject || projFilter }, { quiet: true });
    set({ title: "", description: "" });
  };

  const projects = state ? Object.keys(state.projects) : [];
  // A deleted project leaves no matching option; the old UI read the select's value, which is "" then.
  const shownProject = projects.includes(project) ? project : "";
  return (
    <div className="quick">
      <form onSubmit={submit}>
        <label className="fld t"><span>Hızlı görev başlığı</span>
          <input className="inp" name="title" placeholder="Örn: İzin modu rozetini üst çubuğa ekle" required maxLength={200} value={title} onChange={e => set({ title: e.target.value })} />
        </label>
        <label className="fld d"><span>Kısa açıklama</span>
          <input className="inp" name="description" placeholder="İsteğe bağlı" value={description} onChange={e => set({ description: e.target.value })} />
        </label>
        <label className="fld lvf"><span>Seviye</span>
          <select className="sel" name="level" value={level} onChange={e => set({ level: e.target.value })}>
            <option value="">Otomatik</option>
            {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{n + " " + LEVEL_NAMES[n]}</option>)}
          </select>
        </label>
        <label className="fld pj"><span>Proje</span>
          <select className="sel" name="project" value={shownProject} onChange={e => set({ project: e.target.value })}>
            <option value="">—</option>
            {projects.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button className="btn pri">Görev ekle</button>
      </form>
    </div>
  );
}
