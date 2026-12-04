import { curriculumSuite } from "./curriculum.ts";
import type { Suite } from "../suite.ts";
import { attributionSuite } from "./attribution.ts";
import { dagSuite } from "./dag.ts";
import { priorKnowledgeSuite } from "./prior-knowledge.ts";
import { quizGroundingSuite } from "./quiz-grounding.ts";

export const suites: readonly Suite[] = [
  dagSuite,
  curriculumSuite,
  attributionSuite,
  priorKnowledgeSuite,
  quizGroundingSuite,
];
