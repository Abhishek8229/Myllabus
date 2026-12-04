// Time-boxed course types (Crash Course, Essentials). Briefs without a study budget keep v1.
import {
  designPrompt as designV1,
  draftPrompt as draftV1,
} from "./course-plan.backward.v1.ts";

const budget =
  " The brief sets studyBudget: the learner's whole study window in minutes for this course type. The topic budget is unchanged and is not a target to cut; keep every topic the exit performances need.";
export const designPrompt =
  designV1 +
  budget +
  " Fit the window through lighter material depth: choose exit performances and assessment tasks a learner can reach inside the window, and keep advanced extensions out of scope.";
export const draftPrompt =
  draftV1 +
  budget +
  " Fit the window through lighter material depth: fewer, tighter objectives and activities per topic, concise primary resources in preferredResourceKinds and desiredEvidence, and estimatedMinutes that across the whole course sum between studyBudget.minMinutes and studyBudget.maxMinutes. Never add topics only to fill time.";
