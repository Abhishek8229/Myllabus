"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchCourseList } from "../../lib/api.ts";
import type { CourseCard as CourseCardData } from "../../lib/api.ts";
import {
  CourseCard,
  CourseCardSkeleton,
} from "../courses/course-card.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";

type State =
  | { kind: "loading" }
  | { kind: "ready"; items: CourseCardData[] }
  | { kind: "fallback" };

export function TrendingCourses() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const pricingScroll = useRef<{ target: HTMLElement; scrollY: number } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    void fetchCourseList({ sort: "trending", limit: 6 }).then((r) => {
      if (!live) return;
      const pricing = document.querySelector<HTMLElement>("#pricing:target");
      if (pricing) {
        const offset = parseFloat(getComputedStyle(pricing).scrollMarginTop);
        if (Math.abs(pricing.getBoundingClientRect().top - offset) <= 1) {
          pricingScroll.current = { target: pricing, scrollY: window.scrollY };
        }
      }
      setState(
        r.ok && r.data.items.length
          ? { kind: "ready", items: r.data.items }
          : { kind: "fallback" },
      );
    });
    return () => {
      live = false;
    };
  }, []);

  useLayoutEffect(() => {
    // The loaded grid changes height above Pricing. Keep an aligned anchor in place.
    const saved = pricingScroll.current;
    pricingScroll.current = null;
    if (saved?.target.matches(":target") && window.scrollY === saved.scrollY) {
      saved.target.scrollIntoView();
    }
  }, [state]);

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
          className="lift-spring group flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-card hover:shadow-lift"
        >
          <span>
            <span className="block text-xs font-medium text-stone-600">
              Starter {String(i + 1).padStart(2, "0")}
            </span>
            <span className="mt-1 block text-[15px] font-medium text-stone-900">
              {topic}
            </span>
          </span>
          <ArrowUpRight className="size-4 shrink-0 text-stone-500 group-hover:text-ember-700" />
        </Link>
      ))}
    </div>
  );
}
