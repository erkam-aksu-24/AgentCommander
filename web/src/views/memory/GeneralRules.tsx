import type { Replacement } from "../../../../src/memory-config";
import { useApp } from "../../api/AppState";
import type { Memory } from "../../api/types";
import { t } from "../../i18n";
import { generalUse, replacementText } from "../../lib/memory";
import { RuleBadges } from "./RuleBadges";

/** The general rules as they apply in one project: which ones a rule of the project takes the place of, and a way to do that. */
export function GeneralRules({ rules, replacedBy, project, onReplace, onChanged }: {
  rules: Memory[]; replacedBy: Record<number, Replacement[]>; project: string; onReplace(rule: Memory): void; onChanged(): void;
}) {
  const { act } = useApp();
  const move = async (id: number) => { if (await act("/api/memory/scope", { id, project })) onChanged(); };
  return (
    <div className="box">
      <div className="boxh"><h3>{t("memory.rules.title")}</h3><span className="sub">{generalUse(rules)}</span></div>
      {rules.length ? (
        <ul className="memlist">
          {rules.map(m => {
            const by = replacedBy[m.id];
            return (
              <li key={m.id} className="memrec">
                <div className={"memtext" + (by?.some(r => !r.target) ? " off" : "")}>{m.text}</div>
                <div className="row">
                  <RuleBadges rule={m} />
                  {by ? <span className="bdg warn">{t("memory.rules.replacedBy", { ids: by.map(replacementText).join(", ") })}</span> : null}
                  <span className="memid">#{m.id}</span>
                </div>
                <div className="row">
                  {by ? null : <button type="button" className="btn sm" title={t("memory.rules.differentTitle")} onClick={() => onReplace(m)}>{t("memory.rules.different")}</button>}
                  <button type="button" className="btn sm" title={t("memory.rules.onlyHereTitle", { project })} onClick={() => void move(m.id)}>{t("memory.rules.onlyHere")}</button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <div className="empty">{t("memory.rules.empty")}</div>}
    </div>
  );
}
