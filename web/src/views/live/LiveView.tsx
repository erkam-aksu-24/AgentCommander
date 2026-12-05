import { useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { NO_SOURCE_LABEL, checkUrl, pickSource, urlPlaceholder, watchSources, type LiveMode } from "../../lib/live";
import { ChangesPane } from "./ChangesPane";
import { DevServerBar } from "./DevServerBar";
import { useDevServer } from "./useDevServer";
import { PreviewPane } from "./PreviewPane";
import { useLiveChanges } from "./useLiveChanges";
import { usePreviewSelect } from "./usePreviewSelect";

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
  useEffect(() => {
    if (!state || eff === src) return;
    setSrc(eff);
    if (eff) storeSrc(eff);
  }, [state, eff, src]);

  const autoRef = useRef(auto);
  autoRef.current = auto;
  const changes = useLiveChanges(eff, () => { if (autoRef.current) setReloadKey(k => k + 1); });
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
          <form className="wbar" onSubmit={e => { e.preventDefault(); open(); }}>
            <select className="sel src" aria-label="Kaynak" value={eff} onChange={e => pickFromUser(e.target.value)}>
              {srcs.length ? srcs.map(x => <option key={x.id} value={x.id}>{x.label}</option>) : <option value="">{state ? NO_SOURCE_LABEL : ""}</option>}
            </select>
            <select className="sel mode" aria-label="Görünüm" value={mode} onChange={e => setDraft({ mode: e.target.value as LiveMode })}>
              <option value="both">Değişiklikler + önizleme</option>
              <option value="changes">Yalnız değişiklikler</option>
              <option value="preview">Yalnız önizleme</option>
            </select>
            <label className="chk"><input type="checkbox" checked={auto} onChange={e => setDraft({ auto: e.target.checked })} />değişince önizlemeyi yenile</label>
            <input className="inp url" value={urlInput} placeholder={urlPlaceholder(preview.suggested)} onChange={e => setDraft({ urlInput: e.target.value })} />
            <button type="submit" className="btn sm">Aç</button>
            <button type="button" className="btn sm" onClick={() => setReloadKey(k => k + 1)}>Yenile</button>
            <span className="empty">{urlError || preview.note}</span>
          </form>
          <DevServerBar dev={dev} />
          <div className={"wgrid" + (mode === "both" ? "" : " one")}>
            {mode !== "preview" && <ChangesPane changes={changes} />}
            {mode !== "changes" && <PreviewPane url={preview.url} reloadKey={reloadKey} />}
          </div>
        </div>
      </section>
    </div>
  );
}
