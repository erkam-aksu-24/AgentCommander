import { Component, type ReactNode } from "react";
import { t } from "../i18n";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false };
  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash">
        <p>{t("shell.crash.message")}</p>
        <pre>{String(this.state.error)}</pre>
        <button className="btn" onClick={() => location.reload()}>{t("shell.crash.reload")}</button>
      </div>
    );
  }
}
