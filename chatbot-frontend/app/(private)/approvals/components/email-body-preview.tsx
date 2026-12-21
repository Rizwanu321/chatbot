"use client";

import { useMemo } from "react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@lib/utils";

type EmailBodyPreviewProps = {
  body: string;
  className?: string;
};

const LEGACY_MARKDOWN_RE = /\*\*[^*]+\*\*|^\s*\|.+\|\s*$/m;
const BULLET_LINE_RE = /^(?:•|-)\s+([\s\S]+)$/;
const LABELED_BULLET_RE = /^([^:\n]{1,65}):\s+([\s\S]+)$/;

const EmailBodyPreview = ({ body, className }: EmailBodyPreviewProps) => {
  const normalized = (body ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

  const isLegacyMarkdown = useMemo(
    () => LEGACY_MARKDOWN_RE.test(normalized),
    [normalized],
  );

  const blocks = useMemo(() => {
    if (isLegacyMarkdown || !normalized) return [];
    return normalized
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => {
        const lines = block
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        const isBulletBlock =
          lines.length > 0 && lines.every((line) => BULLET_LINE_RE.test(line));

        if (isBulletBlock) {
          return {
            type: "list" as const,
            items: lines.map((line) => {
              const match = line.match(BULLET_LINE_RE);
              const content = match ? match[1].trim() : line;
              const labelMatch = content.match(LABELED_BULLET_RE);
              if (labelMatch) {
                return {
                  label: labelMatch[1].trim(),
                  details: labelMatch[2].trim(),
                };
              }
              return { label: null, details: content };
            }),
          };
        }

        return {
          type: "paragraph" as const,
          text: lines.join("\n"),
        };
      });
  }, [isLegacyMarkdown, normalized]);

  if (!normalized) return null;

  if (isLegacyMarkdown) {
    return (
      <div
        className={cn(
          "max-h-72 overflow-y-auto rounded-lg border border-border/60 bg-background/90 p-3.5 text-[13px] leading-relaxed text-foreground",
          className,
        )}
      >
        <div className="space-y-3">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p: ({ children }) => (
                <p className="leading-relaxed text-foreground/90">{children}</p>
              ),
              strong: ({ children }) => (
                <strong className="font-semibold text-foreground">{children}</strong>
              ),
              em: ({ children }) => (
                <em className="italic text-muted-foreground">{children}</em>
              ),
              ul: ({ children }) => (
                <ul className="list-disc space-y-1.5 pl-5 text-foreground/90">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal space-y-1.5 pl-5 text-foreground/90">{children}</ol>
              ),
              li: ({ children }) => <li className="leading-relaxed">{children}</li>,
              table: ({ children }) => (
                <div className="w-full overflow-x-auto rounded-md border border-border/70">
                  <table className="w-full border-collapse text-left text-xs">
                    {children}
                  </table>
                </div>
              ),
              thead: ({ children }) => (
                <thead className="bg-muted/60 text-foreground">{children}</thead>
              ),
              th: ({ children }) => (
                <th className="border-b border-border/70 px-3 py-2 font-semibold">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="border-b border-border/50 px-3 py-2 align-top text-foreground/90 last:border-b-0">
                  {children}
                </td>
              ),
              tr: ({ children }) => (
                <tr className="last:[&>td]:border-b-0">{children}</tr>
              ),
            }}
          >
            {normalized}
          </ReactMarkdown>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "max-h-72 overflow-y-auto rounded-lg border border-border/60 bg-background/90 p-3.5 text-[13px] leading-relaxed text-foreground",
        className,
      )}
    >
      <div className="space-y-3">
        {blocks.map((block, blockIdx) => {
          if (block.type === "list") {
            return (
              <ul key={blockIdx} className="space-y-2.5">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500"
                    />
                    <span className="min-w-0 leading-relaxed text-foreground/90">
                      {item.label ? (
                        <>
                          <span className="font-semibold text-foreground">
                            {item.label}:
                          </span>{" "}
                          {item.details}
                        </>
                      ) : (
                        item.details
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            );
          }

          return (
            <p
              key={blockIdx}
              className="whitespace-pre-line leading-relaxed text-foreground/90"
            >
              {block.text}
            </p>
          );
        })}
      </div>
    </div>
  );
};

export default EmailBodyPreview;
