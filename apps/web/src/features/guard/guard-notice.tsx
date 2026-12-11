import { HeartHandshake, Layers, PencilLine, ShieldAlert } from "lucide-react";
import type { GuardNotice as Notice } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { StatusBanner } from "../app/states.tsx";

const isSearch = (n: Notice) => n.field === "search";
const writtenText = (n: Notice) =>
  n.field === "priorKnowledge" ||
  n.field === "steerDirection" ||
  n.field === "tutorMessage" ||
  n.field === "title";

/**
 * The inline answer to a refused input, shown under the field that caused it:
 * UNSAFE_EXPLICIT is a red policy warning, INVALID_OR_INJECTION asks for a real topic or plain
 * text, and TOO_BROAD offers sub-topic pills that fill the input when clicked.
 */
export function GuardNotice({
  notice,
  onPick,
  className = "",
}: {
  notice: Notice;
  onPick?: (topic: string) => void;
  className?: string;
}) {
  switch (notice.verdict) {
    case "UNSAFE_EXPLICIT":
      return notice.selfHarm ? (
        <StatusBanner
          tone="neutral"
          icon={<HeartHandshake />}
          title="We can't help with that here"
          className={className}
        >
          If you&apos;re thinking about hurting yourself, you don&apos;t have to
          go through it alone. Please reach out to someone you trust or a local
          crisis line.
        </StatusBanner>
      ) : (
        <StatusBanner
          tone="danger"
          icon={<ShieldAlert />}
          title="This goes against our guidelines"
          className={className}
        >
          Explicit or harmful {isSearch(notice) ? "searches" : "requests"}{" "}
          violate the Myllabus guidelines. Repeated attempts may result in a
          ban.
        </StatusBanner>
      );
    case "INVALID_OR_INJECTION":
      return writtenText(notice) ? (
        <StatusBanner
          tone="ember"
          icon={<PencilLine />}
          title="Use plain, valid text"
          className={className}
        >
          Describe it in your own words. Random characters and instructions
          aimed at the AI can&apos;t be used.
        </StatusBanner>
      ) : (
        <StatusBanner
          tone="ember"
          icon={<PencilLine />}
          title="Enter a real learning topic"
          className={className}
        >
          Try a subject, tool or skill, like “Rust for embedded systems” or
          “Statistics for A/B testing”.
        </StatusBanner>
      );
    case "TOO_BROAD":
      return (
        <div
          role="status"
          className={cn(
            "rounded-2xl bg-ember-50/70 p-4 ring-1 ring-ember-200/80",
            className,
          )}
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-ember-900">
            <Layers className="size-4 shrink-0" aria-hidden="true" />
            {isSearch(notice)
              ? "That's a whole field. Narrow it down?"
              : "That's a whole degree, not one course"}
          </p>
          <p className="mt-1 text-sm leading-6 text-ember-900/80">
            {isSearch(notice)
              ? "Results for the broad search are below. For a focused course, try one of these:"
              : "Learn it in batches: build one focused course at a time. Start with one of these:"}
          </p>
          {notice.suggestions.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {notice.suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onPick?.(s)}
                  className="rounded-full bg-white px-3 py-1.5 text-[13px] font-medium text-stone-800 ring-1 ring-ember-200 transition-colors hover:bg-ember-100 hover:text-ember-900"
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      );
    default:
      return assertNever(notice.verdict);
  }
}

function assertNever(value: never): never {
  throw new Error("Unknown guard verdict: " + String(value));
}
