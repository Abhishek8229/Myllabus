// Module drafts for briefs without a study budget (Deep Mastery): v3 plus an explicit
// integration stage. Each module is drafted alone, so in request 01a24d1e no drafter added an
// integration activity and the course failed its learning-path check after three rounds.
import { draftPrompt as draftV3 } from "./course-plan.backward.v3.ts";

export const integrationStage =
  ' Activity roles are foundation, practice, integration and transfer. When a topic of this module requires or practices capabilities taught in earlier topics or modules, give it at least one activity with role "integration" that combines two or more of them, placed before its transfer activity.';
export const draftPrompt = draftV3 + integrationStage;
