import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { validProjectFilter } from "../../lib/derive";
import { matchSkills, selectedKb, skillKb, teamSaveBody, type TeamForm } from "../../lib/teams";

const EMPTY = { name: "", description: "", project: "", instructions: "", skills: [] as string[], startAfter: [] as string[], talksTo: [] as string[], ownsApi: false };

const toggle = (list: string[], n: string, on: boolean): string[] =>
  on ? (list.includes(n) ? list : [...list, n]) : list.filter(x => x !== n);

export function TeamEditor({ team, onDone }: { team: Team | null; onDone: () => void }) {
  const { state, act } = useApp();
  // Seeded once on open; polling never touches these.
  const [form, setForm] = useState((): TeamForm => {
    const t = team ?? EMPTY;
    return {
      // A deleted project has no <option>; start from "" like the old UI.
      name: t.name, description: t.description ?? "", project: state ? validProjectFilter(state, t.project ?? "") : "", instructions: t.instructions ?? "",
      skills: [...t.skills], startAfter: [...t.startAfter], talksTo: [...t.talksTo], ownsApi: !!t.ownsApi,
    };
  });
  const [q, setQ] = useState("");
  const isNew = !team;
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }));

  const skills = state?.skills ?? {};
  const projects = Object.keys(state?.projects ?? {});
  const others = Object.keys(state?.teams ?? {}).filter(n => n !== team?.name).sort();
  const ms = matchSkills(skills, q);
  const sel = new Set(form.skills);

  function setVisible(on: boolean) {
    const s = new Set(form.skills);
    for (const k of ms) { if (on) s.add(k.name); else s.delete(k.name); }
    set({ skills: [...s] });
  }

  async function save() {
    if (!state) return;
    const r = await act("/api/team", teamSaveBody(state, form));
    if (r) onDone();
  }

  const checks = (key: "startAfter" | "talksTo") =>
    others.length
      ? others.map(n => (
          <label key={n} className="chk opt">
            <input type="checkbox" checked={form[key].includes(n)} onChange={e => set({ [key]: toggle(form[key], n, e.target.checked) })} />
            {n}
          </label>
        ))
      : <span className="empty">Başka takım yok.</span>;

  return (
    <div className="teamed">
      <h2>{isNew ? "Yeni takım" : team.name + " takımı"}</h2>
      <h3>Ad ve görev</h3>
      <input className="inp" placeholder="takım adı (örn. backend)" maxLength={40} readOnly={!isNew}
        value={form.name} onChange={e => set({ name: e.target.value })} />
      <div className="gap" />
      <input className="inp" placeholder="ne yapar? (üst ajan buna bakarak görev dağıtır)" maxLength={300}
        value={form.description} onChange={e => set({ description: e.target.value })} />
      <div className="gap" />
      <select className="sel" value={form.project} onChange={e => set({ project: e.target.value })}>
        <option value="">Proje: —</option>
        {projects.map(n => <option key={n} value={n}>{"Proje: " + n}</option>)}
      </select>
      <h3>Talimat</h3>
      <textarea placeholder="Bu takımın işçilerine kalıcı talimat: üslup, teknoloji tercihleri, tasarım dili…"
        value={form.instructions} onChange={e => set({ instructions: e.target.value })} />
      <h3>Çalışma sırası</h3>
      <div className="meta">Hiçbiri seçili değilse takım hemen başlar ve diğer takımlarla aynı anda çalışır. Seçerseniz, seçilen takımların bütün görevleri bitince başlar.</div>
      <div className="row top">{checks("startAfter")}</div>
      <h3>Haberleşme (API sözleşmesi ve mesajlaşma)</h3>
      <div className="meta">Seçilen takımlarla ortak bir klasör paylaşır: API.md (sözleşme) ve CHANNEL.md (mesajlar). İşçiler ikisini de istemlerinde görür.</div>
      <div className="row top">{checks("talksTo")}</div>
      <label className="chk own">
        <input type="checkbox" checked={form.ownsApi} onChange={e => set({ ownsApi: e.target.checked })} />
        Bu takım API sözleşmesini yazar (API.md sahibi)
      </label>
      <h3>Beceriler</h3>
      <div className="row bottom">
        <input className="inp search" placeholder="Becerilerde ara (örn. design, security)…" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn sm" onClick={() => setVisible(true)}>Görünenleri seç</button>
        <button className="btn sm" onClick={() => setVisible(false)}>Görünenleri kaldır</button>
      </div>
      <div className="meta info">
        {sel.size + " beceri seçili (" + selectedKb(skills, form.skills) + " KB). Takımın işçileri hepsini bilir: istemin içine ilk ~12 KB sığar, gerisi liste olarak verilir ve işçi gerekeni dosyadan okur. Eşleşen: " + ms.length + "."}
      </div>
      <div className="skills">
        {ms.length
          ? ms.slice(0, 100).map(k => (
              <label key={k.name} className="chk skill">
                <input type="checkbox" checked={sel.has(k.name)} onChange={e => set({ skills: toggle(form.skills, k.name, e.target.checked) })} />
                <span>
                  <b>{k.name + " "}</b>
                  <span className="bd">{skillKb(k.size) + " KB"}</span>
                  <div className="hint">{(k.description ?? "").slice(0, 140)}</div>
                </span>
              </label>
            ))
          : <div className="empty">Eşleşen beceri yok.</div>}
      </div>
      <div className="acts">
        <button className="btn pri" onClick={save}>Kaydet</button>
        <button className="btn" onClick={onDone}>Vazgeç</button>
      </div>
    </div>
  );
}
