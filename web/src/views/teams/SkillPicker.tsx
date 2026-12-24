import { useState } from "react";
import { useApp } from "../../api/AppState";
import { matchSkills, selectedKb, skillKb } from "../../lib/teams";
import { t } from "../../i18n";

/** Searchable checkbox list of the skill library, shared by the team and the profile editor. */
export function SkillPicker({ value, onChange }: { value: string[]; onChange(skills: string[]): void }) {
  const { state } = useApp();
  const [q, setQ] = useState("");
  const skills = state?.skills ?? {};
  const ms = matchSkills(skills, q);
  const sel = new Set(value);
  const setMany = (names: string[], on: boolean) => {
    const s = new Set(value);
    for (const n of names) { if (on) s.add(n); else s.delete(n); }
    onChange([...s]);
  };
  return (
    <>
      <div className="row bottom">
        <input className="inp search" placeholder={t("teams.editor.searchPlaceholder")} value={q} onChange={e => setQ(e.target.value)} />
        <button type="button" className="btn sm" onClick={() => setMany(ms.map(k => k.name), true)}>{t("teams.editor.selectVisible")}</button>
        <button type="button" className="btn sm" onClick={() => setMany(ms.map(k => k.name), false)}>{t("teams.editor.clearVisible")}</button>
      </div>
      <div className="meta info">
        {t("teams.editor.selectedInfo", { count: sel.size, kb: selectedKb(skills, value), matched: ms.length })}
      </div>
      <div className="skills">
        {ms.length
          ? ms.slice(0, 100).map(k => (
              <label key={k.name} className="chk skill">
                <input type="checkbox" checked={sel.has(k.name)} onChange={e => setMany([k.name], e.target.checked)} />
                <span>
                  <b>{k.name + " "}</b>
                  <span className="bd">{t("teams.editor.kb", { kb: skillKb(k.size) })}</span>
                  <div className="hint">{(k.description ?? "").slice(0, 140)}</div>
                </span>
              </label>
            ))
          : <div className="empty">{t("teams.editor.noMatch")}</div>}
      </div>
    </>
  );
}
