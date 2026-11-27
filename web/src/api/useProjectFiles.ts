import { useCallback, useEffect, useState } from "react";

export type ProjectFile = { name: string; where: string; path: string };

/** Requirement files of a project; null until the first answer, refetched on reload(); empty on failure. */
export function useProjectFiles(name: string): { files: ProjectFile[] | null; reload: () => void } {
  const [files, setFiles] = useState<ProjectFile[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/project/files?name=" + encodeURIComponent(name))
      .then(r => r.json())
      .then(j => (Array.isArray(j.files) ? (j.files as ProjectFile[]) : []))
      .catch(() => [] as ProjectFile[])
      .then(f => { if (live) setFiles(f); });
    return () => { live = false; };
  }, [name, tick]);
  const reload = useCallback(() => setTick(t => t + 1), []);
  return { files, reload };
}
