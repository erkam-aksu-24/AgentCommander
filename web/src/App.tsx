import { useEffect, useState, type ReactNode } from "react";
import { Header } from "./layout/Header";
import { PauseBar } from "./layout/PauseBar";
import { PageActionsSlot } from "./layout/PageActions";
import { RightPanel } from "./layout/RightPanel";
import { Sidebar } from "./layout/Sidebar";
import { TopDock } from "./layout/TopDock";
import { parseViewHash, type ViewId } from "./lib/views";
import { BoardView } from "./views/board/BoardView";
import { ProjectsView } from "./views/projects/ProjectsView";
import { ModelsView } from "./views/models/ModelsView";
import { TeamsView } from "./views/teams/TeamsView";
import { SkillsView } from "./views/skills/SkillsView";
import { LiveView } from "./views/live/LiveView";
import { UsageView } from "./views/usage/UsageView";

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
    teams: <TeamsView />,
    team: <ModelsView />,
    skills: <SkillsView />,
    live: <LiveView />,
    usage: <UsageView />,
  };

  // "Yeni proje ekle" opens the projects view and puts the cursor in the new project form.
  const newProject = () => {
    location.hash = "projects";
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("newProjectName")?.focus()));
  };

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Panoya geç</a>
      <TopDock view={view} onView={id => { location.hash = id; }} onNewProject={newProject} />
      <div className={"app" + (rightOpen ? "" : " noright")}>
        <Sidebar projFilter={projFilter} onProjFilter={setProjFilter} />
        <main className="center" id="main" tabIndex={-1}>
          <Header view={view} projFilter={projFilter} rightOpen={rightOpen} onToggleRight={toggleRight} slotRef={setSlot} />
          <PauseBar />
          <PageActionsSlot value={slot}>{screens[view]}</PageActionsSlot>
        </main>
        <RightPanel projFilter={projFilter} />
      </div>
    </div>
  );
}
