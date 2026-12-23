import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { useApp } from "../../api/AppState";
import { usePrompt } from "../../components/Confirm";
import { useEngines } from "../../api/useEngines";
import type { Task } from "../../api/types";
import { LEVEL_NAMES, cardMeta, cardState, lastNote, taskCode, taskGate, taskRoute } from "../../lib/board";
import { localeTag } from "../../i18n";
import { engineLabel } from "../../lib/models";
import { progressOf } from "../../lib/progress";
import { taskOpinion } from "../../lib/review";
import { t as tr } from "../../i18n";
import { Elapsed, LiveProgress } from "./LiveProgress";

type Props = {
  task: Task;
  projFilter: string;
  dragging: boolean;
  onOpen: (id: number) => void;
  onWatch: (id: number) => void;
  onReview: (id: number) => void;
  onApprove: (id: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
};

export function TaskCard({ task: t, projFilter, dragging, onOpen, onWatch, onReview, onApprove, onDragStart, onDragEnd }: Props) {
  const { state, act } = useApp();
  const { engines } = useEngines();
  const prompt = usePrompt();
  if (!state) return null;
  const st = t.status;
  const open = () => onOpen(t.id);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  };
  const onDrag = (e: DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(t.id));
    onDragStart();
  };
  const stop = (fn: () => void) => (e: MouseEvent) => { e.stopPropagation(); fn(); };
  const allowRun = () => void act("/api/task/" + t.id + "/approve", {}, { quiet: true });
  const sendBack = async () => {
    const n = await prompt({ title: tr("board.card.sendBack"), label: tr("board.card.sendBackLabel"), confirmLabel: tr("board.card.sendBack"), placeholder: tr("board.card.sendBackPlaceholder") });
    if (n) void act("/api/task/" + t.id + "/review/changes", { note: n }, { quiet: true });
  };

  const cs = cardState(state, t);
  const note = lastNote(t);
  const gate = taskGate(state, t);
  const progress = progressOf(state, t.id);
  const opinion = taskOpinion(state, t);
  const route = taskRoute(state, t);
  const routeText = route ? engineLabel(engines, route.engine) + " · " + route.model : tr("board.card.routeAuto");
  const meta = cardMeta(state, t, projFilter);
  const action = cs.cls === "run"
    ? <button type="button" className="lnk" onClick={stop(() => onWatch(t.id))}>{tr("board.card.watch")}</button>
    : <button type="button" className="lnk" onClick={stop(st === "review" ? () => onReview(t.id) : open)}>{st === "review" ? tr("board.card.review") : tr("board.card.details")}</button>;

  return (
    <div
      className={"card st-" + st + (dragging ? " dragging" : "")}
      role="button" tabIndex={0} draggable onClick={open} onKeyDown={onKey} onDragStart={onDrag} onDragEnd={onDragEnd}
    >
      <div className="r1">
        <span className="id">{taskCode(t.id)}</span>
        {t.level ? <span className="lvc" title={tr("board.card.levelTitle", { level: t.level })}>{t.level + " " + LEVEL_NAMES[t.level]}</span> : null}
      </div>
      <h4>{t.title}</h4>
      {st === "done"
        ? <p className="meta">{tr("board.card.completed", { date: new Date(t.updatedAt).toLocaleString(localeTag(), { dateStyle: "short", timeStyle: "short" }) })}</p>
        : <p className="meta">{meta.join(" · ")}{note && st !== "blocked" ? <span title={note.full}>{tr("board.card.lastNote", { line: note.line })}</span> : null}</p>}
      {st === "blocked" && note ? <p className="bnote" title={note.full}>{tr("board.card.blockedNote", { note: note.full })}</p> : null}
      <p className="route" title={t.assignee ? tr("board.card.assignee", { name: t.assignee }) : undefined}>{routeText}</p>
      {gate ? <p className={"gate " + gate.cls} title={gate.label}>{gate.label}</p> : null}
      {opinion ? <p className="gate ok" title={opinion.note}>{tr("board.card.recommended")}</p> : null}
      {progress ? <LiveProgress progress={progress} /> : null}
      <div className="foot">
        <span className={"cst " + (progress ? "run" : cs.cls)}><i />{progress ? <>{progress.label}<Elapsed since={progress.startedAt} /></> : cs.label}</span>
        {action}
      </div>
      {t.needsApproval && st !== "done" ? (
        <div className="acts" title={tr("board.card.needsApprovalHint")}>
          <span className="meta">{tr("board.card.awaitingApproval")}</span>
          <button type="button" className="btn sm ok" onClick={stop(allowRun)}>{tr("board.card.allowRun")}</button>
        </div>
      ) : null}
      {st === "review" ? (
        <div className="acts">
          <button type="button" className="btn sm ok" onClick={stop(() => onApprove(t.id))}><img src="/assets/check.svg" alt="" width="9.5" height="7" />{tr("board.card.approve")}</button>
          <button type="button" className="btn sm" onClick={stop(sendBack)}><img src="/assets/undo.svg" alt="" width="9.3" height="8.75" />{tr("board.card.sendBack")}</button>
        </div>
      ) : null}
    </div>
  );
}
