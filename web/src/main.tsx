import { createRoot } from "react-dom/client";
import "./theme/tokens.css";
import "./theme/base.css";
import "./theme/layout.css";
import "./theme/projectpanel.css";
import "./theme/header.css";
import "./theme/palette.css";
import "./theme/right.css";
import "./theme/board.css";
import "./theme/task-dialog.css";
import "./theme/review.css";
import "./theme/markdown.css";
import "./theme/projects.css";
import "./theme/interview.css";
import "./theme/statusbar.css";
import "./theme/teams.css";
import "./theme/models.css";
import "./theme/models-settings.css";
import "./theme/models-levels.css";
import "./theme/models-engines.css";
import "./theme/models-combo.css";
import "./theme/cards.css";
import "./theme/models-agents.css";
import "./theme/skills-form.css";
import "./theme/skills-list.css";
import "./theme/live.css";
import "./theme/usage.css";
import "./theme/memory.css";
import { App } from "./App";
import { AppStateProvider } from "./api/AppState";
import { ConfirmProvider } from "./components/Confirm";
import { ToastProvider } from "./components/Toast";
import { ErrorBoundary } from "./components/ErrorBoundary";

// The inner boundary keeps AppStateProvider mounted on a render crash, so the
// /api/state poll and pagehide beacon go on and the server still sees the panel.
// The outer one is a last resort for crashes in the providers themselves.
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <ToastProvider>
      <ConfirmProvider>
        <AppStateProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </AppStateProvider>
      </ConfirmProvider>
    </ToastProvider>
  </ErrorBoundary>,
);
