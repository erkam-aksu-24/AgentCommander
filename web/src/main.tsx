import { createRoot } from "react-dom/client";
import "./theme/tokens.css";
import "./theme/base.css";
import "./theme/layout.css";
import "./theme/sidebar.css";
import "./theme/header.css";
import "./theme/palette.css";
import "./theme/right.css";
import { App } from "./App";
import { AppStateProvider } from "./api/AppState";
import { ToastProvider } from "./components/Toast";

createRoot(document.getElementById("root")!).render(
  <ToastProvider>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </ToastProvider>,
);
