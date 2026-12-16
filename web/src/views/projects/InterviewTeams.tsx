import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import type { DraftTeam, Skill } from "../../api/types";
import {
  addTeamSkill,
  emptyDraftTeam,
  MAX_TEAM_SKILLS,
  MAX_TEAMS,
  removeDraftTeam,
  renameDraftTeam,
  TEAM_DESC_MAX,
  TEAM_INSTR_MAX,
} from "../../lib/interview";
import { matchSkills } from "../../lib/teams";

const toggle = (list: string[], name: string, on: boolean): string[] =>
  on ? (list.includes(name) ? list : [...list, name]) : list.filter(x => x !== name);

let nextTeamKey = 1;
const makeTeamKeys = (count: number): number[] => Array.from({ length: count }, () => nextTeamKey++);

function DraftTeamBox({ team, idx, teams, skills, busy, idPrefix, onTeamsChange, onRemove }: {
  team: DraftTeam;
  idx: number;
  teams: DraftTeam[];
  skills: Record<string, Skill>;
  busy: boolean;
  idPrefix: string;
  onTeamsChange: (next: DraftTeam[]) => void;
  onRemove: () => void;
}) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const patch = (next: Partial<DraftTeam>) => {
    onTeamsChange(teams.map((t, i) => (i === idx ? { ...t, ...next } : t)));
  };

  const rename = (nextName: string) => {
    if (nextName === team.name) return;
    const oldUnique = teams.filter(t => t.name === team.name).length === 1;
    const newTaken = teams.some((t, i) => i !== idx && t.name === nextName);
    if (oldUnique && !newTaken) {
      onTeamsChange(renameDraftTeam(teams, team.name, nextName));
    } else {
      patch({ name: nextName });
    }
  };

  const confirm = useConfirm();
  const remove = async () => {
    if (!await confirm({ title: "Takımı çıkar", message: team.name + " takımı taslaktan çıkarılsın mı?", confirmLabel: "Çıkar", danger: true })) return;
    onRemove();
  };

  const others = [...new Set(teams.filter((_, j) => j !== idx).map(o => o.name).filter(Boolean))];
  const selectedSkills = new Set(team.skills.map(s => s.name));
  const atSkillCap = team.skills.length >= MAX_TEAM_SKILLS;
  const matches = !atSkillCap && (searchOpen || query.trim().length > 0)
    ? matchSkills(skills, query).filter(k => !selectedSkills.has(k.name)).slice(0, 20)
    : [];

  const pickSkill = (name: string) => {
    const updated = addTeamSkill(team, name);
    if (updated === team) return;
    onTeamsChange(teams.map((t, i) => (i === idx ? updated : t)));
    setQuery("");
  };

  const removeSkill = (name: string) => {
    patch({ skills: team.skills.filter(s => s.name !== name) });
  };

  const checkGroup = (field: "startAfter" | "talksTo") =>
    others.length ? (
      <div className="row">
        {others.map(otherName => (
          <label key={otherName} className="chk">
            <input
              type="checkbox"
              checked={team[field].includes(otherName)}
              disabled={busy}
              onChange={e => patch({ [field]: toggle(team[field], otherName, e.target.checked) })}
            />
            {otherName}
          </label>
        ))}
      </div>
    ) : (
      <span className="empty">Başka takım yok.</span>
    );

  const baseId = idPrefix + "-t-" + idx;

  return (
    <details className="box iv-team">
      <summary className="iv-team-sum">
        <span className="iv-team-name">{team.name || "(adsız)"}</span>
        {team.ownsApi && <span className="ivh">API sahibi</span>}
        {team.startAfter.length > 0 && (
          <span className="hint">{team.startAfter.join(", ") + " bitince başlar"}</span>
        )}
      </summary>
      <div className="iv-team-body">
        <div className="iv-field">
          <div className="iv-fh">
            <label htmlFor={baseId + "-name"}>Ad</label>
          </div>
          <input
            id={baseId + "-name"}
            className="inp"
            maxLength={40}
            value={team.name}
            disabled={busy}
            onChange={e => rename(e.target.value)}
          />
        </div>
        <div className="iv-field">
          <div className="iv-fh">
            <label htmlFor={baseId + "-desc"}>Açıklama</label>
          </div>
          <input
            id={baseId + "-desc"}
            className="inp"
            maxLength={TEAM_DESC_MAX}
            value={team.description}
            disabled={busy}
            onChange={e => patch({ description: e.target.value })}
          />
        </div>
        <div className="iv-field">
          <div className="iv-fh">
            <label htmlFor={baseId + "-instr"}>Talimat</label>
            <span className="iv-cnt">{team.instructions.length + " / " + TEAM_INSTR_MAX}</span>
          </div>
          <textarea
            id={baseId + "-instr"}
            maxLength={TEAM_INSTR_MAX}
            value={team.instructions}
            disabled={busy}
            onChange={e => patch({ instructions: e.target.value })}
          />
        </div>
        <div className="iv-field">
          <div className="iv-fh">
            <span>Başlama sırası</span>
          </div>
          {checkGroup("startAfter")}
        </div>
        <div className="iv-field">
          <div className="iv-fh">
            <span>Haberleşir</span>
          </div>
          {checkGroup("talksTo")}
        </div>
        <label className="chk">
          <input
            type="checkbox"
            checked={team.ownsApi}
            disabled={busy}
            onChange={e => patch({ ownsApi: e.target.checked })}
          />
          API sahibi
        </label>
        <div className="iv-field">
          <div className="iv-fh">
            <label htmlFor={baseId + "-sk"}>Beceriler</label>
            <span className="iv-cnt">{team.skills.length + " / " + MAX_TEAM_SKILLS}</span>
          </div>
          {team.skills.length > 0 ? (
            <div className="iv-sk-list">
              {team.skills.map(sk => (
                <div key={sk.name} className="iv-sk-row">
                  <div className="iv-sk-info">
                    <span className="iv-sk-name">{sk.name}</span>
                    {sk.why && <span className="hint">{sk.why}</span>}
                  </div>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={busy}
                    aria-label={sk.name + " becerisini çıkar"}
                    onClick={() => removeSkill(sk.name)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <span className="empty">Seçili beceri yok.</span>
          )}
          <div className="iv-sk-pick">
            <input
              id={baseId + "-sk"}
              className="inp"
              placeholder={atSkillCap ? "En çok " + MAX_TEAM_SKILLS + " beceri seçilebilir." : "Beceri ara ve ekle…"}
              value={query}
              disabled={busy || atSkillCap}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setSearchOpen(false)}
              onChange={e => setQuery(e.target.value)}
            />
            {!atSkillCap && (searchOpen || query.trim().length > 0) && (
              <div className="iv-sk-res">
                {matches.length > 0 ? (
                  matches.map(k => (
                    <button
                      key={k.name}
                      type="button"
                      className="iv-sk-opt"
                      disabled={busy}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => pickSkill(k.name)}
                    >
                      <span className="iv-sk-name">{k.name}</span>
                      {k.description && <span className="hint">{k.description.slice(0, 100)}</span>}
                    </button>
                  ))
                ) : (
                  <div className="empty">Eşleşen beceri yok.</div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="iv-team-foot">
          <button type="button" className="btn sm bad" disabled={busy} onClick={remove}>
            Takımı sil
          </button>
        </div>
      </div>
    </details>
  );
}

export function InterviewTeams({ teams, skills, busy, idPrefix, onChange }: {
  teams: DraftTeam[];
  skills: Record<string, Skill>;
  busy: boolean;
  idPrefix: string;
  onChange: (next: DraftTeam[]) => void;
}) {
  const [keys, setKeys] = useState<number[]>(() => makeTeamKeys(teams.length));
  let activeKeys = keys;
  if (keys.length !== teams.length) {
    activeKeys = makeTeamKeys(teams.length);
    setKeys(activeKeys);
  }

  const addTeam = () => {
    const k = nextTeamKey++;
    setKeys(prev => [...prev, k]);
    onChange([...teams, emptyDraftTeam(teams)]);
  };

  const removeTeam = (idx: number) => {
    setKeys(prev => prev.filter((_, i) => i !== idx));
    onChange(removeDraftTeam(teams, idx));
  };

  return (
    <div className="iv-teams">
      <div className="iv-fh">
        <h3>{"Takımlar (" + teams.length + ")"}</h3>
      </div>
      {teams.length > 0 ? (
        teams.map((team, idx) => (
          <DraftTeamBox
            key={activeKeys[idx]}
            team={team}
            idx={idx}
            teams={teams}
            skills={skills}
            busy={busy}
            idPrefix={idPrefix}
            onTeamsChange={onChange}
            onRemove={() => removeTeam(idx)}
          />
        ))
      ) : (
        <div className="empty">Taslakta takım yok.</div>
      )}
      <div className="iv-teams-add">
        <button
          type="button"
          className="btn sm"
          disabled={busy || teams.length >= MAX_TEAMS}
          onClick={addTeam}
        >
          + Takım ekle
        </button>
      </div>
    </div>
  );
}
