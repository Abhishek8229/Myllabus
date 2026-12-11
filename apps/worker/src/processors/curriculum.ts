import { z } from "zod";
import { UnrecoverableError } from "bullmq";
import {
  blueprintSchema,
  moduleDraftSchema,
  issueSchema,
  briefSchema,
  contractVersion,
  critiqueModule,
  designCurriculum,
  draftModule,
  evidenceSchema,
  ProviderCapExceeded,
  approvedSyllabusSchema,
  vectorModelName,
} from "@myllabus/ai";
import type { Brief, EvidenceRecord, Syllabus } from "@myllabus/ai";
import { generationConfig } from "@myllabus/config";
import {
  approveCurriculum,
  cachedEmbedding,
  CurriculumRejected,
  modulesToRedraft,
  repairScope,
  routeSources,
} from "@myllabus/core";
import { getDatabase, rankEvidence } from "@myllabus/db";
import {
  digest,
  candidateSchema,
  ReferenceUnavailable,
  ProviderError,
  ProviderExhausted,
  ProviderBusy,
} from "@myllabus/ingest";
import type { SearchProvider } from "@myllabus/ingest";
import { cachedValue } from "@myllabus/queue";
import { logger } from "../logger.ts";
import { dependencyDiagnostic, rememberDependencyFailure } from "./failure.ts";
import { discover, ingest, loadSource } from "./sources.ts";
import type { Transport } from "./sources.ts";

const publishers: [RegExp, string][] = [
  [/postgres/i, "postgresql.org"],
  [/typescript/i, "typescriptlang.org"],
  [/python/i, "python.org"],
  [/react\b/i, "react.dev"],
  [/kubernetes/i, "kubernetes.io"],
  [/rust\b/i, "rust-lang.org"],
  [/node\.?js/i, "nodejs.org"],
  [/docker/i, "docs.docker.com"],
  [/\bNIST\b/i, "nist.gov"],
  [/\bNGSS\b/i, "nextgenscience.org"],
  [/\bISO\b/i, "iso.org"],
  [/\bRFC\b/i, "rfc-editor.org"],
  [/\bWCAG\b/i, "w3.org"],
];
/** A failure that only removes one grounding lookup: unavailable, refused, busy or capped. */
function optionalLookupFailure(e: unknown) {
  return (
    e instanceof ReferenceUnavailable ||
    e instanceof ProviderError ||
    e instanceof ProviderBusy ||
    e instanceof ProviderExhausted ||
    e instanceof ProviderCapExceeded
  );
}
async function grounding(id: string, brief: Brief, transport?: Transport) {
  const host = publishers.find(([regex]) =>
    regex.test(brief.subject + " " + brief.scope),
  )?.[1];
  const standard =
    /standard|performance spec|NGSS|\bISO\b|\bNIST\b|\bRFC\b|WCAG/i.test(
      brief.subject + " " + brief.scope,
    );
  const technical = routeSources(brief.subject, {
    title: brief.subject,
    query: brief.scope,
  }).github;
  const query = [brief.subject, brief.requestedEdition, brief.jurisdiction]
    .filter(Boolean)
    .join(" ");
  const lookups: {
    provider: SearchProvider;
    query: string;
    class: EvidenceRecord["authorityClass"];
    host?: string;
  }[] = [];
  if (host || standard || technical)
    lookups.push({
      provider: "FIRECRAWL_SEARCH",
      query: [
        host ? "site:" + host : "",
        query,
        standard
          ? "performance standard"
          : "official documentation release notes",
      ]
        .join(" ")
        .trim(),
      class: host ? (standard ? "standard" : "official") : "reference",
      ...(host ? { host } : {}),
    });
  lookups.push(
    {
      provider: "OPENALEX_SEARCH",
      query: query + " curriculum review",
      class: "academic",
    },
    {
      provider: "WIKIPEDIA_SEARCH",
      query: query + " overview",
      class: "reference",
    },
  );
  const records: EvidenceRecord[] = [];
  for (const lookup of lookups) {
    try {
      const search = await discover(
        id,
        lookup.provider,
        lookup.query,
        "",
        transport,
      );
      const row = await getDatabase().searchCache.findUniqueOrThrow({
        where: { id: search },
      });
      const candidates = z
        .array(candidateSchema)
        .parse(row.resultsJson)
        .filter((c) => {
          const name = new URL(c.url).hostname;
          return (
            !lookup.host ||
            name === lookup.host ||
            name.endsWith("." + lookup.host)
          );
        })
        .slice(0, 3);
      for (const c of candidates) {
        try {
          const source = await loadSource(await ingest(id, c, transport));
          if (records.some((e) => e.canonicalSourceId === source.id)) continue;
          const edition = brief.requestedEdition;
          const content = source.title + "\n" + source.contentMarkdown;
          const escaped = edition?.replace(
            /[.*+?^${}()|[\]\\]/g,
            (character) => "\\" + character,
          );
          const at = escaped
            ? (new RegExp(
                "(?<![\\p{L}\\d.])" + escaped + "(?![\\p{L}\\d]|\\.\\d)",
                "iu",
              ).exec(content)?.index ?? -1)
            : -1;
          const start = Math.max(0, at - 120);
          const passage = content.slice(start, start + 1100);
          const editionMatch = edition && at >= 0;
          const sourceHost = new URL(source.normalizedUrl).hostname;
          const authority =
            lookup.host &&
            !(
              sourceHost === lookup.host ||
              sourceHost.endsWith("." + lookup.host)
            )
              ? "reference"
              : lookup.class;
          const effective =
            /\b(?:effective(?: from)?|published(?: on)?|released(?: on)?)\s*[: ]\s*(\d{4}-\d{2}-\d{2})/i.exec(
              content,
            )?.[1];
          const until =
            /\b(?:effective until|valid until|superseded on)\s*[: ]\s*(\d{4}-\d{2}-\d{2})/i.exec(
              content,
            )?.[1];
          if (
            (effective && effective > brief.asOf) ||
            (until && until <= brief.asOf)
          )
            continue;
          if (
            brief.asOf < source.fetchedAt.toISOString().slice(0, 10) &&
            !effective
          )
            continue;
          records.push(
            evidenceSchema.parse({
              evidenceId: "e-" + source.id,
              canonicalSourceId: source.id,
              sourceUrl: source.normalizedUrl,
              issuer: source.author ?? sourceHost,
              authorityClass: authority,
              sectionLocator: source.title,
              edition: editionMatch ? edition : null,
              applicabilityScope: source.title,
              effectiveDates: { from: effective ?? null, until: until ?? null },
              retrievedAt: source.fetchedAt.toISOString(),
              contentHash: source.contentHash,
              passage,
            }),
          );
        } catch (e) {
          if (!optionalLookupFailure(e)) throw e;
          await rememberDependencyFailure(id, dependencyDiagnostic(e));
        }
      }
      if (
        records.length &&
        (!brief.requestedEdition ||
          records.some((e) => e.edition === brief.requestedEdition))
      )
        break;
    } catch (e) {
      if (!optionalLookupFailure(e)) throw e;
      // A spent or failing search provider leaves this lookup out; planning continues.
      await rememberDependencyFailure(id, dependencyDiagnostic(e));
    }
  }
  const days = standard || technical || brief.requestedEdition ? 7 : 30;
  // A requested edition must be grounded in a passage, so it stays strict.
  if (
    brief.requestedEdition &&
    !records.some((e) => e.edition === brief.requestedEdition)
  )
    throw new UnrecoverableError("SYLLABUS_UNSUPPORTED_VERSION");
  // Planning evidence is optional. Lesson sources are searched and verified for every topic
  // later, so a plan without grounding passages is still built only from verified sources.
  // Requests 01a24d0d and earlier failed as SYLLABUS_NO_EVIDENCE when three searches came back
  // empty or capped.
  if (!records.length) {
    logger.warn({ generationId: id }, "Planning without grounding evidence");
    return { evidence: [], days };
  }
  const ranked = await rankEvidence(
    records
      .filter(
        (e) => !brief.requestedEdition || e.edition === brief.requestedEdition,
      )
      .map((e) => e.canonicalSourceId),
    query,
    await cachedEmbedding(query, { generationJobId: id }),
    vectorModelName(),
  );
  const evidence = ranked.flatMap((r) =>
    records.filter((e) => e.canonicalSourceId === r.id),
  );
  return { evidence, days };
}

/** One planning milestone, reported for logs and progress. `pct` stays inside PLANNING (4 to 11). */
export interface PlanningStep {
  step: "evidence" | "design" | "module" | "audit" | "repair";
  pct: number;
  module?: number;
  modules?: number;
  round?: number;
  issues?: number;
}
export async function approvedSnapshot(
  id: string,
  transport?: Transport,
  report: (step: PlanningStep) => Promise<void> = () => Promise.resolve(),
) {
  return cachedValue(
    "generation:" + id + ":curriculum-v2-introductions",
    approvedSyllabusSchema,
    86400,
    async () => {
      const job = await getDatabase().generationJob.findUniqueOrThrow({
        where: { id },
      });
      const brief = briefSchema.parse(
        job.planningBrief ?? {
          subject: job.topic,
          audience: job.level,
          intendedUse: job.steerDirection ?? "general study",
          scope: "survey",
          language: "en",
          jurisdiction: null,
          requestedEdition: null,
          entryCapabilityIds: [],
          asOf: job.createdAt.toISOString().slice(0, 10),
          maxTopics: generationConfig().MAX_COURSE_LESSONS,
        },
      );
      const { evidence, days } = await grounding(id, brief, transport);
      await report({ step: "evidence", pct: 5 });
      const ctx = { generationJobId: id };
      const stageKey =
        "generation:" +
        id +
        ":design:" +
        digest(JSON.stringify([brief, evidence.map((e) => e.contentHash)]));
      const design = await cachedValue(stageKey, blueprintSchema, 86400, () =>
        designCurriculum(brief, evidence, ctx),
      );
      await report({
        step: "design",
        pct: 6,
        modules: design.modules.length,
      });
      const drafts: z.infer<typeof moduleDraftSchema>[] = [];
      const inventory = (topics: Syllabus["topics"]) =>
        topics.map(({ key, moduleId, teachesCapabilityIds }) => ({
          key,
          moduleId,
          teachesCapabilityIds,
        }));
      for (const m of design.modules) {
        drafts.push(
          await cachedValue(
            stageKey + ":module:" + m.id,
            moduleDraftSchema,
            86400,
            () =>
              draftModule(
                brief,
                design,
                m.id,
                evidence,
                ctx,
                inventory(drafts.flatMap((d) => d.topics)),
              ),
          ),
        );
        await report({
          step: "module",
          pct: 6 + Math.floor((3 * drafts.length) / design.modules.length),
          module: drafts.length,
          modules: design.modules.length,
        });
      }
      let auditRound = 0,
        repairRound = 0;
      const initial: Syllabus = {
        ...design,
        schemaVersion: 2,
        contractVersion,
        intent: brief,
        asOf: brief.asOf,
        maxTopics: brief.maxTopics,
        entryCapabilityIds: brief.entryCapabilityIds,
        validUntil: new Date(
          Math.min(
            Date.now() + days * 86400000,
            ...evidence.map((e) =>
              Math.min(
                Date.parse(e.retrievedAt) + days * 86400000,
                e.effectiveDates.until &&
                  e.effectiveDates.until > new Date().toISOString().slice(0, 10)
                  ? Date.parse(e.effectiveDates.until)
                  : Infinity,
              ),
            ),
          ),
        ).toISOString(),
        deferredScope: [],
        evidenceRefs: evidence,
        topics: drafts.flatMap((d) => d.topics),
        prerequisiteClaims: drafts.flatMap((d) => d.prerequisiteClaims),
        reducedHardEdges: [],
      };
      try {
        return await approveCurriculum(
          initial,
          async (s) => {
            // One lenient review per module, covering every check in a single call.
            const issues = [];
            const fingerprint = digest(JSON.stringify(s));
            const width = Math.max(1, generationConfig().LLM_CONCURRENCY);
            for (let i = 0; i < s.modules.length; i += width) {
              const results = await Promise.all(
                s.modules
                  .slice(i, i + width)
                  .map((m) =>
                    cachedValue(
                      stageKey + ":review:" + fingerprint + ":" + m.id,
                      z.object({ issues: z.array(issueSchema) }),
                      86400,
                      () => critiqueModule(s, m.id, ctx),
                    ),
                  ),
              );
              issues.push(...results.flatMap((r) => r.issues));
            }
            auditRound += 1;
            await report({
              step: "audit",
              pct: 9 + Math.min(auditRound, 2),
              round: auditRound,
              issues: issues.length,
            });
            return issues;
          },
          async (s, issues, { structural, findings }) => {
            repairRound += 1;
            await report({
              step: "repair",
              pct: 9 + Math.min(auditRound, 2),
              round: repairRound,
              issues: issues.length,
            });
            // Repairs stay on the modules the issues point at. The design is revised only for
            // a structural issue affecting the backward design.
            const scope = repairScope(s, structural, findings);
            const previous = {
              title: s.title,
              summary: s.summary,
              prerequisites: s.prerequisites,
              modules: s.modules,
              capabilities: s.capabilities,
              assessmentSpecs: s.assessmentSpecs,
              courseOutcomes: s.courseOutcomes,
            };
            const revisionKey =
              stageKey + ":repair-v2:" + digest(JSON.stringify([s, issues]));
            const introduction = new Map<string, string>();
            for (const topic of s.topics)
              for (const capability of topic.teachesCapabilityIds)
                if (!introduction.has(capability))
                  introduction.set(capability, topic.moduleId);
            const revised = scope.redesign
              ? await cachedValue(revisionKey, blueprintSchema, 86400, () =>
                  designCurriculum(brief, evidence, ctx, {
                    previous,
                    issues: scope.designIssues,
                    taughtByModule: s.modules.map((m) => ({
                      moduleId: m.id,
                      capabilityIds: s.capabilities
                        .filter((c) => introduction.get(c.id) === m.id)
                        .map((c) => c.id),
                    })),
                  }),
                )
              : previous;
            const targeted = new Set(scope.modules.keys());
            const redraft = new Set(
              scope.redesign
                ? modulesToRedraft(s, revised, targeted)
                : [...targeted],
            );
            const replacements = new Map<
              string,
              Awaited<ReturnType<typeof draftModule>>
            >();
            for (const m of revised.modules)
              if (redraft.has(m.id))
                replacements.set(
                  m.id,
                  await cachedValue(
                    revisionKey + ":" + m.id,
                    moduleDraftSchema,
                    86400,
                    () =>
                      draftModule(
                        brief,
                        revised,
                        m.id,
                        evidence,
                        ctx,
                        inventory([
                          ...s.topics.filter(
                            (t) =>
                              t.moduleId !== m.id &&
                              !replacements.has(t.moduleId),
                          ),
                          ...[...replacements.values()].flatMap(
                            (d) => d.topics,
                          ),
                        ]),
                        {
                          issues: scope.modules.get(m.id) ?? scope.designIssues,
                          topics: s.topics.filter((t) => t.moduleId === m.id),
                        },
                      ),
                  ),
                );
            const replaced = new Set(
              s.topics
                .filter((t) => replacements.has(t.moduleId))
                .map((t) => t.key),
            );
            const topics = revised.modules.flatMap(
              (m) =>
                replacements.get(m.id)?.topics ??
                s.topics.filter((t) => t.moduleId === m.id),
            );
            const keys = new Set(topics.map((t) => t.key));
            return {
              ...s,
              ...revised,
              topics,
              prerequisiteClaims: [
                // Redrafted modules bring their own claims; claims into or out of a dropped
                // topic go with it.
                ...s.prerequisiteClaims.filter(
                  (e) =>
                    !replaced.has(e.to) && keys.has(e.from) && keys.has(e.to),
                ),
                ...[...replacements.values()].flatMap(
                  (d) => d.prerequisiteClaims,
                ),
              ],
            };
          },
          (findings) => {
            // No blocking issue is left: open quality issues and review findings are advisory
            // and are logged with the approved syllabus.
            logger.warn(
              {
                generationId: id,
                findings: findings.length,
                codes: [...new Set(findings.map((f) => f.code))],
              },
              "Curriculum approved with open findings",
            );
          },
        );
      } catch (e) {
        if (!(e instanceof CurriculumRejected)) throw e;
        await getDatabase().generationJob.update({
          where: { id },
          data: { errorMessage: JSON.stringify(e.issues.slice(0, 20)) },
        });
        throw new UnrecoverableError(e.message);
      }
    },
  );
}
