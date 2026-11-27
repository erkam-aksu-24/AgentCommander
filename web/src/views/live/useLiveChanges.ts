import type { ChangedFile } from "../../api/types";
import type { DiffRow } from "../../lib/live";

export type LiveChanges = {
  files: ChangedFile[] | null; note: string; error: string; summary: string;
  file: string; selectFile: (path: string) => void; diff: DiffRow[];
};

// Placeholder: task 2 fills in polling, diff loading and the auto-reload signal.
export function useLiveChanges(_src: string, _onChanged: () => void): LiveChanges {
  return { files: null, note: "", error: "", summary: "", file: "", selectFile: () => {}, diff: [] };
}
