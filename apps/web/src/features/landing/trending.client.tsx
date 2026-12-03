"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchCourseList } from "../../lib/api.ts";
import type { CourseCard as CourseCardData } from "../../lib/api.ts";
import { CourseCard, CourseCardSkeleton } from "../courses/course-card.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";

type State = { kind: "loading" } | { kind: "ready"; items: CourseCardData[] } | { kind: "fallback" };

/** Trending courses from GET /api/courses; until that route ships, popular starting points. */
export function TrendingCourses() {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    void fetchCourseList({ sort: "trending", limit: 6 }).then((r) => {
      if (!live) return;
      setState(r.ok && r.data.items.length ? { kind: "ready", items: r.data.items } : { kind: "fallback" });
    });
    return () => {
      live = false;
    };
  }, []);

  if (state.kind === "loading")
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <CourseCardSkeleton key={i} />
        ))}
      </div>
    );
  if (state.kind === "ready")
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state.items.map((c) => (
          <CourseCard key={c.id} course={c} />
        ))}
      </div>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {exampleTopics.map((topic, i) => (
        <Link
          key={topic}
          href={`/new?topic=${encodeURIComponent(topic)}`}
          className="group flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-card transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-lift"
        >
          <span>
            <span className="block font-mono text-[10px] tracking-[0.14em] text-stone-400 uppercase">Starter {String(i + 1).padStart(2, "0")}</span>
            <span className="mt-1 block text-[15px] font-medium text-stone-900">{topic}</span>
          </span>
          <ArrowUpRight className="size-4 shrink-0 text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ember-600" />
        </Link>
      ))}
    </div>
  );
}
