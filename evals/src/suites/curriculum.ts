import { readFileSync } from "node:fs";
import { z } from "zod";
import { contractVersion, syllabusSchema } from "@myllabus/ai";
import { assignResources, auditCurriculum, fitScope } from "@myllabus/core";
import { metric, exactly } from "../metrics.ts";
import type { Suite } from "../suite.ts";

const brief = z.strictObject({
  id: z.string(),
  subject: z.string(),
  maxTopics: z.number(),
  edition: z.string().nullable(),
  evidenceEdition: z.string().nullable(),
  steps: z.array(z.string()).min(2),
  elective: z.string().nullable(),
  resources: z.array(z.string()),
  expectedIssues: z.array(z.string()),
  primaryCount: z.number(),
});
export const heldOutBriefs = z
  .array(brief)
  .parse(
    JSON.parse(
      readFileSync(
        new URL("../../curriculum-briefs.json", import.meta.url),
        "utf8",
      ),
    ),
  );
/** Recorded dependency chains and performances; each brief has independent expected coverage. */
export function heldOutDraft(b: z.infer<typeof brief>) {
  const performances = [...b.steps, ...(b.elective ? [b.elective] : [])];
  const exit = b.steps.length - 1;
  return syllabusSchema.parse({
    schemaVersion: 2,
    contractVersion,
    title: b.subject,
    summary: b.subject,
    intent: {
      subject: b.subject,
      language: "en",
      entryCapabilityIds: [],
      asOf: "2026-01-01",
      maxTopics: b.maxTopics,
      scope: "survey",
      audience: "beginner",
      intendedUse: "practice",
      jurisdiction: null,
      requestedEdition: b.edition,
    },
    entryCapabilityIds: [],
    asOf: "2026-01-01",
    validUntil: "2026-02-01T00:00:00.000Z",
    maxTopics: b.maxTopics,
    deferredScope: [],
    courseOutcomes: [
      {
        id: "exit",
        performance: b.steps[exit],
        capabilityIds: ["c" + String(exit)],
      },
    ],
    capabilities: performances.map((p, i) => ({
      id: "c" + String(i),
      performance: p,
      cognitiveProcess: i ? "apply" : "understand",
      knowledgeType: "procedural",
    })),
    assessmentSpecs: [
      {
        id: "task",
        task: b.steps[exit],
        criteria: ["Justify the result with evidence"],
        outcomeIds: ["exit"],
        capabilityIds: ["c" + String(exit)],
      },
    ],
    modules: [
      {
        id: "studio",
        title: b.subject,
        query: b.subject,
        outcomeIds: ["exit"],
      },
    ],
    evidenceRefs: [
      {
        evidenceId: "passage",
        canonicalSourceId: "00000000-0000-4000-8000-000000000001",
        sourceUrl: "https://example.org/recorded",
        issuer: "Recorded issuer",
        authorityClass: "official",
        sectionLocator: "Worked example",
        edition: b.evidenceEdition,
        applicabilityScope: b.subject,
        effectiveDates: { from: null, until: null },
        retrievedAt: "2026-01-01T00:00:00.000Z",
        contentHash: "1".repeat(64),
        passage: "Recorded worked example for " + b.subject,
      },
    ],
    topics: performances.map((p, i) => ({
      key: "t" + String(i),
      moduleId: "studio",
      title: p,
      role:
        i === 0
          ? "foundation"
          : i === exit
            ? "transfer"
            : i === 2
              ? "integration"
              : "practice",
      activities:
        i === 0
          ? [
              { role: "foundation", performance: p },
              { role: "practice", performance: "Practice " + p },
            ]
          : [
              {
                role:
                  i === exit
                    ? "transfer"
                    : i === 2
                      ? "integration"
                      : "practice",
                performance: p,
              },
            ],
      estimatedMinutes: 10,
      objectives: [p],
      interactingIdeaLoad: 2,
      requiresCapabilityIds: i && i <= exit ? ["c" + String(i - 1)] : [],
      teachesCapabilityIds: ["c" + String(i)],
      practicesCapabilityIds: ["c" + String(i)],
      assessmentIds: i === exit ? ["task"] : [],
      revisits: [],
      evidenceRefs: ["passage"],
      retrieval: {
        canonicalTerms: [p],
        aliases: [],
        targetVersion: b.edition,
        language: "en",
        queryIntents: [p],
        mustCover: [p],
        excludeWhenOnly: [],
        preferredResourceKinds: [],
        desiredEvidence: ["worked example"],
      },
    })),
    prerequisiteClaims: [],
    reducedHardEdges: [],
  });
}
export const curriculumSuite: Suite = {
  name: "curriculum",
  description:
    "Held-out scope, edition, short-course and scarce-source decisions.",
  run() {
    const findings = [];
    for (const b of heldOutBriefs) {
      const { syllabus, issues } = auditCurriculum(fitScope(heldOutDraft(b)));
      const sources = b.resources.map((title, i) => ({
        url: "resource-" + String(i),
        title,
        type: "WEB_ARTICLE",
      }));
      const assignments = assignResources(sources, syllabus.topics, new Set());
      if (
        syllabus.topics.length > b.maxTopics ||
        !b.steps.every((p) =>
          syllabus.topics.some((t) => t.objectives.includes(p)),
        ) ||
        (b.elective && !syllabus.deferredScope.includes(b.elective)) ||
        JSON.stringify([...new Set(issues.map((i) => i.code))].sort()) !==
          JSON.stringify(b.expectedIssues) ||
        assignments.size !== b.primaryCount
      )
        findings.push({
          fixture: b.id,
          check: "curriculum contract",
          message: "Unexpected path, deferral, issue or eligible primary count",
        });
    }
    return Promise.resolve({
      suite: "curriculum",
      description: this.description,
      metrics: [
        metric(
          "held-out briefs passed",
          heldOutBriefs.length - findings.length,
          exactly(heldOutBriefs.length),
        ),
      ],
      findings,
      notes: heldOutBriefs.map((b) => b.id),
    });
  },
};
