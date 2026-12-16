import { useApp } from "../../api/AppState";
import { Loading } from "../../components/Loading";
import { useConfirm } from "../../components/Confirm";
import type { Team } from "../../api/types";
import { teamOrder, teamRunState, teamState, teamTasks } from "../../lib/teams";

export function TeamCard({ team, onEdit }: { team: Team; onEdit: (team: Team) => void }) {
  const { state, act } = useApp();
  const confirm = useConfirm();
  if (!state) return <Loading />;
  const tasks = teamTasks(state, team.name);
  const done = tasks.filter(t => t.status === "done").length;
  const rs = teamRunState(state, team);
  const order = teamOrder(state, team);
  const st = teamState(state, team);
  const head = "SIRA " + order + " · " + (team.startAfter.length ? "ŞU TAKIMLAR BİTİNCE BAŞLAR: " + team.startAfter.join(", ") : rs.label);
  return (
    <div className="box teamcard">
      <div className="tch">
        <div className="tct">
          <div className="tco">{head.toLocaleUpperCase("tr-TR")}</div>
          <h3>{team.name}</h3>
        </div>
        <span className={"bd " + rs.cls}><i className="dt" />{rs.label}</span>
      </div>
      <p className="tcl">{"Görev: " + (team.description || "—")}</p>
      {team.instructions ? <p className="tci">{"Talimat: " + team.instructions}</p> : null}
      <p className="tcm">
        {"Proje: " + (team.project || "—") + " · " + tasks.length + " görev (" + done + " bitti)"}
        {team.ownsApi ? " · API sözleşmesinin sahibi" : ""}
        {team.startAfter.length ? " · " + st.label : ""}
      </p>
      {team.skills.length > 0 && <div className="tcs">{team.skills.map(k => <span key={k} className="bd">{k}</span>)}</div>}
      <div className="acts">
        <button className="btn sm" onClick={() => onEdit(team)}>Düzenle</button>
        <button className="btn sm bad" onClick={async () => { if (await confirm({ title: "Takımı sil", message: team.name + " takımı silinsin mi? Görevleri silinmez, takımsız kalır.", confirmLabel: "Sil", danger: true })) void act("/api/team/delete", { name: team.name }); }}>Sil</button>
      </div>
    </div>
  );
}
