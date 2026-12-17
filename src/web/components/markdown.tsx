import { memo, type ReactNode } from "react";
import { parseMarkdown, type Inline } from "@client/markdown.js";
import { CopyButton } from "./copy-button";
import { cn } from "@/lib/utils";

function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.type) {
      case "text": return n.text;
      case "code": return <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.86em]">{n.text}</code>;
      case "strong": return <strong key={i}>{renderInline(n.children)}</strong>;
      case "em": return <em key={i}>{renderInline(n.children)}</em>;
      case "link": return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className="text-working underline underline-offset-2">{renderInline(n.children)}</a>;
    }
  });
}

export function CodeBlock({ text, caption, className }: { text: string; caption?: string; className?: string }) {
  return (
    <div className={cn("group/code relative", className)}>
      {caption && <div className="mb-1 text-xs font-medium text-muted-foreground">{caption}</div>}
      <pre className="overflow-x-auto rounded-lg bg-code p-3 pr-10 font-mono text-[12px] leading-relaxed text-code-foreground whitespace-pre"><code>{text}</code></pre>
      <CopyButton text={() => text} className="absolute top-1.5 right-1.5 text-code-foreground/70 hover:bg-white/10 hover:text-code-foreground" />
    </div>
  );
}

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={cn("flex flex-col gap-2.5 break-words [&_li]:ml-5", className)}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "paragraph": return <p key={i} className="m-0 whitespace-pre-wrap">{renderInline(b.children)}</p>;
          case "heading": {
            const size = b.level <= 2 ? "text-base" : "text-sm";
            return <div key={i} role="heading" aria-level={b.level} className={cn("font-semibold", size)}>{renderInline(b.children)}</div>;
          }
          case "list": {
            const items = b.items.map((it, k) => <li key={k}>{renderInline(it)}</li>);
            return b.ordered ? <ol key={i} className="m-0 list-decimal">{items}</ol> : <ul key={i} className="m-0 list-disc">{items}</ul>;
          }
          case "quote": return <blockquote key={i} className="m-0 border-l-2 pl-3 whitespace-pre-wrap text-muted-foreground">{renderInline(b.children)}</blockquote>;
          case "table":
            return (
              <div key={i} className="overflow-x-auto">
                <table className="border-collapse text-[13px]">
                  <thead><tr>{b.head.map((c, k) => <th key={k} className="border px-2 py-1 text-left font-semibold">{renderInline(c)}</th>)}</tr></thead>
                  <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="border px-2 py-1">{renderInline(c)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case "code": return <CodeBlock key={i} text={b.text} />;
        }
      })}
    </div>
  );
});
