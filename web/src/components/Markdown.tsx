import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Module constants keep the props stable, so memo skips the re-parse on every state poll.
const remarkPlugins = [remarkGfm];
const components: Components = {
  img: ({ alt }) => <>{alt ?? ""}</>,
  // Only external links leave the app window; hash links (GFM footnotes) and relative links stay in place.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- `node` (the hast node) is pulled out so it is not spread onto <a>.
  a: ({ node: _node, ...p }) => /^(https?:|mailto:)/i.test(p.href ?? "") ? <a {...p} target="_blank" rel="noopener noreferrer" /> : <a {...p} />,
};

// Agent-written text: raw HTML shows as escaped text (react-markdown default), images become their alt text.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
