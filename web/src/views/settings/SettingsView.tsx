import { EnginesBox } from "../models/EnginesBox";
import { LiveRuns } from "../models/LiveRuns";
import { WorkBox } from "../models/SettingsBoxes";
import { CleanupBox } from "./CleanupBox";

/** Settings page (gear in the top dock): engine connections, work/permission/language/theme options, clean-up and running jobs. */
export function SettingsView() {
  return (
    <div className="scroll">
      <section className="view on">
        <EnginesBox />
        <WorkBox />
        <CleanupBox />
        <LiveRuns />
      </section>
    </div>
  );
}
