// Tier guidance for the current course types. Crash Course and Essentials carry a soft study
// window (1 to 3 and 4 to 7 hours); Deep Mastery has none and covers its subject as deeply as
// it warrants, without filler.
//   timeBoxedDesignPrompt  backward-design.v3  (v2 with a soft window)
//   timeBoxedDraftPrompt   backward-module.v7  (v6 with a soft window)
//   deepDesignPrompt       backward-design.v4  (v1 plus depth guidance)
//   deepDraftPrompt        backward-module.v8  (v5 plus depth guidance)
import {
  designPrompt as designV1,
  draftPrompt as draftV1,
} from "./course-plan.backward.v1.ts";
import { moduleScope } from "./course-plan.backward.v3.ts";
import { integrationStage } from "./course-plan.backward.v5.ts";

const softWindow =
  " The brief sets studyBudget: the learner's whole study window in minutes for this course type. It is a soft target, not a hard limit. The topic budget is unchanged and is not a target to cut; keep every topic the exit performances need.";
export const timeBoxedDesignPrompt =
  designV1 +
  softWindow +
  " Fit the window through lighter material depth: choose exit performances and assessment tasks a learner can reach inside the window, and keep advanced extensions out of scope.";
export const timeBoxedDraftPrompt =
  draftV1 +
  softWindow +
  " Fit the window through lighter material depth: fewer, tighter objectives and activities per topic, concise primary resources in preferredResourceKinds and desiredEvidence, and estimatedMinutes that across the whole course land near the range from studyBudget.minMinutes to studyBudget.maxMinutes. Being somewhat over or under is acceptable. Never add topics or activities only to fill time." +
  moduleScope +
  integrationStage;

const depth =
  " This brief has no study window. Cover the subject as deeply as it warrants, from first principles to independent practice: a broad subject may need many modules, a narrow one only a few topics. Never add topics, activities or minutes only to make the course longer, and never stop short of what the exit performances need.";
export const deepDesignPrompt = designV1 + depth;
export const deepDraftPrompt = draftV1 + moduleScope + integrationStage + depth;
