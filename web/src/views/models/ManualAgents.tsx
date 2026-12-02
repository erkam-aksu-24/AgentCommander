import { useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import type { Profile } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { isOnline, validProjectFilter } from "../../lib/derive";
import { profileBody } from "../../lib/models";

type Setup = { name: string; model: string; server: string; mcp: string; prompt: string };

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn sm" onClick={() => { void navigator.clipboard.writeText(text).then(() => setDone(true), () => {}); }}>
      {done ? "Kopyalandı ✓" : "Kopyala"}
    </button>
  );
}

function SetupContent({ s, onClose }: { s: Setup; onClose: () => void }) {
  return (
    <>
      <h2>{"Antigravity IDE kurulumu: " + s.name}</h2>
      <p className="meta">{"1) Antigravity → Agent paneli → ⋯ → MCP Servers → Manage MCP Servers → View raw config. Bu bloğu mevcut \"mcpServers\" içine ekleyin (sunucu adı: " + s.server + "). Kaydedince sunucuyu yenileyin."}</p>
      <pre>{s.mcp}</pre>
      <CopyButton text={s.mcp} />
      <p className="meta">{"2) IDE içinde bu ajan için yeni bir oturum açın, \"" + s.model + "\" modelini seçin ve şu komutu yapıştırın:"}</p>
      <pre>{s.prompt}</pre>
      <CopyButton text={s.prompt} />
      <div className="acts"><button className="btn" onClick={onClose}>Kapat</button></div>
    </>
  );
}

// The form lives outside the component because the view unmounts on every view switch;
// the old UI only hid it, so a half-typed agent survived the same way.
type Form = { editing: string | null; name: string; model: string; project: string; enabled: boolean; extra: string };
const EMPTY: Form = { editing: null, name: "", model: "", project: "", enabled: true, extra: "" };
let draft = EMPTY;

export function ManualAgents() {
  const { state, act } = useApp();
  // A kept draft must be visible, else Kaydet could save a forgotten "editing X" snapshot.
  const [open, setOpen] = useState(() => (Object.keys(EMPTY) as (keyof Form)[]).some(k => draft[k] !== EMPTY[k]));
  const [form, setFormState] = useState(draft);
  const set = (p: Partial<Form>) => {
    draft = { ...draft, ...p };
    setFormState(draft);
  };
  const { editing, name, model, project, enabled, extra } = form;
  const [setup, setSetup] = useState<Setup | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  if (!state) return null;

  const clear = () => set(EMPTY);
  const edit = (p: Profile) => {
    set({ editing: p.name, name: p.name, model: p.model, project: p.project || "", enabled: p.enabled, extra: p.extraInstructions || "" });
    setOpen(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth" }), 0);
  };
  const save = async () => {
    const r = await act("/api/profile", { name, model, project: validProjectFilter(state, project), enabled, skills: [], extraInstructions: extra });
    if (r) clear();
  };
  const showSetup = async (p: Profile) => {
    let j: any;
    let ok = false;
    try {
      const r = await fetch("/api/profile/setup?name=" + encodeURIComponent(p.name));
      ok = r.ok;
      j = await r.json();
    } catch {
      alert("okunamadı");
      return;
    }
    if (!ok) { alert(j.error); return; }
    setSetup({ name: p.name, model: state.profiles[p.name]?.model ?? "", server: j.server, mcp: JSON.stringify(j.mcp, null, 2), prompt: j.prompt });
  };

  const profiles = Object.values(state.profiles);
  return (
    <details className="box" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Elle çalışan ajanlar (Antigravity IDE)</summary>
      <div className="manual-body">
        <form ref={formRef} className="profform" onSubmit={e => { e.preventDefault(); void save(); }}>
          <input className="inp name" placeholder="ajan adı (örn. orchestrator)" required maxLength={31} readOnly={editing !== null} value={name} onChange={e => set({ name: e.target.value })} />
          <input className="inp model" placeholder="IDE'de seçtiğiniz model adı" required maxLength={80} value={model} onChange={e => set({ model: e.target.value })} />
          <select className="sel" value={validProjectFilter(state, project)} onChange={e => set({ project: e.target.value })}>
            <option value="">Proje: —</option>
            {Object.keys(state.projects).map(n => <option key={n} value={n}>{"Proje: " + n}</option>)}
          </select>
          <label className="chk"><input type="checkbox" checked={enabled} onChange={e => set({ enabled: e.target.checked })} />açık</label>
          <textarea placeholder="Bu ajana özel talimat (isteğe bağlı)" value={extra} onChange={e => set({ extra: e.target.value })} />
          <button className="btn pri">Kaydet</button>
          <button type="button" className="btn" onClick={clear}>Temizle</button>
          <span className="empty">Otomatik işçiler için profil gerekmez. Bu bölüm, IDE'de elle çalıştırdığınız ajanlar içindir.</span>
        </form>
        <div className="grid">
          {profiles.length === 0 && <div className="empty">Henüz elle çalışan ajan yok.</div>}
          {profiles.map(p => {
            const a = state.agents[p.name];
            const on = !!a && isOnline(state, a);
            const openTasks = state.tasks.filter(t => t.assignee === p.name && t.status !== "done").length;
            return (
              <div key={p.name} className="gcard">
                <h3>{p.name}<span className={"bd " + (p.enabled && on ? "ok" : "")}>{!p.enabled ? "kapalı" : on ? "IDE bağlı" : "bağlı değil"}</span></h3>
                <div className="s">Model: <b>{p.model}</b>{" · Proje: " + (p.project || "—") + " · Açık görev: " + openTasks}</div>
                <div className="row">
                  <button className="btn sm" onClick={() => edit(p)}>Düzenle</button>
                  <button className="btn sm" onClick={() => act("/api/profile", profileBody(p, { enabled: !p.enabled }), { quiet: true })}>{p.enabled ? "Kapat" : "Aç"}</button>
                  <button className="btn sm" onClick={() => void showSetup(p)}>IDE kurulumu</button>
                  <button className="btn sm bad" onClick={() => { if (confirm(p.name + " silinsin mi?")) act("/api/profile/delete", { name: p.name }, { quiet: true }); }}>Sil</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <Dialog open={setup !== null} onClose={() => setSetup(null)}>
        {setup && <SetupContent s={setup} onClose={() => setSetup(null)} />}
      </Dialog>
    </details>
  );
}
