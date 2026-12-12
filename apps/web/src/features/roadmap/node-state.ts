import type { CourseDetail } from "../../lib/course.ts";
import type { LessonProgress } from "../../lib/api.ts";

export type NodeState =
  | "locked"
  | "available"
  | "in-progress"
  | "completed"
  | "known"
  | "prior-match"
  | "metadata-only";

export const nodeStateMeta: Record<
  NodeState,
  { label: string; description: string }
> = {
  locked: {
    label: "Locked",
    description:
      "Finish or skip its prerequisites first. You can still open it.",
  },
  available: { label: "Available", description: "Ready to start." },
  "in-progress": {
    label: "In progress",
    description: "You've started this lesson.",
  },
  completed: {
    label: "Completed",
    description: "Done. Its dependents are unlocked.",
  },
  known: {
    label: "Known",
    description: "You marked this as something you already know.",
  },
  "prior-match": {
    label: "Looks known",
    description:
      "Matched what you said you already know. Undo if that's wrong.",
  },
  "metadata-only": {
    label: "No transcript",
    description:
      "The source has no transcript or text, so the quiz and tutor are limited.",
  },
};

const isDone = (s: NodeState) =>
  s === "completed" || s === "known" || s === "prior-match";

/**
 * Learner state per lesson. With skill-tree edges, a lesson is locked until every prerequisite
 * is done. Without edges, modules unlock in order: everything up to the first unfinished
 * module is open.
 */
export function computeStates(
  course: Pick<CourseDetail, "modules" | "edges">,
  progress: Record<string, LessonProgress>,
) {
  const own = new Map<string, NodeState | null>();
  for (const m of course.modules)
    for (const l of m.lessons) {
      const p = progress[l.id];
      own.set(
        l.id,
        p?.status === "COMPLETED"
          ? "completed"
          : p?.status === "SKIPPED"
            ? p.reason === "PRIOR_KNOWLEDGE_MATCH"
              ? "prior-match"
              : "known"
            : p?.status === "IN_PROGRESS"
              ? "in-progress"
              : null,
      );
    }

  const states = new Map<string, NodeState>();
  const prereqs = new Map<string, string[]>();
  for (const e of course.edges)
    prereqs.set(e.to, [...(prereqs.get(e.to) ?? []), e.from]);
  const doneIds = new Set(
    [...own].filter(([, s]) => s && isDone(s)).map(([id]) => id),
  );

  let openThrough = -1;
  if (!course.edges.length) {
    openThrough = course.modules.findIndex((m) =>
      m.lessons.some((l) => !doneIds.has(l.id)),
    );
    if (openThrough === -1) openThrough = course.modules.length;
  }

  course.modules.forEach((m, mi) => {
    for (const l of m.lessons) {
      const mine = own.get(l.id) ?? null;
      if (mine) {
        states.set(l.id, mine);
        continue;
      }
      const locked = course.edges.length
        ? (prereqs.get(l.id) ?? []).some((p) => !doneIds.has(p))
        : mi > openThrough;
      const limited =
        l.contentCompleteness === "METADATA_ONLY" && !l.curatedQuiz;
      states.set(
        l.id,
        locked ? "locked" : limited ? "metadata-only" : "available",
      );
    }
  });
  return { states, prereqs, doneIds };
}

export function summarize(states: Map<string, NodeState>) {
  let done = 0;
  let known = 0;
  let available = 0;
  for (const s of states.values()) {
    if (s === "completed") done++;
    else if (s === "known" || s === "prior-match") known++;
    else if (s === "available" || s === "in-progress" || s === "metadata-only")
      available++;
  }
  const total = states.size;
  return {
    done,
    known,
    available,
    total,
    pct: total ? ((done + known) / total) * 100 : 0,
  };
}

export { isDone };
