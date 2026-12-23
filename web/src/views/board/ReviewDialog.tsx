import { Fragment, useEffect, useState } from "react";
import { useApp } from "../../api/AppState";
import { postJson } from "../../api/client";
import type { ReviewComment, ReviewInfo } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { useToast } from "../../components/Toast";
import { taskCode, taskGate } from "../../lib/board";
import { who } from "../../lib/derive";
import { fileTag } from "../../lib/live";
import {
  emptyDraft, isEmptyDraft, lastWorkerRun, loadDraft, parseDiff, putComment, requestBody, rowAnchor, sameAnchor, storeDraft, taskOpinion,
  type ParsedDiff, type ReviewDraft,
} from "../../lib/review";
import { t as tr } from "../../i18n";

const NO_DIFF: ParsedDiff = { rows: [], cut: false };

/**
 * The user's review of a finished task: what its branch changes, line comments, "request changes" and "approve and merge".
 * Comments are kept as a draft in the browser until they are sent, so closing the window loses nothing.
 */
export function ReviewDialog({ taskId, notice, onClose, onDetails }: { taskId: number; notice?: string; onClose: () => void; onDetails: () => void }) {
  const { state: s, refresh } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [info, setInfo] = useState<ReviewInfo | null>(null);
  const [error, setError] = useState(notice ?? "");
  const [picked, setPicked] = useState("");
  const [diff, setDiff] = useState<{ key: string; parsed: ParsedDiff; error: string }>({ key: "", parsed: NO_DIFF, error: "" });
  const [draft, setDraftState] = useState<ReviewDraft>(() => loadDraft(taskId) ?? emptyDraft(""));
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  const task = s?.tasks.find(x => x.id === taskId);
  const run = s ? lastWorkerRun(s, taskId) : undefined;
  const status = task?.status, runId = run?.id;

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await fetch(`/api/task/${taskId}/review`);
        const j = await r.json() as ReviewInfo & { error?: string };
        if (!alive) return;
        if (r.ok) setInfo(j); else setError(j.error ?? tr("board.review.loadFailed"));
      } catch { if (alive) setError(tr("board.review.loadFailed")); }
    })();
    return () => { alive = false; };
  }, [taskId, status, runId, reload]);

  const files = info?.files ?? [];
  const file = files.some(f => f.path === picked) ? picked : files[0]?.path ?? "";
  const version = info ? info.head ?? "run" + (info.runId ?? 0) : "";
  const diffKey = file ? version + ":" + reload + ":" + file : "";
  useEffect(() => {
    if (!diffKey) return;
    let alive = true;
    void (async () => {
      let next = { key: diffKey, parsed: NO_DIFF, error: "" };
      try {
        const r = await fetch(`/api/task/${taskId}/review/diff?head=${encodeURIComponent(info?.head ?? "")}&file=${encodeURIComponent(file)}`);
        const j = await r.json() as { diff?: string; truncated?: boolean; error?: string };
        const parsed = parseDiff(j.diff ?? "");
        next = { ...next, parsed: { rows: parsed.rows, cut: parsed.cut || !!j.truncated }, error: j.error ?? "" };
      } catch { next = { ...next, error: tr("board.review.loadFailed") }; }
      if (alive) setDiff(next);
    })();
    return () => { alive = false; };
  }, [diffKey, taskId, file, info?.head]);

  if (!s || !task) return <><p>{tr("board.taskDialog.notFound")}</p><button type="button" className="btn" onClick={onClose}>{tr("board.taskDialog.close")}</button></>;

  const setDraft = (d: ReviewDraft) => {
    const next = d.comments.length || d.editing ? d : { ...d, version };
    storeDraft(taskId, next);
    setDraftState(next);
  };
  const open = status === "review";
  const branch = info?.mode === "branch";
  const gate = taskGate(s, task);
  const opinion = taskOpinion(s, task);
  const summary = run ? task.log.filter(l => l.by === run.agent).at(-1)?.note : undefined;
  const shown = diff.key === diffKey ? diff : { parsed: NO_DIFF, error: "" };
  const outdated = !!version && draft.comments.length > 0 && !!draft.version && draft.version !== version;
  const here = draft.comments.filter(c => c.file === file);
  const editing = draft.editing?.file === file ? draft.editing : undefined;
  const request = requestBody(draft);

  const closeEditor = (comments = draft.comments) => setDraft({ ...draft, comments, editing: undefined });
  const send = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await postJson(`/api/task/${taskId}/review/${path}`, body);
      if (!r.ok) { setError(r.error); setReload(n => n + 1); void refresh(); return; }
      storeDraft(taskId, null);
      toast(done);
      onClose();
      await refresh();
    } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!isEmptyDraft(draft) && !await confirm({ title: tr("board.review.unsentTitle"), message: tr("board.review.unsentMessage"), confirmLabel: tr("board.card.approve") })) return;
    await send("approve", { head: info?.head ?? "" }, branch && !info.merged ? tr("board.review.mergedToast") : tr("board.review.approvedToast"));
  };
  const requestChanges = () => send("changes", request, tr("board.review.sentToast"));

  const editor = (c: ReviewComment) => (
    <div className="rvc edit">
      <textarea autoFocus aria-label={tr("board.review.commentLabel", { line: c.line })} placeholder={tr("board.review.commentPlaceholder")} maxLength={1000}
        value={c.text} onChange={e => setDraft({ ...draft, editing: { ...c, text: e.target.value } })} />
      <div className="row">
        <button type="button" className="btn sm" onClick={() => closeEditor(putComment(draft.comments, c))}>{tr("board.review.saveComment")}</button>
        <button type="button" className="btn sm" onClick={() => closeEditor()}>{tr("board.taskDialog.cancel")}</button>
      </div>
    </div>
  );

  return (
    <div className="rv">
      <h2>{taskCode(task.id) + " " + task.title}</h2>
      <div className="meta">
        {branch && <>{tr("board.review.branchLabel")} <b>{info.branch}</b>{info.target ? <> → <b>{info.target}</b></> : null} · </>}
        {tr("board.taskDialog.projectLabel")} <b>{task.project || "—"}</b>
        {gate && <> · <span className={"gate " + gate.cls}>{gate.label}</span></>}
      </div>
      {!open && <div className="rvn warn">{tr("board.review.notInReview")}</div>}
      {error && <div className="rvn bad" role="alert">{error}</div>}
      {info?.conflicts && !error && <div className="rvn warn">{tr("board.review.conflicts", { files: info.conflicts.slice(0, 10).join(", ") })}</div>}
      {info?.uncommitted && <div className="rvn warn">{tr("board.review.uncommitted")}</div>}
      {info?.merged && <div className="rvn">{tr("board.review.alreadyMerged")}</div>}
      {info?.mode === "folder" && <div className="rvn">{tr("board.review.folderMode")}</div>}
      {info?.mode === "none" && <div className="rvn">{info.note || tr("board.review.noDiff")}</div>}
      {opinion && <div className="rvn ok"><b>{tr("board.review.opinion", { name: who(s, opinion.by) })}</b> {opinion.note}</div>}
      <div className="rvd">
        {task.description && <details><summary>{tr("board.review.description")}</summary><pre>{task.description}</pre></details>}
        {summary && <details><summary>{tr("board.review.summary")}</summary><pre>{summary}</pre></details>}
      </div>
      {info && info.mode !== "none" && (
        <div className="rvg">
          <div className="rvf">
            {files.length === 0 && <div className="empty">{info.note || tr("board.review.noFiles")}</div>}
            {files.map(f => {
              const tag = fileTag(f.status);
              const n = draft.comments.filter(c => c.file === f.path).length;
              return (
                <button key={f.path} type="button" className={"wfile" + (f.path === file ? " sel" : "")} title={f.path} aria-pressed={f.path === file} onClick={() => setPicked(f.path)}>
                  <span className={"st " + tag.cls}>{tag.tag}</span>
                  <span className="nm"><bdi>{f.path}</bdi></span>
                  {n > 0 && <span className="cn" title={tr("board.review.commentCount", { count: n })}>{n}</span>}
                  <span className="pl">{f.add ? "+" + f.add : ""}</span>
                  <span className="mi">{f.del ? "\u2212" + f.del : ""}</span>
                </button>
              );
            })}
            {info.truncated && <div className="empty">{tr("board.review.filesCut")}</div>}
          </div>
          <div className="rvx" key={file}>
            {shown.error && <div className="empty">{shown.error}</div>}
            <div className="rvt">
              {shown.parsed.rows.map((r, i) => {
                const a = rowAnchor(r);
                if (!a) return <div key={i} className={"rvl " + r.cls}><span className="tx">{r.text}</span></div>;
                const at = { file, ...a, code: r.text.trim().slice(0, 200) };
                const c = here.find(x => sameAnchor(x, at));
                const edit = editing && sameAnchor(editing, at) ? editing : undefined;
                return (
                  <Fragment key={i}>
                    <div className={"rvl " + r.cls}>
                      <button type="button" className="no" disabled={!open} aria-label={tr("board.review.commentLabel", { line: a.line })}
                        onClick={() => setDraft({ ...draft, version, comments: draft.editing ? putComment(draft.comments, draft.editing) : draft.comments, editing: c ?? { ...at, text: "" } })}>
                        <span>{r.old ?? ""}</span><span>{r.new ?? ""}</span>
                      </button>
                      <span className="sg">{r.cls === "add" ? "+" : r.cls === "del" ? "\u2212" : " "}</span>
                      <span className="tx">{r.text || " "}</span>
                    </div>
                    {edit ? editor(edit) : c && <div className="rvc">{c.text}</div>}
                  </Fragment>
                );
              })}
            </div>
            {shown.parsed.cut && <div className="empty">{tr("live.changes.truncated")}</div>}
          </div>
        </div>
      )}
      {draft.comments.length > 0 && (
        <div className="rvs">
          <h3>{tr("board.review.commentCount", { count: draft.comments.length })}</h3>
          {outdated && <div className="rvn warn">{tr("board.review.outdated")}</div>}
          {draft.comments.map(c => (
            <div key={c.file + c.side + c.line} className="rvi">
              <button type="button" className="lnk" onClick={() => setPicked(c.file)}>{c.file + ":" + c.line}</button>
              <span>{c.text}</span>
              <button type="button" className="bd rm" aria-label={tr("board.review.removeComment", { place: c.file + ":" + c.line })} onClick={() => setDraft({ ...draft, comments: draft.comments.filter(x => x !== c) })}>×</button>
            </div>
          ))}
        </div>
      )}
      {open && <textarea className="rvm" aria-label={tr("board.review.noteLabel")} placeholder={tr("board.review.notePlaceholder")} maxLength={8000} value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} />}
      <div className="acts">
        {open && <button type="button" className="btn ok" disabled={busy || !info} onClick={() => void approve()}>{branch && !info.merged ? tr("board.review.approveMerge") : tr("board.card.approve")}</button>}
        {open && <button type="button" className="btn" disabled={busy || (!request.note && !request.comments.length)} onClick={() => void requestChanges()}>{tr("board.review.requestChanges")}</button>}
        <button type="button" className="btn" onClick={onDetails}>{tr("board.review.details")}</button>
        <button type="button" className="btn" onClick={onClose}>{tr("board.taskDialog.close")}</button>
      </div>
    </div>
  );
}
