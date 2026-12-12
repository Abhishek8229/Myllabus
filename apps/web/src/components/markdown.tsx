import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { cn } from "../lib/cn.ts";

/**
 * Sanitized Markdown. Raw HTML is never rendered. When `allowedLinks` is given (AI-written text),
 * any link whose href is not in the lesson's verified set is rendered as plain text, so a model
 * can never put an unverified URL in front of a learner.
 */
export function Markdown({
  children,
  className,
  allowedLinks,
}: {
  children: string;
  className?: string;
  allowedLinks?: string[];
}) {
  const allowed = allowedLinks ? new Set(allowedLinks) : null;
  const components: Components = {
    a: ({ href, children: text }) => {
      const safe =
        typeof href === "string" &&
        /^https?:\/\//.test(href) &&
        (!allowed || allowed.has(href));
      return safe ? (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow">
          {text}
        </a>
      ) : (
        <span>{text}</span>
      );
    },
    img: ({ src, alt }) =>
      typeof src === "string" && src.startsWith("https://") ? (
        // Remote article images; next/image would need every host configured ahead of time.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt ?? ""}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ) : null,
  };
  return (
    <div className={cn("prose-reader", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={components}
        skipHtml
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
