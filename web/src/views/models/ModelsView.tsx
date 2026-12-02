import { EnginesBox } from "./EnginesBox";
import { LevelTable } from "./LevelTable";
import { LiveRuns } from "./LiveRuns";
import { ManualAgents } from "./ManualAgents";
import { ManagerBox, WorkBox } from "./SettingsBoxes";

export function ModelsView() {
  return (
    <div className="scroll">
      <section className="view on">
        <EnginesBox />
        <div className="twocol">
          <ManagerBox />
          <WorkBox />
        </div>
        <LevelTable />
        <LiveRuns />
        <ManualAgents />
      </section>
    </div>
  );
}
