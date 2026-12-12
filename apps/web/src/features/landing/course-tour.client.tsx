"use client";

import {
  BookOpen,
  Check,
  CircleDot,
  Code,
  Library,
  Lock,
  MessageSquare,
  Mountain,
  NotebookPen,
  Pause,
  Play,
  Plus,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { GitHubIcon, LogoMark } from "../../components/icons.tsx";
import { cn } from "../../lib/cn.ts";
import { courseTypeOptions } from "../../lib/course-types.ts";
import type { CourseTypeId } from "../../lib/course-types.ts";
import type { SourceKind } from "../../lib/course.ts";
import { site } from "../../lib/site.ts";
import { SourceIcon } from "../courses/course-card.client.tsx";
import type { Act, Layout, Script } from "./stageshow/act.ts";
import { Stage, useReducedMotion } from "./stageshow/stage.client.tsx";
import { BrowserWindow } from "./stageshow/window.tsx";

// The landing page's product tour, built with Stageshow: a learner names a topic, picks a track,
// watches the skill tree assemble and its sources get checked, then marks the first lesson
// complete in the Study Room. Every name in it comes from the seeded "Machine learning
// foundations" course and its real sources; the scene shows titles only and links nowhere.

type SceneId = "intake" | "tree" | "study";
type StepId = "topic" | "track" | "tree" | "study";

interface TourState {
  scene: SceneId;
  topic: string;
  focused: boolean;
  track: CourseTypeId;
  building: boolean;
  /** How far the skill tree has assembled, 0 to TREE_DONE. */
  tree: number;
  drawer: boolean;
  /** Sources checked so far, 0 to 3. */
  verified: number;
  active: boolean;
  complete: boolean;
}

const TOPIC = "Machine learning foundations";
const TREE_DONE = 7;

const base: TourState = {
  scene: "intake",
  topic: "",
  focused: false,
  track: "CRASH_COURSE",
  building: false,
  tree: 0,
  drawer: false,
  verified: 0,
  active: false,
  complete: false,
};

/** Where each step's run starts, so jumping to a step needs no visible setup. */
const startStates: Record<StepId, TourState> = {
  topic: base,
  track: { ...base, topic: TOPIC, focused: true },
  tree: { ...base, scene: "tree", track: "ESSENTIALS" },
  study: { ...base, scene: "study", track: "ESSENTIALS" },
};

/** The still frame for each step, shown under reduced motion. */
const posters: Record<StepId, TourState> = {
  topic: { ...base, topic: TOPIC, focused: true },
  track: { ...base, topic: TOPIC, track: "ESSENTIALS" },
  tree: {
    ...base,
    scene: "tree",
    track: "ESSENTIALS",
    tree: TREE_DONE,
    drawer: true,
    active: true,
    verified: 3,
  },
  study: { ...base, scene: "study", track: "ESSENTIALS", complete: true },
};

const steps: { id: StepId; label: string }[] = [
  { id: "topic", label: "Name a topic" },
  { id: "track", label: "Pick a track" },
  { id: "tree", label: "Get a skill tree" },
  { id: "study", label: "Study it" },
];
const order: StepId[] = steps.map((s) => s.id);

const cursorAt = { wide: { x: 760, y: 470 }, compact: { x: 250, y: 470 } };
const compactSize = { below: 640, width: 360, height: 580 };

type A = Act<TourState>;

async function topicBeat(a: A) {
  await a.wait(700);
  await a.click("topic-field");
  await a.set({ focused: true });
  await a.wait(250);
  await a.type("topic", TOPIC, { intervalMs: 42 });
  await a.wait(500);
}

async function trackBeat(a: A) {
  await a.click("track-ESSENTIALS");
  await a.set({ track: "ESSENTIALS", focused: false });
  await a.wait(700);
  await a.click("build");
  await a.set({ building: true });
  await a.wait(1100);
}

async function treeBeat(a: A) {
  await a.set({ scene: "tree", tree: 1 });
  await a.wait(260);
  // The intake page is hidden now: clear it for the next loop.
  await a.snap({
    topic: "",
    focused: false,
    track: "CRASH_COURSE",
    building: false,
  });
  for (let n = 2; n <= TREE_DONE; n++) {
    await a.set({ tree: n });
    await a.wait(n === 2 ? 320 : 260);
  }
  await a.wait(600);
  await a.click("node-start");
  await a.set({ active: true, drawer: true });
  await a.wait(650);
  for (let v = 1; v <= 3; v++) {
    await a.set({ verified: v });
    await a.wait(420);
  }
  await a.wait(1600);
  await a.click("open-lesson");
}

async function studyBeat(a: A) {
  await a.set({ scene: "study" });
  await a.wait(360);
  await a.snap({ tree: 0, drawer: false, verified: 0, active: false });
  await a.wait(700);
  if (a.layout === "wide") {
    await a.move("source-link");
    await a.wait(600);
  }
  await a.click("mark-complete");
  await a.set({ complete: true });
  await a.wait(2200);
  // A visible cause for the loop: the learner starts another course.
  await a.click("new-course");
  await a.set({ scene: "intake" });
  await a.wait(360);
  await a.snap({ complete: false });
}

const beats: Record<StepId, (a: A) => Promise<void>> = {
  topic: topicBeat,
  track: trackBeat,
  tree: treeBeat,
  study: studyBeat,
};

function makeScript(
  from: StepId,
  onStep: (step: StepId) => void,
): Script<TourState> {
  return async (a) => {
    let i = order.indexOf(from);
    for (;;) {
      const id = order[i % order.length] ?? "topic";
      onStep(id);
      await beats[id](a);
      i++;
    }
  };
}

export function CourseTour() {
  const reduced = useReducedMotion();
  const [run, setRun] = useState<{ from: StepId; id: number }>({
    from: "topic",
    id: 0,
  });
  // Under reduced motion the skill tree is the still that tells the story; a running script sets the step itself.
  const [step, setStep] = useState<StepId>("tree");
  const [paused, setPaused] = useState(false);
  const script = useMemo(() => makeScript(run.from, setStep), [run]);

  const pick = (id: StepId) => {
    setStep(id);
    setPaused(false);
    if (!reduced) setRun((r) => ({ from: id, id: r.id + 1 }));
  };

  return (
    <figure className="m-0">
      <figcaption className="sr-only">
        A walkthrough of Myllabus: a learner types {TOPIC}, picks the Essentials
        track, watches the skill tree assemble while each lesson&apos;s sources
        are checked, then marks the first lesson complete in the Study Room.
      </figcaption>
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-[22px] bg-white shadow-lift ring-1 ring-stone-900/[0.04]"
      >
        <Stage
          key={run.id}
          width={1040}
          height={585}
          compact={compactSize}
          fill
          initial={startStates[run.from]}
          poster={posters[step]}
          script={script}
          cursorAt={cursorAt}
          paused={paused}
          className="aspect-[16/9] max-sm:aspect-[18/29]"
        >
          {(s, layout) => (
            <BrowserWindow url={site.domain}>
              <AppNav layout={layout} />
              <div className="absolute inset-x-0 top-11 bottom-0">
                <IntakeScene s={s} layout={layout} />
                <TreeScene s={s} layout={layout} />
                <StudyScene s={s} layout={layout} />
              </div>
            </BrowserWindow>
          )}
        </Stage>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <ol className="flex flex-wrap justify-center gap-2">
          {steps.map((item, i) => {
            const current = item.id === step;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  onClick={() => {
                    pick(item.id);
                  }}
                  className={cn(
                    "press-spring inline-flex h-10 items-center gap-2 rounded-full py-1 pr-4 pl-1.5 text-sm font-medium",
                    current
                      ? "bg-ink-950 text-white shadow-lift"
                      : "bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-ember-50 hover:text-ember-900 hover:ring-ember-200",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums",
                      current
                        ? "bg-ember-500 text-white"
                        : "bg-stone-100 text-stone-700",
                    )}
                  >
                    {i + 1}
                  </span>
                  {item.label}
                </button>
              </li>
            );
          })}
        </ol>
        {reduced ? null : (
          <button
            type="button"
            onClick={() => {
              setPaused((p) => !p);
            }}
            aria-label={paused ? "Play the tour" : "Pause the tour"}
            className="press-spring grid size-10 place-items-center rounded-full bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50 hover:text-stone-900"
          >
            {paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </figure>
  );
}

/* ----------------------------------------------------------------------------------------------
 * The faux app. Divs, never real headings or controls: it lives inside someone's page outline,
 * and the cursor's targets are named with data-target.
 * -------------------------------------------------------------------------------------------- */

function Bar({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "block h-[7px] rounded-full bg-stone-900/[0.07]",
        className,
      )}
    />
  );
}

function AppNav({ layout }: { layout: Layout }) {
  return (
    <div className="absolute inset-x-0 top-0 flex h-11 items-center gap-5 bg-ink-950 px-5">
      <span className="inline-flex items-center gap-1.5">
        <LogoMark className="size-6" />
        <span className="font-display text-[14px] font-bold tracking-tight text-white">
          Myllabus
        </span>
      </span>
      {layout === "wide" ? (
        <span className="flex gap-4 text-[12.5px] text-stone-300">
          <span>My courses</span>
          <span>Explore</span>
        </span>
      ) : null}
      <span
        data-target="new-course"
        data-cursor="hand"
        className="ss-press btn-ember ml-auto inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold text-white data-hover:brightness-95"
      >
        <Plus className="size-3.5" aria-hidden="true" /> New course
      </span>
    </div>
  );
}

function PageHead({
  title,
  layout,
  children,
}: {
  title: string;
  layout: Layout;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn("relative", layout === "wide" ? "px-10 pt-6" : "px-4 pt-4")}
    >
      <div
        className={cn(
          "text-on-ember font-display font-semibold tracking-tight text-white",
          layout === "wide" ? "text-[26px] leading-8" : "text-[20px] leading-7",
        )}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

/* ---- Scene 1: the course creator (/new) ---- */

/** The same icons the real course-type picker uses. */
const trackIcons: Record<CourseTypeId, LucideIcon> = {
  CRASH_COURSE: Zap,
  ESSENTIALS: Target,
  DEEP_MASTERY: Mountain,
};

function IntakeScene({ s, layout }: { s: TourState; layout: Layout }) {
  const wide = layout === "wide";
  return (
    <div className="ss-page ss-band" data-show={s.scene === "intake"}>
      <PageHead title="What's next, Maya?" layout={layout}>
        {wide ? (
          <div className="mt-1 text-[13px] font-medium text-ink-950/80">
            Tell us the topic and where you&apos;re starting.
          </div>
        ) : null}
      </PageHead>
      <div
        className={cn(
          wide
            ? "mt-5 grid grid-cols-[minmax(0,1fr)_272px] gap-5 px-10"
            : "mt-3 px-4",
        )}
      >
        <div className="space-y-3">
          <div
            className={cn(
              "rounded-[22px] bg-white shadow-lift",
              wide ? "p-5" : "p-4",
            )}
          >
            <div className="font-display text-[15px] font-semibold text-stone-900">
              What do you want to learn?
            </div>
            <div
              className={cn(
                "mt-3 grid gap-2",
                wide ? "grid-cols-3" : "grid-cols-1",
              )}
            >
              {courseTypeOptions.map((option) => (
                <TrackCard
                  key={option.id}
                  id={option.id}
                  title={option.title}
                  badge={option.badge}
                  selected={s.track === option.id}
                  wide={wide}
                />
              ))}
            </div>
            <div
              data-target="topic-field"
              data-cursor="ibeam"
              className={cn(
                "mt-3 flex items-center rounded-[16px] px-4 font-display font-medium ring-1 transition-[background-color,box-shadow] duration-200",
                wide ? "h-12 text-[17px]" : "h-11 text-[15px]",
                s.focused
                  ? "bg-white ring-2 ring-ember-500"
                  : "bg-stone-50 ring-stone-200",
              )}
            >
              <span className="relative inline-flex min-h-[1lh] items-center">
                <span
                  className={cn(
                    "absolute left-0 whitespace-nowrap text-stone-500 transition-opacity duration-150",
                    s.topic ? "opacity-0" : "opacity-100",
                  )}
                >
                  Any topic
                </span>
                <span className="text-stone-900">{s.topic}</span>
              </span>
              {s.focused ? (
                <span className="ss-caret ml-0.5 inline-block h-5 w-[1.5px] bg-ember-500" />
              ) : null}
            </div>
          </div>
          <div
            className={cn(
              "flex items-center gap-3 rounded-[22px] bg-white shadow-card",
              wide ? "px-5 py-4" : "px-4 py-3.5",
            )}
          >
            <span className="grid size-5 place-items-center rounded-md bg-ember-500 text-white ring-1 ring-ember-600">
              <Check className="size-3.5" aria-hidden="true" />
            </span>
            <span className="font-display text-[14px] font-semibold text-stone-900">
              Start from beginner
            </span>
            {wide ? <Bar className="ml-2 w-56" /> : null}
          </div>
          <div
            className={cn(
              "flex items-center gap-4",
              wide ? "justify-between" : "",
            )}
          >
            {wide ? (
              <span className="text-[12.5px] text-stone-600">
                Then you land on your roadmap.
              </span>
            ) : null}
            <span
              data-target="build"
              data-cursor="hand"
              className={cn(
                "ss-press btn-ember inline-flex items-center justify-center gap-2 rounded-xl font-semibold text-white data-hover:brightness-95",
                wide
                  ? "h-10 min-w-48 px-5 text-[13.5px]"
                  : "h-11 w-full text-[14px]",
              )}
            >
              <span className="ss-states">
                <Sparkles
                  data-show={!s.building}
                  className="size-4"
                  aria-hidden="true"
                />
                <span
                  data-show={s.building}
                  className="ss-spin size-4 rounded-full border-2 border-white/40 border-t-white"
                />
              </span>
              <span className="ss-states">
                <span data-show={!s.building}>Build my course</span>
                <span data-show={s.building}>Starting…</span>
              </span>
            </span>
          </div>
        </div>
        {wide ? (
          <div className="self-start rounded-[22px] bg-ink-950 p-5 text-white shadow-lift">
            <span className="grid size-9 place-items-center rounded-xl bg-ember-500/20 text-ember-300">
              <Library className="size-4" aria-hidden="true" />
            </span>
            <div className="mt-4 font-display text-[15px] font-semibold leading-snug">
              Your course may already exist
            </div>
            <div className="mt-3 space-y-2">
              <span className="block h-[7px] w-[88%] rounded-full bg-white/15" />
              <span className="block h-[7px] w-[70%] rounded-full bg-white/15" />
              <span className="block h-[7px] w-[54%] rounded-full bg-white/15" />
            </div>
            <span className="mt-5 block h-9 rounded-xl bg-white/10" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TrackCard({
  id,
  title,
  badge,
  selected,
  wide,
}: {
  id: CourseTypeId;
  title: string;
  badge: string;
  selected: boolean;
  wide: boolean;
}) {
  const Icon = trackIcons[id];
  return (
    <div
      data-target={`track-${id}`}
      data-cursor="hand"
      className={cn(
        "ss-press relative rounded-2xl ring-1 transition-[background-color,box-shadow] duration-200",
        wide ? "p-3" : "flex items-center gap-3 px-3 py-2",
        selected
          ? "bg-ember-50 ring-2 ring-ember-500"
          : "bg-white ring-stone-200 data-hover:bg-ember-50/40",
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          wide ? "" : "contents",
        )}
      >
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-lg transition-colors duration-200",
            selected
              ? "bg-ember-500 text-white"
              : "bg-stone-100 text-stone-600",
          )}
        >
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        {wide ? <Radio selected={selected} /> : null}
      </div>
      <div className={cn(wide ? "mt-2" : "min-w-0 flex-1")}>
        <div className="font-display text-[13.5px] font-semibold text-stone-900">
          {title}
        </div>
        <span
          className={cn(
            "mt-1 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-medium transition-colors duration-200",
            selected
              ? "bg-ember-100 text-ember-800"
              : "bg-stone-100 text-stone-600",
          )}
        >
          {badge}
        </span>
      </div>
      {wide ? null : <Radio selected={selected} />}
    </div>
  );
}

function Radio({ selected }: { selected: boolean }) {
  return (
    <span
      className={cn(
        "grid size-[18px] shrink-0 place-items-center rounded-full ring-1 transition-colors duration-200",
        selected
          ? "bg-ember-500 text-white ring-ember-600"
          : "bg-white ring-stone-300",
      )}
    >
      <span className="ss-pop" data-show={selected}>
        <Check className="size-3" aria-hidden="true" />
      </span>
    </span>
  );
}

/* ---- Scene 2: the course roadmap's skill tree and a lesson's verified sources ---- */

type NodeKind = "available" | "active" | "locked";

const nodeStyles: Record<NodeKind, string> = {
  available: "border-ink-900 bg-white text-stone-900 data-hover:bg-ember-50",
  active:
    "border-ember-500 bg-ember-50 text-ember-900 shadow-[0_0_0_4px_rgb(249_102_26/0.14)]",
  locked: "border-dashed border-stone-300 bg-stone-50 text-stone-500",
};
const nodeIcons: Record<NodeKind, LucideIcon> = {
  available: Play,
  active: CircleDot,
  locked: Lock,
};

function TreeNode({
  title,
  kind,
  source,
  show,
  className,
  target,
}: {
  title: string;
  kind: NodeKind;
  source: SourceKind;
  show: boolean;
  className: string;
  target?: string;
}) {
  return (
    <div
      className={cn("ss-pop absolute inset-x-3", className)}
      data-show={show}
    >
      <div
        data-target={target}
        data-cursor={target ? "hand" : undefined}
        className={cn(
          "ss-press flex h-full items-center gap-2 rounded-xl border-2 px-3 text-[12.5px] font-medium transition-[background-color,border-color,box-shadow,color] duration-200",
          nodeStyles[kind],
        )}
      >
        {/* The state icons share one cell and crossfade, so a node that turns active never pops. */}
        <span className="ss-states shrink-0">
          {(Object.keys(nodeIcons) as NodeKind[]).map((k) => {
            const Icon = nodeIcons[k];
            return (
              <Icon
                key={k}
                data-show={k === kind}
                className="size-3.5"
                aria-hidden="true"
              />
            );
          })}
        </span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <SourceIcon kind={source} className="size-3.5 shrink-0 opacity-70" />
      </div>
    </div>
  );
}

function Edge({ show, className }: { show: boolean; className: string }) {
  return (
    <span
      className={cn(
        "ss-grow-y absolute w-[2px] rounded-full bg-ember-400",
        className,
      )}
      data-show={show}
    />
  );
}

function ModulePill({
  n,
  title,
  show,
  className,
}: {
  n: number;
  title: string;
  show: boolean;
  className: string;
}) {
  return (
    <div
      className={cn(
        "ss-pop absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5",
        className,
      )}
      data-show={show}
    >
      <span className="rounded-md bg-white px-1.5 text-[11px] font-medium text-stone-600">
        Module {n}
      </span>
      <span className="rounded-xl border-2 border-ink-900 bg-ember-100 px-3.5 py-1 text-[13px] font-medium text-stone-900">
        {title}
      </span>
    </div>
  );
}

function TreeScene({ s, layout }: { s: TourState; layout: Layout }) {
  const wide = layout === "wide";
  const t = s.tree;
  return (
    <div className="ss-page ss-band" data-show={s.scene === "tree"}>
      <PageHead title={TOPIC} layout={layout}>
        <div className="mt-2 flex gap-1.5">
          {["Beginner", "5 lessons", "Essentials"].map((chip) => (
            <span
              key={chip}
              className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11.5px] font-medium text-stone-800"
            >
              {chip}
            </span>
          ))}
        </div>
      </PageHead>
      <div
        className={cn(
          "grid-dots absolute overflow-hidden rounded-[22px] bg-white shadow-lift",
          wide
            ? "inset-x-10 top-[112px] -bottom-6"
            : "inset-x-4 top-[104px] -bottom-6",
        )}
      >
        <div
          className="ss-pop absolute top-5 left-1/2 -translate-x-1/2 rounded-xl bg-ink-950 px-4 py-2 font-display text-[13px] font-semibold whitespace-nowrap text-white shadow-lift"
          data-show={t >= 1}
        >
          {TOPIC}
        </div>
        <span
          className="ss-grow-y absolute top-[56px] left-1/2 h-[420px] w-[2px] -translate-x-1/2 bg-ember-300"
          data-show={t >= 2}
        />
        {wide ? (
          <>
            <ModulePill
              n={1}
              title="Classical models"
              show={t >= 3}
              className="top-[66px]"
            />
            <span
              className="ss-fade absolute top-[103px] left-[360px] w-[44px] border-t-2 border-dotted border-ember-400"
              data-show={t >= 3}
            />
            <div
              className="ss-pop absolute top-[72px] left-[60px] h-[180px] w-[300px] rounded-2xl bg-stone-100"
              data-show={t >= 4}
            >
              <TreeNode
                title="Getting started with scikit-learn"
                kind={s.active ? "active" : "available"}
                source="repo"
                show={t >= 4}
                className="top-3 h-10"
                target="node-start"
              />
              <Edge show={t >= 5} className="top-[52px] left-[26px] h-[18px]" />
              <TreeNode
                title="Linear models"
                kind="locked"
                source="article"
                show={t >= 5}
                className="top-[70px] h-10"
              />
              <Edge
                show={t >= 6}
                className="top-[110px] left-[26px] h-[18px]"
              />
              <TreeNode
                title="Cross-validation"
                kind="locked"
                source="article"
                show={t >= 6}
                className="top-[128px] h-10"
              />
            </div>
            <ModulePill
              n={2}
              title="Neural networks"
              show={t >= 7}
              className="top-[218px]"
            />
            <span
              className="ss-fade absolute top-[255px] left-[556px] w-[44px] border-t-2 border-dotted border-ember-400"
              data-show={t >= 7}
            />
            <div
              className="ss-pop absolute top-[228px] left-[600px] h-[122px] w-[300px] rounded-2xl bg-stone-100"
              data-show={t >= 7}
            >
              <TreeNode
                title="What is a neural network?"
                kind="available"
                source="video"
                show={t >= 7}
                className="top-3 h-10"
              />
              <Edge show={t >= 7} className="top-[52px] left-[26px] h-[18px]" />
              <TreeNode
                title="Gradient descent"
                kind="locked"
                source="video"
                show={t >= 7}
                className="top-[70px] h-10"
              />
            </div>
          </>
        ) : (
          <>
            <ModulePill
              n={1}
              title="Classical models"
              show={t >= 3}
              className="top-[68px]"
            />
            <div
              className="ss-pop absolute top-[124px] inset-x-5 h-[166px] rounded-2xl bg-stone-100"
              data-show={t >= 4}
            >
              <TreeNode
                title="Getting started with scikit-learn"
                kind={s.active ? "active" : "available"}
                source="repo"
                show={t >= 4}
                className="top-2.5 h-9"
                target="node-start"
              />
              <Edge show={t >= 5} className="top-[46px] left-[26px] h-[16px]" />
              <TreeNode
                title="Linear models"
                kind="locked"
                source="article"
                show={t >= 5}
                className="top-[62px] h-9"
              />
              <Edge show={t >= 6} className="top-[98px] left-[26px] h-[16px]" />
              <TreeNode
                title="Cross-validation"
                kind="locked"
                source="article"
                show={t >= 6}
                className="top-[114px] h-9"
              />
            </div>
            <ModulePill
              n={2}
              title="Neural networks"
              show={t >= 7}
              className="top-[312px]"
            />
          </>
        )}
      </div>
      <SourcesDrawer s={s} wide={wide} />
    </div>
  );
}

const sources: { kind: SourceKind; title: string; meta: string }[] = [
  {
    kind: "repo",
    title: "scikit-learn: machine learning in Python",
    meta: "Repository, BSD-3-Clause",
  },
  {
    kind: "article",
    title: "Getting Started",
    meta: "scikit-learn developers, BSD-3-Clause",
  },
  { kind: "wiki", title: "Scikit-learn", meta: "Wikipedia, CC BY-SA 4.0" },
];

function SourcesDrawer({ s, wide }: { s: TourState; wide: boolean }) {
  return (
    <div
      className={cn(
        "absolute bg-white shadow-lift",
        wide
          ? "ss-drawer inset-y-0 right-0 w-[340px] rounded-l-[22px] p-5"
          : "ss-sheet inset-x-0 bottom-0 h-[330px] rounded-t-[22px] p-4",
      )}
      data-show={s.drawer}
    >
      <div className="text-[11.5px] text-stone-600">
        Lesson 1, Classical models
      </div>
      <div className="mt-1 font-display text-[17px] leading-6 font-semibold text-stone-900">
        Getting started with scikit-learn
      </div>
      <div
        className={cn(
          "text-[12.5px] font-semibold text-stone-700",
          wide ? "mt-5" : "mt-3",
        )}
      >
        Sources, checked before you see them
      </div>
      <div className="mt-2 space-y-2">
        {sources.map((src, i) => {
          const done = s.verified > i;
          return (
            <div
              key={src.title}
              className={cn(
                "flex items-center gap-3 rounded-xl ring-1 transition-[box-shadow,background-color] duration-300",
                wide ? "p-3" : "px-3 py-2",
                done ? "bg-white ring-stone-200" : "bg-stone-50 ring-stone-100",
              )}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-stone-100">
                <SourceIcon kind={src.kind} className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-stone-900">
                  {src.title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-stone-600">
                  {src.meta}
                </span>
              </span>
              <span className="ss-states justify-items-end">
                <span
                  data-show={!done}
                  className="ss-spin size-3.5 rounded-full border-2 border-stone-300 border-t-ember-500"
                />
                <span
                  data-show={done}
                  className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-semibold text-green-800"
                >
                  <Check className="size-3" aria-hidden="true" /> Verified
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <span
        data-target="open-lesson"
        data-cursor="hand"
        className={cn(
          "ss-press btn-ember flex h-10 items-center justify-center rounded-xl text-[13.5px] font-semibold text-white data-hover:brightness-95",
          wide ? "mt-5" : "mt-3",
        )}
      >
        Start lesson
      </span>
    </div>
  );
}

/* ---- Scene 3: the Study Room ---- */

const tabs: { label: string; icon: LucideIcon }[] = [
  { label: "Summary", icon: BookOpen },
  { label: "My notes", icon: NotebookPen },
  { label: "Practice", icon: Code },
  { label: "Tutor", icon: MessageSquare },
];

function StudyScene({ s, layout }: { s: TourState; layout: Layout }) {
  const wide = layout === "wide";
  return (
    <div className="ss-page ss-band" data-show={s.scene === "study"}>
      <div className={cn(wide ? "px-6 pt-4" : "px-3 pt-3")}>
        <div className="flex h-11 items-center gap-3 rounded-[16px] bg-white px-4 shadow-card">
          {wide ? (
            <span className="flex min-w-0 items-center gap-2 text-[12.5px]">
              <span className="text-stone-900">{TOPIC}</span>
              <span className="text-stone-400">/</span>
              <span className="text-stone-600">Classical models</span>
              <span className="text-stone-400">/</span>
              <span className="truncate text-stone-900">
                Getting started with scikit-learn
              </span>
            </span>
          ) : (
            <span className="truncate text-[12.5px] font-medium text-stone-900">
              Getting started with scikit-learn
            </span>
          )}
          <span className="ml-auto shrink-0 text-[11.5px] text-stone-600 tabular-nums">
            Lesson 1 of 5
          </span>
          <span
            className={cn(
              "h-1.5 shrink-0 overflow-hidden rounded-full bg-stone-200",
              wide ? "w-28" : "w-12",
            )}
          >
            <span
              className="ss-fill block h-full w-full rounded-full bg-ember-500"
              data-value={s.complete ? "1" : "0"}
            />
          </span>
        </div>
        <div
          className={cn(
            "mt-3 grid items-start gap-3",
            wide ? "grid-cols-[minmax(0,1fr)_400px]" : "grid-cols-1",
          )}
        >
          {wide ? (
            <div className="rounded-[22px] bg-white shadow-card">
              <div className="space-y-3 px-7 pt-7 pb-6">
                <p className="text-[14px] leading-7 text-stone-800">
                  <span className="font-semibold">scikit-learn</span> is a
                  Python module for machine learning built on top of SciPy and
                  is distributed under the 3-Clause BSD license.
                </p>
                <Bar className="w-[92%]" />
                <Bar className="w-[80%]" />
                <Bar className="w-[64%]" />
                <div className="pt-2" />
                <Bar className="w-[88%]" />
                <Bar className="w-[72%]" />
                <Bar className="w-[46%]" />
              </div>
              <div className="flex items-center gap-3 border-t border-stone-100 px-5 py-3">
                <span className="grid size-8 place-items-center rounded-lg bg-stone-100">
                  <GitHubIcon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-stone-900">
                    scikit-learn: machine learning in Python
                  </span>
                  <span className="block text-[11px] text-stone-600">
                    Repository, BSD-3-Clause, 10 min
                  </span>
                </span>
                <span
                  data-target="source-link"
                  data-cursor="hand"
                  className="rounded-xl px-3 py-2 text-[12px] font-medium text-stone-800 ring-1 ring-stone-300 transition-colors duration-150 data-hover:bg-stone-50 data-hover:ring-stone-400"
                >
                  Open original source
                </span>
              </div>
            </div>
          ) : null}
          <div className="rounded-[22px] bg-white shadow-card">
            <div className="flex gap-1 border-b border-stone-100 px-3 pt-2">
              {tabs.map((tab, i) => (
                <span
                  key={tab.label}
                  className={cn(
                    "relative inline-flex items-center gap-1.5 px-2 py-2.5 text-[12.5px]",
                    i === 0 ? "font-medium text-stone-900" : "text-stone-600",
                  )}
                >
                  <tab.icon className="size-3.5" aria-hidden="true" />
                  {wide || i < 2 ? tab.label : null}
                  {i === 0 ? (
                    <span className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-ink-900" />
                  ) : null}
                </span>
              ))}
            </div>
            <div className="space-y-4 p-5">
              <div>
                <div className="text-[12px] font-semibold text-stone-700">
                  Lesson summary
                </div>
                <p className="mt-1.5 text-[13px] leading-6 text-stone-800">
                  scikit-learn is a BSD-licensed Python library for machine
                  learning built on SciPy.
                </p>
              </div>
              <div>
                <div className="text-[12px] font-semibold text-stone-700">
                  By the end you&apos;ll be able to
                </div>
                <div className="mt-1.5 space-y-2">
                  {[
                    "Describe what scikit-learn is built on",
                    "Install scikit-learn",
                  ].map((o, i) => (
                    <div
                      key={o}
                      className="flex items-center gap-2.5 text-[13px] text-stone-800"
                    >
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ember-50 text-[11px] font-semibold text-ember-800 ring-1 ring-ember-200 tabular-nums">
                        {i + 1}
                      </span>
                      {o}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3">
              <span
                data-target="mark-complete"
                data-cursor="hand"
                className={cn(
                  "ss-press inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold text-white transition-[background-color,box-shadow] duration-300",
                  s.complete
                    ? "bg-green-700 shadow-[0_0_0_4px_rgb(22_163_74/0.16)]"
                    : "btn-ember data-hover:brightness-95",
                )}
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span className="ss-states">
                  <span data-show={!s.complete}>Mark complete</span>
                  <span data-show={s.complete}>Completed</span>
                </span>
              </span>
              <span className="text-[12.5px] font-medium text-stone-700">
                Next lesson
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
