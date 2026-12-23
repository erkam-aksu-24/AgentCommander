import { useState } from "react";
import { useVisibleInterval } from "../../hooks/useVisibleInterval";
import { t as tr } from "../../i18n";
import { fmtDur } from "../../lib/format";
import type { CardProgress } from "../../lib/progress";

/** Time since `since`, counting by itself every second (the state is only polled every 1.5 s). */
export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useVisibleInterval(() => setNow(Date.now()), 1000);
  return <time title={tr("board.progress.elapsed")}>{fmtDur(now - Date.parse(since))}</time>;
}

/** The live part of a running task's card. */
export function LiveProgress({ progress: p }: { progress: CardProgress }) {
  if (!p.line && !p.files && !p.quietMin && !p.check) return null;
  return (
    <div className="runinfo">
      {p.line ? <p className="line" title={tr("board.progress.lastLine", { line: p.line })}>{p.line}</p> : null}
      {p.files ? (
        <p>
          {tr("board.progress.files", { count: p.files.count + (p.files.more ? "+" : "") })}
          {" · "}<span className="add">+{p.files.add}</span> <span className="del">−{p.files.del}</span>
        </p>
      ) : null}
      {p.quietMin ? <p className="quiet" title={tr("board.progress.quietHint")}>{tr("board.progress.quiet", { minutes: p.quietMin })}</p> : null}
      {p.check ? (
        <div className="prog" role="progressbar" aria-label={p.label} aria-valuemin={0} aria-valuemax={p.check.total} aria-valuenow={p.check.step - 1}>
          <b style={{ width: `${Math.round(((p.check.step - 1) / p.check.total) * 100)}%` }} />
        </div>
      ) : null}
    </div>
  );
}
