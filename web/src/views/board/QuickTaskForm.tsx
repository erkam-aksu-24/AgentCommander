import { useState, type FormEvent } from "react";
import { useApp } from "../../api/AppState";
import { LEVEL_NAMES } from "../../lib/board";

export function QuickTaskForm({ projFilter }: { projFilter: string }) {
  const { state, act } = useApp();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState("");
  const [project, setProject] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act("/api/task", { title, description, level, project: shownProject || projFilter }, { quiet: true });
    setTitle("");
    setDescription("");
  };

  const projects = state ? Object.keys(state.projects) : [];
  // A deleted project leaves no matching option; the old UI read the select's value, which is "" then.
  const shownProject = projects.includes(project) ? project : "";
  return (
    <div className="quick">
      <form onSubmit={submit}>
        <span className="lbl"><img src="/assets/quick-task.svg" alt="" width="16.5" height="15" />HIZLI GÖREV:</span>
        <input className="inp t" name="title" placeholder="Yeni görev başlığı..." required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
        <input className="inp d" name="description" placeholder="Kısa görev açıklaması..." value={description} onChange={e => setDescription(e.target.value)} />
        <select className="sel" name="level" aria-label="Zorluk seviyesi" value={level} onChange={e => setLevel(e.target.value)}>
          <option value="">Seviye: otomatik</option>
          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{"Seviye " + n + " · " + LEVEL_NAMES[n]}</option>)}
        </select>
        <select className="sel" name="project" aria-label="Proje" value={shownProject} onChange={e => setProject(e.target.value)}>
          <option value="">Proje: —</option>
          {projects.map(n => <option key={n} value={n}>{"Proje: " + n}</option>)}
        </select>
        <button className="btn pri"><img src="/assets/plus.svg" alt="" width="9.3" height="9.3" />Görev ekle</button>
      </form>
    </div>
  );
}
