import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { AgentProfile, ApiState } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { Dialog } from "../../components/Dialog";
import { profileList, profileUse } from "../../lib/profiles";
import { t } from "../../i18n";
import { ProfileEditor } from "./ProfileEditor";

export function ProfileCard({ state, profile: p, onEdit, onDelete }: { state: ApiState; profile: AgentProfile; onEdit: () => void; onDelete: () => void }) {
  const use = profileUse(state, p.name);
  return (
    <div className="box teamcard">
      <div className="tch">
        <div className="tct"><div className="tco">{p.engine + " · " + p.model}</div><h3>{p.name}</h3></div>
        {p.permission && <span className={"bd " + (p.permission === "full" ? "bad" : "")}>{t(`models.perm.${p.permission}.label`)}</span>}
      </div>
      {p.description ? <p className="tcl">{p.description}</p> : null}
      {p.instructions ? <p className="tci">{t("teams.card.instructions", { text: p.instructions })}</p> : null}
      <p className="tcm">
        {use.levels.length || use.teams.length
          ? [use.levels.length ? t("teams.profile.usedLevels", { levels: use.levels.join(", ") }) : "", use.teams.length ? t("teams.profile.usedTeams", { teams: use.teams.join(", ") }) : ""].filter(Boolean).join(" · ")
          : t("teams.profile.unused")}
      </p>
      {p.skills.length > 0 && <div className="tcs">{p.skills.map(k => <span key={k} className="bd">{k}</span>)}</div>}
      <div className="acts">
        <button className="btn sm" onClick={onEdit}>{t("teams.card.edit")}</button>
        <button className="btn sm bad" onClick={onDelete}>{t("teams.card.delete")}</button>
      </div>
    </div>
  );
}

/** Agent profiles: named engine + model + permission + skills + instructions, chosen by a level or a team. */
export function ProfilesBox() {
  const { state, act } = useApp();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<{ profile: AgentProfile | null } | null>(null);
  if (!state) return null;
  const list = profileList(state);
  const remove = async (p: AgentProfile) => {
    if (await confirm({ title: t("teams.profile.deleteTitle"), message: t("teams.profile.deleteMessage", { name: p.name }), confirmLabel: t("teams.card.deleteConfirm"), danger: true })) void act("/api/agent-profile/delete", { name: p.name });
  };
  return (
    <section className="pf-sec">
      <div className="pf-head">
        <div><h2>{t("teams.profile.heading")}</h2><p className="hint">{t("teams.profile.help")}</p></div>
        <button className="btn" onClick={() => setEditing({ profile: null })}>{t("teams.profile.new")}</button>
      </div>
      {list.length > 0 && (
        <div className="teamlist">
          {list.map(p => <ProfileCard key={p.name} state={state} profile={p} onEdit={() => setEditing({ profile: p })} onDelete={() => void remove(p)} />)}
        </div>
      )}
      <Dialog open={!!editing} onClose={() => setEditing(null)}>
        {editing && <ProfileEditor profile={editing.profile} onDone={() => setEditing(null)} />}
      </Dialog>
    </section>
  );
}
