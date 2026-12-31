import type { Memory } from "../../api/types";
import { t } from "../../i18n";
import { targetText } from "../../lib/memory";

/** Whom a rule is for and which general rule it takes the place of; nothing for a rule without either. */
export function RuleBadges({ rule }: { rule: Pick<Memory, "target" | "overrides"> }) {
  return (
    <>
      {rule.target ? <span className="bdg">{targetText(rule.target)}</span> : null}
      {rule.overrides ? <span className="bdg warn">{t("memory.insteadOf", { id: rule.overrides })}</span> : null}
    </>
  );
}
