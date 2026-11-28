import { useState } from "react";
import { useApp } from "../../api/AppState";
import { useModelCatalog } from "../../api/useModelCatalog";
import { Dialog } from "../../components/Dialog";
import { LEVEL_NAMES } from "../../lib/board";
import { DEF_AGY, EFFORT_OPTIONS, LEVEL_DESCRIPTIONS, claudeBaseOptions, claudeLabel, defaultModel, joinClaude, levelModelOptions, levelSkillInfo, levelUsage, nextLevels, splitAlias } from "../../lib/models";
import { matchSkills, skillKb } from "../../lib/teams";

const LEVELS = [1, 2, 3, 4, 5, 6];
type Engine = "agy" | "claude";

export function LevelTable() {
  const { state, act } = useApp();
  const cat = useModelCatalog();
  const [skillsLevel, setSkillsLevel] = useState<number | null>(null);
  if (!state) return null;

  async function save(level: number, engine: Engine, model: string) {
    const r = await act("/api/settings", { team: { [String(level)]: { engine, model } } });
    if (r?.warning) alert(r.warning);
  }

  return (
    <div className="box">
      <div className="boxh">
        <h3>Zorluk → ajan</h3>
        <span className="sub">Üst ajan her göreve 1–6 arası zorluk yazar; o seviyedeki işi burada seçtiğiniz model yapar. Değişiklikler anında kaydedilir.</span>
      </div>
      <div>
        {cat.loaded && cat.agy.length === 0 && (
          <div className="warnbox lv-warn">Antigravity model listesi alınamadı: agy kurulu ve giriş yapılmış mı? Terminalde agy models deneyin. Claude modelleri yine seçilebilir.</div>
        )}
        {LEVELS.map(lv => {
          const slot = state.settings.team[String(lv)] ?? { engine: "agy" as const, model: DEF_AGY[lv] };
          const use = levelUsage(state, lv);
          const opts = levelModelOptions(slot.engine, slot.model, cat.agy, cat.claude);
          return (
            <div className="tm-row" key={lv}>
              <div className={"lvbadge lv-" + lv}>{lv}</div>
              <div className="nm"><b>{LEVEL_NAMES[lv]}</b><span>{LEVEL_DESCRIPTIONS[lv]}</span></div>
              <div className="seg">
                {(["agy", "claude"] as const).map(e => (
                  <button key={e} type="button" className={slot.engine === e ? "on" : ""}
                    onClick={() => { if (slot.engine !== e) void save(lv, e, defaultModel(e, lv, cat.agy)); }}>
                    {e === "agy" ? "Antigravity" : "Claude"}
                  </button>
                ))}
              </div>
              {slot.engine === "claude" ? (() => {
                const { base, effort } = splitAlias(slot.model);
                return (
                  <div className="lv-model">
                    <select className="sel" value={base} onChange={e => void save(lv, "claude", joinClaude(e.target.value, effort))}>
                      {claudeBaseOptions(cat.claude, slot.model).map(b => <option key={b} value={b}>{claudeLabel(b)}</option>)}
                    </select>
                    <select className="sel" value={effort} title="Bu seviyedeki Claude işçisinin eforu" onChange={e => void save(lv, "claude", joinClaude(base, e.target.value))}>
                      {EFFORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>
                );
              })() : (
                <select className="sel" value={slot.model} onChange={e => void save(lv, slot.engine, e.target.value)}>
                  {opts.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
              <div className="use" title="Bu seviyedeki görevler">
                {use.open + " açık / " + use.total + " toplam"}
                <div>
                  <button type="button" className="btn sm lv-skillbtn" title="Bu seviyedeki işçilerin her görevde okuyacağı beceriler"
                    onClick={() => setSkillsLevel(lv)}>{"Beceri (" + use.skills + ")"}</button>
                </div>
              </div>
            </div>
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
  const [q, setQ] = useState("");
  if (!state) return null;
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
