import { useCallback, useEffect, useRef, useState } from "react";
import { visibleInterval } from "../../hooks/useVisibleInterval";
import type { ChangedFile } from "../../api/types";
import { changesSig, changesSummary, diffRows, nextFile, type DiffRow } from "../../lib/live";

export type LiveChanges = {
  files: ChangedFile[] | null; note: string; error: string; summary: string;
  file: string; selectFile: (path: string) => void; diff: DiffRow[];
};

const POLL_MS = 2500;

// The selected file outlives the component (the live view unmounts on every view switch); it only
// applies again when the same source is shown.
let selected = { src: "", file: "" };

type Info = { files: ChangedFile[] | null; note: string; error: string; summary: string };
const NO_INFO: Info = { files: null, note: "", error: "", summary: "" };

export function useLiveChanges(src: string, onChanged: () => void): LiveChanges {
  const [info, setInfo] = useState<Info>(NO_INFO);
  const [file, setFile] = useState(() => (selected.src === src ? selected.file : ""));
  const [diff, setDiff] = useState<DiffRow[]>([]);

  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const srcRef = useRef(src);
  srcRef.current = src;
  const fileRef = useRef(file);
  const diffFor = useRef(""); // file whose diff was requested last; "" when nothing is loaded
  const diffSeq = useRef(0); // every diff request, clear and source change bumps it

  const loadDiff = useCallback(async (f: string) => {
    const s = srcRef.current;
    const seq = ++diffSeq.current;
    diffFor.current = f;
    try {
      const j = await (await fetch("/api/changes/diff?src=" + encodeURIComponent(s) + "&file=" + encodeURIComponent(f))).json();
      if (seq !== diffSeq.current) return;
      setDiff(j.error ? [{ cls: "meta", text: j.error }] : diffRows(j.diff, j.truncated));
    } catch { if (seq === diffSeq.current) diffFor.current = ""; }
  }, []);

  const clearDiff = useCallback(() => {
    diffSeq.current++;
    diffFor.current = "";
    setDiff([]);
  }, []);

  const pick = useCallback((f: string) => {
    fileRef.current = f;
    selected = { src: srcRef.current, file: f };
    setFile(f);
    if (f) void loadDiff(f); else clearDiff();
  }, [loadDiff, clearDiff]);

  useEffect(() => {
    let alive = true;
    let busy = false;
    let sig: string | null = null;
    const f0 = selected.src === src ? selected.file : "";
    fileRef.current = f0;
    setFile(f0);
    setInfo(NO_INFO);
    clearDiff();
    if (!src) return;

    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const j = await (await fetch("/api/changes?src=" + encodeURIComponent(src))).json();
        if (!alive || srcRef.current !== src) return;
        if (j.error) {
          setInfo({ files: null, note: "", error: j.error, summary: "" });
          clearDiff();
          return;
        }
        const files: ChangedFile[] = j.files ?? [];
        setInfo({ files, note: j.note ?? "", error: "", summary: changesSummary(files, !!j.source?.live) });
        const next = changesSig(files);
        const changed = sig !== null && sig !== next;
        sig = next;
        if (changed) onChangedRef.current();
        const nf = nextFile(files, fileRef.current);
        if (nf !== fileRef.current) pick(nf);
        else if (nf && (changed || diffFor.current !== nf)) void loadDiff(nf);
      } catch { /* try again on the next tick */ } finally { busy = false; }
    };
    void poll();
    const stopTimer = visibleInterval(() => void poll(), POLL_MS);
    return () => { alive = false; stopTimer(); };
  }, [src, pick, loadDiff, clearDiff]);

  return { ...info, file, selectFile: pick, diff };
}
