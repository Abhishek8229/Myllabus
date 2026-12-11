import { generationConfig } from "@myllabus/config";

/** Provenance of study artifacts imported by the offline flagship publisher. */
export const curatedArtifactModel = "curated-v1";

export function quizzesEnabled(curated: boolean) {
  if (curated) return true;
  try {
    return generationConfig().QUIZ_GENERATION_ENABLED;
  } catch {
    return false;
  }
}
