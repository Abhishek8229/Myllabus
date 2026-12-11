import { pingDatabase } from "@myllabus/db";
import { pingRedis } from "@myllabus/queue";
/** For scripts (evals, key checks) that exit once their live calls are done. */
export { closeRedis } from "@myllabus/queue";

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
  requestSnapshot,
} from "./intake/generate.ts";
export type { SubmitOptions } from "./intake/generate.ts";
export {
  intakeSchema,
  defaultCourseType,
  normalizationInput,
  compatibilityKeyFor,
} from "./intake/brief.ts";
export type { Intake } from "./intake/brief.ts";
export {
  capPlan,
  studyWindows,
  studyWindowTolerance,
  deepMasteryShortMinutes,
  isShortDeepMastery,
  studyBudgetFor,
  fitStudyTime,
  sessionWindow,
  sessionExpired,
  resumeAvailableAt,
  resumeState,
  syllabusTopics,
} from "./build/session.ts";
export {
  terms,
  topicScore,
  matchThreshold,
  selectTopicCandidates,
  assignResources,
  needsTopicVideoSearch,
  pickSources,
} from "./build/candidates.ts";
export type { PoolCandidate, TopicRef } from "./build/candidates.ts";
export {
  readCourseBuild,
  resumeCourseBuild,
  buildView,
} from "./build/status.ts";
export type { BuildView } from "./build/status.ts";
export { fallbackView } from "./fallback/view.ts";
export type {
  FallbackView,
  ServiceStatus,
  ServiceState,
} from "./fallback/view.ts";
export { serviceHealth, noteLlmBudgetExhausted } from "./fallback/health.ts";
export {
  requestFallback,
  joinBuildQueue,
  leaveBuildQueue,
  redeemPromo,
  continueWithLimitedSources,
  dispatchBuildQueue,
  queuePosition,
} from "./fallback/queue.ts";
export { sourceFilters, sourceKinds } from "./courses/library.ts";
export type { SourceKind } from "./courses/library.ts";
export {
  applyPriorKnowledgeSkips,
  priorKnowledgeVectors,
  cachedPriorKnowledgeVectors,
} from "./progress/personalize.ts";
export { lockLearners } from "./progress/learner-lock.ts";
export { planEdges } from "./skill-tree/plan.ts";
export {
  splitPriorKnowledge,
  matchPriorKnowledge,
  cosineDistance,
  maxPriorKnowledgeStatements,
} from "./progress/prior-knowledge.ts";
export type { PriorKnowledgeMatch } from "./progress/prior-knowledge.ts";
export { BudgetExceeded, ProviderCapExceeded } from "@myllabus/ai";
export { screenByRules, normalizeInput } from "./guard/rules.ts";
export type { GuardField, Verdict, RuleResult } from "./guard/rules.ts";
export {
  screenInput,
  guardField,
  assertNoAbuseCooldown,
  abuseKey,
  blocks,
  noticeOf,
  GuardUnavailable,
} from "./guard/screen.ts";
export type {
  GuardNotice,
  GuardResult,
  ScreenDeps,
  Who,
} from "./guard/screen.ts";
export {
  screenIntake,
  previewTopicNotice,
  checkInput,
  admitQuizAttempt,
} from "./guard/inputs.ts";
export { offTopicReply } from "./courses/tutor.ts";
export { curatedArtifactModel, quizzesEnabled } from "./courses/curated.ts";
export * from "./courses/access.ts";
import { accessUseCase } from "./courses/access.ts";
import * as courses from "./forks/manage.ts";
import { prepareTutor as authorizeTutor } from "./courses/tutor.ts";
export const forkCourse = accessUseCase(courses.forkCourse);
export const editCourse = accessUseCase(courses.editCourse);
export const readCourse = accessUseCase(courses.readCourse);
export const prepareTutor = accessUseCase(authorizeTutor);
export {
  listCourses,
  changeUpvote,
  builtByFilters,
  courseTracks,
} from "./courses/library.ts";
export type { CourseTrack } from "./courses/library.ts";
export { libraryTopicKeys, topicPattern } from "./courses/library-topics.ts";
export {
  findCourseMatch,
  learnerHistory,
  titleCoversTopic,
} from "./courses/match.ts";
export type { CourseMatch } from "./courses/match.ts";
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
} from "./progress/dashboard.ts";
export { learnerLimits, redeemLifetimePromo } from "./progress/balances.ts";
export * from "./build/curriculum.ts";
export * from "./build/repair-scope.ts";
export { compileGraph } from "./skill-tree/plan.ts";
