import type { SeedCourse } from "../../seed/courses.ts";
import { flagshipPrimarySourcesSchema } from "../catalog.ts";
import { capstone } from "./capstone.ts";
import { cloud } from "./cloud.ts";
import { containers } from "./containers.ts";
import { delivery } from "./delivery.ts";
import { foundations } from "./foundations.ts";
import { orchestration } from "./orchestration.ts";
import { production } from "./production.ts";
import { reliability } from "./reliability.ts";
import { scaling } from "./scaling.ts";
import rawSources from "./sources.json" with { type: "json" };
import { terraform } from "./terraform.ts";
import { upgradePlanning, workloadBlueprint } from "./workshops.ts";

const title = "Cloud, DevOps & Kubernetes Engineering A–Z";
const sources = flagshipPrimarySourcesSchema.parse(rawSources);
const syllabus = [
  ["Linux, Shell Scripting & Cloud Networking Foundations", foundations],
  ["Containers & Docker Production Engineering", containers],
  ["CI/CD Pipelines & Software Supply-Chain Security", delivery],
  ["Cloud Infrastructure & IAM Architecture", cloud],
  ["Infrastructure as Code (IaC) with Terraform", terraform],
  [
    "Kubernetes Core Architecture & Workload Orchestration",
    [...orchestration, workloadBlueprint],
  ],
  ["Kubernetes Networking, Storage & Security Hardening", production],
  [
    "Packaging, GitOps, Progressive Delivery & Autoscaling",
    [...scaling, upgradePlanning],
  ],
  ["Observability, SRE Reliability & Production Troubleshooting", reliability],
  [
    "Capstone — Multi-Environment Cloud-Native Platform & GitOps Production Launch",
    capstone,
  ],
] as const;

const modules = syllabus.map(([moduleTitle, drafts]) => ({
  title: moduleTitle,
  lessons: drafts.map((draft) => {
    const verified = sources[draft.key];
    if (!verified)
      throw new Error("Missing cloud engineering source for " + draft.key);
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
  throw new Error("Cloud engineering source count differs from the syllabus");

export const cloudEngineering: SeedCourse = {
  slug: "seed-flagship-cloud-devops-kubernetes",
  title,
  topic: title,
  summary:
    "Build and operate a production platform from the Linux shell through AWS, Terraform, Docker, GitHub Actions and Kubernetes v1.37. Diagnose rollouts, scaling and reliability failures, then defend a multi-environment GitOps launch in DevOps, Cloud, Platform and SRE interviews. Labs use Bash, YAML, HCL and Dockerfiles.",
  prerequisites: [
    "Basic terminal and Git familiarity",
    "A Linux shell or WSL with Bash",
    "Docker and a local Kubernetes cluster for labs",
  ],
  level: "BEGINNER",
  tags: [
    "Cloud engineering",
    "DevOps",
    "Kubernetes",
    "Platform engineering",
    "SRE",
    "AWS",
    "Terraform",
    "Docker",
    "GitHub Actions",
    "Argo CD",
    "OpenTelemetry",
    "FinOps",
    "Interview preparation",
  ],
  modules,
  edges: lessons.slice(1).map(({ key }, index) => {
    const prerequisite = lessons[index];
    if (!prerequisite) throw new Error("Missing prerequisite for " + key);
    return [prerequisite.key, key];
  }),
};
