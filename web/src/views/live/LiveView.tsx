import { useEffect, useState } from "react";
import { useApp } from "../../api/AppState";
import { NO_SOURCE_LABEL, checkUrl, pickSource, urlPlaceholder, watchSources, type LiveMode } from "../../lib/live";
import { ChangesPane } from "./ChangesPane";
import { DevServerBar } from "./DevServerBar";
import { LocksBox } from "./LocksBox";
import { useDevServer } from "./useDevServer";
import { PreviewPane } from "./PreviewPane";
import { useLiveChanges } from "./useLiveChanges";
import { usePreviewSelect } from "./usePreviewSelect";
import { t } from "../../i18n";

const MODES: { id: LiveMode; label: string }[] = [
  { id: "changes", label: t("live.view.modeChanges") },
  { id: "preview", label: t("live.view.modePreview") },
  { id: "both", label: t("live.view.modeBoth") },
];

type Draft = { mode: LiveMode; auto: boolean; urlInput: string; ext: string };

// The toolbar choices live outside the component because the live view unmounts on every view
// switch; the old UI only hid the section. The source is not kept: the board's "Canlı izle" wins.
let liveDraft: Draft = { mode: "both", auto: true, urlInput: "", ext: "" };

function storedSrc(): string {
  try { return localStorage.getItem("watchSrc") ?? ""; } catch { return ""; }
}
function storeSrc(v: string) {
  try { localStorage.setItem("watchSrc", v); } catch { /* storage unavailable */ }
}

export function LiveView() {
  const { state } = useApp();
  const [src, setSrc] = useState(storedSrc);
  const [draft, setDraftState] = useState(() => liveDraft);
  const [urlError, setUrlError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const { mode, auto, urlInput, ext } = draft;
  const setDraft = (p: Partial<Draft>) => {
    liveDraft = { ...liveDraft, ...p };
    setDraftState(liveDraft);
  };

  const srcs = state ? watchSources(state) : [];
  const eff = pickSource(srcs, src);
  // A source that is gone (or none picked yet) falls back to the one pickSource chose; every source shown is remembered.
  if (state && eff !== src) setSrc(eff);
  useEffect(() => { if (src) storeSrc(src); }, [src]);

  const changes = useLiveChanges(eff, () => { if (auto) setReloadKey(k => k + 1); });
  const dev = useDevServer(eff);
  // A running dev server replaces the static preview, unless the user typed an address of their own.
  const devUrl = dev.status?.state === "running" ? dev.status.url : "";
  const preview = usePreviewSelect(eff, ext || devUrl);

  const pickFromUser = (v: string) => {
    setSrc(v);
    storeSrc(v);
    setDraft({ ext: "", urlInput: "" });
    setUrlError("");
  };
  const open = () => {
    const v = urlInput.trim();
    if (!v) { setDraft({ ext: "" }); setUrlError(""); preview.reselect(); return; }
    const err = checkUrl(v);
    if (err) { setUrlError(err); return; }
    setDraft({ ext: v });
    setUrlError("");
  };

  return (
    <div className="scroll">
      <section className="view on">
        <div className="watch">
          <form className="wbar box" onSubmit={e => { e.preventDefault(); open(); }}>
            <div className="wrow">
              <label className="wsrc"><span>{t("live.view.sourceRun")}</span>
                <select className="sel src" value={eff} onChange={e => pickFromUser(e.target.value)}>
                  {srcs.length ? srcs.map(x => <option key={x.id} value={x.id}>{x.label}</option>) : <option value="">{state ? NO_SOURCE_LABEL : ""}</option>}
                </select>
              </label>
              <div className="seg" role="group" aria-label={t("live.view.viewGroup")}>
                {MODES.map(m => (
                  <button key={m.id} type="button" className={mode === m.id ? "on" : ""} aria-pressed={mode === m.id} onClick={() => setDraft({ mode: m.id })}>{m.label}</button>
                ))}
              </div>
              <label className="chk wauto"><input type="checkbox" checked={auto} onChange={e => setDraft({ auto: e.target.checked })} />{t("live.view.autoRefresh")}</label>
            </div>
            {mode !== "changes" && (
              <div className="wrow">
                <input className="inp url" aria-label={t("live.view.urlLabel")} value={urlInput} placeholder={urlPlaceholder(preview.suggested)} onChange={e => setDraft({ urlInput: e.target.value })} />
                <button type="submit" className="btn sm">{t("live.view.open")}</button>
                <button type="button" className="btn sm" onClick={() => setReloadKey(k => k + 1)}>{t("live.view.refresh")}</button>
                <span className="empty">{urlError || preview.note}</span>
              </div>
            )}
          </form>
          <LocksBox locks={state?.locks} />
          <div className={"wgrid" + (mode === "both" ? "" : " one")}>
            {mode !== "preview" && <ChangesPane changes={changes} />}
            {mode !== "changes" && <PreviewPane url={preview.url} reloadKey={reloadKey} />}
          </div>
          <DevServerBar dev={dev} />
        </div>
      </section>
    </div>
  );
}
