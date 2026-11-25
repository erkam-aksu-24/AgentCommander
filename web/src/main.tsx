import { createRoot } from "react-dom/client";
import "./theme/tokens.css";
import "./theme/base.css";
import "./theme/layout.css";
import "./theme/sidebar.css";
import "./theme/header.css";
import "./theme/palette.css";
import "./theme/right.css";
import "./theme/board.css";
import "./theme/task-dialog.css";
import { App } from "./App";
import { AppStateProvider } from "./api/AppState";
import { ToastProvider } from "./components/Toast";
import { ErrorBoundary } from "./components/ErrorBoundary";

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <ToastProvider>
      <AppStateProvider>
        <App />
      </AppStateProvider>
    </ToastProvider>
  </ErrorBoundary>,
);
