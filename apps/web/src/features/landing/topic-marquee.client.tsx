"use client";

import { Pause, Play } from "lucide-react";
import { useState } from "react";
import { cn } from "../../lib/cn.ts";
import { exampleTopics } from "../../lib/topics.ts";

/** The hero's drifting row of example topics. It pauses under the pointer and has a pause button. */
export function TopicMarquee() {
  const [paused, setPaused] = useState(false);
  return (
    <div className="group/marquee relative mt-16">
      <div aria-hidden="true" className="mask-fade-x overflow-hidden">
        <div
          className={cn(
            "flex w-max animate-marquee gap-3 group-hover/marquee:[animation-play-state:paused]",
            paused && "[animation-play-state:paused]",
          )}
        >
          {[...exampleTopics, ...exampleTopics].map((t, i) => (
            <span
              key={i}
              className="rounded-full bg-white/70 px-4 py-2 text-sm whitespace-nowrap text-stone-700 ring-1 ring-stone-900/[0.06] backdrop-blur"
            >
              {t}
            </span>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          setPaused((p) => !p);
        }}
        aria-label={paused ? "Play the topic ticker" : "Pause the topic ticker"}
        className="press-spring absolute top-1/2 right-4 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white text-stone-700 shadow-card ring-1 ring-stone-900/[0.06] hover:text-stone-900 motion-reduce:hidden sm:right-6"
      >
        {paused ? (
          <Play className="size-3.5" aria-hidden="true" />
        ) : (
          <Pause className="size-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
