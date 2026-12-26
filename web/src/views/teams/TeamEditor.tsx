import { useState } from "react";
import { isArchived } from "../../../../src/projects";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { profileList } from "../../lib/profiles";
import { teamSaveBody, type TeamForm } from "../../lib/teams";
import { t } from "../../i18n";
import { SkillPicker } from "./SkillPicker";

const EMPTY = { name: "", profile: "", description: "", project: "", instructions: "", skills: [] as string[], startAfter: [] as string[], talksTo: [] as string[], ownsApi: false };

const toggle = (list: string[], n: string, on: boolean): string[] =>
  on ? (list.includes(n) ? list : [...list, n]) : list.filter(x => x !== n);

export function TeamEditor({ team, onDone }: { team: Team | null; onDone: () => void }) {
  const { state, act } = useApp();
  // Seeded once on open; polling never touches these.
  const [form, setForm] = useState((): TeamForm => {
    const src = team ?? EMPTY;
    return {
      // A deleted project has no <option>; start from "" like the old UI. An archived one stays, so saving keeps it.
      name: src.name, description: src.description ?? "", project: src.project && state && Object.hasOwn(state.projects, src.project) ? src.project : "", instructions: src.instructions ?? "", profile: src.profile ?? "",
      skills: [...src.skills], startAfter: [...src.startAfter], talksTo: [...src.talksTo], ownsApi: !!src.ownsApi,
    };
  });
  const isNew = !team;
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }));

  // Active projects, plus an archived one only when this team already has it.
  const projects = Object.keys(state?.projects ?? {}).filter(n => !isArchived(state!.projects, n) || n === team?.project || n === form.project);
  const others = Object.keys(state?.teams ?? {}).filter(n => n !== team?.name).sort();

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
      {state && (profileList(state).length > 0 || form.profile) ? (
        <>
          <div className="gap" />
          <select className="sel" value={form.profile} aria-label={t("teams.editor.profileLabel")} onChange={e => set({ profile: e.target.value })}>
            <option value="">{t("teams.editor.profileNone")}</option>
            {profileList(state).map(p => <option key={p.name} value={p.name}>{t("teams.editor.profile", { name: p.name })}</option>)}
          </select>
        </>
      ) : null}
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
      <SkillPicker value={form.skills} onChange={skills => set({ skills })} />
      <div className="acts">
        <button className="btn pri" onClick={save}>{t("teams.editor.save")}</button>
        <button className="btn" onClick={onDone}>{t("teams.editor.cancel")}</button>
      </div>
    </div>
  );
}
