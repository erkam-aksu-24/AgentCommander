import { useState } from "react";
import { Sidebar } from "./layout/Sidebar";
import type { ViewId } from "./lib/views";

export function App() {
  const [view, setView] = useState<ViewId>("board");
  const [projFilter, setProjFilter] = useState("");
  const [stopped, setStopped] = useState(false);

  if (stopped) return <div className="stopped">Sunucu durduruldu. Bu pencereyi kapatabilirsiniz.</div>;
  return (
    <>
      <a className="skip" href="#main">Panoya geç</a>
      <div className="app noright">
        <Sidebar view={view} onView={setView} projFilter={projFilter} onProjFilter={setProjFilter} onStopped={() => setStopped(true)} />
        <main className="center" id="main" tabIndex={-1}></main>
      </div>
    </>
  );
}
