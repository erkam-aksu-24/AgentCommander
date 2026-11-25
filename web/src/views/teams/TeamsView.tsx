import { useEffect, useState } from "react";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { BridgeDialog } from "./BridgeDialog";
import { TeamCard } from "./TeamCard";
import { TeamEditor } from "./TeamEditor";

export function TeamsView() {
  const { state } = useApp();
  // editing.team === null means a new team.
  const [editing, setEditing] = useState<{ team: Team | null } | null>(null);
  const [bridge, setBridge] = useState<{ a: string; b: string } | null>(null);

  // A deleted team closes whatever dialog was showing it.
  useEffect(() => {
    if (!state) return;
    if (editing?.team && !state.teams[editing.team.name]) setEditing(null);
    if (bridge && (!state.teams[bridge.a] || !state.teams[bridge.b])) setBridge(null);
  }, [state, editing, bridge]);

  if (!state) return null;
  const teams = Object.keys(state.teams).sort().map(n => state.teams[n]); // code-unit order, like the old UI
  return (
    <div className="scroll">
      <section className="view on">
        <div className="box">
          <div className="boxh">
            <h3>Takımlar</h3>
            <span className="sub">Backend, frontend gibi ayrı takımlar kurun: her takımın kendi projesi, becerileri ve talimatı olur. Takımlar sırayla ya da aynı anda çalışır; aralarındaki API sözleşmesini ve mesajlaşmayı ortak bir klasörden yürütürler.</span>
            <button className="btn pri" onClick={() => setEditing({ team: null })}>Yeni takım</button>
          </div>
        </div>
        <div className="teamlist">
          {teams.length
            ? teams.map(t => <TeamCard key={t.name} team={t} onEdit={team => setEditing({ team })} onBridge={(a, b) => setBridge({ a, b })} />)
            : <div className="empty">Henüz takım yok. Örneğin "backend" ve "frontend" kurun; frontend backend bitince başlasın ya da ikisi aynı anda çalışıp API sözleşmesini birlikte yazsın.</div>}
        </div>
        <Dialog open={!!editing} onClose={() => setEditing(null)}>
          {editing && <TeamEditor team={editing.team} onDone={() => setEditing(null)} />}
        </Dialog>
        <Dialog open={!!bridge} onClose={() => setBridge(null)}>
          {bridge && <BridgeDialog a={bridge.a} b={bridge.b} onClose={() => setBridge(null)} />}
        </Dialog>
      </section>
    </div>
  );
}
