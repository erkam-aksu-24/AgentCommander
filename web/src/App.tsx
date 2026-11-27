import { useEffect, useState } from "react";
import { Header } from "./layout/Header";
import { PauseBar } from "./layout/PauseBar";
import { RightPanel } from "./layout/RightPanel";
import { Sidebar } from "./layout/Sidebar";
import { parseViewHash, type ViewId } from "./lib/views";
import { Placeholder } from "./views/Placeholder";
import { BoardView } from "./views/board/BoardView";
import { ProjectsView } from "./views/projects/ProjectsView";
import { ModelsView } from "./views/models/ModelsView";
import { TeamsView } from "./views/teams/TeamsView";
import { SkillsView } from "./views/skills/SkillsView";
import { LiveView } from "./views/live/LiveView";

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
  const [stopped, setStopped] = useState(false);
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

  if (stopped) return <div className="stopped">Sunucu durduruldu. Bu pencereyi kapatabilirsiniz.</div>;
  return (
    <>
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Panoya geç</a>
      <div className={"app" + (rightOpen ? "" : " noright")}>
        <Sidebar view={view} onView={id => { location.hash = id; }} projFilter={projFilter} onProjFilter={setProjFilter} onStopped={() => setStopped(true)} />
        <main className="center" id="main" tabIndex={-1}>
          <Header view={view} projFilter={projFilter} rightOpen={rightOpen} onToggleRight={toggleRight} />
          <PauseBar />
          {view === "board" ? <BoardView projFilter={projFilter} />
            : view === "projects" ? <ProjectsView onShowOnBoard={n => { setProjFilter(n); location.hash = "board"; }} />
            : view === "teams" ? <TeamsView />
            : view === "team" ? <ModelsView />
            : view === "skills" ? <SkillsView />
            : view === "live" ? <LiveView />
            : <Placeholder />}
        </main>
        <RightPanel />
      </div>
    </>
  );
}
