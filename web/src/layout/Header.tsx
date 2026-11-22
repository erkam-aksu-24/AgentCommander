import { useState } from "react";
import { useApp } from "../api/AppState";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { filteredTaskCount, headerMetrics, runsActive } from "../lib/derive";
import { VIEWS, type ViewId } from "../lib/views";

type Props = { view: ViewId; projFilter: string; rightOpen: boolean; onToggleRight: () => void };

export function Header({ view, projFilter, rightOpen, onToggleRight }: Props) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const [dlg, setDlg] = useState(false);
  const m = s ? headerMetrics(s) : null;
  const paused = !!s && s.settings.paused;
  const active = s ? runsActive(s).length : 0;

  // Closing the dialog is idempotent: Dialog's onClose fires again after a programmatic close.
  const pause = async (mode: "finish" | "now", msg: string) => {
    setDlg(false);
    if (await act("/api/pause", { mode }, { quiet: true })) toast(msg);
  };
  const onPauseClick = async () => {
    if (paused) {
      if (await act("/api/resume", {}, { quiet: true })) toast("Devam edildi");
    } else if (!active) {
      await pause("finish", "Duraklatıldı");
    } else {
      setDlg(true);
    }
  };

  return (
    <header className="hdr">
      <div className="ttl">
        <h2>{VIEWS.find(v => v.id === view)?.title}</h2>
        <span className="bar">|</span>
        <span className="subt">{(s ? filteredTaskCount(s, projFilter) + " görev • " : "") + "Canlı Senkronizasyon"}</span>
      </div>
      {s && m && (
        <div className="pills">
          <div className="pill">
            <img src="/assets/metric-queue.svg" alt="" width={11.25} height={11.25} />
            <span className="k">İş Kuyruğu:</span><span className="v">{m.todo} Görev</span>
            {m.newLastHour ? <span className="chip g">{"+" + m.newLastHour + " yeni"}</span> : null}
          </div>
          <div className="pill">
            <img src="/assets/metric-load.svg" alt="" width={11.25} height={11.25} />
            <span className="k">Yük:</span>
            <span className="v">{paused || s.settings.parallel === 0 ? "Duraklatıldı" : m.busy + "/" + s.settings.parallel + " Meşgul"}</span>
            <span className="chip s">{Math.round(s.cpu) + "% CPU"}</span>
          </div>
          <div className="pill warn">
            <img src="/assets/metric-approval.svg" alt="" width={12.5} height={12.5} />
            <span className="k">Onay:</span><span className="v">{m.review} İşlem</span>
          </div>
          <div className="pill rose">
            <img src="/assets/metric-locked.svg" alt="" width={13.75} height={11.875} />
            <span className="v">{m.locks} Kilitli</span>
          </div>
        </div>
      )}
      <button type="button" className={"btn sm pausebtn" + (paused ? " on" : "")} title="Tüm otomatik işleri duraklat / devam ettir" onClick={onPauseClick}>
        {paused ? "▶ Devam et" : "⏸ Duraklat"}
      </button>
      <button type="button" className="btn sm msgtoggle" title="Mesaj akışını aç/kapat" aria-pressed={rightOpen} onClick={onToggleRight}>
        <img src="/assets/chat.svg" alt="" width={14} height={14} /><span>Mesajlar</span>
      </button>
      <Dialog open={dlg} onClose={() => setDlg(false)}>
        <h2>Duraklat</h2>
        <p className="meta">{active + " iş şu an çalışıyor. Ne yapılsın? Duraklatınca yeni iş, inceleme veya plan başlamaz; Devam et dediğinizde kaldığı yerden sürer."}</p>
        <div className="acts">
          <button type="button" className="btn pri" onClick={() => pause("finish", "Duraklatıldı")}>Çalışanlar bitsin, yenisi başlamasın (önerilen)</button>
          <button type="button" className="btn bad" onClick={() => pause("now", "Duraklatıldı, çalışanlar durduruldu")}>Şimdi durdur (çalışanlar yapılacaklara döner)</button>
          <button type="button" className="btn" onClick={() => setDlg(false)}>Vazgeç</button>
        </div>
      </Dialog>
    </header>
  );
}
