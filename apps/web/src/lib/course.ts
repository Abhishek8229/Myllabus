import type { readCourse, readProgress } from "@myllabus/core";

type ReadResult = Awaited<ReturnType<typeof readCourse>>;
export type CourseDetail = Extract<ReadResult, { ok: true }>["value"];
export type CourseModule = CourseDetail["modules"][number];
export type CourseLesson = CourseModule["lessons"][number];
export type ProgressSnapshot = NonNullable<Awaited<ReturnType<typeof readProgress>>>;

export type { SourceKind } from "@myllabus/core";
import type { SourceKind } from "@myllabus/core";
export type CourseLevel = CourseDetail["level"];
export type CourseBuild = NonNullable<CourseDetail["build"]>;
export type LessonAlternate = CourseLesson["alternates"][number];

export function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "course"
  );
}

export function coursePath(id: string, title: string) {
  return `/c/${id}/${slugify(title)}`;
}

export function lessonPath(courseId: string, lessonId: string) {
  return `/c/${courseId}/learn/${lessonId}`;
}

export function sourceKind(lesson: Pick<CourseLesson, "sourceType">): SourceKind {
  switch (lesson.sourceType) {
    case "YOUTUBE_VIDEO":
      return "video";
    case "GITHUB_README":
      return "repo";
    case "OPENALEX_ABSTRACT":
    case "ARXIV_ABSTRACT":
      return "paper";
    case "STACKEXCHANGE_ANSWER":
      return "qa";
    case "WIKIPEDIA_ARTICLE":
      return "wiki";
    case "INTERACTIVE_RESOURCE":
      return "other";
    case "WEB_ARTICLE":
    case "DEV_ARTICLE":
      return "article";
    default: {
      const unreachable: never = lesson.sourceType;
      return unreachable;
    }
  }
}

export function sourceHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function levelLabel(level: CourseLevel) {
  switch (level) {
    case "BEGINNER":
      return "Beginner";
    case "INTERMEDIATE":
      return "Intermediate";
    case "ADVANCED":
      return "Advanced";
    default: {
      const unreachable: never = level;
      return unreachable;
    }
  }
}

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function allLessons(course: Pick<CourseDetail, "modules">) {
  return course.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleId: m.id, moduleTitle: m.title })));
}

/** Safe in-app redirect target: only same-origin relative paths are accepted. */
export function safeReturnTo(value: string | string[] | undefined, fallback = "/") {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  return raw;
}
