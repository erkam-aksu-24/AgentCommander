import { useId, useState } from "react";
import { useApp } from "../../api/AppState";
import { useToast } from "../../components/Toast";
import type { Task } from "../../api/types";
import { addDep } from "../../lib/board";

export function TaskDeps({ task }: { task: Task }) {
  const { state: s, act } = useApp();
  const listId = useId();
  const toast = useToast();
  const [text, setText] = useState("");
  if (!s) return null;
  const cur = task.dependsOn || [];
  const save = (dependsOn: number[]) => act("/api/task/" + task.id, { dependsOn }, { quiet: true });
  const add = () => {
    const r = addDep(s, task, text);
    if (r.kind === "error") { toast(r.message, { tone: "error" }); return; }
    setText("");
    if (r.kind === "add") void save(r.value);
  };
  return (
    <div>
      <h3>Bağımlılıklar</h3>
      <div className="row tdlg-chips">
        {cur.length
          ? cur.map(id => {
            const x = s.tasks.find(y => y.id === id);
            const ok = !!x && x.status === "done";
            return (
              <button key={id} type="button" className={"bd rm " + (ok ? "ok" : "warn")} title="Kaldır" aria-label={"#" + id + " bağımlılığını kaldır"} onClick={() => void save(cur.filter(y => y !== id))}>
                {"#" + id + (x ? " " + x.title.slice(0, 40) : " (silinmiş)") + (ok ? " ✓" : "") + " ×"}
              </button>
            );
          })
          : <span className="empty">Bağımlılık yok.</span>}
      </div>
      <div className="row">
        <input className="inp tdlg-pick" list={listId} placeholder="Görev no veya başlık seç…" value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn sm" onClick={add}>Ekle</button>
        <datalist id={listId}>
          {s.tasks.filter(x => x.id !== task.id).map(x => <option key={x.id} value={"#" + x.id + " " + x.title} label={x.status} />)}
        </datalist>
      </div>
      <div className="meta tdlg-hint">Bu görev, yeşil ✓ olmayan bağımlılıkları bitene kadar başlamaz. Bağımlılıklar döngü oluşturamaz.</div>
    </div>
  );
}
