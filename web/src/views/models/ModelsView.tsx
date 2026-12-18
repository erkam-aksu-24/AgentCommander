import { LevelTable } from "./LevelTable";
import { ManagerBox } from "./SettingsBoxes";

/** Models tab: only the manager agent and the level → engine/model table. Everything else lives in Settings. */
export function ModelsView() {
  return (
    <div className="scroll">
      <section className="view on">
        <ManagerBox />
        <LevelTable />
      </section>
    </div>
  );
}
