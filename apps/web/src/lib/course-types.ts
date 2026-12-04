// Course types offered on /new. The server (`intakeSchema` in packages/core) validates the ID and
// owns the study windows; these entries are display copy only.
export const courseTypeIds = ["CRASH_COURSE", "ESSENTIALS", "DEEP_MASTERY"] as const;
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
    badge: "4–6 hrs",
    description: "Fast, focused fundamentals to grasp core concepts quickly—best for weekend prep, quick overviews, or getting started fast.",
  },
  {
    id: "ESSENTIALS",
    title: "Essentials",
    badge: "10–12 hrs",
    description: "Structured, hands-on working depth with guided practice—built for applying the skill confidently in real projects or interviews.",
  },
  {
    id: "DEEP_MASTERY",
    title: "Deep Mastery",
    badge: "No time limit",
    description: "Complete end-to-end depth from first principles to advanced capstones—builds continuously across your full study window until every topic is covered.",
  },
];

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
