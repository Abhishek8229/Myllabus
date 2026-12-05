// Pre-build checks for /new and the post-sign-in landing choice. Both only read: the match runs
// the public library search, so it never calls a model, never embeds and never uses quota.
import { getDatabase } from "@myllabus/db";
import { terms } from "../build/candidates.ts";
import { accessUseCase } from "./access.ts";
import { searchCourses } from "./library.ts";

/**
 * True when a library title covers the searched topic: at least two thirds of the topic's
 * meaningful words (stopwords removed) appear in the title. "PostgreSQL query tuning" matches
 * "PostgreSQL Query Performance"; "Rust for embedded systems" does not match "Rust Ownership".
 */
export function titleCoversTopic(topic: string, title: string) {
  const wanted = terms(topic);
  if (!wanted.size) return false;
  const have = terms(title);
  let shared = 0;
  for (const word of wanted) if (have.has(word)) shared++;
  return shared >= Math.ceil((wanted.size * 2) / 3);
}

export interface CourseMatch {
  id: string;
  title: string;
  summary: string;
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  lessonCount: number;
  estimatedMinutes: number;
}

/**
 * The best ready course for a searched topic, or null. A whole-phrase library hit (title, topic,
 * summary or tag) wins; otherwise the library is searched by the topic's longest word and a
 * title must cover the topic. Results come in plain "top" order (not the library's ranked
 * order), so the most upvoted wins.
 */
export const findCourseMatch = accessUseCase(
  async (actor: string, ip: string, topic: string) => {
    const q = topic.trim().slice(0, 160);
    const words = [...terms(q)].sort((a, b) => b.length - a.length);
    if (!words.length) return null;
    const pick = ({
      id,
      title,
      summary,
      level,
      lessonCount,
      estimatedMinutes,
    }: CourseMatch): CourseMatch => ({
      id,
      title,
      summary,
      level,
      lessonCount,
      estimatedMinutes,
    });
    const phrase = await searchCourses(
      actor,
      ip,
      { q, sort: "top", limit: 1 },
      { ranked: false },
    );
    const exact = phrase.items[0];
    if (exact) return pick(exact);
    const [longest] = words;
    if (!longest || longest === q.toLowerCase()) return null;
    const related = await searchCourses(
      actor,
      ip,
      { q: longest, sort: "top", limit: 20 },
      { ranked: false },
    );
    const covered = related.items.find((c) => titleCoversTopic(q, c.title));
    return covered ? pick(covered) : null;
  },
);

/**
 * What the learner already has: enrolled courses, and courses they built (requested through
 * intake, including cache hits and builds in progress) or forked. Zero of both is a brand-new
 * learner.
 */
export async function learnerHistory(actor: string) {
  const db = getDatabase();
  const [enrolled, requested, forked] = await Promise.all([
    db.enrollment.count({ where: { userId: actor } }),
    db.courseRequest.count({ where: { userId: actor } }),
    db.course.count({ where: { ownerId: actor, deletedAt: null } }),
  ]);
  return { enrolled, built: requested + forked };
}
