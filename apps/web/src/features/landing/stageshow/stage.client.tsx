"use client";

// A trimmed port of the Stageshow kit's Stage (kit/stage.tsx): it fits a design-size scene into
// its container, runs the script while the stage is on screen, and draws the cursor over the
// scene. Under reduced motion it shows the poster and never runs the script.
//
// The app's CSP blocks inline style attributes, so the stage renders only after hydration and sets
// its size, scale and cursor position through the CSSOM (element.style), never through markup.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { cn } from "../../../lib/cn.ts";
import { useReducedMotion } from "../../../lib/reduced-motion.ts";
import { createAct, Stopped } from "./act.ts";
import type { Layout, Point, Script } from "./act.ts";
import { Cursor } from "./cursor.tsx";
import "./stageshow.css";

export { useReducedMotion };

const noop = () => () => undefined;

/** True once the component has hydrated in the browser. */
function useMounted() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

export interface StageProps<S> {
  /** Design size. The stage scales down to fit its container, and grows past it (up to 2x) with `fill`. */
  width: number;
  height: number;
  /** A second design for narrow containers: below `below` px the stage switches to it and the script restarts. */
  compact?: { below: number; width: number; height: number };
  /** Scene state when the script starts. */
  initial: S;
  /** The still frame: shown under reduced motion and before the script starts. */
  poster: S;
  script?: Script<S>;
  /** Where the cursor rests when a run starts, per layout. */
  cursorAt: { wide: Point; compact: Point };
  /** Holds every wait and tween where it is. */
  paused?: boolean;
  fill?: boolean;
  className?: string;
  children: (s: S, layout: Layout) => ReactNode;
}

export function Stage<S extends object>({
  width,
  height,
  compact,
  initial,
  poster,
  script,
  cursorAt,
  paused = false,
  fill = false,
  className,
  children,
}: StageProps<S>) {
  const fitRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const mounted = useMounted();
  const reduced = useReducedMotion();
  const still = !script || reduced;
  const [layout, setLayout] = useState<Layout>("wide");
  const [state, setState] = useState<S>(poster);
  const pos = useRef<Point>({ x: 0, y: 0 });
  const pausedRef = useRef(paused);
  const offscreen = useRef(true);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Fit: pick the layout from the container width, then scale its design size into it.
  useLayoutEffect(() => {
    const fit = fitRef.current;
    const root = rootRef.current;
    if (!fit || !root) return;
    const measure = () => {
      const w = fit.clientWidth;
      const next: Layout = compact && w < compact.below ? "compact" : "wide";
      const dw = next === "compact" && compact ? compact.width : width;
      const dh = next === "compact" && compact ? compact.height : height;
      const scale = Math.min(fill ? 2 : 1, w / dw);
      root.style.width = `${dw}px`;
      root.style.height = `${dh}px`;
      root.style.transform = `scale(${scale})`;
      root.style.marginLeft = `${Math.max(0, (w - dw * scale) / 2)}px`;
      fit.style.height = `${dh * scale}px`;
      setLayout(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(fit);
    return () => {
      observer.disconnect();
    };
  }, [mounted, width, height, compact, fill]);

  // Until fonts have loaded and the first layout has painted, nothing transitions.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.setAttribute("data-placing", "");
    let live = true;
    let frame = 0;
    const release = () => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (live) root.removeAttribute("data-placing");
        });
      });
    };
    if (document.fonts.status === "loaded") release();
    else
      void document.fonts.ready.then(() => {
        if (live) release();
      });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [mounted, layout]);

  // Run the script while the stage is mounted; offscreen or hidden, its clock holds.
  useEffect(() => {
    const root = rootRef.current;
    const fit = fitRef.current;
    if (!mounted || reduced || !script || !root || !fit) return;
    const rest = cursorAt[layout];
    const place = (p: Point) => {
      pos.current = p;
      const el = cursorRef.current;
      if (el) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    };
    const controller = new AbortController();
    root.setAttribute("data-instant", "");
    setState(initial);
    place(rest);
    const settle = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.removeAttribute("data-instant");
      });
    });
    const act = createAct<S>(controller.signal, {
      root,
      cursor: cursorRef.current,
      layout,
      pos,
      isPaused: () => pausedRef.current || offscreen.current || document.hidden,
      place,
      setState,
    });
    const observer = new IntersectionObserver(([entry]) => {
      offscreen.current = !entry?.isIntersecting;
      root.toggleAttribute("data-offscreen", offscreen.current);
    });
    observer.observe(fit);
    void script(act).catch((error: unknown) => {
      if (!(error instanceof Stopped)) throw error;
    });
    return () => {
      controller.abort();
      cancelAnimationFrame(settle);
      observer.disconnect();
    };
  }, [mounted, reduced, script, layout, initial, cursorAt]);

  return (
    <div ref={fitRef} className={cn("ss-fit", className)}>
      {mounted ? (
        <div
          ref={rootRef}
          className="ss-stage"
          data-layout={layout}
          data-still={still || undefined}
          data-paused={paused || undefined}
        >
          {/* The still frame follows the poster, so outside controls can pick which frame shows. */}
          {children(still ? poster : state, layout)}
          {still ? null : <Cursor cursorRef={cursorRef} />}
        </div>
      ) : null}
    </div>
  );
}
