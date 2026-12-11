"use client";

import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Code,
  ExternalLink,
  FileText,
  ListChecks,
  MessageSquare,
  NotebookPen,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Markdown } from "../../components/markdown.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import {
  Badge,
  ProgressBar,
  Skeleton,
} from "../../components/ui/primitives.tsx";
import { Tabs } from "../../components/ui/tabs.client.tsx";
import { fetchLessonDetail } from "../../lib/api.ts";
import type { LessonDetail } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { CourseDetail, CourseLesson } from "../../lib/course.ts";
import {
  allLessons,
  coursePath,
  formatMinutes,
  lessonPath,
  sourceHost,
  sourceKind,
} from "../../lib/course.ts";
import { useToast } from "../app/providers.client.tsx";
import { StatusBanner } from "../app/states.tsx";
import { SourceIcon, sourceLabel } from "../courses/course-card.client.tsx";
import { useProgress } from "../learner/learner-state.ts";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import {
  NotesPanel,
  PracticePanel,
  QuizPanel,
  SummaryPanel,
  TutorPanel,
} from "./panels.client.tsx";

type Tab = "summary" | "notes" | "quiz" | "practice" | "tutor";

export function StudyRoom({
  course,
  lessonId,
  freeTutorMessages,
  quizzes = false,
}: {
  course: CourseDetail;
  lessonId: string;
  freeTutorMessages: number;
  quizzes?: boolean;
}) {
  const lessons = allLessons(course);
  const index = lessons.findIndex((l) => l.id === lessonId);
  const lesson = lessons[index];
  const prev = index > 0 ? lessons[index - 1] : undefined;
  const next = lessons[index + 1];
  const [tab, setTab] = useState<Tab>("summary");
  const [pane, setPane] = useState<"source" | "study">("source");
  const [detail, setDetail] = useState<LessonDetail | null | "loading">(
    "loading",
  );
  const { progress, setStatus, reload } = useProgress(course.id);
  const { refresh } = useDashboard();
  const [savingProgress, setSavingProgress] = useState(false);
  const toast = useToast();

  const status = progress[lessonId]?.status ?? "NOT_STARTED";
  const done = status === "COMPLETED" || status === "SKIPPED";
  const metadataOnly =
    lesson?.contentCompleteness === "METADATA_ONLY" && !lesson.curatedQuiz;

  // The page keys this component by lesson, so "loading" is the fresh initial state.
  useEffect(() => {
    let live = true;
    void fetchLessonDetail(lessonId).then((r) => {
      if (live) setDetail(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [lessonId]);

  // Opening a lesson starts it, and records where the learner is for the dashboard.
  useEffect(() => {
    void setStatus(lessonId, "IN_PROGRESS", undefined, true);
  }, [lessonId, setStatus]);

  if (!lesson) return null;
  const kind = sourceKind(lesson);
  const doneCount = lessons.filter((l) => {
    const s = progress[l.id]?.status;
    return s === "COMPLETED" || s === "SKIPPED";
  }).length;

  const complete = async () => {
    setSavingProgress(true);
    const saved = await setStatus(lessonId, "COMPLETED");
    setSavingProgress(false);
    if (!saved) return;
    toast({
      tone: "success",
      title: "Lesson complete",
      body: next
        ? `Up next: ${next.title}`
        : "That was the last lesson in this course.",
    });
  };

  return (
    <div className="mx-auto max-w-[1440px] px-3 sm:px-5">
      <h1 className="sr-only">{lesson.title}</h1>
      {/* Header */}
      <div className="rounded-2xl bg-white px-4 py-3 shadow-card sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-stone-500"
          >
            <Link
              href={coursePath(course.id, course.title)}
              className="truncate font-medium text-stone-800 hover:text-ember-700"
            >
              {course.title}
            </Link>
            <ChevronRight className="size-3.5 shrink-0" />
            <span className="hidden truncate sm:inline">
              {lesson.moduleTitle}
            </span>
            <ChevronRight className="hidden size-3.5 shrink-0 sm:inline" />
            <span className="truncate text-stone-900" aria-current="page">
              {lesson.title}
            </span>
          </nav>
          <div className="flex items-center gap-3">
            <span className="hidden font-mono text-xs text-stone-500 tabular-nums md:inline">
              Lesson {index + 1} of {lessons.length}
            </span>
            <div className="hidden w-28 md:block">
              <ProgressBar
                value={(doneCount / lessons.length) * 100}
                label="Course progress"
              />
            </div>
            {prev ? (
              <LinkButton
                href={lessonPath(course.id, prev.id)}
                variant="outline"
                size="icon-sm"
                aria-label={`Previous: ${prev.title}`}
              >
                <ArrowLeft />
              </LinkButton>
            ) : (
              <Button
                variant="outline"
                size="icon-sm"
                disabled
                aria-label="No previous lesson"
              >
                <ArrowLeft />
              </Button>
            )}
            {next ? (
              <LinkButton
                href={lessonPath(course.id, next.id)}
                variant="outline"
                size="icon-sm"
                aria-label={`Next: ${next.title}`}
              >
                <ArrowRight />
              </LinkButton>
            ) : (
              <Button
                variant="outline"
                size="icon-sm"
                disabled
                aria-label="No next lesson"
              >
                <ArrowRight />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Mobile pane switch */}
      <div className="mt-3 lg:hidden">
        <Tabs
          label="Study room panes"
          value={pane}
          onChange={setPane}
          items={[
            { key: "source", label: "Source", icon: <BookOpen /> },
            { key: "study", label: "Study", icon: <NotebookPen /> },
          ]}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
        />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(380px,1fr)] lg:gap-4">
        {/* Left: source */}
        <section
          aria-label="Lesson source"
          className={cn(
            "min-w-0 space-y-3",
            pane !== "source" && "max-lg:hidden",
          )}
        >
          <div className="overflow-hidden rounded-2xl bg-white shadow-card">
            {kind === "video" && lesson.youtubeVideoId ? (
              <div className="aspect-video bg-ink-950">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${lesson.youtubeVideoId}?rel=0&modestbranding=1${lesson.videoStartSeconds ? `&start=${lesson.videoStartSeconds}` : ""}${lesson.videoEndSeconds ? `&end=${lesson.videoEndSeconds}` : ""}`}
                  title={lesson.sourceTitle}
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  loading="lazy"
                  className="size-full"
                />
              </div>
            ) : (
              <ReaderPane lesson={lesson} detail={detail} />
            )}
            <SourceAttribution lesson={lesson} />
          </div>
          <AlternateSources alternates={lesson.alternates} />
          {metadataOnly ? (
            <StatusBanner
              tone="info"
              icon={<FileText />}
              title={
                lesson.sourceType === "YOUTUBE_VIDEO"
                  ? "No transcript for this source"
                  : "Research abstract"
              }
            >
              {lesson.sourceType === "YOUTUBE_VIDEO"
                ? "The tutor is limited to the available video information."
                : "The tutor uses the abstract for this lesson."}
            </StatusBanner>
          ) : null}
        </section>

        {/* Right: study tabs */}
        <section
          aria-label="Study tools"
          className={cn("min-w-0", pane !== "study" && "max-lg:hidden")}
        >
          <div className="flex h-full flex-col overflow-hidden rounded-2xl bg-white shadow-card lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)]">
            <div className="px-3 pt-3">
              <Tabs
                label="Study tools"
                variant="underline"
                value={tab}
                onChange={setTab}
                items={[
                  { key: "summary", label: "Summary", icon: <BookOpen /> },
                  { key: "notes", label: "My notes", icon: <NotebookPen /> },
                  ...(quizzes
                    ? [
                        {
                          key: "quiz" as const,
                          label: "Quiz",
                          icon: <ListChecks />,
                        },
                      ]
                    : []),
                  { key: "practice", label: "Practice", icon: <Code /> },
                  { key: "tutor", label: "Tutor", icon: <MessageSquare /> },
                ]}
              />
            </div>
            <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-5">
              {tab === "summary" ? (
                <SummaryPanel lesson={lesson} detail={detail} />
              ) : null}
              {tab === "notes" ? <NotesPanel lessonId={lesson.id} /> : null}
              {quizzes && tab === "quiz" ? (
                <QuizPanel
                  lessonId={lesson.id}
                  metadataOnly={metadataOnly}
                  onGraded={() => {
                    reload();
                    refresh();
                  }}
                />
              ) : null}
              {tab === "practice" ? <PracticePanel detail={detail} /> : null}
              {tab === "tutor" ? (
                <TutorPanel
                  lesson={lesson}
                  metadataOnly={metadataOnly}
                  freeTutorMessages={freeTutorMessages}
                />
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/70 px-4 py-3">
              {done ? (
                <>
                  <Badge
                    tone="success"
                    className="h-8 animate-pop px-3 text-[13px] [&_svg]:animate-boing"
                  >
                    <Check />{" "}
                    {status === "SKIPPED" ? "Marked as known" : "Completed"}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void setStatus(lessonId, "IN_PROGRESS");
                    }}
                  >
                    <Undo2 /> Undo
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={savingProgress}
                  onClick={() => void complete()}
                >
                  <Check /> Mark complete
                </Button>
              )}
              {next ? (
                <LinkButton
                  href={lessonPath(course.id, next.id)}
                  variant={done ? "dark" : "ghost"}
                  size="sm"
                >
                  Next lesson <ArrowRight />
                </LinkButton>
              ) : (
                <LinkButton
                  href={coursePath(course.id, course.title)}
                  variant="ghost"
                  size="sm"
                >
                  Back to roadmap
                </LinkButton>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function ReaderPane({
  lesson,
  detail,
}: {
  lesson: CourseLesson;
  detail: LessonDetail | null | "loading";
}) {
  const curatedReading =
    lesson.curatedQuiz && lesson.contentCompleteness === "METADATA_ONLY";
  const sourceDetail = curatedReading ? null : detail;
  if (sourceDetail === "loading")
    return (
      <div className="space-y-3 p-6 sm:p-10">
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    );
  if (sourceDetail?.transcriptOrMarkdown)
    return (
      <div className="max-h-[calc(100dvh-14rem)] overflow-y-auto px-6 py-8 sm:px-10">
        <Markdown>{sourceDetail.transcriptOrMarkdown}</Markdown>
      </div>
    );
  const kind = sourceKind(lesson);
  return (
    <div className="relative overflow-hidden px-6 py-14 text-center sm:px-12">
      <div
        aria-hidden="true"
        className="grid-dots absolute inset-0 opacity-50"
      />
      <div className="relative mx-auto max-w-md">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white shadow-lift">
          <SourceIcon kind={kind} className="size-6" />
        </span>
        <p className="mt-5 text-sm text-stone-600">
          {sourceLabel(kind)}, {sourceHost(lesson.sourceUrl)}
        </p>
        <h2 className="mt-2 font-display text-xl font-semibold text-stone-900">
          {lesson.sourceTitle}
        </h2>
        <p className="mt-3 text-[15px] leading-7 text-stone-600">
          {curatedReading
            ? "Open this resource, then work through the study notes and quiz."
            : `This ${kind === "repo" ? "README" : sourceLabel(kind).toLowerCase()} opens on its original site. Read it there, then come back to take notes and ask the tutor.`}
        </p>
        <LinkButton
          href={lesson.sourceUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          size="lg"
          className="mt-6"
        >
          Open original source <ExternalLink />
        </LinkButton>
        <p className="mt-3 text-xs text-stone-500">
          {curatedReading ? "Study time" : "About"}{" "}
          {formatMinutes(lesson.estimatedMinutes)}
        </p>
      </div>
    </div>
  );
}

function SourceAttribution({ lesson }: { lesson: CourseLesson }) {
  const kind = sourceKind(lesson);
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 px-4 py-3 sm:px-5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-stone-100">
        <SourceIcon kind={kind} className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-stone-900">
          {lesson.sourceTitle}
        </p>
        <p className="truncate text-xs text-stone-500">
          {sourceLabel(kind)},{" "}
          {lesson.sourceAuthor ?? sourceHost(lesson.sourceUrl)}
          {lesson.sourceLicense ? `, ${lesson.sourceLicense}` : ""},{" "}
          {formatMinutes(lesson.estimatedMinutes)}
        </p>
      </div>
      <a
        href={lesson.sourceUrl}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-stone-800 ring-1 ring-stone-300 hover:bg-stone-50"
      >
        Open original source <ExternalLink className="size-3.5" />
      </a>
    </div>
  );
}

/** Verified resources alongside the lesson's primary source. */
function AlternateSources({
  alternates,
}: {
  alternates: CourseLesson["alternates"];
}) {
  if (!alternates.length) return null;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-card sm:p-5">
      <p className="text-[13px] font-semibold text-stone-700">
        Alternate sources
      </p>
      <ul className="mt-3 space-y-2">
        {alternates.map((a) => {
          const kind = sourceKind(a);
          return (
            <li
              key={a.rank}
              className="flex items-center gap-3 rounded-xl p-2.5 ring-1 ring-stone-200"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-stone-100">
                <SourceIcon kind={kind} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-900">
                  {a.sourceTitle}
                </p>
                <p className="truncate text-xs text-stone-500">
                  {sourceLabel(kind)},{" "}
                  {a.sourceAuthor ?? sourceHost(a.sourceUrl)}
                  {a.sourceLicense ? `, ${a.sourceLicense}` : ""},{" "}
                  {formatMinutes(a.estimatedMinutes)}
                </p>
              </div>
              <a
                href={a.sourceUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-stone-800 ring-1 ring-stone-300 hover:bg-stone-50"
              >
                Open <ExternalLink className="size-3" />
                <span className="sr-only">{a.sourceTitle}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
