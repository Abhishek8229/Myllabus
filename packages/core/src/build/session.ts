// Long-course build sessions (ARCHITECTURE.md section 5.2). The worker saves the full syllabus,
// then builds topics in order while the session window is open. It checks the deadline only
// before starting a topic, so a topic already in progress always finishes and the pause is clean.
import type { Plan } from "@myllabus/ai";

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
) {
  if (build.status !== "PAUSED" || !build.resumeAvailableAt)
    return { canResume: false, retryAfterSeconds: null };
  const wait = build.resumeAvailableAt.getTime() - now.getTime();
  return wait <= 0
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
