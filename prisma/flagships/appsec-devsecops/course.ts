import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { aiSecurity } from "./ai-security.ts";
import { analysis } from "./analysis.ts";
import { capstone } from "./capstone.ts";
import { egress } from "./egress.ts";
import { foundations } from "./foundations.ts";
import { identity } from "./identity.ts";
import { injection } from "./injection.ts";
import { operations } from "./operations.ts";
import { runtime } from "./runtime.ts";
import rawSources from "./sources.json" with { type: "json" };
import { supplyChain } from "./supply-chain.ts";

const title = "Application Security & DevSecOps Engineering A–Z";
const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["Modern Threat Modeling & Security Architecture Foundations", foundations],
  ["Authentication, Authorization & Session Security", identity],
  [
    "Input Validation, Injection Defense & Algorithmic DoS Prevention",
    injection,
  ],
  ["SSRF Guards, Network Egress Control & Webhook Security", egress],
  ["AI & LLM Application Security", aiSecurity],
  ["Software Supply-Chain & CI/CD Pipeline Hardening", supplyChain],
  ["Static Analysis (SAST), CodeQL & Dependency Governance", analysis],
  ["Secret Management, Cryptography & Zero-Trust Runtime Security", runtime],
  [
    "Vulnerability Disclosure, Incident Response & Security Operations",
    operations,
  ],
  [
    "Capstone - End-to-End Zero-Trust Hardening & Automated DevSecOps Pipeline for a Multi-Tenant AI SaaS",
    capstone,
  ],
] as const;

const modules = syllabus.map(([moduleTitle, drafts]) => ({
  title: moduleTitle,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified)
      throw new Error("Missing application security source for " + draft.key);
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
  throw new Error(
    "Application security source count differs from the syllabus",
  );

export const appSecDevSecOps: SeedCourse = {
  slug: "seed-flagship-application-security-devsecops",
  title,
  topic: title,
  summary:
    "Threat-model, build and operate secure software end to end: OAuth 2.1 and tenant isolation, injection and ReDoS defenses, SSRF and webhook guards, LLM and agent security, hardened GitHub Actions, CodeQL, supply-chain provenance, secrets and zero-trust runtime, and incident response. Labs use TypeScript, YAML, CodeQL and Bash.",
  prerequisites: [
    "TypeScript or JavaScript web backend experience",
    "Comfort with Git, GitHub and the command line",
    "Basic HTTP, SQL and container concepts",
  ],
  level: "ADVANCED",
  tags: [
    "Security",
    "Application security",
    "DevSecOps",
    "Cybersecurity",
    "Authentication",
    "OAuth",
    "CodeQL",
    "Supply-chain security",
    "GitHub Actions",
    "LLM security",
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
