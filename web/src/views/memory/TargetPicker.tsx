import type { RuleTarget } from "../../api/types";
import { t } from "../../i18n";
import { LEVEL_NAMES } from "../../lib/board";
import { targetChoice, toggleLevel, type TargetChoice } from "../../lib/memory";

const LEVELS = [1, 2, 3, 4, 5, 6];
const START: Record<TargetChoice, RuleTarget | undefined> = { all: undefined, manager: { role: "manager" }, worker: { role: "worker" }, levels: { role: "worker", levels: [] } };

/** Whom a rule is for: everyone, the manager, the workers, or workers with a task of some levels. */
export function TargetPicker({ value, onChange }: { value: RuleTarget | undefined; onChange(v: RuleTarget | undefined): void }) {
  const choice = targetChoice(value);
  return (
    <div className="row memtarget">
      <span className="hint">{t("memory.target.label")}</span>
      <select className="sel" aria-label={t("memory.target.label")} value={choice} onChange={e => onChange(START[e.target.value as TargetChoice])}>
        {(["all", "manager", "worker", "levels"] as const).map(c => <option key={c} value={c}>{t(`memory.target.${c}`)}</option>)}
      </select>
      {choice === "levels" ? LEVELS.map(n => (
        <label key={n} className="chk" title={LEVEL_NAMES[n]}>
          <input type="checkbox" checked={!!value?.levels?.includes(n)} onChange={() => onChange(toggleLevel(value, n))} />{n}
        </label>
      )) : null}
    </div>
  );
}
