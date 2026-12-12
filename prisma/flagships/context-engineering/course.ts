import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { capstone } from "./capstone.ts";
import { contracts } from "./contracts.ts";
import { foundations } from "./foundations.ts";
import { harness } from "./harness.ts";
import { memory } from "./memory.ts";
import { observability } from "./observability.ts";
import { offlineEvals } from "./offline-evals.ts";
import { optimization } from "./optimization.ts";
import { retrieval } from "./retrieval.ts";
import rawSources from "./sources.json" with { type: "json" };
import { trajectory } from "./trajectory.ts";

const title = "Context Engineering, LLM Evals & Production Observability A–Z";
const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["From Prompt Engineering to Context Engineering", foundations],
  ["System Instructions, Structured Outputs & Schema Contracts", contracts],
  ["Dynamic Retrieval & Just-in-Time Context Assembly", retrieval],
  ["Short-Term Compaction & Long-Term Agent Memory Systems", memory],
  ["Tool Gating, Subagent Isolation & Context Harnesses", harness],
  ["Deterministic Offline Evals & Golden Dataset Engineering", offlineEvals],
  ["Multi-Turn Agent Simulation & Trajectory Evaluation", trajectory],
  ["Production Observability & OpenTelemetry GenAI Tracing", observability],
  [
    "Cost, Latency & Reliability Optimization in Context Pipelines",
    optimization,
  ],
  [
    "Capstone - Self-Auditing Production Research Agent with Memory, CI Eval Suite & OpenTelemetry Tracing",
    capstone,
  ],
] as const;

const modules = syllabus.map(([moduleTitle, drafts]) => ({
  title: moduleTitle,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified)
      throw new Error("Missing context engineering source for " + draft.key);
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

const lessons = modules.flatMap(({ lessons }) => lessons);
if (Object.keys(sources).length !== lessons.length)
  throw new Error("Context engineering source count differs from the syllabus");

export const contextEngineering: SeedCourse = {
  slug: "seed-flagship-context-engineering-evals-observability",
  title,
  topic: title,
  summary:
    "Engineer what an LLM sees on every call: budgets, schema contracts, hybrid retrieval, compaction, tenant-scoped memory and gated tools. Prove quality with golden datasets, calibrated judges, trajectory evals and CI gates, then trace production with OpenTelemetry GenAI conventions. Labs use Python, TypeScript, JSON Schema and OpenTelemetry.",
  prerequisites: [
    "Python or TypeScript programming with async code",
    "Has called an LLM API and parsed JSON responses",
    "Basic HTTP services, Git and the command line",
  ],
  level: "ADVANCED",
  tags: [
    "AI engineering",
    "Context engineering",
    "LLM evaluation",
    "LLM observability",
    "OpenTelemetry",
    "Structured outputs",
    "JSON Schema",
    "Agent memory",
    "RAG",
    "Python",
    "TypeScript",
    "Interview preparation",
  ],
  modules,
  edges: lessons.slice(1).map(({ key }, index) => {
    const prerequisite = lessons[index];
    if (!prerequisite) throw new Error("Missing prerequisite for " + key);
    return [prerequisite.key, key];
  }),
};
