import { LevelTable } from "./LevelTable";
import { MemoryBox } from "./MemoryBox";
import { ManagerBox } from "./SettingsBoxes";

/** Models tab: only the manager agent, the memory and the level → engine/model table. Everything else lives in Settings. */
export function ModelsView() {
  return (
    <div className="scroll">
      <section className="view on">
        <ManagerBox />
        <MemoryBox />
        <LevelTable />
      </section>
    </div>
  );
}
