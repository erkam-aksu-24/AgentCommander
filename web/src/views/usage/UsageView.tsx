import { useState } from "react";
import type { EngineUsage } from "../../../../src/usage";
import { useApp } from "../../api/AppState";
import { useEngines } from "../../api/useEngines";
import { useUsage } from "../../api/useUsage";
import { PageActions } from "../../layout/PageActions";
import { engineLabel } from "../../lib/models";
import { WARNING_LABEL, avgDur, errorRate, fmtLong, fmtWhen, limitPct } from "../../lib/usage";

const PERIODS = [1, 7, 30] as const;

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
    <div className="ulimit" title="Kendi koyduğunuz günlük çalışma sınırı. Sağlayıcının gerçek kotası değildir.">
      <label className="fld"><span>Günlük sınır (Boş = sınır yok)</span>
        <input className="inp" type="number" min={0} max={10000} value={val} placeholder="Boş = sınır yok" onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} />
      </label>
      <button className="btn sm" disabled={val === (u.limit ? String(u.limit) : "")} onClick={() => void save()}>Kaydet</button>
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
        {stat("Bugün", u.today.runs + " çalışma", u.warning === "ok" ? "" : "a")}
        {stat(days === 1 ? "Gün" : "Dönem", u.period.runs + " çalışma")}
        {stat("Toplam", fmtLong(u.period.durationMs))}
        {stat("Ort.", avgDur(u.period))}
        {stat("Hata", u.period.errors + " (" + errorRate(u.period) + ")", u.period.errors ? "r" : "")}
        {stat("Kota hatası", u.period.quotaHits, u.period.quotaHits ? "r" : "")}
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
          {"Son hata " + fmtWhen(u.lastError.at) + ": " + (u.lastError.text || "(çıktı yok)")}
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
          <div className="seg" role="group" aria-label="Dönem">
            {PERIODS.map(p => (
              <button key={p} type="button" className={p === days ? "on" : ""} aria-pressed={p === days} onClick={() => setDays(p)}>
                {p === 1 ? "Bugün" : p + " gün"}
              </button>
            ))}
          </div>
        </PageActions>
        <div className="box uinfo">
          <img src="/assets/info.svg" alt="" width={14} height={14} />
          <p>
            Buradaki günlük sınır alanı sizin kendi koyduğunuz yerel bir uyarı eşiğidir; sağlayıcının gerçek fatura veya API kotası değildir.
            Sayılar kayıtlı çalışmalardan hesaplanır, token veya kredi bilgisi yoktur. Kota uyarısı, çıktısında 429, "rate limit", "quota" gibi ifadeler geçen başarısız çalışmalardan gelir.
            {report?.oldestRunAt && " En eski kayıt: " + fmtWhen(report.oldestRunAt) + "."}
          </p>
        </div>
        {error && <div className="uwarn w-over">{"Kullanım verisi alınamadı: " + error}</div>}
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
