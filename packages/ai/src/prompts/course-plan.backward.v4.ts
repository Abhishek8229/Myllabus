// Module drafts for time-boxed course types (Crash Course, Essentials): v2 plus strict module
// scoping. v2 drafts could return topics for every module of the design.
import { draftPrompt as draftV2 } from "./course-plan.backward.v2.ts";
import { moduleScope } from "./course-plan.backward.v3.ts";

export const draftPrompt = draftV2 + moduleScope;
