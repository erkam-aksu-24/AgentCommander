import { useLayoutEffect, useRef } from "react";

/** A run's output. With `follow` it stays at the newest line, until the user scrolls up to read. */
export function RunLog({ text, follow }: { text: string; follow: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && follow && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [text, follow]);
  return (
    <pre ref={ref} tabIndex={0} onScroll={e => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>{text}</pre>
  );
}
