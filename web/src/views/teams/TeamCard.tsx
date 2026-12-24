import { useApp } from "../../api/AppState";
import { Loading } from "../../components/Loading";
import { useConfirm } from "../../components/Confirm";
import type { Team } from "../../api/types";
import { teamOrder, teamRunState, teamState, teamTasks } from "../../lib/teams";
import { localeTag, t } from "../../i18n";

export function TeamCard({ team, onEdit }: { team: Team; onEdit: (team: Team) => void }) {
  const { state, act } = useApp();
  const confirm = useConfirm();
  if (!state) return <Loading />;
  const tasks = teamTasks(state, team.name);
  const done = tasks.filter(x => x.status === "done").length;
  const rs = teamRunState(state, team);
  const order = teamOrder(state, team);
  const st = teamState(state, team);
  const head = t("teams.card.head", { order, rest: team.startAfter.length ? t("teams.card.startAfter", { teams: team.startAfter.join(", ") }) : rs.label });
  return (
    <div className="box teamcard">
      <div className="tch">
        <div className="tct">
          <div className="tco">{head.toLocaleUpperCase(localeTag())}</div>
          <h3>{team.name}</h3>
        </div>
        <span className={"bd " + rs.cls}><i className="dt" />{rs.label}</span>
      </div>
      <p className="tcl">{t("teams.card.task", { text: team.description || "—" })}</p>
      {team.instructions ? <p className="tci">{t("teams.card.instructions", { text: team.instructions })}</p> : null}
      <p className="tcm">
        {t("teams.card.meta", { project: team.project || "—", count: tasks.length, done })}
        {team.profile ? t("teams.card.profile", { name: team.profile }) : ""}
        {team.ownsApi ? t("teams.card.ownsApi") : ""}
        {team.startAfter.length ? " · " + st.label : ""}
      </p>
      {team.skills.length > 0 && <div className="tcs">{team.skills.map(k => <span key={k} className="bd">{k}</span>)}</div>}
      <div className="acts">
        <button className="btn sm" onClick={() => onEdit(team)}>{t("teams.card.edit")}</button>
        <button className="btn sm bad" onClick={async () => { if (await confirm({ title: t("teams.card.deleteTitle"), message: t("teams.card.deleteMessage", { name: team.name }), confirmLabel: t("teams.card.deleteConfirm"), danger: true })) void act("/api/team/delete", { name: team.name }); }}>{t("teams.card.delete")}</button>
      </div>
    </div>
  );
}
