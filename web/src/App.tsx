import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { Loading } from "./components/Loading";
import { Header } from "./layout/Header";
import { PauseBar } from "./layout/PauseBar";
import { PageActionsSlot } from "./layout/PageActions";
import { NewProjectDialog } from "./layout/NewProjectDialog";
import { ProjectPanel } from "./layout/ProjectPanel";
import { RightPanel } from "./layout/RightPanel";
import { TopDock } from "./layout/TopDock";
import { parseViewHash, type ViewId } from "./lib/views";
import { t } from "./i18n";

// Each screen is its own chunk, loaded when first opened.
const BoardView = lazy(() => import("./views/board/BoardView").then(m => ({ default: m.BoardView })));
const ProjectsView = lazy(() => import("./views/projects/ProjectsView").then(m => ({ default: m.ProjectsView })));
const ModelsView = lazy(() => import("./views/models/ModelsView").then(m => ({ default: m.ModelsView })));
const MemoryView = lazy(() => import("./views/memory/MemoryView").then(m => ({ default: m.MemoryView })));
const TeamsView = lazy(() => import("./views/teams/TeamsView").then(m => ({ default: m.TeamsView })));
const SkillsView = lazy(() => import("./views/skills/SkillsView").then(m => ({ default: m.SkillsView })));
const LiveView = lazy(() => import("./views/live/LiveView").then(m => ({ default: m.LiveView })));
const SettingsView = lazy(() => import("./views/settings/SettingsView").then(m => ({ default: m.SettingsView })));
const UsageView = lazy(() => import("./views/usage/UsageView").then(m => ({ default: m.UsageView })));

function stored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function store(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable: not remembered */ }
}

function initialRightOpen(): boolean {
  const v = stored("rightOpen");
  return v !== null ? v === "1" : window.innerWidth >= 1500;
}

// Twice: the change that was just made has to be on screen first.
const focusSoon = (selector: string) => requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()));

export function App() {
  const [view, setView] = useState<ViewId>(() => parseViewHash(location.hash) ?? "board");
  const [projFilter, setProjFilter] = useState(() => stored("project") ?? "");
  const [leftOpen, setLeftOpen] = useState(() => stored("leftOpen") !== "0");
  const [adding, setAdding] = useState(false);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [rightOpen, setRightOpen] = useState(initialRightOpen);

  useEffect(() => {
    const onHash = () => { const v = parseViewHash(location.hash); if (v) setView(v); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => store("project", projFilter), [projFilter]);
  useEffect(() => store("leftOpen", leftOpen ? "1" : "0"), [leftOpen]);

  const toggleRight = () => {
    const next = !rightOpen;
    setRightOpen(next);
    store("rightOpen", next ? "1" : "0");
  };

  // A pick closes the list. The picked row is gone then, so the focus moves to the button that names the project.
  const pick = (name: string) => {
    setProjFilter(name);
    setLeftOpen(false);
    if (leftOpen) focusSoon("#projects-toggle");
  };
  const openProject = (name: string) => { pick(name); location.hash = "projects"; };
  const openList = () => { setLeftOpen(true); focusSoon("#projects-panel button"); };

  // "Konuşarak tanımla" in the new project dialog: open the message panel and put the cursor in the composer.
  const openChat = () => {
    if (!rightOpen) toggleRight();
    focusSoon(".compose textarea");
  };

  // Record<ViewId, ...>: adding a ViewId without a screen fails the build.
  const screens: Record<ViewId, ReactNode> = {
    board: <BoardView projFilter={projFilter} />,
    projects: <ProjectsView projFilter={projFilter} onShowOnBoard={() => { location.hash = "board"; }} onOpenList={openList} onNew={() => setAdding(true)} />,
    memory: <MemoryView projFilter={projFilter} />,
    teams: <TeamsView />,
    team: <ModelsView />,
    skills: <SkillsView />,
    live: <LiveView />,
    usage: <UsageView />,
    settings: <SettingsView />,
  };

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById("main")?.focus(); }}>{t("shell.skipToContent")}</a>
      <TopDock view={view} onView={id => { location.hash = id; }} />
      <ConnectionBanner />
      <div className={"app" + (leftOpen ? "" : " noleft") + (rightOpen ? "" : " noright")}>
        {leftOpen && <ProjectPanel projFilter={projFilter} onPick={pick} onNew={() => setAdding(true)} />}
        <main className="center" id="main" tabIndex={-1}>
          <Header view={view} projFilter={projFilter} onProjFilter={setProjFilter} leftOpen={leftOpen} onToggleLeft={() => setLeftOpen(o => !o)}
            rightOpen={rightOpen} onToggleRight={toggleRight} slotRef={setSlot} />
          <PauseBar />
          <PageActionsSlot value={slot}><Suspense fallback={<Loading />}>{screens[view]}</Suspense></PageActionsSlot>
        </main>
        <RightPanel projFilter={projFilter} onOpenProject={openProject} />
      </div>
      <NewProjectDialog open={adding} onClose={() => setAdding(false)} onAdded={openProject} onOpenChat={openChat} />
    </div>
  );
}
