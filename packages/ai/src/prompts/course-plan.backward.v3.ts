// Module drafts for briefs without a study budget (Deep Mastery): v1 plus strict module scoping.
// v1 drafts could return topics for every module of the design, so each module repeated the
// whole course under the same keys.
import { draftPrompt as draftV1 } from "./course-plan.backward.v1.ts";

export const moduleScope =
  " Draft only the module whose id is moduleId: every topic you return has moduleId equal to that id. Other modules of the design are drafted in their own calls, so never return their topics. Topics in the earlier-topic inventory already exist: never repeat their keys or performances; depend on them through requiresCapabilityIds and prerequisite claims. Return only prerequisite claims whose target (to) is a topic of this module.";
export const draftPrompt = draftV1 + moduleScope;
