import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { appRouter } from "./app-router.ts";
import { asyncSystems } from "./async-systems.ts";
import { backend } from "./backend.ts";
import { capstone } from "./capstone.ts";
import { foundations } from "./foundations.ts";
import { orms } from "./orms.ts";
import { postgres } from "./postgres.ts";
import { qualityAndRelease } from "./quality-and-release.ts";
import { reactArchitecture } from "./react-architecture.ts";
import { securityAndScale } from "./security-and-scale.ts";
import rawSources from "./sources.json" with { type: "json" };

const title = "Modern Full-Stack Web Development A–Z";
const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["Modern web and strict TypeScript foundations", foundations],
  ["React 19 and component architecture", reactArchitecture],
  ["Next.js 16 App Router and full-stack rendering", appRouter],
  ["Node.js APIs and runtime contracts", backend],
  ["PostgreSQL, Prisma and Drizzle", [...postgres, ...orms]],
  ["Authentication, tenancy and distributed limits", securityAndScale],
  ["Real-time systems, background jobs and billing", asyncSystems],
  ["Testing, observability and production deployment", qualityAndRelease],
  ["Capstone · StudioDesk collaborative SaaS", capstone],
] as const;

const modules = syllabus.map(([moduleTitle, drafts]) => ({
  title: moduleTitle,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified)
      throw new Error("Missing full-stack source for " + draft.key);
    const { externalId, ...source } = verified;
    return {
      ...draft,
      source: {
        ...source,
        ...(externalId === undefined ? {} : { externalId }),
      },
    };
  }),
}));

const lessons = modules.flatMap((module) => module.lessons);
if (Object.keys(sources).length !== lessons.length)
  throw new Error("Full-stack source count differs from the syllabus");

export const fullStackTypeScript: SeedCourse = {
  slug: "seed-flagship-modern-full-stack-web-development",
  title,
  topic: title,
  summary:
    "Go from web and strict TypeScript foundations to building and shipping production SaaS with React 19, Next.js 16, Tailwind CSS v4, Node.js and PostgreSQL. Compare Prisma and Drizzle, build a secure multi-tenant workspace, and practice Full-Stack Software Engineering interview decisions along the way.",
  prerequisites: [
    "Comfort using a browser and editor",
    "Basic terminal navigation",
    "Can install Node.js and run a package script",
  ],
  level: "BEGINNER",
  tags: [
    "Web development",
    "TypeScript",
    "React",
    "Next.js",
    "Tailwind CSS",
    "PostgreSQL",
    "Prisma",
    "Drizzle",
    "SaaS engineering",
    "Full-stack interviews",
  ],
  modules,
  edges: lessons.slice(1).map(({ key }, index) => {
    const prerequisite = lessons[index];
    if (!prerequisite) throw new Error("Missing prerequisite for " + key);
    return [prerequisite.key, key];
  }),
};
