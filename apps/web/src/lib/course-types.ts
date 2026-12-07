// Course types offered on /new. The server (`intakeSchema` in packages/core) validates the ID and
// owns the study windows; these entries are display copy only.
export const courseTypeIds = [
  "CRASH_COURSE",
  "ESSENTIALS",
  "DEEP_MASTERY",
] as const;
export type CourseTypeId = (typeof courseTypeIds)[number];

/** Selected when /new opens. Matches the server default for intakes without a course type. */
export const defaultCourseType: CourseTypeId = "CRASH_COURSE";

export interface CourseTypeOption {
  id: CourseTypeId;
  title: string;
  badge: string;
  description: string;
}

export const courseTypeOptions: readonly CourseTypeOption[] = [
  {
    id: "CRASH_COURSE",
    title: "Crash Course",
    badge: "1–3 hrs",
    description:
      "Fast, focused fundamentals to grasp core concepts quickly—best for a quick overview, interview prep, or getting started in an evening.",
  },
  {
    id: "ESSENTIALS",
    title: "Essentials",
    badge: "4–7 hrs",
    description:
      "Structured, hands-on working depth with guided practice—built for applying the skill confidently in real projects or interviews.",
  },
  {
    id: "DEEP_MASTERY",
    title: "Deep Mastery",
    badge: "No time limit",
    description:
      "As deep as the subject goes, from first principles to independent practice, with no filler. Broad subjects run long; narrow ones may finish sooner.",
  },
];

/** The course page notice for a Deep Mastery course whose full depth came out short. */
export const shortDeepMasteryNotice = {
  title: "A compact Deep Mastery course",
  body: "This subject is narrow, so covering it in full depth takes less time than an Essentials course (4–7 hrs). Nothing was cut: every planned topic is here, without filler.",
} as const;
export interface IntakeDraft {
  topic: string;
  beginner: boolean;
  prior: string;
  steer: string;
  courseType: CourseTypeId;
}

/** The POST /api/courses/generate body for the form's current state. */
export function intakeInputFrom(draft: IntakeDraft) {
  return {
    topic: draft.topic.trim(),
    startFromBeginner: draft.beginner,
    courseType: draft.courseType,
    ...(draft.beginner ? {} : { priorKnowledge: draft.prior.trim() }),
    ...(draft.steer.trim() ? { steerDirection: draft.steer.trim() } : {}),
  };
}
