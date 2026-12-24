/** Tells the user once a day when a daily budget (budget.ts) is used up and new work is held back. */
import { budgetStates, dayStart, type BudgetState } from "../budget.js";
import { addMessage } from "../chat.js";
import { read, write } from "../db/tx.js";
import { t } from "../i18n/index.js";

const told = new Map<string, string>(); // scope → day and limit it was announced for

const amount = (s: BudgetState): string => [
  ...(s.limit.usd ? [t("chat.budget.usd", { spent: s.spent.usd.toFixed(2), limit: s.limit.usd.toFixed(2) })] : []),
  ...(s.limit.tokens ? [t("chat.budget.tokens", { spent: String(s.spent.tokens), limit: String(s.limit.tokens) })] : [])
].join(", ");

export async function announceBudgets(now = Date.now()): Promise<void> {
  const fresh = (await read(st => budgetStates(st, now))).filter(s => s.over).filter(s => {
    const scope = s.project ?? "", mark = `${dayStart(now)} ${JSON.stringify(s.limit)}`; // a raised limit that is reached again is news
    if (told.get(scope) === mark) return false;
    told.set(scope, mark);
    return true;
  });
  if (fresh.length) await write("dispatcher", "system", st => {
    for (const s of fresh) addMessage(st, {
      from: "dispatcher", to: "all", ...(s.project ? { project: s.project } : {}),
      text: s.project ? t("chat.budget.project", { name: s.project, amount: amount(s) }) : t("chat.budget.all", { amount: amount(s) })
    });
  });
}
