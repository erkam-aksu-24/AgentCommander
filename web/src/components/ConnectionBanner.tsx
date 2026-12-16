import { useApp } from "../api/AppState";

/** Presentational part, kept separate so it can be rendered without the provider. */
export function ConnectionNotice({ connected }: { connected: boolean }) {
  // The live region stays mounted so screen readers announce the text when it appears.
  return (
    <div className={"connbar" + (connected ? "" : " show")} role="status" aria-live="polite">
      {connected ? null : <><span className="spin" aria-hidden="true" /> Sunucuya bağlanılamıyor… Bağlantı gelince otomatik yenilenecek.</>}
    </div>
  );
}

export function ConnectionBanner() {
  return <ConnectionNotice connected={useApp().connected} />;
}
