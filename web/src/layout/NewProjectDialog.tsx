import { useEffect } from "react";
import { Dialog } from "../components/Dialog";
import { NewProjectForm } from "../views/projects/NewProjectForm";
import { t } from "../i18n";

export function NewProjectDialog({ open, onClose, onAdded, onOpenChat }: { open: boolean; onClose: () => void; onAdded: (name: string) => void; onOpenChat: () => void }) {
  // Runs after the Dialog's own effect has opened it (child effects run first).
  useEffect(() => { if (open) document.getElementById("newProjectName")?.focus(); }, [open]);
  return (
    <Dialog open={open} onClose={onClose} label={t("projects.view.newTitle")}>
      <div className="boxh">
        <h2>{t("projects.view.newTitle")}</h2>
        <button type="button" className="btn" title={t("projects.view.defineByChatTitle")} onClick={() => { onClose(); onOpenChat(); }}>
          <img src="/assets/chat.svg" alt="" width={14} height={14} />{t("projects.view.defineByChat")}
        </button>
      </div>
      <NewProjectForm onAdded={name => { onClose(); onAdded(name); }} />
      <div className="row acts"><button type="button" className="btn" onClick={onClose}>{t("common.close")}</button></div>
    </Dialog>
  );
}
