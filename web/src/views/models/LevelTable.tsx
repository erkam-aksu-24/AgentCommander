import { Fragment, useState } from "react";
import { useApp } from "../../api/AppState";
import { Loading } from "../../components/Loading";
import { useToast } from "../../components/Toast";
import { useEngines } from "../../api/useEngines";
import { Dialog } from "../../components/Dialog";
import { LEVEL_NAMES } from "../../lib/board";
import { LEVEL_DESCRIPTIONS, fallbackButtonTitle, fallbackDefaultModel, levelDefaultModel, slotQuotaKey, levelSkillInfo, levelUsage, nextLevels, stateBadge } from "../../lib/models";
import { matchSkills, skillKb } from "../../lib/teams";
import { ModelPicker } from "./ModelPicker";

const LEVELS = [1, 2, 3, 4, 5, 6];

export function LevelTable() {
  const { state, act } = useApp();
  const toast = useToast();
  const { engines } = useEngines();
  const [skillsLevel, setSkillsLevel] = useState<number | null>(null);
  if (!state) return <Loading />;

  async function save(level: number, engine: string, model: string) {
    const r = await act("/api/settings", { team: { [String(level)]: { engine, model } } });
    if (r?.warning) toast(String(r.warning), { tone: "warn" });
  }

  async function saveFallback(level: number, slot: { engine: string; model: string } | null) {
    const r = await act("/api/settings", { fallback: { [String(level)]: slot } });
    if (r?.warning) toast(String(r.warning), { tone: "warn" });
  }

  return (
    <div className="box">
      <div className="boxh">
        <h3>Zorluk → ajan eşleşmesi</h3>
        <span className="sub">Üst ajan her göreve 1–6 arası zorluk yazar; o seviyedeki işi burada seçtiğiniz model yapar. Motorun kotası/limiti dolarsa ya da girişi düşerse görev "Yedek" satırındaki motorla yeniden çalışır. Değişiklikler anında kaydedilir.</span>
      </div>
      {engines.filter(e => e.state === "ready" && !e.models.length).map(e => (
        <div className="hint lv-warn" key={e.id}>{e.label + ": Model listesi alınamadı."}</div>
      ))}
      <div>
        {LEVELS.map(lv => {
          const slot = state.settings.team[String(lv)] ?? { engine: "agy", model: "" };
          const use = levelUsage(state, lv);
          const curEng = engines.find(e => e.id === slot.engine);
          const fb = state.settings.fallback?.[String(lv)] ?? null;
          const fbEng = fb ? engines.find(e => e.id === fb.engine) : undefined;
          return (
            <Fragment key={lv}>
            <div className="tm-row">
              <div className={"lvbadge lv-" + lv}>{lv}</div>
              <div className="nm">
                <b>{LEVEL_NAMES[lv]}</b><span>{LEVEL_DESCRIPTIONS[lv]}</span>
                <div className="use lv-meta" title="Bu seviyedeki görevler">
                  {use.open + " açık / " + use.total + " toplam"}
                  <button type="button" className="btn sm" title="Bu seviyedeki işçilerin her görevde okuyacağı beceriler"
                    onClick={() => setSkillsLevel(lv)}>{"Beceri (" + use.skills + ")"}</button>
                </div>
              </div>
              <div className="seg">
                {engines.map(e => (
                  <button key={e.id} type="button" className={slot.engine === e.id ? "on" : ""} disabled={!e.models.length}
                    title={e.state !== "ready" ? e.label + ": " + stateBadge(e.state).text : !e.models.length ? e.label + ": Model listesi alınamadı." : undefined}
                    onClick={() => { const m = levelDefaultModel(e, lv); if (slot.engine !== e.id && m) void save(lv, e.id, m); }}>
                    {e.label}
                  </button>
                ))}
                {!curEng && <button type="button" className="on" disabled>{slot.engine}</button>}
              </div>
              <ModelPicker eng={curEng} value={slot.model} className="lv-model"
                effortTitle="Bu seviyedeki işçinin eforu" onChange={m => void save(lv, slot.engine, m)} />
            </div>
            <div className="tm-fb" title="Kota/limit veya giriş hatasında bu seviyenin görevlerini devralır">
              <div />
              <div className="nm">
                <span>Yedek</span>
                {fb && slotQuotaKey(engines, fb) === slotQuotaKey(engines, slot) && <div className="use lv-warn">birincille aynı sağlayıcı: devre dışı</div>}
              </div>
              <div className="seg">
                <button type="button" className={fb ? "" : "on"} onClick={() => { if (fb) void saveFallback(lv, null); }}>Yok</button>
                {engines.map(e => {
                  const m = fallbackDefaultModel(e, slot, engines, lv);
                  return (
                    <button key={e.id} type="button" className={fb?.engine === e.id ? "on" : ""} disabled={m === undefined}
                      title={fallbackButtonTitle(e, slot, engines, lv)}
                      onClick={() => { if (fb?.engine !== e.id && m) void saveFallback(lv, { engine: e.id, model: m }); }}>
                      {e.label}
                    </button>
                  );
                })}
                {fb && !fbEng && <button type="button" className="on" disabled>{fb.engine}</button>}
              </div>
              {fb ? <ModelPicker eng={fbEng} value={fb.model} className="lv-model"
                effortTitle="Yedek işçinin eforu" onChange={m => void saveFallback(lv, { engine: fb.engine, model: m })} /> : <div />}
            </div>
            </Fragment>
          );
        })}
      </div>
      <Dialog open={skillsLevel !== null} onClose={() => setSkillsLevel(null)}>
        {skillsLevel !== null && <LevelSkillsDialog level={skillsLevel} onClose={() => setSkillsLevel(null)} />}
      </Dialog>
    </div>
  );
}

function LevelSkillsDialog({ level, onClose }: { level: number; onClose: () => void }) {
  const { state, act } = useApp();
  const toast = useToast();
  const [q, setQ] = useState("");
  if (!state) return <Loading />;
  const info = levelSkillInfo(state, level);
  const shown = matchSkills(state.skills, q).slice(0, 80);
  return (
    <div className="lvskills">
      <h2>{"Seviye " + level + " becerileri"}</h2>
      <div className="meta info">
        {"Seviye " + level + " (" + LEVEL_NAMES[level] + ") işçileri her görevde şunları okur: " + info.applied + " bu seviyeye atanmış + " + info.globals + " tüm ajanlara uygulanan = " + info.kb + " KB. Görev becerileriyle birlikte istem sınırı yaklaşık 14 KB." + (info.over ? " ⚠ Sınırı aşıyor; fazlası kırpılır." : "")}
      </div>
      <input className="inp search" placeholder="Becerilerde ara…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="skills">
        {shown.length
          ? shown.map(k => (
              <label key={k.name} className="chk skill">
                <input type="checkbox" checked={(k.levels ?? []).includes(level)}
                  onChange={e => void act("/api/skill/targets", { name: k.name, global: k.global, manager: !!k.manager, levels: nextLevels(k.levels, level, e.target.checked) }, { quiet: true })} />
                <span>
                  <b>{k.name + " "}</b>
                  <span className="bd">{skillKb(k.size) + " KB"}</span>
                  <div className="hint">{(k.description ?? "").slice(0, 140)}</div>
                </span>
              </label>
            ))
          : <div className="empty">Eşleşen beceri yok.</div>}
      </div>
      <div className="acts"><button className="btn" onClick={onClose}>Kapat</button></div>
    </div>
  );
}
