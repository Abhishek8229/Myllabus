"use client";

import {
  ArrowDown,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  GitFork,
  Globe,
  Hammer,
  Info,
  Layers,
  ListTree,
  Lock,
  Network,
  Pencil,
  Play,
  Settings,
  Share2,
  Trash,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import {
  Badge,
  Input,
  Label,
  ProgressRing,
  Spinner,
} from "../../components/ui/primitives.tsx";
import { Tabs } from "../../components/ui/tabs.client.tsx";
import { deleteCourse } from "../../lib/api.ts";
import type { BuildState, ProgressStatus, SkipReason } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { CourseDetail } from "../../lib/course.ts";
import {
  allLessons,
  coursePath,
  formatMinutes,
  lessonPath,
  levelLabel,
  slugify,
} from "../../lib/course.ts";
import { shortDeepMasteryNotice } from "../../lib/course-types.ts";
import { trackLabels } from "../../lib/explore-filters.ts";

import { editCourseAction, forkCourseAction } from "../forks/actions.ts";
import {
  useApiFailure,
  useSession,
  useSignIn,
  useToast,
} from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";
import { UpvoteButton } from "../courses/course-card.client.tsx";
import { useProgress, useCourseVisit } from "../learner/learner-state.ts";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import { CurriculumEditor } from "./editor.client.tsx";
import type { EditCommand } from "./editor.client.tsx";
import { courseCalendar, courseMarkdown } from "./export.ts";
import { computeStates, isDone, summarize } from "./node-state.ts";
import {
  LessonDrawer,
  OutlineView,
  SkillTree,
  TopicDrawer,
  TreeLegend,
} from "./tree.client.tsx";
import { BuildPanel } from "./build-panel.client.tsx";
import { consumeRoadmapArrival } from "./roadmap-arrival.ts";
import { roadmapModules } from "./roadmap.ts";

type View = "tree" | "outline" | "edit";

function download(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function CourseView({ course }: { course: CourseDetail }) {
  const router = useRouter();
  const { viewer } = useSession();
  const openSignIn = useSignIn();
  const toast = useToast();
  const handle = useApiFailure();
  const { progress, setStatus } = useProgress(course.id);
  useCourseVisit(course.id);
  const { refresh } = useDashboard();
  const syllabusRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<View>("tree");
  const [selected, setSelected] = useState<string | null>(null);
  const [build, setBuild] = useState<BuildState | null>(course.build);
  const [version, setVersion] = useState(course.version);
  const [seenVersion, setSeenVersion] = useState(course.version);
  // A refreshed server render brings a newer version; adopt it without an effect.
  if (seenVersion !== course.version) {
    setSeenVersion(course.version);
    setVersion(course.version);
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [postBuild, setPostBuild] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const lessons = useMemo(() => allLessons(course), [course]);
  const modules = useMemo(() => roadmapModules(course, build), [course, build]);
  const hasTopics = modules.some((module) => module.entries.length > 0);
  const { states, prereqs } = useMemo(
    () => computeStates(course, progress),
    [course, progress],
  );
  const stats = summarize(states);
  const next =
    lessons.find((l) => states.get(l.id) === "in-progress") ??
    lessons.find((l) => {
      const s = states.get(l.id);
      return s === "available" || s === "metadata-only";
    });
  const owner = course.isOwner;
  const building = build !== null && build.status !== "COMPLETE";

  const selectedEntry = modules
    .flatMap((module) => module.entries)
    .find((entry) => entry.key === selected);
  const selectedLessonId = selectedEntry?.lesson?.id;
  const selectedLesson =
    lessons.find((lesson) => lesson.id === selectedLessonId) ?? null;
  const selectedTopic = selectedEntry?.topic ?? null;
  const topicPrerequisites = (selectedTopic?.prerequisiteKeys ?? []).flatMap(
    (key) => {
      const topic = build?.topics.find((item) => item.key === key);
      return topic ? [topic.title] : [];
    },
  );

  const scrollToSyllabus = useCallback(() => {
    const syllabus = syllabusRef.current;
    if (!syllabus) return;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    syllabus.focus({ preventScroll: true });
    syllabus.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const arrival = consumeRoadmapArrival(course.id);
      if (!arrival) return;
      if (arrival.postBuild) setPostBuild(true);
      toast({ tone: "success", title: "Your roadmap is ready" });
      scrollToSyllabus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [course.id, scrollToSyllabus, toast]);

  async function edit(cmd: EditCommand, label: string) {
    setBusy("id" in cmd ? cmd.id : cmd.target);
    const result = await editCourseAction(course.id, { ...cmd, version });
    setBusy(null);
    if (!result.ok) {
      handle(result, {
        action: cmd.action === "regenerate" ? "artifact" : "edit",
      });
      return false;
    }
    setVersion(result.value.version);
    toast({ tone: "success", title: label });
    router.refresh();
    return true;
  }

  async function updateMeta(
    patch: {
      title?: string;
      visibility?: "PUBLIC" | "UNLISTED" | "PRIVATE";
      status?: "DRAFT" | "PUBLISHED";
    },
    label: string,
  ) {
    setBusy("settings");
    const result = await editCourseAction(course.id, {
      action: "update",
      version,
      ...patch,
    });
    setBusy(null);
    if (!result.ok) {
      handle(result, { action: "edit" });
      return false;
    }
    setVersion(result.value.version);
    toast({ tone: "success", title: label });
    router.refresh();
    return true;
  }

  async function fork() {
    if (!viewer) {
      openSignIn({
        reason: "Sign in to fork this course into a private copy you can edit.",
      });
      return;
    }
    setBusy("fork");
    const result = await forkCourseAction(course.id);
    setBusy(null);
    setForkOpen(false);
    if (!result.ok) {
      handle(result, { action: "fork" });
      return;
    }
    refresh();
    toast({
      tone: "success",
      title: "Fork created",
      body: "It's a private draft. Edit it, then publish when you're ready.",
    });
    router.push(coursePath(result.value.id, course.title));
  }

  async function remove() {
    setBusy("delete");
    const result = await deleteCourse(course.id, version);
    setBusy(null);
    if (!result.ok) {
      handle(result, { action: "edit" });
      return;
    }
    refresh();
    toast({ tone: "success", title: "Course deleted" });
    router.push("/me");
    router.refresh();
  }

  async function onStatus(
    ids: string[],
    status: ProgressStatus,
    reason?: SkipReason,
  ) {
    if (!viewer) {
      openSignIn({ reason: "Sign in to save your lesson progress." });
      return;
    }
    for (const id of ids) if (!(await setStatus(id, status, reason))) return;
    if (status === "SKIPPED")
      toast({
        tone: "success",
        title:
          ids.length > 1
            ? `Marked ${ids.length} lessons as known`
            : "Marked as known",
        body: "Lessons that depend on it are now open.",
      });
  }

  const shareUrl = typeof window === "undefined" ? "" : window.location.href;

  return (
    <div className="space-y-6">
      {/* Header card */}
      <div className="rounded-3xl bg-white p-5 shadow-lift sm:p-7">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="ember">{levelLabel(course.level)}</Badge>
              <Badge>
                <Layers /> {build?.total ?? lessons.length} lessons
              </Badge>
              <Badge>
                <Clock /> {formatMinutes(course.estimatedMinutes)}
              </Badge>
              <Badge>{trackLabels[course.track]}</Badge>
              {course.kind === "FORK" ? (
                <Badge tone="info">
                  <GitFork /> Fork
                </Badge>
              ) : null}
              {owner ? (
                <>
                  <Badge
                    tone={course.status === "PUBLISHED" ? "success" : "neutral"}
                  >
                    {course.status === "PUBLISHED" ? "Published" : "Draft"}
                  </Badge>
                  <Badge>
                    {course.visibility === "PUBLIC" ? (
                      <Globe />
                    ) : course.visibility === "UNLISTED" ? (
                      <Eye />
                    ) : (
                      <Lock />
                    )}
                    {course.visibility === "PUBLIC"
                      ? "Public"
                      : course.visibility === "UNLISTED"
                        ? "Unlisted"
                        : "Private"}
                  </Badge>
                </>
              ) : null}
            </div>
            <p className="mt-4 max-w-3xl text-[15px] leading-7 text-stone-600">
              {course.summary}
            </p>
            {course.shortForTrack ? (
              <StatusBanner
                tone="info"
                icon={<Info />}
                title={shortDeepMasteryNotice.title}
                className="mt-4 max-w-3xl"
              >
                {shortDeepMasteryNotice.body}
              </StatusBanner>
            ) : null}
            {course.prerequisites.length > 0 ? (
              <section
                aria-label="Prerequisites"
                className="mt-3 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-ember-50 px-2.5 py-1.5 ring-1 ring-ember-200 ring-inset sm:px-3"
              >
                <h2 className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-ember-800">
                  <BookOpen aria-hidden="true" className="size-3.5" />
                  Prerequisites
                </h2>
                <ul
                  role="list"
                  className="flex min-w-0 max-w-full flex-wrap gap-1 sm:gap-1.5"
                >
                  {[...new Set(course.prerequisites)].map((prerequisite) => (
                    <li key={prerequisite} className="flex min-w-0 max-w-full">
                      <Badge className="bg-white px-2 whitespace-normal wrap-anywhere ring-ember-200">
                        {prerequisite}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {course.parentCourseId ? (
              <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-stone-500">
                <GitFork className="size-4" /> Forked from{" "}
                <Link
                  href={`/c/${course.parentCourseId}/source`}
                  className="font-medium text-stone-800 underline decoration-stone-300 underline-offset-2 hover:decoration-stone-800"
                >
                  the original course
                </Link>
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <Users className="size-4" /> {course.enrollmentCount}{" "}
                {course.enrollmentCount === 1 ? "learner" : "learners"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <GitFork className="size-4" /> {course.forkCount}{" "}
                {course.forkCount === 1 ? "fork" : "forks"}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-4 lg:w-72 lg:border-l lg:border-stone-200 lg:pl-6">
            <ProgressRing value={stats.pct} size={64} stroke={6}>
              <span className="font-display text-sm font-semibold text-stone-900 tabular-nums">
                {Math.round(stats.pct)}%
              </span>
            </ProgressRing>
            <div className="text-sm">
              <p className="font-medium text-stone-900">Your progress</p>
              <p className="mt-0.5 text-stone-600">
                {stats.done} done, {stats.known} known, {stats.available} open
              </p>
            </div>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-5">
          {next ? (
            <LinkButton href={lessonPath(course.id, next.id)}>
              <Play />{" "}
              {stats.done + stats.known > 0 ? "Continue" : "Start learning"}
            </LinkButton>
          ) : building ? (
            <Badge tone="info" className="h-10 px-4 text-sm">
              <Hammer />{" "}
              {lessons.length
                ? "More lessons on the way"
                : "Building your first lesson"}
            </Badge>
          ) : (
            <Badge tone="success" className="h-10 px-4 text-sm">
              <Check /> Course complete
            </Badge>
          )}
          {owner ? (
            <>
              <Button
                variant={view === "edit" ? "dark" : "outline"}
                onClick={() => {
                  setView(view === "edit" ? "tree" : "edit");
                }}
              >
                <Pencil />{" "}
                {view === "edit" ? "Done editing" : "Edit curriculum"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setSettingsOpen(true);
                }}
              >
                <Settings /> Settings
              </Button>
            </>
          ) : postBuild ? (
            <Button variant="outline" onClick={scrollToSyllabus}>
              <ArrowDown /> Check out syllabus
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => {
                if (!viewer)
                  openSignIn({
                    reason:
                      "Sign in to fork this course into a private copy you can edit.",
                  });
                else setForkOpen(true);
              }}
            >
              <GitFork /> Fork &amp; improve
            </Button>
          )}
          <UpvoteButton
            courseId={course.id}
            count={course.upvoteCount}
            initial={course.viewerUpvoted}
          />
          <ShareMenu url={shareUrl} title={course.title} />
          <Button
            variant="ghost"
            onClick={() => {
              setExportOpen(true);
            }}
          >
            <Download /> Export
          </Button>
        </div>
      </div>

      {!viewer ? (
        <StatusBanner
          tone="neutral"
          icon={<Lock />}
          title="Progress is saved on this device only"
          action={
            <Button
              size="sm"
              variant="dark"
              onClick={() => {
                openSignIn({
                  reason:
                    "Sign in to keep your progress, streak and notes with your account.",
                });
              }}
            >
              Sign in
            </Button>
          }
        >
          Sign in to ask the tutor and keep your streak.
        </StatusBanner>
      ) : null}

      {build ? (
        <BuildPanel
          courseId={course.id}
          build={build}
          onBuildChange={setBuild}
        />
      ) : null}

      <section
        ref={syllabusRef}
        aria-label="Course syllabus"
        tabIndex={-1}
        className="scroll-mt-20 rounded-3xl bg-white/70 p-4 shadow-card ring-1 ring-stone-200/60 sm:scroll-mt-24 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            label="Roadmap view"
            value={view}
            onChange={setView}
            items={[
              { key: "tree", label: "Skill tree", icon: <Network /> },
              { key: "outline", label: "Outline", icon: <ListTree /> },
              ...(owner
                ? [{ key: "edit" as const, label: "Edit", icon: <Pencil /> }]
                : []),
            ]}
          />
          {view === "edit" ? (
            <p className="text-sm text-stone-500">
              Changes apply to your fork right away.
            </p>
          ) : lessons.length ? (
            <TreeLegend
              showLimited={lessons.some(
                (lesson) =>
                  lesson.contentCompleteness === "METADATA_ONLY" &&
                  !lesson.curatedQuiz,
              )}
            />
          ) : null}
        </div>
        <div className="mt-6">
          {view === "edit" ? (
            <CurriculumEditor course={course} busy={busy} onEdit={edit} />
          ) : !hasTopics ? (
            <p className="text-sm text-stone-600">
              This syllabus has no topics yet.
            </p>
          ) : view === "tree" ? (
            <div className="grid-dots rounded-2xl">
              <SkillTree
                title={course.title}
                modules={modules}
                states={states}
                onOpen={setSelected}
              />
            </div>
          ) : (
            <OutlineView
              modules={modules}
              states={states}
              onOpen={setSelected}
            />
          )}
        </div>
      </section>

      <LessonDrawer
        course={course}
        lesson={selectedLesson}
        alternateShortfall={selectedTopic?.alternateShortfall}
        state={
          selectedLesson
            ? (states.get(selectedLesson.id) ?? "available")
            : "available"
        }
        prerequisites={(selectedLessonId
          ? (prereqs.get(selectedLessonId) ?? [])
          : []
        ).flatMap((id) => {
          const l = lessons.find((x) => x.id === id);
          return l
            ? [{ id, title: l.title, state: states.get(id) ?? "available" }]
            : [];
        })}
        onClose={() => {
          setSelected(null);
        }}
        onStatus={(ids, status, reason) => {
          void onStatus(ids, status, reason);
        }}
      />

      <TopicDrawer
        courseId={course.id}
        topic={selectedLesson ? null : selectedTopic}
        prerequisites={topicPrerequisites}
        onClose={() => {
          setSelected(null);
        }}
      />

      <Dialog
        open={forkOpen}
        onClose={() => {
          setForkOpen(false);
        }}
        title="Fork this course?"
        description="You'll get a private draft copy with every module, lesson and quiz. Rename, reorder or trim it, then publish it as your own version."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setForkOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button onClick={() => void fork()} disabled={busy === "fork"}>
              {busy === "fork" ? <Spinner /> : <GitFork />} Create my fork
            </Button>
          </>
        }
      />

      {owner ? (
        <SettingsDrawer
          open={settingsOpen}
          onClose={() => {
            setSettingsOpen(false);
          }}
          course={course}
          busy={busy}
          onUpdate={updateMeta}
          onDelete={remove}
        />
      ) : null}

      <ExportDialog
        open={exportOpen}
        onClose={() => {
          setExportOpen(false);
        }}
        onMarkdown={() => {
          download(
            `${slugify(course.title)}.md`,
            courseMarkdown(course, states, window.location.origin),
            "text/markdown",
          );
        }}
        onCalendar={(schedule) => {
          download(
            `${slugify(course.title)}-study-plan.ics`,
            courseCalendar(course, states, schedule, window.location.origin),
            "text/calendar",
          );
        }}
        remaining={
          lessons.filter((l) => {
            const s = states.get(l.id);
            return !(s && isDone(s));
          }).length
        }
      />
    </div>
  );
}

function ShareMenu({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      onClick={() => {
        if (
          typeof navigator.share === "function" &&
          window.matchMedia("(pointer: coarse)").matches
        ) {
          void navigator.share({ title, url }).catch(() => undefined);
          return;
        }
        void navigator.clipboard.writeText(url).then(() => {
          setCopied(true);
          window.setTimeout(() => {
            setCopied(false);
          }, 1800);
        });
      }}
    >
      {copied ? <Copy /> : <Share2 />} {copied ? "Link copied" : "Share"}
    </Button>
  );
}

function SettingsDrawer({
  open,
  onClose,
  course,
  busy,
  onUpdate,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  course: CourseDetail;
  busy: string | null;
  onUpdate: (
    patch: {
      title?: string;
      visibility?: "PUBLIC" | "UNLISTED" | "PRIVATE";
      status?: "DRAFT" | "PUBLISHED";
    },
    label: string,
  ) => Promise<boolean>;
  onDelete: () => Promise<void>;
}) {
  const [title, setTitle] = useState(course.title);
  const [seenTitle, setSeenTitle] = useState(course.title);
  const [confirm, setConfirm] = useState("");
  const [danger, setDanger] = useState(false);
  const deleteInput = useRef<HTMLInputElement>(null);
  if (seenTitle !== course.title) {
    setSeenTitle(course.title);
    setTitle(course.title);
  }

  const options = [
    {
      value: "PUBLIC",
      label: "Public",
      body: "Listed in Explore. Anyone can read and fork it.",
      icon: Globe,
    },
    {
      value: "UNLISTED",
      label: "Unlisted",
      body: "Not listed. Anyone with the link can read it.",
      icon: Eye,
    },
    {
      value: "PRIVATE",
      label: "Private",
      body: "Only you can see it.",
      icon: Lock,
    },
  ] as const;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="right"
      title="Course settings"
      description="Changes save immediately and apply only to your fork."
    >
      <div className="space-y-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && title.trim() !== course.title)
              void onUpdate({ title: title.trim() }, "Title updated");
          }}
        >
          <Label htmlFor="course-title">Title</Label>
          <div className="mt-2 flex gap-2">
            <Input
              id="course-title"
              value={title}
              maxLength={200}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
            <Button
              type="submit"
              variant="dark"
              disabled={
                busy !== null || !title.trim() || title.trim() === course.title
              }
            >
              Save
            </Button>
          </div>
        </form>

        <fieldset>
          <legend className="text-sm font-medium text-stone-800">
            Visibility
          </legend>
          <div className="mt-2 space-y-2">
            {options.map((o) => (
              <label
                key={o.value}
                className={cn(
                  "press-spring flex cursor-pointer items-start gap-3 rounded-xl p-3.5 ring-1",
                  course.visibility === o.value
                    ? "bg-ember-50 ring-ember-300"
                    : "ring-stone-200 hover:bg-stone-50",
                )}
              >
                <input
                  type="radio"
                  name="visibility"
                  value={o.value}
                  checked={course.visibility === o.value}
                  disabled={busy !== null}
                  onChange={() =>
                    void onUpdate(
                      { visibility: o.value },
                      `Visibility set to ${o.label}`,
                    )
                  }
                  className="mt-1 accent-ember-600"
                />
                <o.icon className="mt-0.5 size-4 shrink-0 text-stone-500" />
                <span>
                  <span className="block text-sm font-medium text-stone-900">
                    {o.label}
                  </span>
                  <span className="block text-[13px] text-stone-600">
                    {o.body}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex items-center justify-between gap-4 rounded-xl p-4 ring-1 ring-stone-200">
          <div>
            <p className="text-sm font-medium text-stone-900">
              {course.status === "PUBLISHED" ? "Published" : "Draft"}
            </p>
            <p className="text-[13px] text-stone-600">
              {course.status === "PUBLISHED"
                ? "Others can open it, based on visibility."
                : "Only you can see a draft, whatever its visibility."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={course.status === "PUBLISHED"}
            aria-label="Published"
            disabled={busy !== null}
            onClick={() =>
              void onUpdate(
                {
                  status: course.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED",
                },
                course.status === "PUBLISHED"
                  ? "Moved back to draft"
                  : "Published",
              )
            }
            className={cn(
              "press-spring relative h-7 w-12 shrink-0 rounded-full disabled:opacity-50",
              course.status === "PUBLISHED" ? "bg-ember-500" : "bg-stone-300",
            )}
          >
            <span
              className={cn(
                "absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform duration-500 ease-spring",
                course.status === "PUBLISHED" && "translate-x-5",
              )}
            />
          </button>
        </div>

        <div className="rounded-2xl p-4 ring-1 ring-red-200">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left"
            aria-expanded={danger}
            onClick={() => {
              setDanger((d) => !d);
              window.setTimeout(() => deleteInput.current?.focus(), 50);
            }}
          >
            <span>
              <span className="block text-sm font-semibold text-red-800">
                Delete this course
              </span>
              <span className="block text-[13px] text-stone-600">
                Removes your fork for everyone. This can&apos;t be undone.
              </span>
            </span>
            <ChevronDown
              className={cn(
                "size-4 text-stone-500 transition-transform duration-500 ease-spring",
                danger && "rotate-180",
              )}
            />
          </button>
          {danger ? (
            <div className="mt-4 space-y-3">
              <Label
                htmlFor="confirm-delete"
                className="text-[13px] font-normal text-stone-700"
              >
                Type <strong className="font-semibold">{course.title}</strong>{" "}
                to confirm.
              </Label>
              <Input
                id="confirm-delete"
                ref={deleteInput}
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                }}
              />
              <Button
                variant="danger"
                className="w-full"
                disabled={confirm !== course.title || busy !== null}
                onClick={() => void onDelete()}
              >
                {busy === "delete" ? <Spinner /> : <Trash />} Delete forever
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function ExportDialog({
  open,
  onClose,
  onMarkdown,
  onCalendar,
  remaining,
}: {
  open: boolean;
  onClose: () => void;
  onMarkdown: () => void;
  onCalendar: (s: {
    days: number[];
    minutesPerDay: number;
    time: string;
  }) => void;
  remaining: number;
}) {
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [minutes, setMinutes] = useState(30);
  const [time, setTime] = useState("19:00");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Export this course"
      description="Take your syllabus with you."
    >
      <div className="space-y-5">
        <button
          type="button"
          onClick={onMarkdown}
          className="flex w-full items-start gap-3 rounded-2xl p-4 text-left ring-1 ring-stone-200 hover:bg-stone-50"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100">
            <FileText className="size-4 text-stone-700" />
          </span>
          <span>
            <span className="block text-sm font-semibold text-stone-900">
              Markdown syllabus
            </span>
            <span className="block text-[13px] leading-5 text-stone-600">
              Every module and lesson, its source link and your checkmarks.
              Works in Notion, Obsidian and GitHub.
            </span>
          </span>
        </button>
        <div className="rounded-2xl p-4 ring-1 ring-stone-200">
          <p className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <CalendarDays className="size-4 text-stone-600" /> Study plan for
            your calendar
          </p>
          <p className="mt-1 text-[13px] text-stone-600">
            Schedules the {remaining} lessons you haven&apos;t finished.
            Re-importing updates events instead of duplicating them.
          </p>
          <div
            className="mt-4 flex flex-wrap gap-1.5"
            role="group"
            aria-label="Study days"
          >
            {dayNames.map((d, i) => {
              const on = days.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setDays((all) =>
                      on ? all.filter((x) => x !== i) : [...all, i].sort(),
                    );
                  }}
                  className={cn(
                    "press-spring h-9 w-11 rounded-lg text-[13px] font-medium ring-1",
                    on
                      ? "bg-ink-900 text-white ring-ink-900"
                      : "text-stone-600 ring-stone-200 hover:bg-stone-50",
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="export-minutes" className="text-[13px]">
                Minutes a day
              </Label>
              <Input
                id="export-minutes"
                type="number"
                min={5}
                max={480}
                step={5}
                value={minutes}
                onChange={(e) => {
                  setMinutes(
                    Math.min(480, Math.max(5, Number(e.target.value) || 30)),
                  );
                }}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="export-time" className="text-[13px]">
                Start time
              </Label>
              <Input
                id="export-time"
                type="time"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value || "19:00");
                }}
                className="mt-1"
              />
            </div>
          </div>
          <Button
            className="mt-4 w-full"
            disabled={!days.length || remaining === 0}
            onClick={() => {
              onCalendar({ days, minutesPerDay: minutes, time });
            }}
          >
            <CalendarDays /> Download .ics
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
