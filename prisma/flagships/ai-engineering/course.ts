import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { agents } from "./agents.ts";
import { capstone } from "./capstone.ts";
import { foundations } from "./foundations.ts";
import { mcp } from "./mcp.ts";
import { production } from "./production.ts";
import { retrieval } from "./retrieval.ts";
import rawSources from "./sources.json" with { type: "json" };

const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["LLM and context engineering foundations", foundations],
  ["Embeddings, vector search and production RAG", retrieval],
  ["Tool calling and Model Context Protocol", mcp],
  ["Agent orchestration, approval and memory", agents],
  ["Production evaluation, observability and guardrails", production],
  ["Capstone: Research Desk", capstone],
] as const;

const modules = syllabus.map(([title, drafts]) => ({
  title,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified)
      throw new Error(`Missing AI engineering source for ${draft.key}`);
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
  throw new Error("AI engineering source count differs from the syllabus");

const title = "AI Engineering: RAG, Agents & MCP A–Z";

export const aiEngineering: SeedCourse = {
  slug: "seed-flagship-ai-engineering-rag-agents-mcp",
  title,
  topic: title,
  summary:
    "Go from LLM fundamentals to production AI engineering in Python. Build grounded RAG, MCP tools, and resumable agents with human approval. Evaluate safety, cost, and latency, then build an enterprise research agent and defend its architecture in Applied AI Engineering interviews.",
  prerequisites: [
    "Python functions, collections and exceptions",
    "Familiarity with HTTP and JSON",
    "Comfort running Python projects locally",
  ],
  level: "ADVANCED",
  tags: [
    "AI engineering",
    "Python",
    "retrieval-augmented generation",
    "vector search",
    "Model Context Protocol",
    "agent orchestration",
    "AI engineering interviews",
  ],
  modules,
  edges: lessons.slice(1).map(({ key }, index) => {
    const prerequisite = lessons[index];
    if (!prerequisite) throw new Error(`Missing prerequisite for ${key}`);
    return [prerequisite.key, key];
  }),
};
