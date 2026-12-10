import { useState, type Ref } from "react";
import { useApp } from "../api/AppState";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { openQuestionCount } from "../lib/cards";
import { headerMetrics, pageCount, runsActive } from "../lib/derive";
import { VIEWS, type ViewId } from "../lib/views";

type Props = { view: ViewId; projFilter: string; rightOpen: boolean; onToggleRight: () => void; slotRef: Ref<HTMLDivElement> };

// The design leaves the metrics out where the row needs room for the view's own buttons.
const NO_METRICS: ViewId[] = ["skills", "usage"];

export function Header({ view, projFilter, rightOpen, onToggleRight, slotRef }: Props) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const [dlg, setDlg] = useState(false);
  const m = s ? headerMetrics(s) : null;
  const paused = !!s && s.settings.paused;
  const active = s ? runsActive(s).length : 0;
  const count = s ? pageCount(s, view, projFilter) : null;
  const questions = s ? openQuestionCount(s.messages, s.me) : 0;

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
    <div className="hdr">
      <div className="ttl">
        <h2>{VIEWS.find(v => v.id === view)?.title}</h2>
        {count ? <span className="cnt">{count}</span> : null}
      </div>
      <div className="hacts">
        <div className="pageacts" ref={slotRef} />
        {s && m && !NO_METRICS.includes(view) && (
          <div className="metrics" title="İş kuyruğu, işçi yükü ve CPU, onay bekleyen ve kilitli dosya sayısı">
            <span>Kuyruk: <b>{m.todo}</b></span>
            <span>Yük: <b className="s">{paused || s.settings.parallel === 0 ? "durdu" : m.busy + "/" + s.settings.parallel}</b> · <b className="s">{"%" + Math.round(s.cpu)}</b></span>
            <span>Onay: <b className="a">{m.review}</b></span>
            <span>Kilit: <b className="r">{m.locks}</b></span>
          </div>
        )}
        <button type="button" className={"btn pausebtn" + (paused ? " on" : "")} title="Tüm otomatik işleri duraklat / devam ettir" onClick={onPauseClick}>
          <img src={paused ? "/assets/play.svg" : "/assets/pause.svg"} alt="" width={10} height={12} />
          {paused ? "Devam et" : "Duraklat"}
        </button>
        <button type="button" className="btn msgtoggle" title="Mesaj akışını aç/kapat" aria-pressed={rightOpen} onClick={onToggleRight}>
          <img src="/assets/chat.svg" alt="" width={14} height={14} /><span>Mesajlar</span>
          {questions ? <span className="qn" title="Yanıt bekleyen soru">{questions}</span> : null}
        </button>
      </div>
      <Dialog open={dlg} onClose={() => setDlg(false)}>
        <h2>Duraklat</h2>
        <p className="meta">{active + " iş şu an çalışıyor. Ne yapılsın? Duraklatınca yeni iş, inceleme veya plan başlamaz; Devam et dediğinizde kaldığı yerden sürer."}</p>
        <div className="acts">
          <button type="button" className="btn pri" onClick={() => pause("finish", "Duraklatıldı")}>Çalışanlar bitsin, yenisi başlamasın (önerilen)</button>
          <button type="button" className="btn bad" onClick={() => pause("now", "Duraklatıldı, çalışanlar durduruldu")}>Şimdi durdur (çalışanlar yapılacaklara döner)</button>
          <button type="button" className="btn" onClick={() => setDlg(false)}>Vazgeç</button>
        </div>
      </Dialog>
    </div>
  );
}
