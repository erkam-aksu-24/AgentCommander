import { useState, type ReactNode } from "react";
import { useToast } from "../../components/Toast";
import { Loading } from "../../components/Loading";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { managerDefaultModel, managerEngines, permFallbackNote, splitList, stateBadge } from "../../lib/models";
import type { Settings } from "../../api/types";
import { ModelPicker } from "./ModelPicker";
import { ThemeToggle } from "../../components/ThemeToggle";

/** Saves a settings patch; a server warning (e.g. Context7 without agy) is shown like the old UI did. */
function useSave() {
  const { act } = useApp();
  const toast = useToast();
  return async (patch: Record<string, unknown>) => {
    const j = await act("/api/settings", patch);
    if (j && j.warning) toast(String(j.warning), { tone: "warn" });
    return j;
  };
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange(v: boolean): void }) {
  return (
    <div className="set-toggle">
      <label className="chk">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />{label}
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
  const { engines } = useEngines();
  if (!state) return <Loading />;
  const st = state.settings;
  const eng = engines.find(e => e.id === st.manager.engine);
  // Engines that can manage, with their state; the stored engine stays visible even when it is not listed (yet).
  const choices = managerEngines(engines).map(e => ({
    id: e.id,
    label: e.label + (e.state === "ready" ? "" : " (" + stateBadge(e.state).text + ")"),
    disabled: !e.models.length,
  }));
  if (!choices.some(c => c.id === st.manager.engine)) {
    choices.push({ id: st.manager.engine, label: eng?.label ?? st.manager.engine, disabled: false });
  }
  const pickEngine = (id: string) => {
    const next = engines.find(e => e.id === id);
    const model = next?.models.length ? managerDefaultModel(next) : undefined;
    if (model && id !== st.manager.engine) void save({ manager: { engine: id, model } });
  };
  return (
    <div className="box">
      <div className="boxh">
        <h3>Üst ajan (planlayıcı ve denetçi)</h3>
        <span className={"bd " + (state.managerBusy ? "warn" : "ok")}>{state.managerBusy ? "çalışıyor" : "boşta"}</span>
      </div>
      <div className="row">
        <select className="sel set-eng" value={st.manager.engine} title="Üst ajanın motoru" onChange={e => pickEngine(e.target.value)}>
          {choices.map(c => <option key={c.id} value={c.id} disabled={c.disabled}>{c.label}</option>)}
        </select>
        <ModelPicker eng={eng} value={st.manager.model} className="set-picker" effortTitle="Üst ajanın düşünme eforu"
          onChange={m => void save({ manager: { engine: st.manager.engine, model: m } })} />
      </div>
      {eng && eng.state !== "ready" ? <div className="warnbox set-eng-warn">{eng.label + " hazır değil (" + stateBadge(eng.state).text + "): üst ajan çalışamaz. Motorlar bölümünden kurun veya bağlanın."}</div> : null}
      {eng?.managerSetup && eng.managerSetup.state !== "ok" ? <div className="warnbox set-eng-warn">{`${eng.label} üst ajan olarak bağlı değil: Motorlar bölümünden "Üst ajan için bağla".`}</div> : null}
      {eng?.managerCommands === "sandboxed" ? (
        <div className="hint set-hint-top8">
          {st.permission === "full"
            ? `${eng.label}: komut izin listesi uygulanmaz; tam izinde üst ajan komutları sınırsız çalıştırır.`
            : `${eng.label}: komut izin listesi uygulanmaz; üst ajan komutları kendi korumalı alanında çalıştırır.`}
        </div>
      ) : null}
      {eng?.managerNote ? <div className="hint set-hint-top8">{eng.managerNote}</div> : null}
      <div className="hint set-hint-top8">{"Projeyi okur, yol haritasını yazar, görevleri 1–6 zorlukla açar ve biten işleri inceler." + (eng ? " " + eng.label + " kullanım hakkınızdan harcar." : "")}</div>
      <Toggle label="Biten işleri otomatik incele" hint={"Görevler \"İnceleme\"ye düşünce üst ajan kendiliğinden bakar (en fazla 2 deneme)."} checked={st.autoReview} onChange={v => void save({ autoReview: v })} />
    </div>
  );
}

const PERMS: { id: Settings["permission"]; label: string; desc: string }[] = [
  { id: "edits", label: "Yalnız düzenleme", desc: "Claude ve Antigravity işçileri dosya düzenler, komut çalıştıramaz (npm, test gibi komut isteyen görev engellenir). Codex işçileri komutları kendi korumalı alanında çalıştırır." },
  { id: "sandbox", label: "Korumalı alan (önerilen)", desc: "Komutlar işletim sistemi kısıtlamalı bir alanda çalışır (agy --sandbox)." },
  { id: "full", label: "Tam izin", desc: "Her komutu sormadan çalıştırır. Tehlikeli: yalnızca güvendiğiniz projelerde." },
];

// Unsaved edits live outside the component because the view unmounts on every view switch (the old UI only hid it).
let draftRules: string | null = null;
let draftCmds: string | null = null;

export function WorkBox() {
  const { state } = useApp();
  const confirm = useConfirm();
  const save = useSave();
  const { engines } = useEngines();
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
  if (!state) return <Loading />;
  const st = state.settings;
  const eng = engines.find(e => e.id === st.manager.engine);
  const perm = PERMS.find(p => p.id === st.permission) ?? PERMS[1];
  const fallbackNote = permFallbackNote(engines, perm.id);

  const choosePerm = async (id: Settings["permission"]) => {
    if (id === st.permission) return;
    if (id === "full" && !await confirm({ title: "Tam izin", message: "Dikkat: tam izinde işçi ajanlar bilgisayarınızda istedikleri komutu çalıştırabilir. Yalnızca güvendiğiniz, git worktree kullanan projelerde açın. Devam edilsin mi?", confirmLabel: "Tam izni aç", danger: true })) return;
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
      <div className="set-cols">
        <div className="set-col">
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
          <Toggle label="Figma: üst ajan Figma araçlarını kullanabilsin"
            hint={eng?.figma ? "Üst ajana yalnızca Figma MCP sunucusunu verir (başka hiçbir MCP açılmaz) ve Claude Code içindeki mevcut Figma girişinizi kullanır. Figma araçları hesabınızdaki dosyaları değiştirebilir (örn. use_figma); yalnızca güvendiğiniz işlerde açın. İşçi ajanlara verilmez." : "Yalnız Figma destekleyen üst ajan motorunda (Claude Code)."}
            checked={!!st.managerFigma} disabled={!eng?.figma} onChange={v => void save({ managerFigma: v })} />

          <Field title="Ajan çalışma dili">
            <div className="set-below6">
              <select className="sel set-lang" aria-label="Ajan çalışma dili" value={st.language} onChange={e => void save({ language: e.target.value as typeof st.language })}>
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="hint set-hint-top6">Yol haritası, görev metinleri, notlar ve raporlar bu dilde yazılır. Dosya/sınıf adları için ayrıca proje kurallarına yazın (örn. İngilizce adlandırma).</div>
          </Field>

          <ThemeToggle />

          <Field title="Üst ajanın çalıştırabileceği komutlar">
            <div className="set-below6">
              <input className="inp set-full" value={cmds ?? st.managerCommands.join(", ")} onChange={e => setCmds(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={() => void saveCmds()} />
            </div>
            <div className="hint set-hint-top6">İnceleme sırasında derleme/test çalıştırmak için (virgülle ayırın). Bu programlar projenizin kodunu çalıştırabilir; yalnızca güvendiklerinizi bırakın.</div>
          </Field>
        </div>
        <div className="set-col">
          <div className={"set-field" + (st.permission === "full" ? " warnbox" : "")}>
            <b className="set-title">İzin modu</b>
            <div className="set-below6">
              <div className="seg set-wrap">
                {PERMS.map(p => <button key={p.id} type="button" className={st.permission === p.id ? "on" : ""} onClick={() => choosePerm(p.id)}>{p.label}</button>)}
              </div>
            </div>
            <div className="hint set-hint-top6">{perm.desc}</div>
            {fallbackNote ? <div className="hint set-hint-top6">{fallbackNote}</div> : null}
          </div>

          <Field title="Korumalı alan ek izinleri">
            <div className="hint set-hint-top6">Korumalı alanda ağ kapalıdır ve kullanıcı klasörleri gizlidir. Hazır olarak açık olanlar: NuGet, npm, PyPI, Go ve Cargo adresleri; .nuget, .dotnet, .templateengine ve npm önbelleği. Başka bir şey gerekirse buraya ekleyin: read_url(adres), read_file(yol), write_file(yol), command(komut).</div>
            <div className="set-below6">
              <textarea className="set-rules" placeholder="Her satıra bir kural, örn. read_url(github.com) veya write_file(D:/onbellek)" value={rules ?? (st.sandboxAllow ?? []).join("\n")} onChange={e => setRules(e.target.value)} />
            </div>
            <div className="set-below6"><button className="btn sm" onClick={() => void saveRules()}>Kuralları kaydet</button></div>
            {st.permission !== "sandbox" ? <div className="hint set-hint-top6">Şu an izin modu Korumalı alan değil; bu kurallar yalnızca Korumalı alanda kullanılır.</div> : null}
          </Field>
        </div>
      </div>
    </div>
  );
}
