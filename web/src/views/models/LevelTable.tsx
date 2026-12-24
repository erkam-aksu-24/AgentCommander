import { Fragment, useState } from "react";
import { useApp } from "../../api/AppState";
import { Loading } from "../../components/Loading";
import { useToast } from "../../components/Toast";
import { useEngines } from "../../api/useEngines";
import { Dialog } from "../../components/Dialog";
import { LEVEL_NAMES } from "../../lib/board";
import { LEVEL_DESCRIPTIONS, fallbackButtonTitle, fallbackDefaultModel, levelDefaultModel, slotQuotaKey, levelSkillInfo, levelUsage, nextLevels, stateBadge } from "../../lib/models";
import { levelSlot } from "../../../../src/profiles";
import type { TeamSlot } from "../../../../src/store";
import { profileList } from "../../lib/profiles";
import { matchSkills, skillKb } from "../../lib/teams";
import { t } from "../../i18n";
import { ModelPicker } from "./ModelPicker";

const LEVELS = [1, 2, 3, 4, 5, 6];

export function LevelTable() {
  const { state, act } = useApp();
  const toast = useToast();
  const { engines } = useEngines();
  const [skillsLevel, setSkillsLevel] = useState<number | null>(null);
  if (!state) return <Loading />;
  const profiles = profileList(state);

  async function saveProfile(level: number, name: string) {
    const slot = state?.settings.team[String(level)];
    if (name) await act("/api/settings", { team: { [String(level)]: { profile: name } } });
    else if (slot) await save(level, slot.engine, slot.model); // back to the level's own model
  }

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
        <h3>{t("models.levels.title")}</h3>
        <span className="sub">{t("models.levels.sub")}</span>
      </div>
      {engines.filter(e => e.state === "ready" && !e.models.length).map(e => (
        <div className="hint lv-warn" key={e.id}>{t("models.modelListFailed", { label: e.label })}</div>
      ))}
      <div>
        {LEVELS.map(lv => {
          const slot: TeamSlot = levelSlot(state.settings, lv) ?? { engine: "agy", model: "" };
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
                <div className="use lv-meta" title={t("models.levels.tasksTitle")}>
                  {t("models.levels.openTotal", { open: use.open, total: use.total })}
                  <button type="button" className="btn sm" title={t("models.levels.skillsTitle")}
                    onClick={() => setSkillsLevel(lv)}>{t("models.levels.skillsBtn", { n: use.skills })}</button>
                  {profiles.length > 0 && (
                    <select className="sel lv-prof" value={slot.profile ?? ""} title={t("models.levels.profileTitle")} aria-label={t("models.levels.profileFor", { level: lv })} onChange={e => void saveProfile(lv, e.target.value)}>
                      <option value="">{t("models.levels.profileNone")}</option>
                      {profiles.map(p => <option key={p.name} value={p.name}>{t("models.levels.profile", { name: p.name })}</option>)}
                    </select>
                  )}
                </div>
              </div>
              <div className="seg" title={slot.profile ? t("models.levels.fromProfile") : undefined}>
                {engines.map(e => (
                  <button key={e.id} type="button" className={slot.engine === e.id ? "on" : ""} disabled={!e.models.length || !!slot.profile}
                    title={e.state !== "ready" ? t("models.stateTitle", { label: e.label, state: stateBadge(e.state).text }) : !e.models.length ? t("models.modelListFailed", { label: e.label }) : undefined}
                    onClick={() => { const m = levelDefaultModel(e, lv); if (slot.engine !== e.id && m) void save(lv, e.id, m); }}>
                    {e.label}
                  </button>
                ))}
                {!curEng && <button type="button" className="on" disabled>{slot.engine}</button>}
              </div>
              <ModelPicker eng={slot.profile ? undefined : curEng} value={slot.model} className="lv-model"
                effortTitle={t("models.levels.effortTitle")} onChange={m => void save(lv, slot.engine, m)} />
            </div>
            <div className="tm-fb" title={t("models.levels.fallbackTitle")}>
              <div />
              <div className="nm">
                <span>{t("models.levels.fallback")}</span>
                {fb && slotQuotaKey(engines, fb) === slotQuotaKey(engines, slot) && <div className="use lv-warn">{t("models.levels.fallbackSame")}</div>}
              </div>
              <div className="seg">
                <button type="button" className={fb ? "" : "on"} onClick={() => { if (fb) void saveFallback(lv, null); }}>{t("models.levels.none")}</button>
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
                effortTitle={t("models.levels.fallbackEffortTitle")} onChange={m => void saveFallback(lv, { engine: fb.engine, model: m })} /> : <div />}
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
  const [q, setQ] = useState("");
  if (!state) return <Loading />;
  const info = levelSkillInfo(state, level);
  const shown = matchSkills(state.skills, q).slice(0, 80);
  return (
    <div className="lvskills">
      <h2>{t("models.levelSkills.title", { level })}</h2>
      <div className="meta info">
        {t("models.levelSkills.info", { level, name: LEVEL_NAMES[level], applied: info.applied, globals: info.globals, kb: info.kb }) + (info.over ? t("models.levelSkills.over") : "")}
      </div>
      <input className="inp search" placeholder={t("models.levelSkills.search")} value={q} onChange={e => setQ(e.target.value)} />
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
          : <div className="empty">{t("models.levelSkills.empty")}</div>}
      </div>
      <div className="acts"><button className="btn" onClick={onClose}>{t("models.levelSkills.close")}</button></div>
    </div>
  );
}
