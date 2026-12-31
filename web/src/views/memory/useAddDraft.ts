import { useState } from "react";
import type { MemoryKind, RuleTarget } from "../../api/types";

/** `overrides` = the general rule the new project rule takes the place of. */
export interface AddDraft { kind: MemoryKind; text: string; target?: RuleTarget; overrides?: number }

// The unsaved form lives outside the component because the view unmounts on every view switch.
let saved: AddDraft = { kind: "preference", text: "" };

export function useAddDraft() {
  const [draft, setState] = useState(() => saved);
  const setDraft = (v: AddDraft) => { saved = v; setState(v); };
  /** Clears the form after `sent` was stored, unless something else was typed meanwhile. */
  const sentDraft = (sent: AddDraft) => { if (saved === sent) setDraft({ kind: sent.kind, text: "" }); };
  return { draft, setDraft, sentDraft };
}
