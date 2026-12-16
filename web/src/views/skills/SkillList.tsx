import { useEffect, useEffectEvent, useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { Skill } from "../../api/types";
import { PageActions } from "../../layout/PageActions";
import { useToast } from "../../components/Toast";
import { LEVEL_NAMES } from "../../lib/board";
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
      .then(j => setText(j.content || "(boş)"), () => {
        setText("(boş)");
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
    if (needsSizeConfirm(k, patch) && !await confirm({ title: "Beceri boyutu", message: sizeConfirmText(k), confirmLabel: "Devam et" })) return;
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
            <span className="kb">{skillKbOf(k) + " KB"}</span>
          </h3>
          {k.description && <div className="s clamp3">{k.description}</div>}
        </div>
        <div className="row">
          <button className="btn sm" onClick={toggle}>{shown ? "Gizle" : "Göster"}</button>
          <button className="btn sm" onClick={() => onEdit(k)}>Düzenle</button>
          <button
            className="btn sm bad"
            onClick={async () => { if (await confirm({ title: "Beceriyi sil", message: k.name + " silinsin mi?", confirmLabel: "Sil", danger: true })) void act("/api/skill/delete", { name: k.name }, { quiet: true }); }}
          >Sil</button>
        </div>
      </div>
      <div className="row targets" role="group" aria-label="Kime uygulanır">
        {chip("Tüm ajanlar", !!k.global, { global: !k.global }, "Tüm işçiler ve üst ajan")}
        {chip("Üst ajan", !!k.manager, { manager: !k.manager }, "Planlama ve incelemede üst ajan")}
        {LEVELS.map(n => chip(n + " " + LEVEL_NAMES[n], lv.includes(n), { levels: toggleLevel(k.levels, n) }, "Seviye " + n + " işçileri"))}
      </div>
      {shown && <pre>{text ?? "Yükleniyor…"}</pre>}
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
      if (r) toast(r.added.length ? r.added.length + " beceri eklendi" : "Yeni beceri yok");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <PageActions>
        <button className="btn" disabled={syncing} onClick={sync} title="Claude Code'daki becerileri (Figma gibi eklentiler dahil) kütüphaneye ekler">
          <img src="/assets/sync.svg" alt="" width={12} height={12} />Claude Code becerilerini eşitle
        </button>
      </PageActions>
      <div className="row skills-bar">
        <input
          className="inp skills-search"
          placeholder="Becerilerde ara: ad, açıklama, kaynak…"
          value={query}
          onChange={e => { setQuery(e.target.value); setLimit(SKILL_PAGE); }}
        />
        <label className="chk">
          <input type="checkbox" checked={appliedOnly} onChange={e => { setAppliedOnly(e.target.checked); setLimit(SKILL_PAGE); }} />
          yalnızca uygulananlar
        </label>
        <span className="empty">{countText(matched.length, total)}</span>
      </div>
      <div className="sklist">
        {matched.length
          ? matched.slice(0, limit).map(k => <SkillCard key={k.name} k={k} onEdit={onEdit} />)
          : <div className="empty">{total ? "Eşleşen beceri yok." : "Henüz beceri yok. Bir SKILL.md / .md dosyası yükleyin."}</div>}
      </div>
      {remaining > 0 && (
        <div className="row skills-more">
          <button className="btn" onClick={() => setLimit(limit + SKILL_PAGE)}>{moreText(remaining)}</button>
        </div>
      )}
    </>
  );
}
