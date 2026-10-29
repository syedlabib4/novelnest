"use client";
import { memo } from "react";
import Markdown from "react-markdown";
import { SKIP, visit } from "unist-util-visit";
import type { Link, Root, Text } from "mdast";

// Keep citations as real, keyboard-accessible page controls, including ranges
// returned in older saved conversations. Markdown never executes raw HTML.
function pageCitations() {
  return (tree: Root) => {
    visit(tree, (node, index, parent) => {
      if (node.type === "link" || node.type === "linkReference") return SKIP;
      if (node.type !== "text" || index === undefined || !parent) return;
      const pattern = /\[p{1,2}\.\s*(\d+(?:\s*[-–]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–]\s*\d+)?)*)\]/gi;
      const parts: (Text | Link)[] = []; let offset = 0;
      for (const match of node.value.matchAll(pattern)) {
        if (match.index! > offset) parts.push({ type: "text", value: node.value.slice(offset, match.index) });
        parts.push({ type: "link", url: `#book-page-${parseInt(match[1], 10)}`, children: [{ type: "text", value: match[0].slice(1, -1) }] });
        offset = match.index! + match[0].length;
      }
      if (!parts.length) return;
      if (offset < node.value.length) parts.push({ type: "text", value: node.value.slice(offset) });
      parent.children.splice(index, 1, ...parts);
      return index + parts.length;
    });
  };
}
const plugins = [pageCitations];
const elements = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "ul", "ol", "li", "blockquote", "code", "pre", "br", "hr", "a"];

export const ChatAnswer = memo(function ChatAnswer({ text, pageCount = 0, onPage }: { text: string; pageCount?: number; onPage?: (number: number) => void }) {
  return <div className="chat-answer"><Markdown skipHtml allowedElements={elements} unwrapDisallowed remarkPlugins={plugins} components={{
    a: ({ href, children }) => {
      const match = href?.match(/^#book-page-(\d+)$/), number = Number(match?.[1]);
      return match && number >= 1 && number <= pageCount && onPage
        ? <button type="button" className="chat-page-link" onClick={() => onPage(number)} aria-label={`Read page ${number}`}>{children}</button>
        : <span>{children}</span>;
    },
  }}>{text}</Markdown></div>;
});
