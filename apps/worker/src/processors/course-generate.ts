import { sourceChunks, embedChunks, embedLesson } from "./embed-batch.ts";
import type { Job } from "bullmq";
import { WaitingChildrenError, UnrecoverableError } from "bullmq";
import { z } from "zod";
import { getDatabase } from "@myllabus/db";
import {
  snapshotSchema,
  projectPlan,
  rankSources,
  rankingSchema,
  generateLessonArtifact,
  lessonArtifactSchema,
  verifyLessonArtifact,
  boundedText,
  BudgetExceeded,
  ModelRequestError,
  ProviderCapExceeded,
} from "@myllabus/ai";
import { approvedSnapshot } from "./curriculum.ts";
import type { Plan, Syllabus } from "@myllabus/ai";
import { generationConfig, withDependency } from "@myllabus/config";
import type { BuildDiagnostic, CappedProvider } from "@myllabus/config";
import {
  cachedEmbedding,
  topicText,
  priorKnowledgeVectors,
  routeSources,
  selectTopicCandidates,
  needsTopicVideoSearch,
  pickSources,
  sessionExpired,
  topicScore,
  noteLlmBudgetExhausted,
} from "@myllabus/core";
import type { TopicRef } from "@myllabus/core";
import type { Candidate, SearchProvider } from "@myllabus/ingest";
import {
  candidateSchema,
  digest,
  normalizeUrl,
  FirecrawlUnavailable,
  ProviderExhausted,
  ReferenceUnavailable,
  searchProviders,
} from "@myllabus/ingest";
import {
  queueFor,
  queueNames,
  cachedValue,
  getRedis,
  generationPayload,
  stagePayload,
  providerStates,
  providerRemaining,
} from "@myllabus/queue";
import type { QueueName } from "@myllabus/queue";
import type { Transport, VerifiedSource } from "./sources.ts";
import { discover, ingest, loadSource } from "./sources.ts";
import {
  dependencyDiagnostic,
  readDependencyFailures,
  rememberDependencyFailure,
} from "./failure.ts";
import { logger } from "../logger.ts";
import {
  failBuild,
  diagnosticFields,
  finishBuild,
  pauseBuild,
  persistSyllabus,
  persistTopicLesson,
  startTopic,
  topicUnavailable,
} from "./assembly.ts";
type Work = Job<unknown, unknown>;
const ttl = 7 * 86400;
const prefix = (id: string) => "generation:" + id + ":";
/** At most 8 candidates are verified per lesson (AGENTS.md section 10). */
const perTopicCandidates = 6;

/** The plan: from the saved build once the syllabus exists, so later sessions never re-plan. */
async function readSnapshot(id: string) {
  const build = await getDatabase().courseBuild.findUniqueOrThrow({
    where: { generationJobId: id },
    select: { plan: true },
  });
  return snapshotSchema.parse(build.plan);
}
interface Task {
  queue: QueueName;
  item: string;
}
async function children(
  parent: Work,
  token: string,
  phase: string,
  tasks: Task[],
) {
  const { generationId } = generationPayload.parse(parent.data);
  const root = prefix(generationId),
    redis = getRedis();
  const key =
    root +
    "scheduled:" +
    phase +
    ":" +
    digest(tasks.map(({ item }) => item).join(","));
  if (!(await redis.exists(key))) {
    for (const task of tasks) {
      const data = stagePayload.parse({ generationId, itemId: task.item });
      await withDependency("queue", () =>
        queueFor(task.queue).add(phase, data, {
          jobId: generationId + "-" + phase + "-" + task.item,
          parent: {
            id: z.string().parse(parent.id),
            queue: parent.queueQualifiedName,
          },
          ignoreDependencyOnFailure: true,
        }),
      );
    }
    await redis.set(key, "1", "EX", ttl);
  }
  if (await withDependency("queue", () => parent.moveToWaitingChildren(token)))
    throw new WaitingChildrenError();
  const values = await withDependency("queue", () =>
    parent.getChildrenValues<unknown>(),
  );
  return tasks.map((t) => {
    const value =
      values[
        queueFor(t.queue).toKey(generationId + "-" + phase + "-" + t.item)
      ];
    return typeof value === "string" ? value : null;
  });
}
type Stage =
  | "PLANNING"
  | "VALIDATING_DAG"
  | "DISCOVERING"
  | "INGESTING"
  | "RANKING"
  | "ASSEMBLING";
async function progress(job: Work, id: string, stage: Stage, pct: number) {
  const changed = await getDatabase().generationJob.updateMany({
    where: { id, status: "RUNNING", progressPct: { lt: pct } },
    data: { stage, progressPct: pct },
  });
  if (changed.count) {
    logger.info({ generationId: id, stage, pct }, "Build progress");
    await withDependency("queue", () => job.updateProgress({ stage, pct }));
    await withDependency("redis", () =>
      getRedis().publish("progress:" + id, JSON.stringify({ stage, pct })),
    );
  }
}
export async function processChild(job: Work, transport?: Transport) {
  const { generationId: id, itemId: item } = stagePayload.parse(job.data);
  if (job.queueName === queueNames.sourceDiscover) {
    const [i, p, lessonIndex, scope = ""] = item.split("-");
    const provider = z.enum(searchProviders).parse(p);
    const snapshot = await readSnapshot(id);
    const module = projectPlan(snapshot).modules[Number(i)];
    if (!module) throw new UnrecoverableError("INVALID_MODULE");
    const lesson = lessonIndex
      ? module.lessons[Number(lessonIndex)]
      : undefined;
    if (lessonIndex && !lesson) throw new UnrecoverableError("INVALID_LESSON");
    const brief =
      lesson && "schemaVersion" in snapshot
        ? snapshot.topics.find((t) => t.key === lesson.key)?.retrieval
        : undefined;
    try {
      return await discover(
        id,
        provider,
        lesson
          ? (brief
              ? [
                  lesson.title,
                  ...brief.queryIntents,
                  ...brief.mustCover,
                  ...lesson.objectives,
                  brief.targetVersion ?? "",
                ]
              : [module.title, lesson.title, ...lesson.objectives]
            )
              .join(" ")
              .slice(0, 300)
          : module.query,
        scope,
        transport,
      );
    } catch (error) {
      if (error instanceof BudgetExceeded && provider === "OPENALEX_SEARCH") {
        await job.log("OpenAlex search skipped due to generation budget");
        return null;
      }
      return skipUnavailableSource(job, error);
    }
  }
  if (job.queueName === queueNames.embedBatch) {
    const source = await loadSource(item);
    await embedChunks(source, id);
    return item;
  }
  if (job.queueName === queueNames.lessonEnrich) {
    const source = await loadSource(item);
    await cachedValue(
      prefix(id) + "lesson:" + item,
      lessonArtifactSchema,
      ttl,
      () =>
        generateLessonArtifact(
          source.title,
          sourceChunks(source.contentMarkdown)[0] ?? "",
          {
            generationJobId: id,
          },
        ),
    );
    return item;
  }
  const serialized = await getRedis().get(prefix(id) + "candidate:" + item);
  const candidate = candidateSchema.parse(JSON.parse(serialized ?? "null"));
  try {
    return await ingest(id, candidate, transport);
  } catch (error) {
    return skipUnavailableSource(job, error);
  }
}
async function skipUnavailableSource(job: Work, error: unknown) {
  if (error instanceof ProviderExhausted) {
    await job.log("Provider daily cap reached: " + error.provider);
    return null;
  }
  if (error instanceof FirecrawlUnavailable) return null;
  if (!(error instanceof ReferenceUnavailable)) throw error;
  await job.log(
    "Reference provider result skipped (status " + String(error.status) + ")",
  );
  return null;
}

const ingestQueues = {
  YOUTUBE_VIDEO: queueNames.ingestYoutube,
  GITHUB_README: queueNames.ingestGithub,
  WEB_ARTICLE: queueNames.ingestWeb,
  DEV_ARTICLE: queueNames.ingestReference,
  STACKEXCHANGE_ANSWER: queueNames.ingestReference,
  OPENALEX_ABSTRACT: queueNames.ingestReference,
  ARXIV_ABSTRACT: queueNames.ingestReference,
  WIKIPEDIA_ARTICLE: queueNames.ingestReference,
} satisfies Record<Candidate["type"], QueueName>;

const searchCaps = {
  YOUTUBE_SEARCH: "youtube",
  GITHUB_SEARCH: "github",
  FIRECRAWL_SEARCH: "firecrawl",
  DEV_SEARCH: "dev",
  STACKEXCHANGE_SEARCH: "stackexchange",
  OPENALEX_SEARCH: "openalex",
  ARXIV_SEARCH: "arxiv",
  WIKIPEDIA_SEARCH: "wikipedia",
} satisfies Record<SearchProvider, CappedProvider>;

/**
 * Search providers this session may use. A provider whose daily cap is spent is skipped; in
 * limited-source mode, failing or throttled providers are skipped too. Firecrawl counts as
 * available while Jina can still take its calls. Cached per session so re-entries agree.
 */
async function usableProviders(id: string, session: number, limited: boolean) {
  return cachedValue(
    prefix(id) + "providers:s" + String(session),
    z.array(z.enum(searchProviders)),
    ttl,
    async () => {
      const states = new Map(
        (await providerStates()).map((s) => [
          s.provider,
          s.state?.state ?? null,
        ]),
      );
      const down = (p: CappedProvider) => {
        const state = states.get(p) ?? null;
        return state === "exhausted" || (limited && state !== null);
      };
      return searchProviders.filter((provider) => {
        const cap = searchCaps[provider];
        return cap === "firecrawl"
          ? !(down("firecrawl") && down("jina"))
          : !down(cap);
      });
    },
  );
}

function moduleSearches(
  route: ReturnType<typeof routeSources>,
  index: number,
  usable: ReadonlySet<SearchProvider>,
) {
  const task = (provider: SearchProvider, scope?: string): Task => ({
    queue: queueNames.sourceDiscover,
    item: [index, provider, ...(scope ? ["", scope] : [])].join("-"),
  });
  return [
    task("YOUTUBE_SEARCH"),
    ...(route.github ? [task("GITHUB_SEARCH")] : []),
    task("FIRECRAWL_SEARCH"),
    task("WIKIPEDIA_SEARCH"),
    ...(route.devTag ? [task("DEV_SEARCH", route.devTag)] : []),
    ...(route.stackSite ? [task("STACKEXCHANGE_SEARCH", route.stackSite)] : []),
    task("OPENALEX_SEARCH"),
    ...(route.arxiv ? [task("ARXIV_SEARCH")] : []),
  ].filter((t) =>
    usable.has(z.enum(searchProviders).parse(t.item.split("-")[1])),
  );
}
async function searchResults(ids: (string | null)[]) {
  const rows = await getDatabase().searchCache.findMany({
    where: { id: { in: ids.filter((x) => x !== null) } },
  });
  const byId = new Map(
    rows.map((r) => [r.id, z.array(candidateSchema).parse(r.resultsJson)]),
  );
  return ids.map((id) => (id ? (byId.get(id) ?? []) : []));
}
/** Keep all discovery batches from this course available to the next rolling assignment. */
async function rollingPool(id: string, ids: (string | null)[]) {
  const key = prefix(id) + "search-results";
  const found = ids.filter((v) => v !== null);
  if (found.length) {
    await getRedis().sadd(key, ...found);
    await getRedis().expire(key, ttl);
  }
  const previous = (await getRedis().smembers(key))
    .sort()
    .filter((v) => !found.includes(v));
  return interleave(await searchResults([...found, ...previous]));
}
/** Round-robin across providers so the topic selection sees a mix of source types. */
function interleave(lists: Candidate[][]) {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, n) =>
    lists.flatMap((list) => (list[n] ? [list[n]] : [])),
  ).flat();
}
async function fetchCandidates(
  job: Work,
  token: string,
  id: string,
  phase: string,
  candidates: Candidate[],
) {
  const urls = new Map(candidates.map((c) => [digest(c.url), c]));
  const fetchTasks: Task[] = [];
  for (const [hash, c] of urls) {
    await getRedis().set(
      prefix(id) + "candidate:" + hash,
      JSON.stringify(c),
      "EX",
      ttl,
    );
    fetchTasks.push({
      item: hash,
      queue: ingestQueues[c.type],
    });
  }
  const sourceIds = await children(job, token, phase, fetchTasks);
  // Within one build, a candidate that failed verification is not offered to later topics.
  const failed = fetchTasks.filter((_, i) => !sourceIds[i]).map((t) => t.item);
  if (failed.length) {
    await getRedis().sadd(prefix(id) + "unverified", ...failed);
    await getRedis().expire(prefix(id) + "unverified", ttl);
  }
  return new Map(fetchTasks.map((t, i) => [t.item, sourceIds[i] ?? null]));
}

const safeUrl = (url: string) => {
  try {
    return normalizeUrl(url);
  } catch {
    return url;
  }
};
/** URLs and verified sources already used by this course's built lessons and alternates. */
async function lockedSources(courseId: string) {
  const db = getDatabase();
  const [lessons, alternates] = await Promise.all([
    db.lesson.findMany({
      where: { courseId },
      select: { sourceUrl: true, urlCacheId: true },
    }),
    db.lessonAlternate.findMany({
      where: { lesson: { courseId } },
      select: { sourceUrl: true, urlCacheId: true },
    }),
  ]);
  const rows = [...lessons, ...alternates];
  return {
    urls: new Set(rows.map((r) => safeUrl(r.sourceUrl))),
    ids: new Set(rows.flatMap((r) => (r.urlCacheId ? [r.urlCacheId] : []))),
  };
}

/** Thrown inside a topic to stop the session cleanly before the next topic starts. */
class PauseSession extends Error {
  readonly diagnostic?: BuildDiagnostic;
  readonly reason: "PROVIDER_EXHAUSTED" | "BUDGET_EXHAUSTED";
  readonly provider: string | null;
  constructor(
    reason: "PROVIDER_EXHAUSTED" | "BUDGET_EXHAUSTED",
    provider: string | null,
    diagnostic?: BuildDiagnostic,
  ) {
    super("PAUSE_SESSION");
    if (diagnostic !== undefined) this.diagnostic = diagnostic;
    this.reason = reason;
    this.provider = provider;
  }
}
/** Model output that can never pass for this topic; the topic is marked unavailable. */
function topicFailure(error: unknown) {
  if (error instanceof z.ZodError) return true;
  if (error instanceof ModelRequestError)
    return (
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status)
    );
  return error instanceof Error && error.message === "MODEL_OUTPUT_LINK";
}
async function essentialExhausted() {
  const states = await providerStates();
  return (
    states.find(
      (s) =>
        (s.provider === "llm" || s.provider === "embeddings") &&
        s.state?.state === "exhausted",
    )?.provider ?? null
  );
}

interface BuildContext {
  job: Work;
  token: string;
  id: string;
  courseId: string;
  session: number;
  plan: Plan;
  curriculum: Syllabus | null;
  topic: string;
  limited: boolean;
}
type TopicRow = Awaited<ReturnType<typeof loadTopics>>[number];
function loadTopics(courseId: string) {
  return getDatabase().courseBuildTopic.findMany({
    where: { courseId },
    orderBy: { position: "asc" },
  });
}

/** The module's discovered candidates: one search per provider, the first time a topic needs them. */
async function modulePool(ctx: BuildContext, moduleIndex: number) {
  const module = ctx.plan.modules[moduleIndex];
  if (!module) throw new UnrecoverableError("INVALID_MODULE");
  const route = routeSources(ctx.topic, module);
  const usable = new Set(
    await usableProviders(ctx.id, ctx.session, ctx.limited),
  );
  const tasks = moduleSearches(route, moduleIndex, usable);
  const ids = await children(
    ctx.job,
    ctx.token,
    "s" + String(ctx.session) + "-msearch-" + String(moduleIndex),
    tasks,
  );
  const permitted = (c: Candidate) =>
    (c.type !== "GITHUB_README" && c.type !== "DEV_ARTICLE") || route.github;
  return {
    route,
    usable,
    permitted,
    pool: (await rollingPool(ctx.id, ids)).filter(permitted),
  };
}

/**
 * Builds one topic: choose candidates from the module pool (plus a targeted backup search when
 * needed), verify them, rank, lock one primary and up to two alternates, embed and save.
 */
async function buildTopic(
  ctx: BuildContext,
  topic: TopicRow,
  waiting: TopicRef[],
) {
  const c = generationConfig();
  const tag = "s" + String(ctx.session) + "-";
  const { pool, usable, permitted } = await modulePool(ctx, topic.moduleIndex);
  const locked = await lockedSources(ctx.courseId);
  const unverified = new Set(
    await getRedis().smembers(prefix(ctx.id) + "unverified"),
  );
  const ref: TopicRef = {
    key: topic.key,
    title: topic.title,
    objectives: topic.objectives,
    retrieval: ctx.curriculum?.topics.find((t) => t.key === topic.key)
      ?.retrieval,
  };
  const select = async (
    candidates: Candidate[],
    exclude = new Set<string>(),
  ) => {
    const known = await getDatabase().urlCache.findMany({
      where: {
        normalizedUrl: { in: candidates.map((c) => safeUrl(c.url)) },
        expiresAt: { gt: new Date() },
        status: "OK",
      },
      select: {
        id: true,
        normalizedUrl: true,
        duplicateOfId: true,
        contentCompleteness: true,
      },
    });
    const canonical = new Map(
      known.map((s) => [
        s.normalizedUrl,
        s.contentCompleteness === "METADATA_ONLY"
          ? s.id
          : (s.duplicateOfId ?? s.id),
      ]),
    );
    const identity = (url: string) =>
      canonical.get(safeUrl(url)) ?? safeUrl(url);
    return selectTopicCandidates(
      candidates.filter((c) => !unverified.has(digest(c.url))),
      ref,
      {
        locked: new Set([...locked.urls, ...locked.ids]),
        waiting,
        max: perTopicCandidates,
        normalize: identity,
        excludeForTopic: exclude,
      },
    );
  };
  let poolNow = pool;
  let offered = await select(poolNow);
  // Backup searches are decided once per topic and session, so re-entries schedule the same work.
  const backups = await cachedValue(
    prefix(ctx.id) + "backups:" + tag + topic.key,
    z.array(z.string()),
    ttl,
    async () => {
      const items: string[] = [];
      const base = String(topic.moduleIndex) + "-";
      if (
        usable.has("YOUTUBE_SEARCH") &&
        needsTopicVideoSearch(offered, {
          searchesLeft: await providerRemaining("youtube", "searches"),
          unitsLeft: await providerRemaining("youtube", "units"),
        })
      )
        items.push(
          base + "YOUTUBE_SEARCH-" + String(topic.lessonIndex) + "-topic",
        );
      if (!offered.length && usable.has("FIRECRAWL_SEARCH"))
        items.push(base + "FIRECRAWL_SEARCH-" + String(topic.lessonIndex));
      return items;
    },
  );
  if (backups.length) {
    const ids = await children(
      ctx.job,
      ctx.token,
      tag + "tsearch-" + String(topic.position),
      backups.map((item) => ({ queue: queueNames.sourceDiscover, item })),
    );
    poolNow = (await rollingPool(ctx.id, ids)).filter(permitted);
    offered = await select(poolNow);
  }
  const choiceSchema = z.array(
    z.object({ candidate: candidateSchema, score: z.number() }),
  );
  const key = prefix(ctx.id) + "choices:" + tag + topic.key;
  offered = await cachedValue(key, choiceSchema, ttl, () =>
    Promise.resolve(offered),
  );
  const verify = async (phase: string, choices: typeof offered) => {
    const lookup = await fetchCandidates(
      ctx.job,
      ctx.token,
      ctx.id,
      tag + phase + "-" + String(topic.position),
      choices.map((o) => o.candidate),
    );
    const verified: { source: VerifiedSource; score: number }[] = [];
    for (const o of choices) {
      const sourceId = lookup.get(digest(o.candidate.url));
      if (!sourceId || locked.ids.has(sourceId)) continue;
      if (verified.some((v) => v.source.id === sourceId)) continue;
      const source = await loadSource(sourceId).catch(
        async (error: unknown) => {
          await rememberDependencyFailure(ctx.id, dependencyDiagnostic(error));
          return null;
        },
      );
      if (!source || locked.urls.has(safeUrl(source.normalizedUrl))) continue;
      verified.push({
        source,
        score: topicScore(
          { ...o.candidate, title: o.candidate.title + " " + source.title },
          ref,
        ),
      });
    }
    return verified;
  };
  const rank = async (
    suffix: string,
    verified: { source: VerifiedSource; score: number }[],
  ) => {
    if (!verified.length) return null;
    const ranking = await cachedValue(
      prefix(ctx.id) +
        "ranking:" +
        tag +
        topic.key +
        suffix +
        digest(verified.map((v) => v.source.id).join(",")),
      rankingSchema,
      ttl,
      () =>
        rankSources(
          [
            {
              key: topic.key,
              title: topic.title,
              objectives: topic.objectives,
              ...(ref.retrieval ? { retrieval: ref.retrieval } : {}),
            },
          ],
          verified.map(({ source: s }) => ({
            candidateId: s.id,
            title: s.title,
            excerpt: boundedText(s.contentMarkdown, 900),
            minutes: s.metadata.minutes,
            sourceType: s.sourceType,
            completeness: s.contentCompleteness,
          })),
          { generationJobId: ctx.id },
        ),
    );
    const eligible = ranking.matches
      .filter((m) => m.lessonKey === topic.key)
      .map((m) => m.candidateId);
    return pickSources(
      eligible,
      ctx.curriculum
        ? verified.filter((v) => eligible.includes(v.source.id))
        : verified,
    );
  };
  const verified = offered.length ? await verify("fetch", offered) : [];
  for (const failed of await getRedis().smembers(prefix(ctx.id) + "unverified"))
    unverified.add(failed);
  const tried = new Set(offered.map((o) => o.candidate.url));
  // Verification can reveal mirrors or disqualify a tentative primary. Solve again across
  // all still-pending slots with canonical cache IDs before the ranker can lock anything.
  let assigned = await select(poolNow);
  const replacement = await cachedValue(
    key + ":replacement",
    choiceSchema,
    ttl,
    () =>
      Promise.resolve(
        assigned
          .filter((o) => !tried.has(o.candidate.url))
          .slice(0, perTopicCandidates - offered.length),
      ),
  );
  if (replacement.length) {
    verified.push(...(await verify("replacement", replacement)));
    for (const o of replacement) tried.add(o.candidate.url);
    assigned = await select(poolNow);
  }
  async function rankAssigned(
    suffix: string,
    choices: typeof assigned,
    checked: typeof verified,
  ) {
    const allowed = await getDatabase().urlCache.findMany({
      where: {
        normalizedUrl: { in: choices.map((o) => safeUrl(o.candidate.url)) },
      },
      select: { id: true, duplicateOfId: true },
    });
    const assignedIds = new Set(allowed.map((r) => r.duplicateOfId ?? r.id));
    return rank(
      suffix,
      checked.filter((v) => assignedIds.has(v.source.id)),
    );
  }
  let picks = await rankAssigned("", assigned, verified);
  // The ranker found nothing suitable: one targeted web search for this topic, then rank again.
  const recoveryItem =
    String(topic.moduleIndex) +
    "-FIRECRAWL_SEARCH-" +
    String(topic.lessonIndex);
  if (
    !picks &&
    usable.has("FIRECRAWL_SEARCH") &&
    !backups.includes(recoveryItem)
  ) {
    const ids = await children(
      ctx.job,
      ctx.token,
      tag + "rsearch-" + String(topic.position),
      [{ queue: queueNames.sourceDiscover, item: recoveryItem }],
    );
    const all = (await rollingPool(ctx.id, ids)).filter(permitted);
    const fresh = await cachedValue(
      key + ":recovery",
      choiceSchema,
      ttl,
      async () => (await select(all, tried)).slice(0, 8 - tried.size),
    );
    if (fresh.length) {
      const checked = await verify("rfetch", fresh);
      picks = await rankAssigned(
        ":recovery",
        await select(all, tried),
        checked,
      );
    }
  }
  if (!picks) return topicUnavailable(topic.id);
  let quiz = null;
  let summary = topic.objectives.join(" ");
  if (
    c.QUIZ_GENERATION_ENABLED &&
    picks.primary.contentCompleteness === "FULL_TEXT"
  ) {
    await children(ctx.job, ctx.token, tag + "quiz-" + String(topic.position), [
      { queue: queueNames.lessonEnrich, item: picks.primary.id },
    ]);
    const stored = await getRedis().get(
      prefix(ctx.id) + "lesson:" + picks.primary.id,
    );
    try {
      if (!stored) throw new Error("QUIZ_UNAVAILABLE");
      const artifact = verifyLessonArtifact(
        lessonArtifactSchema.parse(JSON.parse(stored)),
        sourceChunks(picks.primary.contentMarkdown)[0] ?? "",
      );
      quiz = artifact.quiz;
      summary = artifact.summary;
    } catch {
      // A missing or ungrounded quiz never blocks the lesson.
      await ctx.job.log(
        "Quiz enrichment unavailable for verified source " + picks.primary.id,
      );
    }
  }
  const vectors = await embedLesson(
    [topic.title, ...topic.objectives].join("\n"),
    picks.primary,
    ctx.id,
  );
  await persistTopicLesson(topic.id, ctx.plan, {
    primary: picks.primary,
    alternates: picks.alternates,
    quiz,
    summary,
    ...vectors,
  });
}

/** Runs one topic and converts cap and budget exhaustion into a clean pause. */
async function runTopic(
  ctx: BuildContext,
  topic: TopicRow,
  waiting: TopicRef[],
) {
  try {
    await buildTopic(ctx, topic, waiting);
  } catch (error) {
    if (error instanceof WaitingChildrenError) throw error;
    if (error instanceof ProviderCapExceeded && error.daily)
      throw new PauseSession(
        "PROVIDER_EXHAUSTED",
        error.provider,
        dependencyDiagnostic(error),
      );
    if (error instanceof BudgetExceeded) {
      if (error.scope === "daily") {
        await noteLlmBudgetExhausted();
        throw new PauseSession(
          "PROVIDER_EXHAUSTED",
          "llm",
          dependencyDiagnostic(error),
        );
      }
      throw new PauseSession(
        "BUDGET_EXHAUSTED",
        null,
        dependencyDiagnostic(error),
      );
    }
    if (!topicFailure(error)) throw error;
    await rememberDependencyFailure(ctx.id, dependencyDiagnostic(error));
    await ctx.job.log("Topic " + topic.key + " has no usable source");
    await topicUnavailable(topic.id);
  }
}

async function buildTopics(
  ctx: BuildContext,
): Promise<"complete" | "paused" | "failed" | "skipped"> {
  const db = getDatabase();
  const build = await db.courseBuild.findUniqueOrThrow({
    where: { courseId: ctx.courseId },
  });
  const topics = await loadTopics(ctx.courseId);
  const total = topics.length;
  const done = () =>
    topics.filter((t) => t.status === "READY" || t.status === "UNAVAILABLE")
      .length;
  const pause = async (...args: Parameters<typeof pauseBuild>) =>
    (await pauseBuild(...args)) ? ("paused" as const) : ("skipped" as const);
  for (const topic of topics) {
    if (topic.status === "READY" || topic.status === "UNAVAILABLE") continue;
    if (topic.status === "PENDING") {
      // A topic in progress always finishes; the deadline only stops the next one from starting.
      if (sessionExpired(new Date(), build.sessionDeadlineAt))
        return pause(ctx.id, "SESSION_TIMEOUT");
      const exhausted = await essentialExhausted();
      if (exhausted)
        return pause(ctx.id, "PROVIDER_EXHAUSTED", exhausted, [
          { service: exhausted, code: "PROVIDER_CAP_EXCEEDED" },
        ]);
      await startTopic(topic.id, build.session);
    }
    const waiting = topics
      .filter((t) => t.status === "PENDING" || t.status === "BUILDING")
      .map((t) => ({
        key: t.key,
        title: t.title,
        objectives: t.objectives,
        retrieval: ctx.curriculum?.topics.find((node) => node.key === t.key)
          ?.retrieval,
      }));
    try {
      await runTopic(ctx, topic, waiting);
    } catch (error) {
      if (error instanceof PauseSession) {
        await ctx.job.log(
          "Build paused: " + error.reason + " " + (error.provider ?? ""),
        );
        return pause(
          ctx.id,
          error.reason,
          error.provider,
          error.diagnostic ? [error.diagnostic] : [],
        );
      }
      throw error;
    }
    const after = await db.courseBuildTopic.findUniqueOrThrow({
      where: { id: topic.id },
    });
    topic.status = after.status;
    await progress(
      ctx.job,
      ctx.id,
      "INGESTING",
      Math.min(94, 20 + Math.floor((75 * done()) / total)),
    );
  }
  await progress(ctx.job, ctx.id, "ASSEMBLING", 95);
  const failures = Object.values(
    await withDependency("queue", () => ctx.job.getIgnoredChildrenFailures()),
  );
  const outcome = await finishBuild(
    ctx.id,
    failures.includes("TRANSIENT_PROVIDER_OR_STORAGE_FAILURE")
      ? "SOURCE_VERIFICATION_RETRIES_EXHAUSTED"
      : "NO_VERIFIED_SOURCES",
    topics.some((topic) => topic.status === "READY")
      ? []
      : await readDependencyFailures(ctx.id),
  );
  if (outcome === "failed") await refundFailedGeneration(ctx.id);
  return outcome;
}

export async function processCourse(
  job: Work,
  token: string,
  transport?: Transport,
) {
  const { generationId: id } = generationPayload.parse(job.data);
  const db = getDatabase();
  const record = await db.generationJob.findUniqueOrThrow({ where: { id } });
  if (record.status !== "RUNNING" && record.status !== "QUEUED") return;
  await db.courseRequest.findFirstOrThrow({
    where: { generationJobId: id, resolution: null },
    select: { id: true },
  });
  await db.generationJob.updateMany({
    where: { id, status: "QUEUED" },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
      bullmqJobId: job.id ?? null,
    },
  });
  let build = await db.courseBuild.findUnique({
    where: { generationJobId: id },
  });
  let snapshot: Plan | Syllabus;
  if (!build) {
    await progress(job, id, "PLANNING", 4);
    snapshot = await approvedSnapshot(id, transport, async (step) => {
      logger.info({ generationId: id, ...step }, "Planning step");
      await progress(job, id, "PLANNING", step.pct);
    });
    await progress(job, id, "VALIDATING_DAG", 12);
    const vector = await cachedEmbedding(
      topicText(record.topic, record.level, record.steerDirection),
      { generationJobId: id },
    );
    build = await persistSyllabus(id, snapshot, vector);
    if (!build) return;
  }
  snapshot = snapshotSchema.parse(build.plan);
  const plan = projectPlan(snapshot);
  await progress(job, id, "DISCOVERING", 16);
  // Warm every requester's prior-knowledge vectors so lesson writes never call a provider.
  const learners = await db.courseRequest.findMany({
    where: { courseId: build.courseId, priorKnowledge: { not: null } },
    select: { priorKnowledge: true },
  });
  for (const { priorKnowledge } of learners)
    if (priorKnowledge)
      await priorKnowledgeVectors(priorKnowledge, { generationJobId: id });
  const current = await db.generationJob.findUniqueOrThrow({ where: { id } });
  const outcome = await buildTopics({
    job,
    token,
    id,
    courseId: build.courseId,
    session: build.session,
    plan,
    curriculum: "schemaVersion" in snapshot ? snapshot : null,
    topic: record.topic,
    limited: current.limitedSources,
  });
  await job.updateProgress({ stage: "ASSEMBLING", pct: 100 });
  if (outcome === "complete")
    await getRedis().publish("progress:" + id, "ready");
  if (outcome === "paused")
    await getRedis().publish("progress:" + id, "paused");
}
export async function failCourse(
  id: string,
  code: string,
  diagnostics: readonly BuildDiagnostic[] = [],
) {
  // A long-course build with lessons pauses instead of failing; built lessons stay playable.
  const built = await failBuild(id, code, diagnostics);
  if (built === false) return;
  if (built === null) {
    const db = getDatabase();
    await db.$transaction(
      async (tx) => {
        const job = await tx.generationJob.findUniqueOrThrow({ where: { id } });
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${job.cacheKey},0))`;
        await tx.generationJob.updateMany({
          where: { id, status: { in: ["QUEUED", "RUNNING"] } },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
            errorCode: code,
            ...diagnosticFields(diagnostics),
          },
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
  }
  await refundFailedGeneration(id);
}

export async function refundFailedGeneration(id: string) {
  const db = getDatabase();
  const owner = await db.courseRequest.findFirst({
    where: {
      generationJobId: id,
      resolution: null,
      generationJob: { status: "FAILED" },
    },
    select: { id: true, userId: true, chargedCourseCredit: true },
  });
  if (!owner) return;
  // Release the IP rate-limit slot first. admit("gen") reserves only the IP window (credits
  // replaced the per-user limit) and records that window's key under gen:refund:<id>. The
  // unresolved owner lets maintenance retry this.
  await getRedis().eval(
    "local ip=redis.call('GET',KEYS[1]); if not ip then return 0 end; redis.call('ZREM',ip,ARGV[1]); redis.call('DEL',KEYS[1]); return 1",
    1,
    "gen:refund:" + id,
    id,
  );
  await db.$transaction(
    async (tx) => {
      const data = { resolution: "FAILED", resolvedAt: new Date() } as const;
      const claimed = await tx.courseRequest.updateMany({
        where: { id: owner.id, resolution: null },
        data,
      });
      if (!claimed.count) return;
      if (owner.chargedCourseCredit)
        await tx.user.update({
          where: { id: owner.userId },
          data: { courseCredits: { increment: 1 } },
        });
      await tx.courseRequest.updateMany({
        where: { generationJobId: id, id: { not: owner.id } },
        data,
      });
    },
    { isolationLevel: "ReadCommitted" },
  );
  await getRedis().publish("progress:" + id, "failed");
}
