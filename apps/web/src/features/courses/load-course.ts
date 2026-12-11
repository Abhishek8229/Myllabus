import { readCourse } from "@myllabus/core";
import { cache } from "react";
import { getViewer, requestIp } from "../auth/session.ts";

/**
 * Server-only course read through packages/core, deduplicated per request so generateMetadata
 * and the page share one call (and one rate-limit admission).
 */
export const loadCourse = cache(async (id: string) => {
  const viewer = await getViewer();
  try {
    return {
      viewer,
      result: await readCourse(viewer?.id ?? null, id, await requestIp()),
    };
  } catch {
    return {
      viewer,
      result: { ok: false as const, status: 503, error: "UNAVAILABLE" },
    };
  }
});
