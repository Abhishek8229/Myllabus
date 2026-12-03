"use client";

import { ArrowUpRight, Compass, FileText, Library, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GitHubIcon, YouTubeIcon } from "../../components/icons.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Tabs } from "../../components/ui/tabs.client.tsx";
import { fetchCourseList } from "../../lib/api.ts";
import type { CourseCard as CourseCardData, CourseListQuery } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import { Countdown } from "../app/providers.client.tsx";
import { EmptyState, StatusBanner } from "../app/states.tsx";
import { CourseCard, CourseCardSkeleton } from "../courses/course-card.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";

type Sort = CourseListQuery["sort"];
type Loaded =
  | { kind: "ready"; items: CourseCardData[]; next: string | null; more: boolean }
  | { kind: "unavailable" }
  | { kind: "error"; status: number; error: string; retryAfter?: number | undefined };
type State = { kind: "loading" } | Loaded;

const levels = [
  { key: "", label: "All levels" },
  { key: "BEGINNER", label: "Beginner" },
  { key: "INTERMEDIATE", label: "Intermediate" },
  { key: "ADVANCED", label: "Advanced" },
];
const sourcesFilter = [
  { key: "", label: "Any source", icon: null },
  { key: "video", label: "Video", icon: <YouTubeIcon className="size-3.5 text-red-500" /> },
  { key: "article", label: "Articles", icon: <FileText className="size-3.5" /> },
  { key: "readme", label: "READMEs", icon: <GitHubIcon className="size-3.5" /> },
];

export function ExploreLibrary() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const sort = (["trending", "top", "new"] as const).find((s) => s === params.get("sort")) ?? "trending";
  const level = params.get("level") ?? "";
  const source = params.get("source") ?? "";
  const query = params.get("q") ?? "";
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([query, sort, level, source, attempt]);
  const [loaded, setLoaded] = useState<{ key: string; value: Loaded } | null>(null);
  // Results belong to one query; anything else on screen is the loading state.
  const state: State = loaded?.key === key ? loaded.value : { kind: "loading" };
  const setState = (value: Loaded) => {
    setLoaded({ key, value });
  };
  const [filters, setFilters] = useState(false);
  const live = useRef(0);

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}${next.size ? `?${next.toString()}` : ""}`, { scroll: false });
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

  useEffect(() => {
    const ticket = ++live.current;
    const forKey = JSON.stringify([query, sort, level, source, attempt]);
    void fetchCourseList({ q: query, sort, level, source, limit: 12 }).then((r) => {
      if (ticket !== live.current) return;
      const value: Loaded = r.ok
        ? { kind: "ready", items: r.data.items, next: r.data.nextCursor, more: false }
        : r.error === "NOT_AVAILABLE"
          ? { kind: "unavailable" }
          : { kind: "error", status: r.status, error: r.error, retryAfter: r.retryAfter };
      setLoaded({ key: forKey, value });
    });
  }, [query, sort, level, source, attempt]);

  async function loadMore() {
    if (state.kind !== "ready" || !state.next) return;
    setState({ ...state, more: true });
    const r = await fetchCourseList({ q: query, sort, level, source, limit: 12, cursor: state.next });
    if (r.ok) setState({ kind: "ready", items: [...state.items, ...r.data.items], next: r.data.nextCursor, more: false });
    else setState({ ...state, more: false });
  }

  const activeFilters = Number(Boolean(level)) + Number(Boolean(source));

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-white p-4 shadow-lift sm:p-5">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: q.trim() });
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-stone-400" />
            <label htmlFor="explore-q" className="sr-only">
              Search courses
            </label>
            <input
              id="explore-q"
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
              }}
              placeholder="Search topics, tools or skills"
              className="h-12 w-full rounded-xl bg-stone-50 pr-10 pl-11 text-[15px] text-stone-900 ring-1 ring-stone-200 placeholder:text-stone-400 focus:bg-white focus:ring-2 focus:ring-ember-400 focus:outline-none"
            />
            {q ? (
              <button type="button" aria-label="Clear search" onClick={() => {
                setQ("");
                update({ q: "" });
              }} className="absolute top-1/2 right-3 grid size-7 -translate-y-1/2 place-items-center rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <Button variant="outline" size="lg" className="sm:hidden" aria-expanded={filters} onClick={() => {
            setFilters((f) => !f);
          }}>
            <SlidersHorizontal />
            {activeFilters ? <span className="font-mono text-xs">{activeFilters}</span> : null}
          </Button>
        </form>
        <div className={cn("mt-4 flex-col gap-3 sm:flex sm:flex-row sm:flex-wrap sm:items-center", filters ? "flex" : "hidden")}>
          <Tabs<Sort>
            label="Sort"
            value={sort}
            onChange={(s) => {
              update({ sort: s === "trending" ? "" : s });
            }}
            items={[
              { key: "trending", label: "Trending" },
              { key: "top", label: "Top" },
              { key: "new", label: "New" },
            ]}
          />
          <span aria-hidden="true" className="hidden h-6 w-px bg-stone-200 sm:block" />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Level">
            {levels.map((l) => (
              <Chip key={l.key} on={level === l.key} onClick={() => {
                update({ level: l.key });
              }}>
                {l.label}
              </Chip>
            ))}
          </div>
          <span aria-hidden="true" className="hidden h-6 w-px bg-stone-200 sm:block" />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Source type">
            {sourcesFilter.map((s) => (
              <Chip key={s.key} on={source === s.key} onClick={() => {
                update({ source: s.key });
              }}>
                {s.icon}
                {s.label}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      {state.kind === "loading" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CourseCardSkeleton key={i} />
          ))}
        </div>
      ) : state.kind === "ready" ? (
        state.items.length ? (
          <>
            <p className="text-sm text-stone-500">{query ? `Results for “${query}”` : "Courses from the community"}</p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {state.items.map((c) => (
                <CourseCard key={c.id} course={c} />
              ))}
            </div>
            {state.next ? (
              <div className="flex justify-center">
                <Button variant="outline" disabled={state.more} onClick={() => void loadMore()}>
                  {state.more ? "Loading…" : "Load more"}
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={<Compass />}
            title={query ? `Nothing on “${query}” yet` : "No courses match these filters"}
            action={
              <>
                <LinkButton href={query ? `/new?topic=${encodeURIComponent(query)}` : "/new"}>
                  <Plus /> Build {query ? "this course" : "a course"}
                </LinkButton>
                {activeFilters ? (
                  <Button variant="outline" onClick={() => {
                    update({ level: "", source: "" });
                  }}>
                    Clear filters
                  </Button>
                ) : null}
              </>
            }
          >
            Be the first. Courses you build show up here for everyone once they&apos;re ready.
          </EmptyState>
        )
      ) : state.kind === "unavailable" ? (
        <div className="space-y-6">
          <EmptyState
            icon={<Library />}
            title="The shared library opens soon"
            action={
              <LinkButton href={query ? `/new?topic=${encodeURIComponent(query)}` : "/new"}>
                <Plus /> {query ? `Build “${query}”` : "Build a course"}
              </LinkButton>
            }
          >
            Browsing and search across everyone&apos;s courses are on their way. Building a course already reuses a matching one if it exists, so starting from a topic is the quickest way in.
          </EmptyState>
          <div>
            <p className="mb-3 font-mono text-[11px] tracking-[0.16em] text-stone-500 uppercase">Popular starting points</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {exampleTopics.map((t) => (
                <Link key={t} href={`/new?topic=${encodeURIComponent(t)}`} className="group flex items-center justify-between gap-3 rounded-2xl bg-white p-4 text-[15px] font-medium text-stone-900 shadow-card hover:shadow-lift">
                  {t}
                  <ArrowUpRight className="size-4 shrink-0 text-stone-400 group-hover:text-ember-600" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <StatusBanner tone={state.status === 429 ? "ember" : "danger"} title={describeError(state.error, state.status).title} action={
          <Button size="sm" variant="outline" onClick={() => {
            setAttempt((a) => a + 1);
          }}>
            Retry
          </Button>
        }>
          {describeError(state.error, state.status).body}
          {state.retryAfter ? <Countdown seconds={state.retryAfter} className="mt-1 text-sm font-medium" /> : null}
        </StatusBanner>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 transition-colors",
        on ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-stone-600 ring-stone-200 hover:text-stone-900 hover:ring-stone-300",
      )}
    >
      {children}
    </button>
  );
}
