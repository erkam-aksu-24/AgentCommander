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
        <span className="lbl"><img src="/assets/quick-task.svg" alt="" width="16.5" height="15" />HIZLI GÖREV:</span>
        <input className="inp t" name="title" placeholder="Yeni görev başlığı..." required maxLength={200} value={title} onChange={e => set({ title: e.target.value })} />
        <input className="inp d" name="description" placeholder="Kısa görev açıklaması..." value={description} onChange={e => set({ description: e.target.value })} />
        <select className="sel" name="level" aria-label="Zorluk seviyesi" value={level} onChange={e => set({ level: e.target.value })}>
          <option value="">Seviye: otomatik</option>
          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{"Seviye " + n + " · " + LEVEL_NAMES[n]}</option>)}
        </select>
        <select className="sel" name="project" aria-label="Proje" value={shownProject} onChange={e => set({ project: e.target.value })}>
          <option value="">Proje: —</option>
          {projects.map(n => <option key={n} value={n}>{"Proje: " + n}</option>)}
        </select>
        <button className="btn pri"><img src="/assets/plus.svg" alt="" width="9.3" height="9.3" />Görev ekle</button>
      </form>
    </div>
  );
}
