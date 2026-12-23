import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { useToast } from "../../components/Toast";
import { gateCommands, gateDraft, type GateDraft } from "../../lib/projects";
import { t as tr } from "../../i18n";

// Unsaved edits per project; outside the component because the projects view unmounts on every view switch.
const drafts = new Map<string, GateDraft>();

/** The project's automatic checks: commands run in a finished task's folder before its review. */
export function GateSection({ project }: { project: Project }) {
  const { act } = useApp();
  const toast = useToast();
  const [draft, setDraft] = useState<GateDraft | null>(() => drafts.get(project.name) ?? null);
  const [busy, setBusy] = useState(false);
  const form = draft ?? gateDraft(project);
  const edit = (d: GateDraft | null) => {
    if (d) drafts.set(project.name, d); else drafts.delete(project.name);
    setDraft(d);
  };

  async function save() {
    setBusy(true);
    try {
      if (await act("/api/project/gate", { name: project.name, enabled: form.enabled, commands: gateCommands(form.text) })) edit(null);
    } finally { setBusy(false); }
  }

  async function suggest() {
    setBusy(true);
    try {
      const r = await fetch("/api/project/gate/suggest?name=" + encodeURIComponent(project.name));
      const commands = r.ok ? ((await r.json()) as { commands: string[] }).commands : [];
      if (!commands.length) { toast(tr("projects.gate.noSuggestion")); return; }
      edit({ ...form, text: [...new Set([...gateCommands(form.text), ...commands])].join("\n") });
    } catch { toast(tr("projects.gate.noSuggestion")); } finally { setBusy(false); }
  }

  return (
    <div>
      <div className="sec">{tr("projects.gate.title")}</div>
      <label className="chk">
        <input type="checkbox" checked={form.enabled} onChange={e => edit({ ...form, enabled: e.target.checked })} />{tr("projects.gate.enable")}
      </label>
      <textarea className="conv gatecmd" aria-label={tr("projects.gate.title")} placeholder={tr("projects.gate.placeholder")} spellCheck={false}
        value={form.text} onChange={e => edit({ ...form, text: e.target.value })} />
      <div className="row after">
        <button type="button" className="btn sm" disabled={busy || !draft} onClick={() => void save()}>{tr("projects.gate.save")}</button>
        <button type="button" className="btn sm" disabled={busy} onClick={() => void suggest()}>{tr("projects.gate.suggest")}</button>
        <span className="hint">{tr("projects.gate.hint")}</span>
      </div>
      <div className="hint after gaterisk">{tr("projects.gate.risk")}</div>
    </div>
  );
}
