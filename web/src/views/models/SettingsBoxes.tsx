import { useState, type ReactNode } from "react";
import { useApp } from "../../api/AppState";
import { useModelCatalog } from "../../api/useModelCatalog";
import { claudeBaseOptions, claudeLabel, EFFORT_OPTIONS, joinClaude, splitAlias, splitList } from "../../lib/models";
import type { Settings } from "../../api/types";

/** Saves a settings patch; a server warning (e.g. Context7 without agy) is shown like the old UI did. */
function useSave() {
  const { act } = useApp();
  return async (patch: Record<string, unknown>) => {
    const j = await act("/api/settings", patch);
    if (j && j.warning) alert(j.warning);
    return j;
  };
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <div className="set-toggle">
      <label className="chk">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{label}
      </label>
      {hint ? <div className="hint set-toggle-hint">{hint}</div> : null}
    </div>
  );
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="set-field"><b className="set-title">{title}</b>{children}</div>;
}

export function ManagerBox() {
  const { state } = useApp();
  const save = useSave();
  const { claude } = useModelCatalog();
  if (!state) return null;
  const st = state.settings;
  const { base, effort } = splitAlias(st.manager.model);
  const bases = claudeBaseOptions(claude, st.manager.model);
  const setManager = (b: string, e: string) => void save({ manager: { model: joinClaude(b, e) } });
  return (
    <div className="box">
      <div className="boxh">
        <h3>Üst ajan (planlayıcı ve denetçi)</h3>
        <span className={"bd " + (state.managerBusy ? "warn" : "ok")}>{state.managerBusy ? "çalışıyor" : "boşta"}</span>
      </div>
      <div className="row">
        <select className="sel set-model" value={base} onChange={e => setManager(e.target.value, effort)}>
          {bases.map(b => <option key={b} value={b}>{claudeLabel(b)}</option>)}
        </select>
        <select className="sel set-effort" value={effort} title="Üst ajanın düşünme eforu" onChange={e => setManager(base, e.target.value)}>
          {EFFORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>
      <div className="hint set-hint-top8">Projeyi okur, yol haritasını yazar, görevleri 1–6 zorlukla açar ve biten işleri inceler. Claude kullanım hakkınızdan harcar.</div>
      <Toggle label="Biten işleri otomatik incele" hint={"Görevler \"İnceleme\"ye düşünce üst ajan kendiliğinden bakar (en fazla 2 deneme)."} checked={st.autoReview} onChange={v => void save({ autoReview: v })} />
    </div>
  );
}

const PERMS: { id: Settings["permission"]; label: string; desc: string }[] = [
  { id: "edits", label: "Yalnız düzenleme", desc: "Dosya düzenler; komut çalıştıramaz (npm, test gibi komutlar reddedilir ve görev engellenir)." },
  { id: "sandbox", label: "Korumalı alan (önerilen)", desc: "Komutlar işletim sistemi kısıtlamalı bir alanda çalışır (agy --sandbox)." },
  { id: "full", label: "Tam izin", desc: "Her komutu sormadan çalıştırır. Tehlikeli: yalnızca güvendiğiniz projelerde." },
];

// Unsaved edits live outside the component because the view unmounts on every view switch (the old UI only hid it).
let draftRules: string | null = null;
let draftCmds: string | null = null;

export function WorkBox() {
  const { state } = useApp();
  const save = useSave();
  const [rules, setRulesState] = useState(draftRules);
  const [cmds, setCmdsState] = useState(draftCmds);
  const setRules = (v: string | null | ((r: string | null) => string | null)) => {
    draftRules = typeof v === "function" ? v(draftRules) : v;
    setRulesState(draftRules);
  };
  const setCmds = (v: string | null | ((c: string | null) => string | null)) => {
    draftCmds = typeof v === "function" ? v(draftCmds) : v;
    setCmdsState(draftCmds);
  };
  if (!state) return null;
  const st = state.settings;
  const perm = PERMS.find(p => p.id === st.permission) ?? PERMS[1];

  const choosePerm = (id: Settings["permission"]) => {
    if (id === st.permission) return;
    if (id === "full" && !confirm("Dikkat: tam izinde işçi ajanlar bilgisayarınızda istedikleri komutu çalıştırabilir. Yalnızca güvendiğiniz, git worktree kullanan projelerde açın. Devam edilsin mi?")) return;
    void save({ permission: id });
  };
  // A draft is cleared after a save only if it was not edited while the save was in flight.
  const saveRules = async () => {
    const sent = rules;
    if (await save({ sandboxAllow: splitList(sent ?? (st.sandboxAllow ?? []).join("\n"), "lines") })) setRules(r => (r === sent ? null : r));
  };
  const saveCmds = async () => {
    const sent = cmds;
    if (sent === null) return;
    const list = splitList(sent, "commas");
    if (JSON.stringify(list) === JSON.stringify(st.managerCommands)) { setCmds(null); return; }
    if (await save({ managerCommands: list })) setCmds(c => (c === sent ? null : c));
  };

  return (
    <div className="box">
      <div className="boxh"><h3>Çalışma ayarları</h3></div>
      <div className="row set-between">
        <div>
          <b className="set-title">Paralel işçi</b>
          <div className="hint set-hint-plain">Aynı anda en fazla kaç görev çalışsın (0 = duraklat)</div>
        </div>
        <div className="stepper">
          <button className="btn sm" disabled={st.parallel <= 0} onClick={() => void save({ parallel: st.parallel - 1 })}>−</button>
          <b>{st.parallel === 0 ? "Dur" : st.parallel}</b>
          <button className="btn sm" disabled={st.parallel >= 6} onClick={() => void save({ parallel: st.parallel + 1 })}>+</button>
        </div>
      </div>
      <Toggle label="Git projelerinde her görev ayrı dalda çalışsın" hint="Ajan ana klasöre değil kendi worktree/dalına yazar; üst ajan onaylayınca birleştirir. Önerilir." checked={st.worktrees} onChange={v => void save({ worktrees: v })} />
      <Toggle label="Context7: güncel kütüphane dokümanları" hint="Tüm ajanlara (işçiler ve üst ajan) Context7 aracını verir: kütüphane ve API bilgisini hafızadan değil güncel dokümandan alırlar. Sorgular (kütüphane adı ve soru metni) internet üzerinden Context7 servisine gönderilir; ücretsiz kullanımda oran sınırı vardır." checked={st.context7} onChange={v => void save({ context7: v })} />
      <Toggle label="Figma: üst ajan Figma araçlarını kullanabilsin" hint="Üst ajana yalnızca Figma MCP sunucusunu verir (başka hiçbir MCP açılmaz) ve Claude Code içindeki mevcut Figma girişinizi kullanır. Figma araçları hesabınızdaki dosyaları değiştirebilir (örn. use_figma); yalnızca güvendiğiniz işlerde açın. İşçi ajanlara verilmez." checked={!!st.managerFigma} onChange={v => void save({ managerFigma: v })} />

      <div className={"set-field" + (st.permission === "full" ? " warnbox" : "")}>
        <b className="set-title">İzin modu</b>
        <div className="set-below6">
          <div className="seg set-wrap">
            {PERMS.map(p => <button key={p.id} type="button" className={st.permission === p.id ? "on" : ""} onClick={() => choosePerm(p.id)}>{p.label}</button>)}
          </div>
        </div>
        <div className="hint set-hint-top6">{perm.desc + " Claude işçileri tam izin dışında yalnızca dosya düzenler."}</div>
      </div>

      <Field title="Korumalı alan ek izinleri">
        <div className="hint set-hint-top6">Korumalı alanda ağ kapalıdır ve kullanıcı klasörleri gizlidir. Hazır olarak açık olanlar: NuGet, npm, PyPI, Go ve Cargo adresleri; .nuget, .dotnet, .templateengine ve npm önbelleği. Başka bir şey gerekirse buraya ekleyin: read_url(adres), read_file(yol), write_file(yol), command(komut).</div>
        <div className="set-below6">
          <textarea className="set-rules" placeholder="Her satıra bir kural, örn. read_url(github.com) veya write_file(D:/onbellek)" value={rules ?? (st.sandboxAllow ?? []).join("\n")} onChange={e => setRules(e.target.value)} />
        </div>
        <div className="set-below6"><button className="btn sm" onClick={() => void saveRules()}>Kuralları kaydet</button></div>
        {st.permission !== "sandbox" ? <div className="hint set-hint-top6">Şu an izin modu Korumalı alan değil; bu kurallar yalnızca Korumalı alanda kullanılır.</div> : null}
      </Field>

      <Field title="Çalışma dili">
        <div className="set-below6">
          <div className="seg">
            {([["tr", "Türkçe"], ["en", "English"]] as const).map(([id, label]) =>
              <button key={id} type="button" className={st.language === id ? "on" : ""} onClick={() => { if (st.language !== id) void save({ language: id }); }}>{label}</button>)}
          </div>
        </div>
        <div className="hint set-hint-top6">Yol haritası, görev metinleri, notlar ve raporlar bu dilde yazılır. Dosya/sınıf adları için ayrıca proje kurallarına yazın (örn. İngilizce adlandırma).</div>
      </Field>

      <Field title="Üst ajanın çalıştırabileceği komutlar">
        <div className="set-below6">
          <input className="inp set-full" value={cmds ?? st.managerCommands.join(", ")} onChange={e => setCmds(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={() => void saveCmds()} />
        </div>
        <div className="hint set-hint-top6">İnceleme sırasında derleme/test çalıştırmak için (virgülle ayırın). Bu programlar projenizin kodunu çalıştırabilir; yalnızca güvendiklerinizi bırakın.</div>
      </Field>
    </div>
  );
}
