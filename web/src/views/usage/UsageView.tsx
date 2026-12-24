import { useState } from "react";
import type { EngineUsage } from "../../../../src/usage";
import { t } from "../../i18n";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { useUsage } from "../../api/useUsage";
import { PageActions } from "../../layout/PageActions";
import { engineLabel } from "../../lib/models";
import { WARNING_LABEL, avgDur, errorRate, fmtLong, fmtTokens, fmtUsd, fmtWhen, limitPct } from "../../lib/usage";
import { BudgetBox } from "./BudgetBox";

const PERIODS = [1, 7, 30] as const;

function Spark({ daily }: { daily: EngineUsage["daily"] }) {
  const max = Math.max(1, ...daily.map(d => d.runs));
  return (
    <div className="uspark" aria-hidden="true">
      {daily.map(d => (
        <i key={d.date} title={t("usage.sparkTitle", { date: d.date, runs: d.runs, errors: d.errors })} style={{ height: Math.max(2, Math.round((d.runs / max) * 28)) + "px" }} className={d.errors ? "err" : ""} />
      ))}
    </div>
  );
}

function LimitEditor({ u, onSaved }: { u: EngineUsage; onSaved: () => void }) {
  const { act } = useApp();
  const [val, setVal] = useState(u.limit ? String(u.limit) : "");
  // A limit changed elsewhere (or by this save) replaces what is typed.
  const [shownLimit, setShownLimit] = useState(u.limit);
  if (shownLimit !== u.limit) {
    setShownLimit(u.limit);
    setVal(u.limit ? String(u.limit) : "");
  }
  const save = async () => {
    const n = val.trim() === "" ? 0 : Number(val);
    const ok = await act("/api/settings", { usageLimits: { [u.engine]: n } });
    if (ok) onSaved();
  };
  return (
    <div className="ulimit" title={t("usage.limit.title")}>
      <label className="fld"><span>{t("usage.limit.label")}</span>
        <input className="inp" type="number" min={0} max={10000} value={val} placeholder={t("usage.limit.placeholder")} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} />
      </label>
      <button className="btn sm" disabled={val === (u.limit ? String(u.limit) : "")} onClick={() => void save()}>{t("usage.limit.save")}</button>
    </div>
  );
}

const BADGE_TONE: Record<EngineUsage["warning"], string> = { ok: "ok", near: "warn", over: "bad", quota: "bad" };

function EngineCard({ u, label, days, onSaved }: { u: EngineUsage; label: string; days: number; onSaved: () => void }) {
  const pct = limitPct(u);
  const stat = (k: string, v: string | number, cls = "") => <div><span>{k + ": "}</span><b className={cls}>{v}</b></div>;
  return (
    <div className={"box ucard w-" + u.warning}>
      <div className="uh">
        <h3>{label}</h3>
        <span className={"bdg " + BADGE_TONE[u.warning]}>{WARNING_LABEL[u.warning]}</span>
      </div>
      {u.warningText && <div className={"uwarn w-" + u.warning} role="status">{u.warningText}</div>}
      <div className="ustats">
        {stat(t("usage.stat.today"), t("usage.runsCount", { count: u.today.runs }), u.warning === "ok" ? "" : "a")}
        {stat(days === 1 ? t("usage.stat.day") : t("usage.stat.period"), t("usage.runsCount", { count: u.period.runs }))}
        {stat(t("usage.stat.total"), fmtLong(u.period.durationMs))}
        {stat(t("usage.stat.avg"), avgDur(u.period))}
        {stat(t("usage.stat.errors"), u.period.errors + " (" + errorRate(u.period) + ")", u.period.errors ? "r" : "")}
        {stat(t("usage.stat.quotaHits"), u.period.quotaHits, u.period.quotaHits ? "r" : "")}
        {stat(t("usage.stat.tokens"), u.period.tokens ? fmtTokens(u.period.tokens) : "—")}
        {stat(t("usage.stat.cost"), u.period.costUsd ? "~" + fmtUsd(u.period.costUsd) : "—")}
      </div>
      {pct !== null && (
        <div className="ubar" title={t("usage.todayOfLimit", { runs: u.today.runs, limit: u.limit ?? 0 })}>
          <i style={{ width: pct + "%" }} className={"w-" + u.warning} />
        </div>
      )}
      {days > 1 && <Spark daily={u.daily} />}
      <div className="umeta">
        <span>{t("usage.meta.workers", { worker: u.workerRuns, manager: u.managerRuns })}</span>
        {u.period.noData > 0 && <span>{t("usage.meta.noData", { count: u.period.noData })}</span>}
        {u.period.stopped > 0 && <span>{t("usage.meta.stopped", { n: u.period.stopped })}</span>}
        {u.period.running > 0 && <span>{t("usage.meta.running", { n: u.period.running })}</span>}
        <span>{u.lastRunAt ? t("usage.meta.lastRun", { when: fmtWhen(u.lastRunAt) }) : t("usage.meta.noRuns")}</span>
      </div>
      {u.lastError && (
        <div className="ulasterr" title={u.lastError.text}>
          {t("usage.lastError", { when: fmtWhen(u.lastError.at), text: u.lastError.text || t("usage.noOutput") })}
        </div>
      )}
      <LimitEditor u={u} onSaved={onSaved} />
    </div>
  );
}

export function UsageView() {
  const [days, setDays] = useState<number>(7);
  const { report, error, reload } = useUsage(days);
  const { engines } = useEngines();
  return (
    <div className="scroll">
      <section className="view on usage">
        <PageActions>
          <div className="seg" role="group" aria-label={t("usage.periodLabel")}>
            {PERIODS.map(p => (
              <button key={p} type="button" className={p === days ? "on" : ""} aria-pressed={p === days} onClick={() => setDays(p)}>
                {p === 1 ? t("usage.stat.today") : t("usage.days", { count: p })}
              </button>
            ))}
          </div>
        </PageActions>
        <div className="box uinfo">
          <img src="/assets/info.svg" alt="" width={14} height={14} />
          <p>
            {t("usage.info")}
            {report?.oldestRunAt && t("usage.oldest", { when: fmtWhen(report.oldestRunAt) })}
          </p>
        </div>
        {error && <div className="uwarn w-over">{t("usage.loadFailed", { error })}</div>}
        {!report && !error && <div className="empty">{t("usage.loading")}</div>}
        {report && <BudgetBox report={report} onSaved={() => void reload()} />}
        <div className="ugrid">
          {report?.engines.map(u => (
            <EngineCard key={u.engine} u={u} label={engineLabel(engines, u.engine)} days={report.days} onSaved={() => void reload()} />
          ))}
        </div>
      </section>
    </div>
  );
}
