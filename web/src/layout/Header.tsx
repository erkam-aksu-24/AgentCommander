import { useState, type Ref } from "react";
import { isArchived } from "../../../src/projects";
import { useApp } from "../api/AppState";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { openQuestionCount } from "../lib/cards";
import { headerMetrics, pageCount, runsActive } from "../lib/derive";
import { SETTINGS_VIEW, VIEWS, type ViewId } from "../lib/views";
import { t } from "../i18n";
import { pct } from "../lib/format";

type Props = { view: ViewId; projFilter: string; rightOpen: boolean; onToggleRight: () => void; slotRef: Ref<HTMLDivElement> };

// The design leaves the metrics out where the row needs room for the view's own buttons.
const NO_METRICS: ViewId[] = ["memory", "skills", "usage", "settings"];

export function Header({ view, projFilter, rightOpen, onToggleRight, slotRef }: Props) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const [dlg, setDlg] = useState(false);
  const m = s ? headerMetrics(s) : null;
  const paused = !!s && s.settings.paused;
  const active = s ? runsActive(s).length : 0;
  const count = s ? pageCount(s, view, projFilter) : null;
  const questions = s ? openQuestionCount(s.messages.filter(m => !isArchived(s.projects, m.project)), s.me) : 0;

  const pause = async (mode: "finish" | "now", msg: string) => {
    setDlg(false);
    if (await act("/api/pause", { mode }, { quiet: true })) toast(msg);
  };
  const onPauseClick = async () => {
    if (paused) {
      if (await act("/api/resume", {}, { quiet: true })) toast(t("shell.header.resumed"));
    } else if (!active) {
      await pause("finish", t("shell.header.paused"));
    } else {
      setDlg(true);
    }
  };

  return (
    <div className="hdr">
      <div className="ttl">
        <h2>{[...VIEWS, SETTINGS_VIEW].find(v => v.id === view)?.title}</h2>
        {count ? <span className="cnt">{count}</span> : null}
      </div>
      <div className="hacts">
        <div className="pageacts" ref={slotRef} />
        {s && m && !NO_METRICS.includes(view) && (
          <div className="metrics" title={t("shell.header.metricsTitle")}>
            <span>{t("shell.header.queue")} <b>{m.todo}</b></span>
            <span>{t("shell.header.load")} <b className="s">{paused || s.settings.parallel === 0 ? t("shell.header.stopped") : m.busy + "/" + s.settings.parallel}</b> · <b className="s">{pct(s.cpu)}</b></span>
            <span>{t("shell.header.approval")} <b className="a">{m.review}</b></span>
            {m.locks > 0 && <span>{t("shell.header.lock")} <b className="r">{m.locks}</b></span>}
          </div>
        )}
        <button type="button" className={"btn pausebtn" + (paused ? " on" : "")} title={t("shell.header.pauseTitle")} onClick={onPauseClick}>
          <img src={paused ? "/assets/play.svg" : "/assets/pause.svg"} alt="" width={10} height={12} />
          {paused ? t("shell.header.resume") : t("shell.header.pause")}
        </button>
        <button type="button" className="btn msgtoggle" title={t("shell.header.messagesTitle")} aria-pressed={rightOpen} onClick={onToggleRight}>
          <img src="/assets/chat.svg" alt="" width={14} height={14} /><span>{t("shell.header.messages")}</span>
          {questions ? <span className="qn" title={t("shell.header.questionsTitle")}>{questions}</span> : null}
        </button>
      </div>
      <Dialog open={dlg} onClose={() => setDlg(false)}>
        <h2>{t("shell.header.pause")}</h2>
        <p className="meta">{t("shell.header.dialogBody", { count: active })}</p>
        <div className="acts">
          <button type="button" className="btn pri" onClick={() => pause("finish", t("shell.header.paused"))}>{t("shell.header.finish")}</button>
          <button type="button" className="btn bad" onClick={() => pause("now", t("shell.header.pausedStopped"))}>{t("shell.header.stopNow")}</button>
          <button type="button" className="btn" onClick={() => setDlg(false)}>{t("common.dismiss")}</button>
        </div>
      </Dialog>
    </div>
  );
}
