export function PreviewPane({ url, reloadKey }: { url: string; reloadKey: number }) {
  return (
    <div className="wpane">
      <div className="wh"><span>Önizleme</span><span className="empty">{url}</span></div>
      <iframe
        className="wframe"
        key={reloadKey}
        title="Önizleme"
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
        src={url || undefined}
      />
    </div>
  );
}
