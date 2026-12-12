"use client";

import {
  Atom,
  BookOpen,
  Briefcase,
  Brain,
  Cloud,
  CodeXml,
  Cog,
  Compass,
  Database,
  Dna,
  FlaskConical,
  Globe,
  Languages,
  LayoutGrid,
  Mountain,
  Palette,
  Piano,
  Plus,
  RotateCcw,
  Search,
  Shapes,
  ShieldCheck,
  Sigma,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Sparkles,
  Target,
  UserRound,
  Users,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Listbox } from "../../components/ui/listbox.client.tsx";
import type { ListboxOption } from "../../components/ui/listbox.client.tsx";
import { checkInput, fetchCourseList, noticeFromCheck } from "../../lib/api.ts";
import type {
  CourseCard as CourseCardData,
  CourseListQuery,
  GuardNotice as Notice,
} from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { SourceKind } from "../../lib/course.ts";
import { describeError } from "../../lib/errors.ts";
import {
  courseCount,
  filterKeys,
  filterOptions,
} from "../../lib/explore-filters.ts";
import type { FilterKey } from "../../lib/explore-filters.ts";
import { Countdown, useSession, useSignIn } from "../app/providers.client.tsx";
import { EmptyState, StatusBanner } from "../app/states.tsx";
import { GuardNotice } from "../guard/guard-notice.tsx";
import {
  CourseCard,
  CourseCardSkeleton,
  SourceIcon,
} from "../courses/course-card.client.tsx";

type Sort = CourseListQuery["sort"];
type Filters = Record<FilterKey, string>;
type Loaded =
  | {
      kind: "ready";
      items: CourseCardData[];
      next: string | null;
      more: boolean;
      /** Courses matching the search and filters, across every page. */
      total: number;
      /** Advice for a too-broad search; the results still show. */
      guard?: Notice | undefined;
    }
  | {
      kind: "error";
      status: number;
      error: string;
      retryAfter?: number | undefined;
      /** The input guard refused the search (explicit, injection or gibberish). */
      guard?: Notice | undefined;
    };
type State = { kind: "loading" } | Loaded;

const sorts: { key: Sort; label: string }[] = [
  { key: "trending", label: "Trending" },
  { key: "top", label: "Top" },
  { key: "new", label: "New" },
];
const cleared: Filters = {
  by: "",
  category: "",
  track: "",
  level: "",
  source: "",
};

// One glyph per option, so long lists scan at a glance. "All" entries share the grid icon.
const optionIcons: Record<string, LucideIcon> = {
  platform: Sparkles,
  community: Users,
  mine: UserRound,
  programming: CodeXml,
  web: Globe,
  "data-ai": Brain,
  databases: Database,
  "cloud-devops": Cloud,
  security: ShieldCheck,
  mathematics: Sigma,
  physics: Atom,
  chemistry: FlaskConical,
  "biology-health": Dna,
  engineering: Cog,
  "business-finance": Briefcase,
  design: Palette,
  humanities: BookOpen,
  "social-sciences": Users,
  languages: Languages,
  "arts-music": Piano,
  other: Shapes,
  DEEP_MASTERY: Mountain,
  ESSENTIALS: Target,
  CRASH_COURSE: Zap,
  ADVANCED: SignalHigh,
  INTERMEDIATE: SignalMedium,
  BEGINNER: SignalLow,
};
const sourceIconKinds: Record<string, SourceKind> = {
  video: "video",
  article: "article",
  paper: "paper",
  qa: "qa",
  wiki: "wiki",
  repo: "repo",
};

function optionIcon(filter: FilterKey, key: string): ReactNode {
  if (!key) return <LayoutGrid className="text-stone-400" />;
  const kind = filter === "source" ? sourceIconKinds[key] : undefined;
  if (kind) return <SourceIcon kind={kind} />;
  const Icon = optionIcons[key];
  return Icon ? (
    <Icon
      className={key === "platform" ? "text-ember-500" : "text-stone-500"}
    />
  ) : null;
}

/** The options for a filter, plus the current value when an older link used another one. */
function optionsFor(key: FilterKey, value: string): ListboxOption[] {
  const { options } = filterOptions[key];
  const all =
    !value || options.some((o) => o.key === value)
      ? options
      : [...options, { key: value, label: value }];
  return all.map((o) => ({ ...o, icon: optionIcon(key, o.key) }));
}

export function ExploreLibrary() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const [q, setQ] = useState(params.get("q") ?? "");
  const sort =
    sorts.find((s) => s.key === params.get("sort"))?.key ?? "trending";
  const filters: Filters = {
    by: params.get("by") ?? "",
    category: params.get("category") ?? "",
    track: params.get("track") ?? "",
    level: params.get("level") ?? "",
    // Old links used "readme" for repositories.
    source:
      params.get("source") === "readme" ? "repo" : (params.get("source") ?? ""),
  };
  const { by, category, track, level, source } = filters;
  const query = params.get("q") ?? "";
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([
    query,
    sort,
    by,
    category,
    track,
    level,
    source,
    attempt,
  ]);
  const [loaded, setLoaded] = useState<{ key: string; value: Loaded } | null>(
    null,
  );
  // Results belong to one query; anything else on screen is the loading state.
  const state: State = loaded?.key === key ? loaded.value : { kind: "loading" };
  const setState = (value: Loaded) => {
    setLoaded({ key, value });
  };
  // The explicit-submit check (rules plus, when signed in, the classifier) for one query.
  const [checked, setChecked] = useState<{
    q: string;
    notice: Notice | null;
  } | null>(null);
  const live = useRef(0);

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}${next.size ? `?${next.toString()}` : ""}`, {
      scroll: false,
    });
  }

  // Debounce typing into the URL.
  useEffect(() => {
    if (q === query) return;
    const t = window.setTimeout(() => {
      update({ q: q.trim() });
    }, 350);
    return () => {
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const listQuery = {
    q: query,
    sort,
    by,
    category,
    track,
    level,
    source,
    limit: 12,
  };
  useEffect(() => {
    const ticket = ++live.current;
    const forKey = JSON.stringify([
      query,
      sort,
      by,
      category,
      track,
      level,
      source,
      attempt,
    ]);
    void fetchCourseList({
      q: query,
      sort,
      by,
      category,
      track,
      level,
      source,
      limit: 12,
    }).then((r) => {
      if (ticket !== live.current) return;
      const value: Loaded = r.ok
        ? {
            kind: "ready",
            items: r.data.items,
            next: r.data.nextCursor,
            more: false,
            total: r.data.total,
            guard: r.data.guard,
          }
        : {
            kind: "error",
            status: r.status,
            error: r.error,
            retryAfter: r.retryAfter,
            guard: r.guard,
          };
      setLoaded({ key: forKey, value });
    });
  }, [query, sort, by, category, track, level, source, attempt]);

  async function loadMore() {
    if (state.kind !== "ready" || !state.next) return;
    setState({ ...state, more: true });
    const r = await fetchCourseList({ ...listQuery, cursor: state.next });
    if (r.ok)
      setState({
        ...state,
        items: [...state.items, ...r.data.items],
        next: r.data.nextCursor,
        more: false,
      });
    else setState({ ...state, more: false });
  }

  const activeFilters = filterKeys.filter((k) => filters[k]).length;
  const searching = Boolean(query || q.trim());
  const ultimate = by === "platform";

  async function submitSearch() {
    const value = q.trim();
    update({ q: value });
    if (!value) {
      setChecked(null);
      return;
    }
    const check = await checkInput("search", value);
    if (check.ok) setChecked({ q: value, notice: noticeFromCheck(check.data) });
  }
  function pick(topic: string) {
    setQ(topic);
    setChecked(null);
    update({ q: topic });
  }
  function reset() {
    setQ("");
    setChecked(null);
    update({ q: "", ...cleared });
  }
  // The refusal for the query on screen: the submit check wins, then what the list call said.
  const notice =
    (checked?.q === query ? checked.notice : null) ??
    (state.kind === "error" || state.kind === "ready"
      ? (state.guard ?? null)
      : null);
  const refused = notice !== null && notice.verdict !== "TOO_BROAD";

  return (
    <div className="space-y-6">
      <div className="space-y-4 rounded-3xl bg-white p-4 shadow-lift sm:p-5">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void submitSearch();
          }}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-stone-500" />
            <label htmlFor="explore-q" className="sr-only">
              Search courses
            </label>
            <input
              id="explore-q"
              type="search"
              value={q}
              maxLength={160}
              onChange={(e) => {
                setQ(e.target.value);
                setChecked(null);
              }}
              placeholder="Search course titles and descriptions"
              className="h-12 w-full rounded-xl bg-stone-50 pr-10 pl-11 text-[15px] text-stone-900 ring-1 ring-stone-500/80 transition-[background-color,box-shadow] duration-150 placeholder:text-stone-500 focus:bg-white focus:ring-2 focus:ring-ember-700 focus:outline-none"
            />
            {q ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQ("");
                  setChecked(null);
                  update({ q: "" });
                }}
                className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-800"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={ultimate}
            onClick={() => {
              update({ by: ultimate ? "" : "platform" });
            }}
            className={cn(
              "press-spring boing-on inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold",
              ultimate
                ? "btn-ember text-white shadow-[0_6px_18px_-6px_rgb(249_102_26/0.7)]"
                : "bg-ember-50 text-ember-800 ring-2 ring-ember-300 hover:bg-ember-100 hover:ring-ember-400",
            )}
          >
            <Sparkles className="size-4" aria-hidden="true" /> Ultimate Courses
          </button>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-stone-200" />
          <div
            role="group"
            aria-label="Sort"
            className="flex flex-wrap gap-1.5"
          >
            {sorts.map((s) => (
              <Pill
                key={s.key}
                on={sort === s.key}
                onClick={() => {
                  update({ sort: s.key === "trending" ? "" : s.key });
                }}
              >
                {s.label}
              </Pill>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-4">
          {filterKeys.map((k) => (
            <Listbox
              key={k}
              label={filterOptions[k].label}
              value={filters[k]}
              options={optionsFor(k, filters[k])}
              columns={k === "category" ? 2 : 1}
              onChange={(value) => {
                update({ [k]: value });
              }}
            />
          ))}
          <div className="ml-auto flex items-center gap-2">
            <p
              aria-live="polite"
              className="text-sm text-stone-500 tabular-nums"
            >
              {refused ? null : state.kind === "ready" ? (
                <>
                  <span className="font-semibold text-stone-900">
                    {courseCount(state.total)}
                  </span>{" "}
                  {state.total === 1 ? "matches" : "match"}
                </>
              ) : state.kind === "loading" ? (
                "Counting…"
              ) : null}
            </p>
            {searching || activeFilters ? (
              <Button variant="ghost" size="sm" onClick={reset}>
                <RotateCcw /> Reset
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {notice ? <GuardNotice notice={notice} onPick={pick} /> : null}

      {refused ? null : state.kind === "loading" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CourseCardSkeleton key={i} />
          ))}
        </div>
      ) : state.kind === "ready" ? (
        state.items.length ? (
          <>
            <p className="text-sm text-stone-500">
              {query
                ? `Results for “${query}”`
                : "Official Myllabus courses first, then the community’s"}
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {state.items.map((c) => (
                <CourseCard key={c.id} course={c} />
              ))}
            </div>
            {state.next ? (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  disabled={state.more}
                  onClick={() => void loadMore()}
                >
                  {state.more ? "Loading…" : "Load more"}
                </Button>
              </div>
            ) : null}
          </>
        ) : by === "mine" && !viewer ? (
          <EmptyState
            icon={<Compass />}
            title="Sign in to see courses you built"
            action={
              <Button
                onClick={() => {
                  openSignIn({
                    reason: "Sign in to see the courses you built and forked.",
                    returnTo: "/explore?by=mine",
                  });
                }}
              >
                Sign in
              </Button>
            }
          >
            Courses you build or fork show up under Built by Me.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<Compass />}
            title={
              query
                ? `Nothing on “${query}” yet`
                : "No courses match these filters"
            }
            action={
              <>
                <LinkButton
                  href={
                    query ? `/new?topic=${encodeURIComponent(query)}` : "/new"
                  }
                >
                  <Plus /> Build {query ? "this course" : "a course"}
                </LinkButton>
                {activeFilters ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      update(cleared);
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
              </>
            }
          >
            Be the first. Courses you build show up here for everyone once
            they&apos;re ready.
          </EmptyState>
        )
      ) : (
        <StatusBanner
          tone={state.status === 429 ? "ember" : "danger"}
          title={describeError(state.error, state.status).title}
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAttempt((a) => a + 1);
              }}
            >
              Retry
            </Button>
          }
        >
          {describeError(state.error, state.status).body}
          {state.retryAfter ? (
            <Countdown
              seconds={state.retryAfter}
              className="mt-1 text-sm font-medium"
            />
          ) : null}
        </StatusBanner>
      )}
    </div>
  );
}

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "press-spring boing-on inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium ring-1",
        on
          ? "bg-ink-900 text-white ring-ink-900"
          : "bg-white text-stone-700 ring-stone-200 hover:bg-ember-50 hover:text-ember-900 hover:ring-ember-200",
      )}
    >
      {children}
    </button>
  );
}
