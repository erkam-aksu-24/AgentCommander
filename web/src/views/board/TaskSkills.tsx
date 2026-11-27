import { useId, useState } from "react";
import { useApp } from "../../api/AppState";
import type { Task } from "../../api/types";
import { addSkill } from "../../lib/board";

export function TaskSkills({ task }: { task: Task }) {
  const { state: s, act } = useApp();
  const listId = useId();
  const [text, setText] = useState("");
  if (!s) return null;
  const sk = task.skills || [];
  const save = (skills: string[]) => act("/api/task/" + task.id, { skills }, { quiet: true });
  const add = () => {
    const r = addSkill(s, task, text);
    if (r.kind === "error") { alert(r.message); return; }
    setText("");
    if (r.kind === "add") void save(r.value);
  };
  return (
    <div>
      <h3>Beceriler</h3>
      <div className="row tdlg-chips">
        {sk.length
          ? sk.map(n => <span key={n} className="bd ok rm" title="Kaldır" onClick={() => void save(sk.filter(x => x !== n))}>{n + " ×"}</span>)
          : <span className="empty">Atanmış beceri yok.</span>}
      </div>
      <div className="row">
        <input className="inp tdlg-pick" list={listId} placeholder="Beceri ara ve seç…" value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button className="btn sm" onClick={add}>Ekle</button>
        <datalist id={listId}>
          {Object.keys(s.skills).sort().map(n => <option key={n} value={n} label={(s.skills[n].description || "").slice(0, 80)} />)}
        </datalist>
      </div>
      <div className="meta tdlg-hint">İşçi bu görevin becerilerini, takımının becerilerini ve "tüm ajanlara uygula" işaretlileri alır; en fazla 12. İlk ~12 KB istemin içine girer, kalanı işçiye liste olarak verilir ve gerekeni dosyadan okur.</div>
    </div>
  );
}
