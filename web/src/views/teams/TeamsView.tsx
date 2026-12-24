import { useState } from "react";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import type { Team } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { PageActions } from "../../layout/PageActions";
import { teamBridges } from "../../lib/teams";
import { t } from "../../i18n";
import { BridgeDialog } from "./BridgeDialog";
import { ProfilesBox } from "./ProfilesBox";
import { TeamCard } from "./TeamCard";
import { TeamEditor } from "./TeamEditor";

export function TeamsView() {
  const { state } = useApp();
  // editing.team === null means a new team.
  const [editing, setEditing] = useState<{ team: Team | null } | null>(null);
  const [bridge, setBridge] = useState<{ a: string; b: string } | null>(null);

  // A deleted team closes whatever dialog was showing it.
  if (state && editing?.team && !state.teams[editing.team.name]) setEditing(null);
  if (state && bridge && (!state.teams[bridge.a] || !state.teams[bridge.b])) setBridge(null);

  if (!state) return <Loading />;
  const teams = Object.keys(state.teams).sort().map(n => state.teams[n]!); // code-unit order, like the old UI
  const bridges = teamBridges(state);
  return (
    <div className="scroll">
      <section className="view on">
        <PageActions>
          <button className="btn pri" title={t("teams.view.newTitle")} onClick={() => setEditing({ team: null })}>{t("teams.view.newTeam")}</button>
        </PageActions>
        <div className="teamlist">
          {teams.length
            ? teams.map(t => <TeamCard key={t.name} team={t} onEdit={team => setEditing({ team })} />)
            : <div className="empty">{t("teams.view.empty")}</div>}
        </div>
        {teams.length > 1 && (
          <div className="box bridges">
            <div className="boxh"><h3>{t("teams.view.bridgesHeading")}</h3></div>
            {bridges.length
              ? bridges.map(([a, b]) => (
                <div className="brow" key={a + "|" + b}>
                  <div>
                    <div className="brt">{t("teams.view.bridge", { a, b })}</div>
                    <div className="brs">{t("teams.view.bridgeSub")}</div>
                  </div>
                  <button className="btn sm pri" onClick={() => setBridge({ a, b })}>{t("teams.view.bridgeView")}</button>
                </div>
              ))
              : <div className="empty">{t("teams.view.noBridges")}</div>}
          </div>
        )}
        <ProfilesBox />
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
