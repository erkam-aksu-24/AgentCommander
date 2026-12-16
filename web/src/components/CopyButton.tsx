import { useState } from "react";
import { t } from "../i18n";

/** Copies `text` to the clipboard and confirms it on the button. */
export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn sm" onClick={() => { void navigator.clipboard.writeText(text).then(() => setDone(true), () => {}); }}>
      {done ? t("common.copied") : t("common.copy")}
    </button>
  );
}
