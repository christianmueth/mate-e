import { Fragment, type ReactNode } from "react";
import ChartFigure from "@/components/ChartFigure";
import { parseChartJson } from "@/lib/charts";

/**
 * Renders the small markdown subset AI replies use: paragraphs, headings, bullet and
 * numbered lists, **bold**, *italic*, `code`, [links](https://...) and images on their own
 * line (![alt](https://...), https only), and ```chart blocks drawn as charts. It builds React
 * elements directly (no innerHTML), so model output cannot inject markup; charts are SVG
 * that lib/charts draws with every piece of text escaped.
 */
export default function MarkdownText({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text || "");
  return (
    <div className={className ?? "space-y-3 text-sm leading-7 text-slate-700"}>
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
}

type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; text: string; lang: string }
  | { kind: "image"; alt: string; src: string };

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  // Held in one object so TypeScript does not narrow them away inside the helpers.
  const state: {
    paragraph: string[];
    list: { ordered: boolean; items: string[] } | null;
    code: string[] | null;
    lang: string;
  } = { paragraph: [], list: null, code: null, lang: "" };

  const flushParagraph = () => {
    if (state.paragraph.length) blocks.push({ kind: "paragraph", text: state.paragraph.join(" ") });
    state.paragraph = [];
  };
  const flushList = () => {
    if (state.list) blocks.push({ kind: "list", ...state.list });
    state.list = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    if (state.code) {
      if (/^\s*```/.test(line)) {
        blocks.push({ kind: "code", text: state.code.join("\n"), lang: state.lang });
        state.code = null;
      } else {
        state.code.push(rawLine);
      }
      continue;
    }

    const fence = /^\s*```\s*([\w-]*)/.exec(line);
    if (fence) {
      flushParagraph();
      flushList();
      state.code = [];
      state.lang = fence[1].toLowerCase();
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const image = /^\s*!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)\s*$/.exec(line);
    if (image) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "image", alt: image[1], src: image[2] });
      continue;
    }

    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }

    const item = /^\s*[-*\u2022]\s+(.*)$/.exec(line) ?? /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (item) {
      flushParagraph();
      const ordered = /^\s*\d/.test(line);
      if (!state.list || state.list.ordered !== ordered) {
        flushList();
        state.list = { ordered, items: [] };
      }
      state.list.items.push(item[1]);
      continue;
    }

    if (state.list && /^\s{2,}\S/.test(rawLine)) {
      // Indented continuation of the previous list item.
      state.list.items[state.list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }

    flushList();
    state.paragraph.push(line.trim());
  }

  if (state.code) blocks.push({ kind: "code", text: state.code.join("\n"), lang: state.lang });
  flushParagraph();
  flushList();
  return blocks;
}

function renderBlock(block: Block, key: number) {
  switch (block.kind) {
    case "heading":
      return (
        <p key={key} className="font-semibold text-slate-900">
          {renderInline(block.text)}
        </p>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag key={key} className={block.ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
          {block.items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </Tag>
      );
    }
    case "image":
      return (
        // eslint-disable-next-line @next/next/no-img-element -- user images from Blob storage, any size
        <img key={key} src={block.src} alt={block.alt} loading="lazy" className="max-h-[32rem] max-w-full rounded-xl border border-slate-200" />
      );
    case "code": {
      const chart = block.lang === "chart" ? parseChartJson(block.text) : null;
      if (chart) return <ChartFigure key={key} spec={chart} />;
      return (
        <pre key={key} className="overflow-x-auto rounded-lg bg-slate-100 px-3 py-2 text-xs leading-6 text-slate-800">
          <code>{block.text}</code>
        </pre>
      );
    }
    default:
      return <p key={key}>{renderInline(block.text)}</p>;
  }
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function renderInline(text: string): ReactNode {
  const parts = text.split(INLINE_PATTERN);
  return parts.map((part, index) => {
    if (!part) return null;
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      return <strong key={index} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em]">{part.slice(1, -1)}</code>;
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const href = link[2];
      if (/^https?:\/\//i.test(href) || href.startsWith("/")) {
        const external = /^https?:\/\//i.test(href);
        return (
          <a
            key={index}
            href={href}
            className="font-medium text-cyan-800 underline underline-offset-2"
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {link[1]}
          </a>
        );
      }
      return <Fragment key={index}>{link[1]}</Fragment>;
    }
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}
