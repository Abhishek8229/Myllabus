import { z } from "zod";
import { rejectLinks } from "@myllabus/ai";
import type { SeedCourse } from "../seed/courses.ts";
import { validateSeedCourse } from "../seed/seed.ts";

const https = z.url({ protocol: /^https$/ });
const name = z.string().trim().min(1).max(200);
const verifiedAt = z.iso.datetime();
const key = z.string().regex(/^[a-z0-9-]{1,50}$/);
const base = {
  url: https,
  title: z.string().trim().min(1).max(300),
  author: name,
  license: z.string().max(64).nullable(),
  verifiedAt,
  language: z.literal("en"),
};
const video = z.strictObject({
  ...base,
  type: z.literal("YOUTUBE_VIDEO"),
  externalId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  views: z.number().int().nonnegative(),
  durationSeconds: z.number().int().positive(),
  embeddable: z.literal(true),
  languageEvidence: z.string().min(1),
});
const reference = z.strictObject({
  ...base,
  type: z.enum([
    "WEB_ARTICLE",
    "GITHUB_README",
    "DEV_ARTICLE",
    "STACKEXCHANGE_ANSWER",
    "OPENALEX_ABSTRACT",
    "ARXIV_ABSTRACT",
    "WIKIPEDIA_ARTICLE",
    "INTERACTIVE_RESOURCE",
  ]),
  externalId: z.string().optional(),
  minutes: z.number().int().positive(),
  evidence: z.string().min(1),
});

export const sourceSnapshotSchema = z.record(
  key,
  z.strictObject({
    primary: video,
    alternates: z.array(reference).max(2),
  }),
);

export const flagshipPrimarySourcesSchema = z.record(
  key,
  z.discriminatedUnion("type", [video, reference]),
);

export function validateFlagship(course: SeedCourse) {
  const fail = (message: string): never => {
    throw new Error(`${course.slug}: ${message}`);
  };
  if (!/^seed-flagship-[a-z0-9-]+$/.test(course.slug))
    fail("invalid flagship slug");
  if (
    course.modules.length > 10 ||
    course.modules.some((module) => !module.lessons.length)
  )
    fail("needs at most 10 nonempty modules");
  const lessons = course.modules.flatMap((module) => module.lessons);
  if (
    course.edges.length !== lessons.length - 1 ||
    course.edges.some(
      ([from, to], index) =>
        from !== lessons[index]?.key || to !== lessons[index + 1]?.key,
    )
  )
    fail("prerequisites must follow syllabus order");
  if (
    lessons.filter((lesson) => lesson.source.type === "YOUTUBE_VIDEO").length <=
    (lessons.length + (course.readings?.length ?? 0)) / 2
  )
    fail("the majority of primary sources must be videos");
  let previousAnchor = -1;
  for (const { anchor, lesson } of course.readings ?? []) {
    const index = lessons.findIndex(({ key }) => key === anchor);
    if (index <= previousAnchor)
      fail(`${lesson.key} needs a distinct anchor in syllabus order`);
    if (lesson.source.type === "YOUTUBE_VIDEO" || lesson.alternates?.length)
      fail(`${lesson.key} needs one non-video primary resource`);
    if (lessons[index]?.source.type !== "YOUTUBE_VIDEO")
      fail(`${lesson.key} needs a video anchor`);
    if (
      lessons[index]?.alternates?.some(({ url }) => url === lesson.source.url)
    )
      fail(`${lesson.key} duplicates an alternate on its anchor`);
    previousAnchor = index;
  }
  for (const lesson of [
    ...lessons,
    ...(course.readings ?? []).map(({ lesson }) => lesson),
  ]) {
    if (lesson.completeness !== "METADATA_ONLY")
      fail(`${lesson.key} needs a metadata-only source`);
    if (!lesson.studyNotes?.trim())
      fail(`${lesson.key} needs authored study notes`);
    rejectLinks(lesson.studyNotes?.replace(/```cpp\n[\s\S]*?\n```/g, ""));
    const sources = [lesson.source, ...(lesson.alternates ?? [])];
    if (
      sources.length > 3 ||
      new Set(sources.map(({ url }) => url)).size !== sources.length
    )
      fail(`${lesson.key} needs unique sources and at most two supplements`);
    for (const source of sources)
      if (!verifiedAt.safeParse(source.verifiedAt).success)
        fail(`${lesson.key} needs a verification date on every source`);
  }
  validateSeedCourse(course);
}
