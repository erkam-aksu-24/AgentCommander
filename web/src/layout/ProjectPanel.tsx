import { useRef } from "react";
import { useApp } from "../api/AppState";
import { useConfirm } from "../components/Confirm";
import { Menu, type MenuItem } from "../components/Menu";
import { useToast } from "../components/Toast";
import { filteredTaskCount, projectNames, validProjectFilter } from "../lib/derive";
import { t } from "../i18n";

/** The project list on the left: pick one, add one, and the archive / restore / remove menu of each row. */
export function ProjectPanel({ projFilter, onPick, onNew }: { projFilter: string; onPick: (name: string) => void; onNew: () => void }) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const selected = s ? validProjectFilter(s, projFilter) : projFilter;
  const names = s ? projectNames(s) : { active: [], archived: [] };
  const panel = useRef<HTMLElement>(null);

  // The row moves or goes away together with its focused button: the selected row takes the focus then.
  const keepFocus = () => requestAnimationFrame(() => {
    if (document.activeElement === document.body) panel.current?.querySelector<HTMLElement>("[aria-current=true]")?.focus({ preventScroll: true });
  });

  const archive = async (name: string, on: boolean) => {
    if (!await act("/api/project/archive", { name, on }, { quiet: true })) return;
    toast(t(on ? "shell.projects.archivedToast" : "shell.projects.restoredToast", { name }));
    keepFocus();
  };
  const remove = async (name: string) => {
    if (await confirm({ title: t("shell.projects.removeTitle"), message: t("shell.projects.removeMessage", { name }), confirmLabel: t("shell.projects.remove"), danger: true })) {
      if (await act("/api/project/delete", { name }, { quiet: true })) keepFocus();
    }
  };
  const menu = (name: string, on: boolean) => {
    const items: MenuItem[] = [
      { label: t(on ? "shell.projects.archive" : "shell.projects.restore"), onSelect: () => void archive(name, on) },
      { label: t("shell.projects.remove"), onSelect: () => void remove(name), danger: true },
    ];
    return <Menu label={t("shell.projects.menu", { name })} items={items} />;
  };

  const text = (label: string, name: string) => (
    <><span className="pn" title={label}>{label}</span>{s ? <span className="cnt">{filteredTaskCount(s, name)}</span> : null}</>
  );
  const pick = (name: string, label: string) => (
    <button type="button" className="pname" aria-current={selected === name ? "true" : undefined} onClick={() => onPick(name)}>{text(label, name)}</button>
  );

  return (
    <aside className="left" id="projects-panel" ref={panel} aria-label={t("shell.projects.title")}>
      <div className="cap">{t("shell.projects.title")}</div>
      <button type="button" className="btn pri" onClick={onNew}>{t("shell.projects.add")}</button>
      <ul>
        <li className="prow all">{pick("", t("shell.projects.all"))}</li>
        {names.active.map(n => <li key={n} className="prow">{pick(n, n)}{menu(n, true)}</li>)}
      </ul>
      {names.archived.length > 0 && (
        <details>
          <summary>{t("shell.projects.archived", { count: names.archived.length })}</summary>
          <ul>
            {names.archived.map(n => <li key={n} className="prow"><span className="pname">{text(n, n)}</span>{menu(n, false)}</li>)}
          </ul>
        </details>
      )}
    </aside>
  );
}
