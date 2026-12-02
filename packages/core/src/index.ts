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
} from "./intake/generate.ts";
export { planEdges } from "./skill-tree/plan.ts";
export { BudgetExceeded } from "@myllabus/ai";
