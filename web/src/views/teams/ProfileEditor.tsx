import { useState } from "react";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import type { AgentProfile } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { levelDefaultModel, stateBadge } from "../../lib/models";
import { profileForm, type ProfileForm } from "../../lib/profiles";
import { t } from "../../i18n";
import { ModelPicker } from "../models/ModelPicker";
import { SkillPicker } from "./SkillPicker";

export function ProfileEditor({ profile, onDone }: { profile: AgentProfile | null; onDone: () => void }) {
  const { state, act } = useApp();
  const { engines } = useEngines();
  const confirm = useConfirm();
  // Seeded once on open; polling never touches it.
  const [form, setForm] = useState<ProfileForm>(() => state ? profileForm(state, profile) : { name: "", description: "", engine: "", model: "", permission: "", instructions: "", skills: [] });
  const set = (patch: Partial<ProfileForm>) => setForm(f => ({ ...f, ...patch }));
  const eng = engines.find(e => e.id === form.engine);

  const choosePermission = async (permission: ProfileForm["permission"]) => {
    if (permission === "full" && !await confirm({ title: t("models.perm.full.label"), message: t("models.perm.fullConfirm"), confirmLabel: t("models.perm.fullConfirmLabel"), danger: true })) return;
    set({ permission });
  };
  const save = async () => {
    if (await act("/api/agent-profile", { ...form, name: form.name.trim() })) onDone();
  };

  return (
    <div className="teamed">
      <h2>{profile ? t("teams.profile.title", { name: profile.name }) : t("teams.profile.newTitle")}</h2>
      <h3>{t("teams.editor.nameTask")}</h3>
      <input className="inp" placeholder={t("teams.profile.namePlaceholder")} aria-label={t("teams.profile.name")} maxLength={40} readOnly={!!profile}
        value={form.name} onChange={e => set({ name: e.target.value })} />
      <div className="gap" />
      <input className="inp" placeholder={t("teams.profile.descPlaceholder")} aria-label={t("teams.profile.desc")} maxLength={300}
        value={form.description} onChange={e => set({ description: e.target.value })} />
      <h3>{t("teams.profile.model")}</h3>
      <div className="pf-model">
        <div className="seg">
          {engines.map(e => (
            <button key={e.id} type="button" className={form.engine === e.id ? "on" : ""} disabled={!e.models.length}
              title={e.state !== "ready" ? t("models.stateTitle", { label: e.label, state: stateBadge(e.state).text }) : undefined}
              onClick={() => { const m = levelDefaultModel(e, 3); if (form.engine !== e.id && m) set({ engine: e.id, model: m }); }}>
              {e.label}
            </button>
          ))}
        </div>
        <ModelPicker eng={eng} value={form.model} className="lv-model" effortTitle={t("teams.profile.effort")} onChange={model => set({ model })} />
      </div>
      <h3>{t("models.work.permission")}</h3>
      <select className="sel" value={form.permission} aria-label={t("models.work.permission")} onChange={e => void choosePermission(e.target.value as ProfileForm["permission"])}>
        <option value="">{t("teams.profile.permissionGeneral")}</option>
        <option value="edits">{t("models.perm.edits.label")}</option>
        <option value="sandbox">{t("models.perm.sandbox.label")}</option>
        <option value="full">{t("models.perm.full.label")}</option>
      </select>
      <h3>{t("teams.editor.instructionsHeading")}</h3>
      <textarea placeholder={t("teams.profile.instructionsPlaceholder")} aria-label={t("teams.editor.instructionsHeading")} maxLength={4000}
        value={form.instructions} onChange={e => set({ instructions: e.target.value })} />
      <h3>{t("teams.editor.skillsHeading")}</h3>
      <SkillPicker value={form.skills} onChange={skills => set({ skills })} />
      <div className="acts">
        <button className="btn pri" onClick={() => void save()}>{t("teams.editor.save")}</button>
        <button className="btn" onClick={onDone}>{t("teams.editor.cancel")}</button>
      </div>
    </div>
  );
}
