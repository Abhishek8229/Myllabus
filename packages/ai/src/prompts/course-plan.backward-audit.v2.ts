// Module critic v2: v1 plus the rest of the course. v1 saw every course outcome and assessment
// but only the audited module's topics, so it reported capabilities taught in other modules as
// untaught (request 01a24cf9).
import { auditPrompt as auditV1 } from "./course-plan.backward.v1.ts";

export const auditPrompt =
  auditV1 +
  " The data covers one module of a larger course. otherTopics lists every topic of the other modules, in course order, with the capabilities it teaches, practices and requires and the assessments it carries. A capability taught there counts as taught, and an assessment carried there counts as placed. Report only defects of the audited module's own topics, never the absence of content that otherTopics already supplies.";
