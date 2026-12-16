import { useEffect, useEffectEvent, useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { Skill } from "../../api/types";
import { PageActions } from "../../layout/PageActions";
import { useToast } from "../../components/Toast";
import { LEVEL_NAMES } from "../../lib/board";
import { t } from "../../i18n";
import {
  SKILL_PAGE, countText, filterSkills, moreText, needsSizeConfirm, sizeConfirmText,
  skillKbOf, targetBody, toggleLevel, type TargetPatch,
} from "../../lib/skills";

const LEVELS = [1, 2, 3, 4, 5, 6];

// Search and the applied-only filter survive view switches (the view unmounts); the old UI kept both.
let savedQuery = "";
let savedAppliedOnly = false;

function SkillCard({ k, onEdit }: { k: Skill; onEdit: (k: Skill) => void }) {
  const { act } = useApp();
  const confirm = useConfirm();
  const [shown, setShown] = useState(false);
  // undefined = not loaded yet; the text is fetched once, on first open.
  const [text, setText] = useState<string | undefined>(undefined);
  const [requested, setRequested] = useState(false);
  const lv = k.levels ?? [];

  // State is only set once the request settles.
  function fetchText() {
    return fetch("/api/skill?name=" + encodeURIComponent(k.name))
      .then(r => r.json())
      .then(j => setText(j.content || t("skills.list.empty")), () => {
        setText(t("skills.list.empty"));
        setRequested(false); // retry on the next open
      });
  }

  function load() {
    setRequested(true);
    void fetchText();
  }

  function toggle() {
    const open = !shown;
    setShown(open);
    if (open && !requested) void load();
  }

  // A save changes updatedAt and size: drop the cached text, and refetch at once if the preview is open.
  const version = k.updatedAt + "|" + k.size;
  const [seenVersion, setSeenVersion] = useState(version);
  if (seenVersion !== version) {
    setSeenVersion(version);
    setText(undefined);
    setRequested(shown); // an open preview refetches below
  }
  const refetch = useEffectEvent(() => { if (shown) void fetchText(); });
  // Runs on mount too, when the preview is still closed (`shown` starts false), so it only fetches after a change.
  useEffect(() => { refetch(); }, [version]);

  async function setTarget(patch: TargetPatch) {
    if (needsSizeConfirm(k, patch) && !await confirm({ title: t("skills.list.sizeTitle"), message: sizeConfirmText(k), confirmLabel: t("skills.list.proceed") })) return;
    void act("/api/skill/targets", targetBody(k, patch), { quiet: true });
  }

  function chip(label: string, on: boolean, patch: TargetPatch, title: string) {
    return (
      <button key={label} type="button" className={"tgt" + (on ? " on" : "")} aria-pressed={on} title={title} onClick={() => void setTarget(patch)}>{label}</button>
    );
  }

  return (
    <div className="gcard skcard">
      <div className="skh">
        <div className="skt">
          <h3>
            {k.name}
            {k.source && <span className="bd">{k.source}</span>}
            <span className="kb">{t("skills.list.kb", { kb: skillKbOf(k) })}</span>
          </h3>
          {k.description && <div className="s clamp3">{k.description}</div>}
        </div>
        <div className="row">
          <button className="btn sm" onClick={toggle}>{shown ? t("skills.list.hide") : t("skills.list.show")}</button>
          <button className="btn sm" onClick={() => onEdit(k)}>{t("skills.list.edit")}</button>
          <button
            className="btn sm bad"
            onClick={async () => { if (await confirm({ title: t("skills.list.deleteTitle"), message: t("skills.list.deleteMessage", { name: k.name }), confirmLabel: t("skills.list.delete"), danger: true })) void act("/api/skill/delete", { name: k.name }, { quiet: true }); }}
          >{t("skills.list.delete")}</button>
        </div>
      </div>
      <div className="row targets" role="group" aria-label={t("skills.list.targets")}>
        {chip(t("skills.list.allAgents"), !!k.global, { global: !k.global }, t("skills.list.allAgentsTitle"))}
        {chip(t("skills.list.manager"), !!k.manager, { manager: !k.manager }, t("skills.list.managerTitle"))}
        {LEVELS.map(n => chip(t("skills.list.level", { n, name: LEVEL_NAMES[n] ?? "" }), lv.includes(n), { levels: toggleLevel(k.levels, n) }, t("skills.list.levelTitle", { n })))}
      </div>
      {shown && <pre>{text ?? t("skills.list.loading")}</pre>}
    </div>
  );
}

export function SkillList({ onEdit }: { onEdit: (k: Skill) => void }) {
  const { state, act } = useApp();
  const toast = useToast();
  const [query, setQueryState] = useState(() => savedQuery);
  const [appliedOnly, setAppliedOnlyState] = useState(() => savedAppliedOnly);
  const setQuery = (v: string) => { savedQuery = v; setQueryState(v); };
  const setAppliedOnly = (v: boolean) => { savedAppliedOnly = v; setAppliedOnlyState(v); };
  const [limit, setLimit] = useState(SKILL_PAGE);
  const [syncing, setSyncing] = useState(false);

  const skills = state?.skills ?? {};
  const total = Object.keys(skills).length;
  const matched = filterSkills(skills, query, appliedOnly);
  const remaining = matched.length - limit;

  async function sync() {
    setSyncing(true);
    try {
      const r = await act<{ added: string[] }>("/api/skills/sync", {}, { quiet: true });
      if (r) toast(r.added.length ? t("skills.list.added", { count: r.added.length }) : t("skills.list.noneAdded"));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <PageActions>
        <button className="btn" disabled={syncing} onClick={sync} title={t("skills.list.syncTitle")}>
          <img src="/assets/sync.svg" alt="" width={12} height={12} />{t("skills.list.sync")}
        </button>
      </PageActions>
      <div className="row skills-bar">
        <input
          className="inp skills-search"
          placeholder={t("skills.list.searchPlaceholder")}
          value={query}
          onChange={e => { setQuery(e.target.value); setLimit(SKILL_PAGE); }}
        />
        <label className="chk">
          <input type="checkbox" checked={appliedOnly} onChange={e => { setAppliedOnly(e.target.checked); setLimit(SKILL_PAGE); }} />
          {t("skills.list.appliedOnly")}
        </label>
        <span className="empty">{countText(matched.length, total)}</span>
      </div>
      <div className="sklist">
        {matched.length
          ? matched.slice(0, limit).map(k => <SkillCard key={k.name} k={k} onEdit={onEdit} />)
          : <div className="empty">{total ? t("skills.list.noMatch") : t("skills.list.noSkills")}</div>}
      </div>
      {remaining > 0 && (
        <div className="row skills-more">
          <button className="btn" onClick={() => setLimit(limit + SKILL_PAGE)}>{moreText(remaining)}</button>
        </div>
      )}
    </>
  );
}
