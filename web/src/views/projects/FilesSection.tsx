import { useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { useProjectFiles } from "../../api/useProjectFiles";
import { useToast } from "../../components/Toast";
import { isUploaded, tooBig } from "../../lib/projects";
import { t as tr } from "../../i18n";

function readBase64(f: File): Promise<string> {
  return new Promise(resolve => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result).split(",")[1] || "");
    rd.readAsDataURL(f);
  });
}

export function FilesSection({ name }: { name: string }) {
  const { act } = useApp();
  const toast = useToast();
  const { files, reload } = useProjectFiles(name);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = (list: FileList | null) => {
    if (!list) return;
    for (const f of Array.from(list)) {
      if (tooBig(f.size)) { toast(tr("projects.files.tooBig", { name: f.name }), { tone: "error" }); continue; }
      void readBase64(f).then(async data => {
        const r = await act("/api/project/upload", { name, filename: f.name, data }, { quiet: true });
        if (r) { toast(tr("projects.files.uploadedToast", { name: f.name })); reload(); }
      });
    }
  };

  return (
    <div>
      <div className="sec">{tr("projects.files.title")}</div>
      <div
        className={"drop2" + (over ? " over" : "")}
        onClick={() => input.current?.click()}
        onDragOver={e => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
      >
        {tr("projects.files.drop")}
        <input
          ref={input}
          type="file"
          multiple
          accept=".md,.markdown,.txt,.pdf,.json,.yaml,.yml,.csv"
          hidden
          onClick={e => e.stopPropagation()}
          onChange={e => { upload(e.target.files); e.target.value = ""; }}
        />
      </div>
      {(files ?? []).map(f => {
        const up = isUploaded(f);
        return (
          <div className="frow" key={f.path}>
            <span className="n" title={f.path}>{f.name}</span>
            <span className="row">
              <span className="bd">{up ? tr("projects.files.uploaded") : tr("projects.files.inFolder")}</span>
              {up ? <button className="btn sm bad" onClick={async () => { await act("/api/project/file/delete", { name, filename: f.name }, { quiet: true }); reload(); }}>{tr("projects.files.delete")}</button> : null}
            </span>
          </div>
        );
      })}
      {files && !files.length ? <div className="hint after">{tr("projects.files.empty")}</div> : null}
    </div>
  );
}
