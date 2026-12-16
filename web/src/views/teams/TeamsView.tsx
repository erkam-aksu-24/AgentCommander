import { useEffect, useState } from "react";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { PageActions } from "../../layout/PageActions";
import { teamBridges } from "../../lib/teams";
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

  if (!state) return <Loading />;
  const teams = Object.keys(state.teams).sort().map(n => state.teams[n]!); // code-unit order, like the old UI
  const bridges = teamBridges(state);
  return (
    <div className="scroll">
      <section className="view on">
        <PageActions>
          <button className="btn pri" title="Backend, frontend gibi ayrı takımlar: her takımın kendi projesi, becerileri ve talimatı olur" onClick={() => setEditing({ team: null })}>Yeni takım</button>
        </PageActions>
        <div className="teamlist">
          {teams.length
            ? teams.map(t => <TeamCard key={t.name} team={t} onEdit={team => setEditing({ team })} />)
            : <div className="empty">Henüz takım yok. Örneğin "backend" ve "frontend" kurun; frontend backend bitince başlasın ya da ikisi aynı anda çalışıp API sözleşmesini birlikte yazsın.</div>}
        </div>
        {teams.length > 1 && (
          <div className="box bridges">
            <div className="boxh"><h3>Takımlar arası köprüler ve sözleşmeler</h3></div>
            {bridges.length
              ? bridges.map(([a, b]) => (
                <div className="brow" key={a + "|" + b}>
                  <div>
                    <div className="brt">{"Köprü: " + a + " ↔ " + b}</div>
                    <div className="brs">Ortak klasör: API.md sözleşmesi ve CHANNEL.md yazışması</div>
                  </div>
                  <button className="btn sm pri" onClick={() => setBridge({ a, b })}>API.md ve CHANNEL.md görüntüle</button>
                </div>
              ))
              : <div className="empty">Haberleşen takım yok. Bir takımı düzenleyip "Haberleşir" alanından diğerini seçin.</div>}
          </div>
        )}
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
