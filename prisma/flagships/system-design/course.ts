import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { capstone } from "./capstone.ts";
import { distributedData } from "./distributed-data.ts";
import { foundations } from "./foundations.ts";
import { latencyCases } from "./latency-cases.ts";
import type { ModuleMaterial } from "./material.ts";
import { messaging } from "./messaging.ts";
import { reliability } from "./reliability.ts";
import rawSources from "./sources.json" with { type: "json" };
import { storage } from "./storage.ts";
import { syllabus } from "./syllabus.ts";
import { throughputCases } from "./throughput-cases.ts";

const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const material: ModuleMaterial = {
  ...foundations,
  ...storage,
  ...distributedData,
  ...messaging,
  ...reliability,
  ...latencyCases,
  ...throughputCases,
  ...capstone,
};
const keys = syllabus.flatMap(([, lessons]) => lessons.map(([key]) => key));
const syllabusKeys = new Set<string>(keys);

if (
  [...Object.keys(material), ...Object.keys(sources)].some(
    (key) => !syllabusKeys.has(key),
  )
)
  throw new Error("Unmapped system design lesson material or primary source");

export const systemDesign: SeedCourse = {
  slug: "seed-flagship-system-design-distributed-systems",
  title: "System Design & Distributed Systems A–Z",
  topic: "System Design & Distributed Systems A–Z",
  summary:
    "Prepare for SDE-1, SDE-2, and Senior system design interviews. Learn to estimate capacity, explain distributed-system guarantees, and defend trade-offs across ten interview cases. Finish by designing and reviewing a multi-region ticket marketplace.",
  prerequisites: [
    "Basic data structures",
    "Comfort with arithmetic and units",
    "Familiarity with client and server roles",
  ],
  level: "ADVANCED",
  tags: [
    "system design",
    "distributed systems",
    "software engineering interviews",
    "scalability",
    "architecture",
  ],
  edges: keys.slice(0, -1).map((from, index) => {
    const to = keys[index + 1];
    if (!to) throw new Error(`Missing successor for ${from}`);
    return [from, to];
  }),
  modules: syllabus.map(([title, lessons]) => ({
    title,
    lessons: lessons.map(([key, title, minutes]) => {
      const draft = material[key];
      const verified = sources[key];
      if (!draft || !verified)
        throw new Error(`Missing system design material or source for ${key}`);
      const { externalId, ...source } = verified;
      return {
        ...draft,
        key,
        title,
        minutes,
        source: {
          ...source,
          ...(externalId === undefined ? {} : { externalId }),
        },
      };
    }),
  })),
};
