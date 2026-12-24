import { useCallback, useEffect, useState } from "react";
import { useApp } from "../../api/AppState";
import type { Leftover } from "../../api/types";
import { useConfirm } from "../../components/Confirm";
import { Loading } from "../../components/Loading";
import { useToast } from "../../components/Toast";
import { taskCode } from "../../lib/board";
import { CLEANUP_DAYS, REASON_LABEL, ageText, leftoverKey, lossSummary } from "../../lib/cleanup";
import { t } from "../../i18n";

type Result = { removed: number; failed: { branch: string; error: string }[] };

export function LeftoverRow({ item: l, now, checked, onToggle }: { item: Leftover; now: number; checked: boolean; onToggle(): void }) {
  return (
    <label className="leftover">
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span className="lt">
        <b>{l.taskId === undefined ? l.branch : taskCode(l.taskId) + (l.title ? " · " + l.title : "")}</b>
        <span className="lm">{[l.project, ...(l.taskId === undefined ? [] : [l.branch]), ageText(l.at, now)].join(" · ")}</span>
      </span>
      <span className="ltags">
        <span className={"bdg " + (l.reason === "unmerged" ? "warn" : "")}>{REASON_LABEL[l.reason]}</span>
        <span className="bdg">{l.commits ? t("cleanup.commits", { count: l.commits }) : t("cleanup.noCommits")}</span>
        {l.folder ? <span className="bdg info" title={l.folder}>{t(l.dirty ? "cleanup.folderDirty" : "cleanup.folder")}</span> : null}
      </span>
    </label>
  );
}

/** Branches and folders that blocked, deleted and unmerged tasks left behind. */
export function CleanupBox() {
  const { state, act } = useApp();
  const confirm = useConfirm();
  const toast = useToast();
  const [items, setItems] = useState<Leftover[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/cleanup");
      if (!r.ok) throw new Error(String(r.status));
      const list = ((await r.json()) as { items: Leftover[] }).items;
      setItems(list); setNow(Date.now()); setFailed(false);
    } catch { setFailed(true); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the request
  useEffect(() => { void load(); }, [load]);

  if (!state) return <Loading />;
  const chosen = (items ?? []).filter(l => picked.has(leftoverKey(l)));
  const withFolder = chosen.filter(l => l.folder);
  const toggle = (key: string) => setPicked(p => { const n = new Set(p); if (!n.delete(key)) n.add(key); return n; });

  async function remove(mode: "folder" | "branch", list: Leftover[]) {
    if (mode === "branch") {
      const { commits, dirty } = lossSummary(list);
      const message = t("cleanup.confirm", { count: list.length, commits }) + (dirty ? " " + t("cleanup.confirmDirty", { count: dirty }) : "") + "\n\n" + list.slice(0, 12).map(l => l.branch).join("\n") + (list.length > 12 ? "\n…" : "");
      if (!await confirm({ title: t("cleanup.confirmTitle"), message, confirmLabel: t("cleanup.removeBranch"), danger: true })) return;
    }
    setBusy(true);
    try {
      const r = await act<Result>("/api/cleanup", { mode, items: list.map(({ project, branch, head }) => ({ project, branch, head })) }, { quiet: true });
      if (r) {
        if (r.failed.length) toast(t("cleanup.partly", { removed: r.removed, failed: r.failed.length }), { tone: "warn", detail: r.failed.map(f => f.error).join("\n") });
        else toast(t("cleanup.done", { count: r.removed }));
        setPicked(new Set());
      }
      await load();
    } finally { setBusy(false); }
  }

  const days = state.settings.cleanupDays ?? 0;
  const choices = CLEANUP_DAYS.some(d => d === days) ? [...CLEANUP_DAYS] : [...CLEANUP_DAYS, days];
  return (
    <div className="box">
      <div className="boxh">
        <h3>{t("cleanup.title")}</h3>
        <span className="sub">{items ? t("cleanup.summary", { count: items.length, folders: items.filter(l => l.folder).length }) : ""}</span>
      </div>
      <div className="hint">{t("cleanup.about")}</div>
      <div className="row set-below6 set-wrap">
        <label className="row"><span>{t("cleanup.limit")}</span>
          <select className="sel" value={days} onChange={e => void act("/api/settings", { cleanupDays: Number(e.target.value) })}>
            {choices.map(d => <option key={d} value={d}>{d ? t("cleanup.limitDays", { count: d }) : t("cleanup.limitOff")}</option>)}
          </select>
        </label>
      </div>
      <div className="hint set-hint-top6">{t("cleanup.limitHint")}</div>
      {failed ? <div className="warnbox set-eng-warn">{t("cleanup.loadFailed")}</div> : null}
      {items?.length ? (
        <>
          <div className="row set-below6 set-wrap leftbar">
            <label className="chk">
              <input type="checkbox" checked={chosen.length === items.length} onChange={e => setPicked(new Set(e.target.checked ? items.map(leftoverKey) : []))} />{t("cleanup.all")}
            </label>
            <button type="button" className="btn sm" disabled={busy || !withFolder.length} onClick={() => void remove("folder", withFolder)}>{t("cleanup.removeFolder")}</button>
            <button type="button" className="btn sm bad" disabled={busy || !chosen.length} onClick={() => void remove("branch", chosen)}>{t("cleanup.removeBranch")}</button>
          </div>
          <div className="leftovers">
            {items.map(l => { const key = leftoverKey(l); return <LeftoverRow key={key} item={l} now={now} checked={picked.has(key)} onToggle={() => toggle(key)} />; })}
          </div>
        </>
      ) : items ? <div className="empty">{t("cleanup.empty")}</div> : failed ? null : <Loading />}
    </div>
  );
}
