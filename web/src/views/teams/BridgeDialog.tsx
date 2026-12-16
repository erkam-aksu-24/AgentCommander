import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { Markdown } from "../../components/Markdown";
import { t } from "../../i18n";

type Bridge = { dir: string; api: string; apiSize: number; channel: string; owner: string };
type Loaded = { error: string } | { error?: undefined; data: Bridge };

export function BridgeDialog({ a, b, onClose }: { a: string; b: string; onClose: () => void }) {
  const { act } = useApp();
  const [res, setRes] = useState<Loaded | null>(null);
  const [text, setText] = useState("");
  const reqId = useRef(0);
  const sending = useRef(false);

  // Later loads win: a slow earlier response must not overwrite a newer one.
  // State is only set once the request settles.
  const load = useCallback((): Promise<void> => {
    const id = ++reqId.current;
    return fetch("/api/bridge?a=" + encodeURIComponent(a) + "&b=" + encodeURIComponent(b))
      .then(r => r.json())
      .then((j): Loaded => (j.error ? { error: String(j.error) } : { data: j as Bridge }), (): Loaded => ({ error: t("teams.bridge.unreadable") }))
      .then(out => { if (id === reqId.current) setRes(out); });
  }, [a, b]);

  // Another pair starts from "Yükleniyor…".
  const pair = a + "\n" + b;
  const [shownPair, setShownPair] = useState(pair);
  if (shownPair !== pair) {
    setShownPair(pair);
    setRes(null);
  }

  useEffect(() => {
    void load();
    // reqId is a request counter, not a DOM node: bumping the current value drops the answer still in flight.
    const ids = reqId;
    return () => { ids.current++; };
  }, [load]);

  async function send() {
    const msg = text.trim();
    // A second Enter/click while one is pending would append the message to CHANNEL.md twice.
    if (!msg || sending.current) return;
    sending.current = true;
    try {
      const r = await act("/api/bridge/say", { a, b, text: msg }, { quiet: true });
      if (r) { setText(""); load(); }
    } finally {
      sending.current = false;
    }
  }

  return (
    <div className="bridge">
      <h2>{a + " ↔ " + b}</h2>
      {!res && <div className="empty">{t("teams.bridge.loading")}</div>}
      {res && res.error !== undefined && <div className="empty">{res.error}</div>}
      {res && res.error === undefined && (
        <>
          <div className="meta">{t("teams.bridge.owner")}<b>{res.data.owner}</b>{t("teams.bridge.folder", { dir: res.data.dir })}</div>
          <h3>API.md</h3>
          {res.data.apiSize > 0
            ? <div className="bridge-api"><Markdown text={res.data.api} /></div>
            : <div className="empty">{t("teams.bridge.notWritten")}</div>}
          <h3>{t("teams.bridge.channelHeading")}</h3>
          <pre className="bridge-chan">{res.data.channel || t("teams.bridge.noMessages")}</pre>
          <div className="row">
            <input
              className="inp say"
              placeholder={t("teams.bridge.sayPlaceholder")}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); send(); } }}
            />
            <button className="btn sm" onClick={send}>{t("teams.bridge.send")}</button>
            <button className="btn sm" onClick={load}>{t("teams.bridge.refresh")}</button>
          </div>
        </>
      )}
      <div className="acts"><button className="btn" onClick={onClose}>{t("teams.bridge.close")}</button></div>
    </div>
  );
}
