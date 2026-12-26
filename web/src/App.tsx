import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { Loading } from "./components/Loading";
import { Header } from "./layout/Header";
import { PauseBar } from "./layout/PauseBar";
import { PageActionsSlot } from "./layout/PageActions";
import { RightPanel } from "./layout/RightPanel";
import { Sidebar } from "./layout/Sidebar";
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

function initialRightOpen(): boolean {
  try {
    const v = localStorage.getItem("rightOpen");
    if (v !== null) return v === "1";
  } catch { /* storage unavailable: use the width default */ }
  return window.innerWidth >= 1500;
}

export function App() {
  const [view, setView] = useState<ViewId>(() => parseViewHash(location.hash) ?? "board");
  const [projFilter, setProjFilter] = useState("");
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [rightOpen, setRightOpen] = useState(initialRightOpen);

  useEffect(() => {
    const onHash = () => { const v = parseViewHash(location.hash); if (v) setView(v); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const toggleRight = () => {
    const next = !rightOpen;
    setRightOpen(next);
    try { localStorage.setItem("rightOpen", next ? "1" : "0"); } catch { /* ignore */ }
  };

  // "Konuşarak tanımla" on the projects view: open the message panel and put the cursor in the composer.
  const openChat = () => {
    if (!rightOpen) toggleRight();
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".compose textarea")?.focus()));
  };

  // Record<ViewId, ...>: adding a ViewId without a screen fails the build.
  const screens: Record<ViewId, ReactNode> = {
    board: <BoardView projFilter={projFilter} />,
    projects: <ProjectsView projFilter={projFilter} onShowOnBoard={n => { setProjFilter(n); location.hash = "board"; }} onOpenChat={openChat} />,
    memory: <MemoryView projFilter={projFilter} />,
    teams: <TeamsView />,
    team: <ModelsView />,
    skills: <SkillsView />,
    live: <LiveView />,
    usage: <UsageView />,
    settings: <SettingsView />,
  };

  // "Yeni proje ekle" opens the projects view and puts the cursor in the new project form.
  const newProject = () => {
    location.hash = "projects";
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("newProjectName")?.focus()));
  };

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById("main")?.focus(); }}>{t("shell.skipToContent")}</a>
      <TopDock view={view} onView={id => { location.hash = id; }} onNewProject={newProject} />
      <ConnectionBanner />
      <div className={"app" + (rightOpen ? "" : " noright")}>
        <Sidebar projFilter={projFilter} onProjFilter={setProjFilter} />
        <main className="center" id="main" tabIndex={-1}>
          <Header view={view} projFilter={projFilter} rightOpen={rightOpen} onToggleRight={toggleRight} slotRef={setSlot} />
          <PauseBar />
          <PageActionsSlot value={slot}><Suspense fallback={<Loading />}>{screens[view]}</Suspense></PageActionsSlot>
        </main>
        <RightPanel projFilter={projFilter} />
      </div>
    </div>
  );
}
