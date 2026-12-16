import { useEffect, useRef, useState } from "react";
import { useToast } from "../../components/Toast";
import { useConfirm } from "../../components/Confirm";
import { postJson } from "../../api/client";
import { refreshEngine, reloadEngines, setupManager, useEngines } from "../../api/useEngines";
import { stateBadge } from "../../lib/models";
import { CopyButton } from "../../components/CopyButton";

const POLL_MS = 4000;
const POLL_MAX = 45; // about three minutes for the user to finish the tool's own login
const SETUP_STATE = { ok: "Bağlı", missing: "Bağlı değil", stale: "Eski yol" } as const;
const SETUP_CONFIRM =
  "Antigravity'nin genel MCP listesine panelin collab sunucusu eklenecek. agy'yi panel dışında açtığınızda da bu araçlar görünür. Devam edilsin mi?";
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
    if (!await confirm({ title: "Antigravity bağlantısı", message: SETUP_CONFIRM, confirmLabel: "Bağla" })) return;
    mark(id, "setup");
    const r = await setupManager(id);
    mark(id);
    if (!r.engine) toast(r.error ?? "Üst ajan bağlantısı kurulamadı", { tone: "error" });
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
        <h3>Motorlar ve durum rozetleri</h3>
        <span className="sub">Görevleri çalıştıran araçlar. Bağlan, aracın kendi giriş penceresini açar; bilgilerinizi orada girersiniz, panel görmez.</span>
      </div>
      {!loaded ? <div className="empty">Motorlar denetleniyor…</div>
        : !engines.length ? (
          <div className="empty">
            Motor listesi alınamadı.
            <button type="button" className="btn sm eng-retry" disabled={retrying} onClick={() => void retry()}>{retrying ? "Deneniyor…" : "Yeniden dene"}</button>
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
                    {e.managerSetup ? <div className="hint">{"Üst ajan bağlantısı: " + SETUP_STATE[e.managerSetup.state]}</div> : null}
                    {e.managerSetup?.legacy.length ? (
                      <div className="hint">{`Eski collab kaydı (${e.managerSetup.legacy.join(", ")}) silinmiş bir klasörü gösteriyor olabilir; agy'de "agy mcp remove <ad>" ile kaldırabilirsiniz.`}</div>
                    ) : null}
                    {wait === "login" ? <div className="hint">Giriş penceresi açıldı; giriş bitince durum kendiliğinden yenilenir.</div> : null}
                  </div>
                  <div className="eng-acts">
                    {e.state !== "missing" ? <button type="button" className="btn sm" disabled={!!wait} onClick={() => void connect(e.id)}>Bağlan</button> : null}
                    {e.state !== "missing" && e.managerSetup && e.managerSetup.state !== "ok" ? (
                      <button type="button" className="btn sm" disabled={!!wait} onClick={() => void linkManager(e.id)}>
                        {wait === "setup" ? "Bağlanıyor…" : "Üst ajan için bağla"}
                      </button>
                    ) : null}
                    <button type="button" className="btn sm" disabled={!!wait} onClick={() => void check(e.id)}>{wait === "check" ? "Denetleniyor…" : "Yeniden denetle"}</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
}
