import { useCallback, useEffect, useState } from "react";
import type { EngineUsage, UsageReport } from "../../../../src/usage";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { engineLabel } from "../../lib/models";
import { WARNING_LABEL, avgDur, errorRate, fmtLong, fmtWhen, limitPct } from "../../lib/usage";

const REFRESH_MS = 15_000;
const PERIODS = [1, 7, 30] as const;

function useUsage(days: number) {
  const [report, setReport] = useState<UsageReport | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/usage?days=" + days);
      if (!r.ok) throw new Error(String(r.status));
      setReport(await r.json() as UsageReport);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [days]);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);
  return { report, error, reload: load };
}

function Spark({ daily }: { daily: EngineUsage["daily"] }) {
  const max = Math.max(1, ...daily.map(d => d.runs));
  return (
    <div className="uspark" aria-hidden="true">
      {daily.map(d => (
        <i key={d.date} title={`${d.date}: ${d.runs} çalışma, ${d.errors} hata`} style={{ height: Math.max(2, Math.round((d.runs / max) * 28)) + "px" }} className={d.errors ? "err" : ""} />
      ))}
    </div>
  );
}

function LimitEditor({ u, onSaved }: { u: EngineUsage; onSaved: () => void }) {
  const { act } = useApp();
  const [val, setVal] = useState(u.limit ? String(u.limit) : "");
  useEffect(() => setVal(u.limit ? String(u.limit) : ""), [u.limit]);
  const save = async () => {
    const n = val.trim() === "" ? 0 : Number(val);
    const ok = await act("/api/settings", { usageLimits: { [u.engine]: n } });
    if (ok) onSaved();
  };
  return (
    <label className="ulimit" title="Kendi koyduğunuz günlük çalışma sınırı. Sağlayıcının gerçek kotası değildir. Boş = sınır yok.">
      Günlük sınır
      <input type="number" min={0} max={10000} value={val} placeholder="yok" onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} />
      <button className="btn sm" disabled={val === (u.limit ? String(u.limit) : "")} onClick={() => void save()}>Kaydet</button>
    </label>
  );
}

function EngineCard({ u, label, days, onSaved }: { u: EngineUsage; label: string; days: number; onSaved: () => void }) {
  const pct = limitPct(u);
  return (
    <div className={"box ucard w-" + u.warning}>
      <div className="boxh">
        <h3>{label}</h3>
        <span className={"ubadge w-" + u.warning}>{WARNING_LABEL[u.warning]}</span>
      </div>
      {u.warningText && <div className={"uwarn w-" + u.warning} role="status">{u.warningText}</div>}
      <div className="ustats">
        <div><b>{u.today.runs}</b><span>bugün çalışma</span></div>
        <div><b>{u.period.runs}</b><span>{days === 1 ? "bugün toplam" : `son ${days} gün`}</span></div>
        <div><b>{fmtLong(u.period.durationMs)}</b><span>toplam süre</span></div>
        <div><b>{avgDur(u.period)}</b><span>ortalama süre</span></div>
        <div className={u.period.errors ? "bad" : ""}><b>{u.period.errors}</b><span>{"hata (" + errorRate(u.period) + ")"}</span></div>
        <div className={u.period.quotaHits ? "bad" : ""}><b>{u.period.quotaHits}</b><span>kota hatası</span></div>
      </div>
      {pct !== null && (
        <div className="ubar" title={`Bugün ${u.today.runs}/${u.limit}`}>
          <i style={{ width: pct + "%" }} className={"w-" + u.warning} />
        </div>
      )}
      {days > 1 && <Spark daily={u.daily} />}
      <div className="umeta">
        <span>{"İşçi " + u.workerRuns + " · Üst ajan " + u.managerRuns}</span>
        {u.period.stopped > 0 && <span>{"Durdurulan " + u.period.stopped}</span>}
        {u.period.running > 0 && <span>{"Süren " + u.period.running}</span>}
        <span>{u.lastRunAt ? "Son çalışma " + fmtWhen(u.lastRunAt) : "Henüz çalışma yok"}</span>
      </div>
      {u.lastError && (
        <div className="ulasterr" title={u.lastError.text}>
          <span>{"Son hata " + fmtWhen(u.lastError.at) + ": "}</span>{u.lastError.text || "(çıktı yok)"}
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
        <div className="box">
          <div className="boxh">
            <h3>Motor kullanımı</h3>
            <div className="uperiod" role="group" aria-label="Dönem">
              {PERIODS.map(p => (
                <button key={p} className={"btn sm" + (p === days ? " pri" : "")} aria-pressed={p === days} onClick={() => setDays(p)}>
                  {p === 1 ? "Bugün" : p + " gün"}
                </button>
              ))}
            </div>
          </div>
          <div className="empty">
            Sayılar kayıtlı çalışmalardan hesaplanır. Token veya kredi bilgisi yok: motorlar bunu ortak bir biçimde vermiyor.
            Kota uyarısı, çıktısında 429, "rate limit", "quota" gibi ifadeler geçen başarısız çalışmalardan ya da sizin koyduğunuz günlük sınırdan gelir.
            {report?.oldestRunAt && " En eski kayıt: " + fmtWhen(report.oldestRunAt) + "."}
          </div>
          {error && <div className="uwarn w-over">{"Kullanım verisi alınamadı: " + error}</div>}
        </div>
        {!report && !error && <div className="empty">Yükleniyor…</div>}
        <div className="ugrid">
          {report?.engines.map(u => (
            <EngineCard key={u.engine} u={u} label={engineLabel(engines, u.engine)} days={report.days} onSaved={() => void reload()} />
          ))}
        </div>
      </section>
    </div>
  );
}
