import { pingDatabase } from "@myllabus/db";
import { pingRedis } from "@myllabus/queue";

export async function checkReadiness() {
  const results = await Promise.allSettled([pingDatabase(), pingRedis()]);
  return results.every((result) => result.status === "fulfilled");
}
export {
  submitCourse,
  watchRequest,
  readProgress,
  cachedEmbedding,
  topicText,
  courseCacheKey,
} from "./intake/generate.ts";
export {
  applyPriorKnowledgeSkips,
  priorKnowledgeVectors,
  cachedPriorKnowledgeVectors,
} from "./progress/personalize.ts";
export { planEdges } from "./skill-tree/plan.ts";
export {
  splitPriorKnowledge,
  matchPriorKnowledge,
  cosineDistance,
  maxPriorKnowledgeStatements,
} from "./progress/prior-knowledge.ts";
export type { PriorKnowledgeMatch } from "./progress/prior-knowledge.ts";
export { BudgetExceeded } from "@myllabus/ai";
export * from "./courses/access.ts";
import { accessUseCase } from "./courses/access.ts";
import * as courses from "./forks/manage.ts";
import { prepareTutor as authorizeTutor } from "./courses/tutor.ts";
export const forkCourse = accessUseCase(courses.forkCourse);
export const editCourse = accessUseCase(courses.editCourse);
export const readCourse = accessUseCase(courses.readCourse);
export const prepareTutor = accessUseCase(authorizeTutor);
export { listCourses, changeUpvote } from "./courses/library.ts";
export { routeSources } from "./courses/source-routing.ts";
export {
  lessonDetail,
  visitCourse,
  readLessonProgress,
  updateLessonProgress,
  getLessonNote,
  saveLessonNote,
  removeLessonNote,
  getLessonQuiz,
  gradeLessonQuiz,
} from "./progress/lessons.ts";
export {
  courseProgress,
  dashboard,
  updateTimezone,
  learnerLimits,
} from "./progress/dashboard.ts";
