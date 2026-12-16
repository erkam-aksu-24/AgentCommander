import { useEffect, useRef } from "react";
import { EMPTY_CHANGES, fileTag } from "../../lib/live";
import type { LiveChanges } from "./useLiveChanges";
import { t } from "../../i18n";

export function ChangesPane({ changes }: { changes: LiveChanges }) {
  const { files, note, error, summary, file, selectFile, diff } = changes;
  const diffBox = useRef<HTMLDivElement>(null);
  // A different file starts at the top; a refresh of the same file keeps the scroll position.
  useEffect(() => { if (diffBox.current) diffBox.current.scrollTop = 0; }, [file]);

  return (
    <div className="wpane">
      <div className="wh"><span>{t("live.changes.heading")}</span><span className="empty">{summary}</span></div>
      <div className="wfiles">
        {error ? <div className="empty">{error}</div>
          : files && files.length === 0 ? <div className="empty">{note || EMPTY_CHANGES}</div>
          : files && (
            <>
              {note && <div className="empty note">{note}</div>}
              {files.map(f => {
                const tag = fileTag(f.status);
                return (
                  <button key={f.path} type="button" className={"wfile" + (f.path === file ? " sel" : "")} title={f.path} aria-pressed={f.path === file} onClick={() => selectFile(f.path)}>
                    <span className={"st " + tag.cls}>{tag.tag}</span>
                    <span className="nm">{f.path}</span>
                    <span className="pl">{f.add ? "+" + f.add : ""}</span>
                    <span className="mi">{f.del ? "\u2212" + f.del : ""}</span>
                  </button>
                );
              })}
            </>
          )}
      </div>
      <div className="wdiff" ref={diffBox}>
        {diff.map((r, i) => <div key={i} className={r.cls}>{r.text}</div>)}
      </div>
    </div>
  );
}
