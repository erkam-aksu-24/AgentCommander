import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useApp } from "../api/AppState";
import { hms, paletteIndex } from "../lib/format";
import { emptyFeedText, feedFor, feedTitle, splitCode } from "../lib/message";
import { questionsOpen } from "../lib/cards";
import { ProjectProposalCard, QuestionsCard } from "./ChatCards";
import { Composer } from "./Composer";
import { t } from "../i18n";

const Body = ({ text }: { text: string }): ReactNode =>
  splitCode(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : p.text));

export function RightPanel({ projFilter, onOpenProject }: { projFilter: string; onOpenProject: (name: string) => void }) {
  const { state: s } = useApp();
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

  return (
    <aside className="right">
      <div className="rh"><div className="l"><img src="/assets/chat.svg" alt="" width={14.17} height={14.17} />{feedTitle(projFilter)}</div><div className="live"><span className="dot g" />{t("shell.rightPanel.live")}</div></div>
      <div className="feed" ref={feedRef} onScroll={onScroll}>
        {s && !messages.length && <div className="empty">{emptyFeedText(projFilter)}</div>}
        {s && messages.map((m, i) => {
          const mine = m.from === s.me;
          return (
            <div key={m.id} className={"msg" + (mine ? " me" : "")}>
              <div className="h">
                <div className={"who pal-" + paletteIndex(m.from)}>
                  {!mine && <span className="dot" />}
                  <b>{mine ? t("shell.rightPanel.me") : m.from}</b>
                  <span>{hms(m.at)}</span>
                </div>
                <span className="to">{"→ " + (m.to === s.me ? s.displayName : m.to)}</span>
              </div>
              {m.card?.type === "questions" ? <QuestionsCard id={m.id} card={m.card} open={questionsOpen(messages, i, s.me)} />
                : m.card?.type === "project" ? <ProjectProposalCard id={m.id} card={m.card} onOpenProject={onOpenProject} />
                : <div className="b"><Body text={m.text} /></div>}
            </div>
          );
        })}
      </div>
      <Composer project={projFilter} />
    </aside>
  );
}
