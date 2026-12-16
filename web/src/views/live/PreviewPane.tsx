import { isOwnOrigin, OWN_ORIGIN_ERROR } from "../../lib/live";
import { t } from "../../i18n";

// allow-same-origin stays: previewed apps (dev servers, SPAs) need their own origin for storage, module
// scripts and HMR sockets, and without it every such page runs as an opaque origin and breaks. It is safe here
// because the preview is always another origin (the server's separate preview port, or a dev server); pages that
// would share the dashboard's origin are refused below, since scripts + same-origin would let them escape the sandbox.
export function PreviewPane({ url, reloadKey }: { url: string; reloadKey: number }) {
  const own = !!url && isOwnOrigin(url);
  return (
    <div className="wpane">
      <div className="wh"><span>{t("live.preview.heading")}</span><span className="empty">{url}</span></div>
      {own ? <div className="empty" role="alert">{OWN_ORIGIN_ERROR}</div> : (
        <iframe
          className="wframe"
          key={reloadKey}
          title={t("live.preview.heading")}
          sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
          src={url || undefined}
        />
      )}
    </div>
  );
}
