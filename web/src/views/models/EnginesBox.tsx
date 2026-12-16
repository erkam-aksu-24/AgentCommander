import { useEffect, useRef, useState } from "react";
import { useToast } from "../../components/Toast";
import { useConfirm } from "../../components/Confirm";
import { postJson } from "../../api/client";
import { refreshEngine, reloadEngines, setupManager, useEngines } from "../../api/useEngines";
import { stateBadge } from "../../lib/models";
import { CopyButton } from "../../components/CopyButton";
import { t } from "../../i18n";

const POLL_MS = 4000;
const POLL_MAX = 45; // about three minutes for the user to finish the tool's own login
const SETUP_STATE = { ok: t("models.engines.setup.ok"), missing: t("models.engines.setup.missing"), stale: t("models.engines.setup.stale") } as const;
const SETUP_CONFIRM = t("models.engines.setupConfirm");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function EnginesBox() {
  const { engines, loaded } = useEngines();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<Record<string, "login" | "check" | "setup">>({});
  const [retrying, setRetrying] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const mark = (id: string, what?: "login" | "check" | "setup") => {
    if (alive.current) setBusy(b => { const n = { ...b }; if (what) n[id] = what; else delete n[id]; return n; });
  };

  async function retry() {
    setRetrying(true);
    await reloadEngines();
    if (alive.current) setRetrying(false);
  }

  async function check(id: string) {
    mark(id, "check");
    await refreshEngine(id);
    mark(id);
  }

  async function linkManager(id: string) {
    if (!await confirm({ title: t("models.engines.setupTitle"), message: SETUP_CONFIRM, confirmLabel: t("models.engines.setupConfirmLabel") })) return;
    mark(id, "setup");
    const r = await setupManager(id);
    mark(id);
    if (!r.engine) toast(r.error ?? t("models.engines.setupFailed"), { tone: "error" });
  }

  // The server opens the tool's own login in a visible window; the panel only re-checks the status until it is ready.
  async function connect(id: string) {
    mark(id, "login");
    const r = await postJson("/api/engines/" + encodeURIComponent(id) + "/login", {});
    if (!r.ok) { mark(id); toast(r.error, { tone: "error", detail: r.detail }); return; }
    for (let i = 0; i < POLL_MAX && alive.current; i++) {
      await sleep(POLL_MS);
      if (!alive.current) return;
      if ((await refreshEngine(id))?.state === "ready") break;
    }
    mark(id);
  }

  return (
    <div className="box">
      <div className="boxh">
        <h3>{t("models.engines.title")}</h3>
        <span className="sub">{t("models.engines.sub")}</span>
      </div>
      {!loaded ? <div className="empty">{t("models.engines.checking")}</div>
        : !engines.length ? (
          <div className="empty">
            {t("models.engines.listFailed")}
            <button type="button" className="btn sm eng-retry" disabled={retrying} onClick={() => void retry()}>{retrying ? t("models.engines.retrying") : t("models.engines.retry")}</button>
          </div>
        )
        : (
          <div>
            {engines.map(e => {
              const badge = stateBadge(e.state), wait = busy[e.id];
              return (
                <div className="eng-row" key={e.id}>
                  <div className="eng-name"><b>{e.label}</b><span className={"bd " + badge.cls}>{badge.text}</span></div>
                  <div className="eng-info">
                    {e.detail ? <div className="hint">{e.detail}</div> : null}
                    {e.state === "missing" ? <div className="eng-install"><code>{e.installHint}</code><CopyButton text={e.installHint} /></div> : null}
                    {e.managerSetup ? <div className="hint">{t("models.engines.managerLink", { state: SETUP_STATE[e.managerSetup.state] })}</div> : null}
                    {e.managerSetup?.legacy.length ? (
                      <div className="hint">{t("models.engines.legacy", { names: e.managerSetup.legacy.join(", ") })}</div>
                    ) : null}
                    {wait === "login" ? <div className="hint">{t("models.engines.loginOpened")}</div> : null}
                  </div>
                  <div className="eng-acts">
                    {e.state !== "missing" ? <button type="button" className="btn sm" disabled={!!wait} onClick={() => void connect(e.id)}>{t("models.engines.connect")}</button> : null}
                    {e.state !== "missing" && e.managerSetup && e.managerSetup.state !== "ok" ? (
                      <button type="button" className="btn sm" disabled={!!wait} onClick={() => void linkManager(e.id)}>
                        {wait === "setup" ? t("models.engines.linking") : t("models.engines.linkManager")}
                      </button>
                    ) : null}
                    <button type="button" className="btn sm" disabled={!!wait} onClick={() => void check(e.id)}>{wait === "check" ? t("models.engines.rechecking") : t("models.engines.recheck")}</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
}
