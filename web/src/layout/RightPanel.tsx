import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../api/AppState";
import { Dialog } from "../components/Dialog";
import { hm, hms, paletteIndex } from "../lib/format";
import { emptyFeedText, feedFor, feedTitle, splitCode } from "../lib/message";
import { questionsOpen } from "../lib/cards";
import { ProjectProposalCard, QuestionsCard } from "./ChatCards";
import { Composer } from "./Composer";

const Body = ({ text }: { text: string }): ReactNode =>
  splitCode(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : p.text));

export function RightPanel({ projFilter }: { projFilter: string }) {
  const { state: s } = useApp();
  const [noteName, setNoteName] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const messages = s ? feedFor(s.messages, projFilter) : [];

  useLayoutEffect(() => {
    atBottom.current = true;
  }, [projFilter]);

  useLayoutEffect(() => {
    const f = feedRef.current;
    if (f && atBottom.current) f.scrollTop = f.scrollHeight;
  });

  const onScroll = () => {
    const f = feedRef.current;
    if (f) atBottom.current = f.scrollTop + f.clientHeight >= f.scrollHeight - 40;
  };

  const locks = s ? Object.entries(s.locks) : [];
  const notes = s ? Object.entries(s.notes) : [];
  const note = s && noteName !== null ? s.notes[noteName] : undefined;

  return (
    <aside className="right">
      <div className="rh"><div className="l"><img src="/assets/chat.svg" alt="" width={14.17} height={14.17} />{feedTitle(projFilter)}</div><div className="live"><span className="dot g" />CANLI</div></div>
      <div className="feed" ref={feedRef} onScroll={onScroll}>
        {s && !messages.length && <div className="empty">{emptyFeedText(projFilter)}</div>}
        {s && messages.map((m, i) => {
          const mine = m.from === s.me;
          return (
            <div key={m.id} className={"msg" + (mine ? " me" : "")}>
              <div className="h">
                <div className={"who pal-" + paletteIndex(m.from)}>
                  {!mine && <span className="dot" />}
                  <b>{mine ? "Siz (Operatör)" : m.from}</b>
                  <span>{hms(m.at)}</span>
                </div>
                <span className="to">{"→ " + (m.to === s.me ? s.displayName : m.to)}</span>
              </div>
              {m.card?.type === "questions" ? <QuestionsCard id={m.id} card={m.card} open={questionsOpen(messages, i, s.me)} />
                : m.card?.type === "project" ? <ProjectProposalCard id={m.id} card={m.card} />
                : <div className="b"><Body text={m.text} /></div>}
            </div>
          );
        })}
      </div>
      <Composer project={projFilter} />
      <div className="locks">
        <div className="lh"><div className="l"><img src="/assets/locks-header.svg" alt="" width={11.875} height={13.75} />Kilitler ve Notlar</div><span className="badge">{locks.length + " Aktif"}</span></div>
        <div className="lrows">
          {locks.map(([path, l]) => (
            <div key={path} className="lrow" title={l.reason || ""}>
              <div className="l"><img src="/assets/lock-file.svg" alt="" width={8.667} height={11.375} /><span>{path}</span></div>
              <div className="r">{l.owner}</div>
            </div>
          ))}
          {notes.map(([name, n]) => (
            <button key={name} type="button" className="nrow" title="Notu aç" onClick={() => setNoteName(name)}>
              <img src="/assets/pin.svg" alt="" width={6.5} height={12.833} />
              <div className="tx"><div className="cl">{n.content}</div><div className="tm">{name + " · " + n.updatedBy + " · " + hm(n.updatedAt)}</div></div>
            </button>
          ))}
          {!locks.length && !notes.length && <div className="empty">Aktif kilit veya not yok.</div>}
        </div>
      </div>
      <Dialog open={!!note} onClose={() => setNoteName(null)}>
        {note && (
          <>
            <h2>{noteName}</h2>
            <div className="meta">{note.updatedBy + " · " + new Date(note.updatedAt).toLocaleString("tr-TR")}</div>
            <pre>{note.content}</pre>
            <div className="acts"><button className="btn" onClick={() => setNoteName(null)}>Kapat</button></div>
          </>
        )}
      </Dialog>
    </aside>
  );
}
