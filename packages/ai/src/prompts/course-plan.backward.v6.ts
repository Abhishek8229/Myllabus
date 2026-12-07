// Module drafts for time-boxed course types (Crash Course, Essentials): v4 plus the explicit
// integration stage of v5.
import { draftPrompt as draftV4 } from "./course-plan.backward.v4.ts";
import { integrationStage } from "./course-plan.backward.v5.ts";

export const draftPrompt = draftV4 + integrationStage;
