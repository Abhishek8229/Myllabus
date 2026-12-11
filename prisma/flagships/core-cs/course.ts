import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { capstone } from "./capstone.ts";
import { concurrency } from "./concurrency.ts";
import { design } from "./design.ts";
import { memory } from "./memory.ts";
import { processes } from "./processes.ts";
import { production } from "./production.ts";
import { queries } from "./queries.ts";
import rawSources from "./sources.json" with { type: "json" };
import { transactions } from "./transactions.ts";
import { transport } from "./transport.ts";
import { webProtocols } from "./web-protocols.ts";

const title = "Core CS Fundamentals & Tech Interview Mastery A–Z";
const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["Operating Systems — Processes, Threads & CPU Scheduling", processes],
  [
    "Operating Systems — Synchronization, Deadlocks & Concurrency Internals",
    concurrency,
  ],
  ["Operating Systems — Virtual Memory, Paging & File Systems", memory],
  ["DBMS — Relational Modeling, SQL Execution & Query Optimization", queries],
  ["DBMS — Storage Engines, Indexing & Transaction Internals", transactions],
  ["Computer Networks — Packet Lifecycle, Addressing & Transport", transport],
  [
    "Computer Networks — Web Protocols, DNS, TLS & Reverse Proxies",
    webProtocols,
  ],
  ["OOP & Low-Level Design Essentials", design],
  [
    "Production Essentials — Linux Diagnostics, Git Internals & Applied Security",
    production,
  ],
  [
    "Capstone — End-to-End Production Incident & Request Lifecycle Audit",
    capstone,
  ],
] as const;

const modules = syllabus.map(([moduleTitle, drafts]) => ({
  title: moduleTitle,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified) throw new Error("Missing core CS source for " + draft.key);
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
  throw new Error("Core CS source count differs from the syllabus");

export const coreCs: SeedCourse = {
  slug: "seed-flagship-core-cs-interview-mastery",
  title,
  topic: title,
  summary:
    "Prepare for SDE-1, SDE-2, and backend interviews by tracing real systems. Progress from processes and memory to SQL, networks, low-level design, Linux diagnostics, Git, and applied security. Finish by diagnosing and repairing a multi-tier checkout incident using system diagrams, SQL, and language-agnostic pseudocode.",
  prerequisites: [
    "Basic programming and pseudocode literacy",
    "Comfort reading tables and simple command output",
    "No prior OS, database, or networking coursework",
  ],
  level: "BEGINNER",
  tags: [
    "Computer science",
    "Operating systems",
    "Concurrency",
    "SQL",
    "Database internals",
    "Computer networks",
    "Low-level design",
    "Linux",
    "Git",
    "Applied security",
    "Backend interviews",
  ],
  modules,
  edges: lessons.slice(1).map(({ key }, index) => {
    const prerequisite = lessons[index];
    if (!prerequisite) throw new Error("Missing prerequisite for " + key);
    return [prerequisite.key, key];
  }),
};
