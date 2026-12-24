import { useState } from "react";
import type { UsageReport } from "../../../../src/usage";
import { useApp } from "../../api/AppState";
import type { ApiState } from "../../api/types";
import { t } from "../../i18n";
import { budgetRows, fmtSpend, type BudgetRow } from "../../lib/usage";

/** One line of the table: what a project (or everything) used, and its daily budget. */
function Row({ row, period, onSaved }: { row: BudgetRow; period: boolean; onSaved: () => void }) {
  const { act } = useApp();
  const stored = { usd: row.budget?.usd ? String(row.budget.usd) : "", tokens: row.budget?.tokens ? String(row.budget.tokens) : "" };
  const [draft, setDraft] = useState<{ usd: string; tokens: string } | null>(null);
  const v = draft ?? stored;
  const dirty = v.usd !== stored.usd || v.tokens !== stored.tokens;
  const save = async () => {
    const budget = { usd: v.usd.trim(), tokens: v.tokens.trim() };
    const ok = row.kind === "all" ? await act("/api/settings", { budget }) : await act("/api/project/budget", { name: row.name, budget });
    if (ok) { setDraft(null); onSaved(); }
  };
  const field = (key: "usd" | "tokens", label: string, unit: string, step: string) => (
    <label>
      <input className="inp" type="number" min={0} step={step} value={v[key]} placeholder={t("usage.budget.none")} aria-label={row.name + ": " + label} title={label}
        onChange={e => setDraft({ ...v, [key]: e.target.value })} onKeyDown={e => { if (e.key === "Enter" && dirty) void save(); }} />
      <span aria-hidden="true">{unit}</span>
    </label>
  );
  return (
    <tr className={row.over ? "over" : ""}>
      <th scope="row">{row.name}{row.over ? <span className="bdg bad">{t("usage.budget.over")}</span> : null}</th>
      <td>{fmtSpend(row.today)}</td>
      {period ? <td>{fmtSpend(row.period)}</td> : null}
      <td>
        {row.kind === "other" ? null : (
          <div className="ubud">
            {field("usd", t("usage.budget.usd"), "$", "0.01")}
            {field("tokens", t("usage.budget.tokens"), "token", "1")}
            <button type="button" className="btn sm" disabled={!dirty} onClick={() => void save()}>{t("usage.limit.save")}</button>
          </div>
        )}
      </td>
    </tr>
  );
}

export function BudgetTable({ state, report, onSaved }: { state: ApiState; report: UsageReport; onSaved: () => void }) {
  const period = report.days > 1;
  return (
    <div className="utable">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("usage.budget.project")}</th>
            <th scope="col">{t("usage.stat.today")}</th>
            {period ? <th scope="col">{t("usage.days", { count: report.days })}</th> : null}
            <th scope="col">{t("usage.budget.daily")}</th>
          </tr>
        </thead>
        <tbody>
          {budgetRows(state, report).map(r => <Row key={r.kind + r.name} row={r} period={period} onSaved={onSaved} />)}
        </tbody>
      </table>
    </div>
  );
}

/** Tokens and estimated cost per project, with daily budgets. */
export function BudgetBox({ report, onSaved }: { report: UsageReport; onSaved: () => void }) {
  const { state } = useApp();
  if (!state) return null;
  return (
    <div className="box">
      <div className="boxh"><h3>{t("usage.budget.title")}</h3></div>
      <BudgetTable state={state} report={report} onSaved={onSaved} />
      <div className="hint set-hint-top8">{t("usage.budget.hint")}</div>
    </div>
  );
}
