// Long-course build sessions (ARCHITECTURE.md section 5.2). The worker saves the full syllabus,
// then builds topics in order while the session window is open. It checks the deadline only
// before starting a topic, so a topic already in progress always finishes and the pause is clean.
import type { CourseType, Plan, StudyBudget, Syllabus } from "@myllabus/ai";

/**
 * Whole-course study windows per course type, in minutes: Crash Course 1 to 3 hours, Essentials
 * 4 to 7 hours. Both bounds are soft. The planner aims inside the window, a course a little
 * outside it is never rejected, and only a course far over the top is scaled down (see
 * `fitStudyTime`). Deep Mastery has no window, no upper limit and no minimum: it covers the
 * subject as deeply as it warrants. No course type caps the topic count; the MAX_COURSE_LESSONS
 * ceiling applies to all of them.
 */
export const studyWindows = {
  CRASH_COURSE: { minMinutes: 60, maxMinutes: 180 },
  ESSENTIALS: { minMinutes: 240, maxMinutes: 420 },
  DEEP_MASTERY: null,
} as const satisfies Record<
  CourseType,
  { minMinutes: number; maxMinutes: number } | null
>;
/** How far past `maxMinutes` a time-boxed course may run before its minutes are scaled. */
export const studyWindowTolerance = 0.2;
/**
 * A Deep Mastery course shorter than this came out short for its type: its subject is narrow
 * enough that the full depth fits in less time than an Essentials course. The course page says
 * so; the build never pads or rejects it.
 */
export const deepMasteryShortMinutes = studyWindows.ESSENTIALS.minMinutes;
/** True for a Deep Mastery course (no study budget) shorter than `deepMasteryShortMinutes`. */
export function isShortDeepMastery(
  courseType: CourseType,
  estimatedMinutes: number,
) {
  return (
    courseType === "DEEP_MASTERY" &&
    estimatedMinutes > 0 &&
    estimatedMinutes < deepMasteryShortMinutes
  );
}

/** The brief's study budget, or undefined for Deep Mastery. */
export function studyBudgetFor(
  courseType: CourseType,
): StudyBudget | undefined {
  switch (courseType) {
    case "CRASH_COURSE":
    case "ESSENTIALS":
      return { courseType, ...studyWindows[courseType] };
    case "DEEP_MASTERY":
      return undefined;
    default:
      return assertNever(courseType);
  }
}
function assertNever(value: never): never {
  throw new Error("Unexpected course type: " + String(value));
}

/**
 * Apply the soft study budget to a frozen syllabus. A total up to `maxMinutes` plus
 * `studyWindowTolerance` is left alone, and a total under `minMinutes` is never padded. Only a
 * total beyond the tolerance has every topic's planned minutes scaled down proportionally to
 * that soft ceiling. Topics, order, keys and edges never change: a shorter course type means
 * lighter depth per topic, not fewer topics. A syllabus without a budget comes back unchanged.
 */
export function fitStudyTime(syllabus: Syllabus): Syllabus {
  const budget = syllabus.intent.studyBudget;
  const total = syllabus.topics.reduce((sum, t) => sum + t.estimatedMinutes, 0);
  if (!budget) return syllabus;
  const ceiling = Math.round(budget.maxMinutes * (1 + studyWindowTolerance));
  if (total <= ceiling) return syllabus;
  const ratio = ceiling / total;
  const minutes = syllabus.topics.map((t) =>
    Math.max(1, Math.floor(t.estimatedMinutes * ratio)),
  );
  // Every topic keeps at least one minute; trim the longest until the total fits.
  for (
    let over = minutes.reduce((a, b) => a + b, 0) - ceiling;
    over > 0;
    over--
  ) {
    const longest = minutes.indexOf(Math.max(...minutes));
    if ((minutes[longest] ?? 1) <= 1) break;
    minutes[longest] = (minutes[longest] ?? 1) - 1;
  }
  return {
    ...syllabus,
    topics: syllabus.topics.map((t, i) => ({
      ...t,
      estimatedMinutes: minutes[i] ?? t.estimatedMinutes,
    })),
  };
}

/** Compatibility adapter for callers still generating the legacy plan. Co-teach dependencies
 * with their dependent performance. Published snapshots are read verbatim on resume. */
export function capPlan(plan: Plan, maxTopics: number): Plan {
  if (maxTopics < 1) throw new Error("INVALID_TOPIC_BUDGET");
  const result = structuredClone(plan);
  const lessons = () => result.modules.flatMap((m) => m.lessons);
  while (lessons().length > maxTopics) {
    const ordered = lessons();
    const a =
      ordered.find(
        (t, i) => i > 0 && result.edges.some((e) => e.from === t.key),
      ) ?? ordered[0];
    if (!a) break;
    const b =
      ordered.find(
        (t) =>
          t !== a &&
          result.edges.some((e) => e.from === a.key && e.to === t.key),
      ) ?? ordered.find((t) => t !== a);
    if (!b) break;
    b.objectives = [...new Set([...a.objectives, ...b.objectives])];
    for (const m of result.modules)
      m.lessons = m.lessons.filter((t) => t !== a);
    result.edges = result.edges
      .map((e) => ({
        ...e,
        from: e.from === a.key ? b.key : e.from,
        to: e.to === a.key ? b.key : e.to,
      }))
      .filter((e) => e.from !== e.to);
  }
  result.modules = result.modules.filter((m) => m.lessons.length);
  return result;
}

export function sessionWindow(startedAt: Date, sessionMs: number) {
  return {
    sessionStartedAt: startedAt,
    sessionDeadlineAt: new Date(startedAt.getTime() + sessionMs),
  };
}

/** True when the next unbuilt topic must wait for a resume instead of starting now. */
export function sessionExpired(now: Date, deadline: Date) {
  return now.getTime() >= deadline.getTime();
}

/** "Resume Course Build" unlocks this long after the build stopped at its first unbuilt topic. */
export function resumeAvailableAt(pausedAt: Date, delayMs: number) {
  return new Date(pausedAt.getTime() + delayMs);
}

/** Whether a paused build can resume now, and if not, how many seconds remain. */
export function resumeState(
  build: { status: string; resumeAvailableAt: Date | null },
  now: Date,
  unlimited = false,
) {
  if (build.status !== "PAUSED" || !build.resumeAvailableAt)
    return { canResume: false, retryAfterSeconds: null };
  const wait = build.resumeAvailableAt.getTime() - now.getTime();
  return unlimited || wait <= 0
    ? { canResume: true, retryAfterSeconds: 0 }
    : { canResume: false, retryAfterSeconds: Math.ceil(wait / 1000) };
}

/** Topics in build order with their place in the plan. */
export function syllabusTopics(plan: Plan) {
  return plan.modules
    .flatMap((module, moduleIndex) =>
      module.lessons.map((lesson, lessonIndex) => ({
        moduleIndex,
        lessonIndex,
        key: lesson.key,
        title: lesson.title,
        objectives: lesson.objectives,
      })),
    )
    .map((topic, position) => ({ ...topic, position }));
}
