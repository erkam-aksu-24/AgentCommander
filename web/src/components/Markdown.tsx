import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Agent-written text: raw HTML shows as escaped text (react-markdown default), images become their alt text, links leave the app window.
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ alt }) => <>{alt ?? ""}</>,
          a: ({ node: _node, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
