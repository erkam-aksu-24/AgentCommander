import { EnginesBox } from "./EnginesBox";
import { LevelTable } from "./LevelTable";
import { LiveRuns } from "./LiveRuns";
import { ManagerBox, WorkBox } from "./SettingsBoxes";

export function ModelsView() {
  return (
    <div className="scroll">
      <section className="view on">
        <div className="models-top">
          <EnginesBox />
          <ManagerBox />
        </div>
        <WorkBox />
        <LevelTable />
        <LiveRuns />
      </section>
    </div>
  );
}
