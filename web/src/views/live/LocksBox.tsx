import type { FileLock } from "../../api/types";
import { t } from "../../i18n";

// Small box above the live panes listing the files an agent currently holds locked.
// Renders nothing while there are no locks.
export function LocksBox({ locks }: { locks: Record<string, FileLock> | undefined }) {
  const rows = locks ? Object.entries(locks) : [];
  if (!rows.length) return null;
  return (
    <section className="box locksbox" aria-label={t("live.locks.heading")}>
      <div className="boxh">
        <h3>{t("live.locks.heading")}</h3>
        <span className="badge">{t("live.locks.count", { count: rows.length })}</span>
      </div>
      <div className="lrows">
        {rows.map(([path, l]) => (
          <div key={path} className="lrow" title={l.reason || undefined}>
            <div className="l"><img src="/assets/lock-file.svg" alt="" width={8.667} height={11.375} /><span>{path}</span></div>
            <div className="r">{l.owner}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
