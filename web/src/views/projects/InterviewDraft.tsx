import { useState } from "react";
import { t as tr } from "../../i18n";
import { friendlyError } from "../../lib/errors";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { DraftTeam, Interview, InterviewDraft as InterviewDraftData, Project } from "../../api/types";
import { useToast } from "../../components/Toast";
import { BRIEF_MAX, CONVENTIONS_MAX, draftTeamProblems } from "../../lib/interview";
import { clearAnswerDrafts } from "./InterviewQuestions";
import { InterviewTeams } from "./InterviewTeams";

// Unsaved draft edits per "<project>#<startedAt>" so changes survive dialog close and view switches.
const draftEdits = new Map<string, InterviewDraftData>();

export function clearDraftEdit(projectName: string): void {
  const prefix = projectName + "#";
  for (const key of [...draftEdits.keys()]) {
    if (key.startsWith(prefix)) draftEdits.delete(key);
  }
}

const EMPTY_DRAFT: InterviewDraftData = { brief: "", conventions: "", requirements: "", agents: "" };

export function InterviewDraft({ project, iv, onCancel, onClose, onApplied }: {
  project: Project;
  iv: Interview;
  onCancel?: () => Promise<void> | void;
  onClose?: () => void;
  onApplied?: () => void;
}) {
  const { state, refresh } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);

  const key = project.name + "#" + iv.startedAt;
  const draft = draftEdits.get(key) ?? iv.draft ?? EMPTY_DRAFT;
  const teams = draft.teams ?? [];
  const teamProblems = draftTeamProblems(teams);

  const setField = (field: "brief" | "conventions" | "requirements" | "agents", value: string) => {
    draftEdits.set(key, { ...draft, [field]: value });
    bump(n => n + 1);
  };

  const setTeams = (next: DraftTeam[]) => {
    draftEdits.set(key, { ...draft, teams: next });
    bump(n => n + 1);
  };

  const sendApply = async (overwrite?: unknown, overwriteTeams?: unknown) => {
    const body = overwrite !== undefined || overwriteTeams !== undefined
      ? { name: project.name, draft, teams, overwrite: overwrite ?? [], overwriteTeams: overwriteTeams ?? [] }
      : { name: project.name, draft, teams };
    const r = await fetch("/api/project/interview/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    return { r, j };
  };

  const apply = async () => {
    if (teamProblems.length > 0) return;
    setBusy(true);
    try {
      let { r, j } = await sendApply();
      if (r.status === 409) {
        const msg = typeof j.error === "string" && j.error ? j.error : tr("interview.draft.conflictDefault");
        if (!await confirm({ title: tr("interview.draft.overwriteTitle"), message: tr("interview.draft.overwriteMessage", { reason: msg }), confirmLabel: tr("interview.draft.overwrite"), danger: true })) return;
        ({ r, j } = await sendApply(j.exists ?? [], j.existsTeams ?? []));
      }
      if (!r.ok) {
        const f = friendlyError(typeof j.error === "string" ? j.error : "", r.status);
        toast(f.message, { tone: "error", detail: f.detail });
        return;
      }
      clearDraftEdit(project.name);
      clearAnswerDrafts(project.name);
      onApplied?.();
      await refresh();
      toast(tr("interview.draft.applied"));
      onClose?.();
    } catch (e) {
      const f = friendlyError(e);
      toast(f.message, { tone: "error", detail: f.detail });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="iv-draft">
      <div className="iv-field">
        <div className="iv-fh">
          <label htmlFor={"iv-brief-" + project.name}>{tr("interview.draft.brief")}</label>
          <span className="iv-cnt">{draft.brief.length + " / " + BRIEF_MAX}</span>
        </div>
        <textarea
          id={"iv-brief-" + project.name}
          maxLength={BRIEF_MAX}
          value={draft.brief}
          disabled={busy}
          onChange={e => setField("brief", e.target.value)}
        />
      </div>
      <div className="iv-field">
        <div className="iv-fh">
          <label htmlFor={"iv-conv-" + project.name}>{tr("interview.draft.rules")}</label>
          <span className="iv-cnt">{draft.conventions.length + " / " + CONVENTIONS_MAX}</span>
        </div>
        <textarea
          id={"iv-conv-" + project.name}
          maxLength={CONVENTIONS_MAX}
          value={draft.conventions}
          disabled={busy}
          onChange={e => setField("conventions", e.target.value)}
        />
      </div>
      <div className="iv-field">
        <div className="iv-fh">
          <label htmlFor={"iv-req-" + project.name}>GEREKSINIMLER.md</label>
        </div>
        <textarea
          id={"iv-req-" + project.name}
          className="iv-big"
          value={draft.requirements}
          disabled={busy}
          onChange={e => setField("requirements", e.target.value)}
        />
      </div>
      <div className="iv-field">
        <div className="iv-fh">
          <label htmlFor={"iv-agents-" + project.name}>AGENTS.md</label>
        </div>
        <textarea
          id={"iv-agents-" + project.name}
          className="iv-big"
          value={draft.agents}
          disabled={busy}
          onChange={e => setField("agents", e.target.value)}
        />
      </div>
      <div className="hint">{tr("interview.draft.claudeHint")}</div>
      <InterviewTeams
        teams={teams}
        skills={state?.skills ?? {}}
        busy={busy}
        idPrefix={"iv-" + project.name}
        onChange={setTeams}
      />
      {teamProblems.length > 0 && (
        <ul className="iv-err iv-errs">
          {teamProblems.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
      )}
      <div className="acts">
        <button type="button" className="btn pri" disabled={busy || teamProblems.length > 0} onClick={() => void apply()}>{tr("interview.draft.save")}</button>
        {onCancel ? <button type="button" className="btn bad" disabled={busy} onClick={() => void onCancel()}>{tr("interview.draft.cancel")}</button> : null}
        {onClose ? <button type="button" className="btn" onClick={onClose}>{tr("interview.draft.close")}</button> : null}
      </div>
    </div>
  );
}
