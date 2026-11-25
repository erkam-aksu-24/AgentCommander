import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { StatusBar } from "../../components/StatusBar";
import { teamPeers, teamState, teamTasks } from "../../lib/teams";

export function TeamCard({ team, onEdit, onBridge }: {
  team: Team;
  onEdit: (team: Team) => void;
  onBridge: (a: string, b: string) => void;
}) {
  const { state, act } = useApp();
  if (!state) return null;
  const tasks = teamTasks(state, team.name);
  const done = tasks.filter(t => t.status === "done").length;
  const st = teamState(state, team);
  const peers = teamPeers(state, team);
  return (
    <div className="box teamcard">
      <div className="boxh"><h3>{team.name}</h3><span className="sub">{team.description || ""}</span><span className={"bd" + (st.cls ? " " + st.cls : "")}>{st.label}</span></div>
      <div className="meta">Proje: <b>{team.project || "—"}</b> · Görev: <b>{tasks.length + " (" + done + " bitti)"}</b> · Beceri: <b>{String(team.skills.length)}</b>{team.ownsApi ? " · API sözleşmesinin sahibi" : ""}</div>
      {tasks.length > 0 && <StatusBar tasks={tasks} />}
      {team.startAfter.length > 0 && <div className="meta after">Şu takımlar bitince başlar: <b>{team.startAfter.join(", ")}</b></div>}
      {peers.length > 0 && (
        <div className="row peers">
          <span className="meta">Haberleşir:</span>
          {peers.map(p => <button key={p} className="btn sm" onClick={() => onBridge(team.name, p)}>{p + " · API ve yazışma"}</button>)}
        </div>
      )}
      <div className="acts">
        <button className="btn" onClick={() => onEdit(team)}>Düzenle</button>
        <button className="btn" onClick={() => { if (confirm(team.name + " takımı silinsin mi? Görevleri silinmez, takımsız kalır.")) void act("/api/team/delete", { name: team.name }); }}>Sil</button>
      </div>
    </div>
  );
}
