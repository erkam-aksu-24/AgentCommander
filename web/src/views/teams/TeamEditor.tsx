import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { validProjectFilter } from "../../lib/derive";
import { matchSkills, selectedKb, skillKb, teamSaveBody, type TeamForm } from "../../lib/teams";
import { t } from "../../i18n";

const EMPTY = { name: "", description: "", project: "", instructions: "", skills: [] as string[], startAfter: [] as string[], talksTo: [] as string[], ownsApi: false };

const toggle = (list: string[], n: string, on: boolean): string[] =>
  on ? (list.includes(n) ? list : [...list, n]) : list.filter(x => x !== n);

export function TeamEditor({ team, onDone }: { team: Team | null; onDone: () => void }) {
  const { state, act } = useApp();
  // Seeded once on open; polling never touches these.
  const [form, setForm] = useState((): TeamForm => {
    const src = team ?? EMPTY;
    return {
      // A deleted project has no <option>; start from "" like the old UI.
      name: src.name, description: src.description ?? "", project: state ? validProjectFilter(state, src.project ?? "") : "", instructions: src.instructions ?? "",
      skills: [...src.skills], startAfter: [...src.startAfter], talksTo: [...src.talksTo], ownsApi: !!src.ownsApi,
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
      : <span className="empty">{t("teams.editor.noOtherTeams")}</span>;

  return (
    <div className="teamed">
      <h2>{isNew ? t("teams.editor.newTitle") : t("teams.editor.title", { name: team.name })}</h2>
      <h3>{t("teams.editor.nameTask")}</h3>
      <input className="inp" placeholder={t("teams.editor.namePlaceholder")} maxLength={40} readOnly={!isNew}
        value={form.name} onChange={e => set({ name: e.target.value })} />
      <div className="gap" />
      <input className="inp" placeholder={t("teams.editor.descPlaceholder")} maxLength={300}
        value={form.description} onChange={e => set({ description: e.target.value })} />
      <div className="gap" />
      <select className="sel" value={form.project} onChange={e => set({ project: e.target.value })}>
        <option value="">{t("teams.editor.projectNone")}</option>
        {projects.map(n => <option key={n} value={n}>{t("teams.editor.project", { name: n })}</option>)}
      </select>
      <h3>{t("teams.editor.instructionsHeading")}</h3>
      <textarea placeholder={t("teams.editor.instructionsPlaceholder")}
        value={form.instructions} onChange={e => set({ instructions: e.target.value })} />
      <h3>{t("teams.editor.orderHeading")}</h3>
      <div className="meta">{t("teams.editor.orderHelp")}</div>
      <div className="row top">{checks("startAfter")}</div>
      <h3>{t("teams.editor.commHeading")}</h3>
      <div className="meta">{t("teams.editor.commHelp")}</div>
      <div className="row top">{checks("talksTo")}</div>
      <label className="chk own">
        <input type="checkbox" checked={form.ownsApi} onChange={e => set({ ownsApi: e.target.checked })} />
        {t("teams.editor.ownsApi")}
      </label>
      <h3>{t("teams.editor.skillsHeading")}</h3>
      <div className="row bottom">
        <input className="inp search" placeholder={t("teams.editor.searchPlaceholder")} value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn sm" onClick={() => setVisible(true)}>{t("teams.editor.selectVisible")}</button>
        <button className="btn sm" onClick={() => setVisible(false)}>{t("teams.editor.clearVisible")}</button>
      </div>
      <div className="meta info">
        {t("teams.editor.selectedInfo", { count: sel.size, kb: selectedKb(skills, form.skills), matched: ms.length })}
      </div>
      <div className="skills">
        {ms.length
          ? ms.slice(0, 100).map(k => (
              <label key={k.name} className="chk skill">
                <input type="checkbox" checked={sel.has(k.name)} onChange={e => set({ skills: toggle(form.skills, k.name, e.target.checked) })} />
                <span>
                  <b>{k.name + " "}</b>
                  <span className="bd">{t("teams.editor.kb", { kb: skillKb(k.size) })}</span>
                  <div className="hint">{(k.description ?? "").slice(0, 140)}</div>
                </span>
              </label>
            ))
          : <div className="empty">{t("teams.editor.noMatch")}</div>}
      </div>
      <div className="acts">
        <button className="btn pri" onClick={save}>{t("teams.editor.save")}</button>
        <button className="btn" onClick={onDone}>{t("teams.editor.cancel")}</button>
      </div>
    </div>
  );
}
