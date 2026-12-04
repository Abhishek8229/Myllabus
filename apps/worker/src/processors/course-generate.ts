import { sourceChunks, readChunkVectors, embedChunks } from "./embed-batch.ts";
import type { Job } from "bullmq";
import { WaitingChildrenError, UnrecoverableError } from "bullmq";
import { z } from "zod";
import { getDatabase } from "@myllabus/db";
import {
  planCourse,
  planSchema,
  rankSources,
  rankingSchema,
  generateLessonArtifact,
  lessonArtifactSchema,
  verifyLessonArtifact,
  boundedText,
  BudgetExceeded,
} from "@myllabus/ai";
import { generationConfig } from "@myllabus/config";
import {
  planEdges,
  cachedEmbedding,
  topicText,
  priorKnowledgeVectors,
  routeSources,
} from "@myllabus/core";
import type { Candidate, SearchProvider } from "@myllabus/ingest";
import {
  candidateSchema,
  digest,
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
  chargeGeneration,
} from "@myllabus/queue";
import type { QueueName } from "@myllabus/queue";
import type { Transport } from "./sources.ts";
import { discover, ingest, loadSource } from "./sources.ts";
import { assemble } from "./assembly.ts";
import type { Assignment } from "./assembly.ts";
type Work = Job<unknown, unknown>;
const ttl = 7 * 86400;
const prefix = (id: string) => "generation:" + id + ":";
async function outline(id: string) {
  return cachedValue(prefix(id) + "plan", planSchema, ttl, async () => {
    const job = await getDatabase().generationJob.findUniqueOrThrow({
      where: { id },
    });
    const plan = await planCourse(job, { generationJobId: id });
    planEdges(plan);
    return plan;
  });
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
    (phase === "search"
      ? ":" + digest(tasks.map(({ item }) => item).join(","))
      : "");
  if (!(await redis.exists(key))) {
    for (const task of tasks) {
      const data = stagePayload.parse({ generationId, itemId: task.item });
      await queueFor(task.queue).add(phase, data, {
        jobId: generationId + "-" + phase + "-" + task.item,
        parent: {
          id: z.string().parse(parent.id),
          queue: parent.queueQualifiedName,
        },
        ignoreDependencyOnFailure: true,
      });
    }
    await redis.set(key, "1", "EX", ttl);
  }
  if (await parent.moveToWaitingChildren(token))
    throw new WaitingChildrenError();
  const values = await parent.getChildrenValues<unknown>();
  return tasks.map((t) => {
    const value =
      values[
        queueFor(t.queue).toKey(generationId + "-" + phase + "-" + t.item)
      ];
    return typeof value === "string" ? value : null;
  });
}
async function progress(
  job: Work,
  id: string,
  stage:
    | "PLANNING"
    | "VALIDATING_DAG"
    | "DISCOVERING"
    | "INGESTING"
    | "RANKING"
    | "ASSEMBLING",
  pct: number,
) {
  const changed = await getDatabase().generationJob.updateMany({
    where: { id, status: "RUNNING", progressPct: { lt: pct } },
    data: { stage, progressPct: pct },
  });
  if (changed.count) {
    await job.updateProgress({ stage, pct });
    await getRedis().publish("progress:" + id, JSON.stringify({ stage, pct }));
  }
}
export async function processChild(job: Work, transport?: Transport) {
  const { generationId: id, itemId: item } = stagePayload.parse(job.data);
  if (job.queueName === queueNames.sourceDiscover) {
    const [i, p, lessonIndex, scope = ""] = item.split("-");
    const provider = z.enum(searchProviders).parse(p);
    const module = (await outline(id)).modules[Number(i)];
    if (!module) throw new UnrecoverableError("INVALID_MODULE");
    const lesson = lessonIndex
      ? module.lessons[Number(lessonIndex)]
      : undefined;
    if (lessonIndex && !lesson) throw new UnrecoverableError("INVALID_LESSON");
    try {
      return await discover(
        id,
        provider,
        lesson
          ? [module.title, lesson.title, ...lesson.objectives]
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
      return skipUnavailableReference(job, error);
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
    return skipUnavailableReference(job, error);
  }
}
async function skipUnavailableReference(job: Work, error: unknown) {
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

function moduleSearches(route: ReturnType<typeof routeSources>, index: number) {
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
  ];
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
  await progress(job, id, "INGESTING", 40);
  const sourceIds = await children(job, token, phase, fetchTasks);
  const lookup = new Map(fetchTasks.map((t, i) => [t.item, sourceIds[i]]));
  const sources = await Promise.all(
    [...new Set(sourceIds.filter((s) => s !== null))].map(loadSource),
  );
  return { sources, lookup };
}
export async function processCourse(job: Work, token: string) {
  const { generationId: id } = generationPayload.parse(job.data);
  const db = getDatabase();
  const record = await db.generationJob.findUniqueOrThrow({ where: { id } });
  if (record.status !== "RUNNING" && record.status !== "QUEUED") return;
  const owner = await db.courseRequest.findFirstOrThrow({
    where: { generationJobId: id, resolution: null },
    select: { userId: true },
  });
  // Before Stage 4 the worker admitted generations after enqueue.
  if (
    record.status === "QUEUED" &&
    !record.bullmqJobId &&
    !(await chargeGeneration(
      owner.userId,
      id,
      generationConfig().LIMIT_COURSE_GENERATIONS_PER_DAY,
    ))
  )
    throw new UnrecoverableError("GENERATION_QUOTA");
  await db.generationJob.updateMany({
    where: { id, status: "QUEUED" },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
      bullmqJobId: job.id ?? null,
    },
  });
  await progress(job, id, "PLANNING", 4);
  const plan = await outline(id);
  await progress(job, id, "VALIDATING_DAG", 12);
  const routes = plan.modules.map((module) =>
    routeSources(record.topic, module),
  );
  const searchGroups = routes.map(moduleSearches);
  const searches = searchGroups.flat();
  await progress(job, id, "DISCOVERING", 20);
  const searchIds = await children(job, token, "search", searches);
  const rows = await db.searchCache.findMany({
    where: { id: { in: searchIds.filter((x) => x !== null) } },
  });
  const byId = new Map(
    rows.map((r) => [r.id, z.array(candidateSchema).parse(r.resultsJson)]),
  );
  const searchByItem = new Map(
    searches.map(({ item }, i) => [item, searchIds[i]]),
  );
  const permitted = (candidate: Candidate, moduleIndex: number) =>
    candidate.type !== "GITHUB_README" || routes[moduleIndex]?.github === true;
  const byModule = plan.modules.map((module, i) => {
    const lists = (searchGroups[i] ?? []).map(({ item }) =>
      (byId.get(searchByItem.get(item) ?? "") ?? []).filter((candidate) =>
        permitted(candidate, i),
      ),
    );
    // Interleave providers before applying the candidate cap.
    return Array.from({ length: 8 }, (__, n) =>
      lists.flatMap((list) => (list[n] ? [list[n]] : [])),
    )
      .flat()
      .slice(0, Math.min(8, 4 * module.lessons.length));
  });
  const initial = await fetchCandidates(
    job,
    token,
    id,
    "fetch",
    byModule.flat(),
  );
  const assignments = new Map<string, Assignment>();
  const used = new Set<string>();
  await progress(job, id, "RANKING", 70);
  async function assign(
    lessons: (typeof plan.modules)[number]["lessons"],
    options: Candidate[],
    { sources, lookup }: Awaited<ReturnType<typeof fetchCandidates>>,
    cacheKey: string,
  ) {
    const available = new Set(
      options
        .map((c) => lookup.get(digest(c.url)))
        .filter((s) => typeof s === "string" && !used.has(s)),
    );
    const candidates = sources
      .filter((s) => available.has(s.id))
      .map((s) => ({
        candidateId: s.id,
        title: s.title,
        excerpt: boundedText(s.contentMarkdown, 900),
        minutes: s.metadata.minutes,
        sourceType: s.sourceType,
        completeness: s.contentCompleteness,
      }));
    if (!candidates.length) return;
    const ranking = await cachedValue(cacheKey, rankingSchema, ttl, () =>
      rankSources(lessons, candidates, { generationJobId: id }),
    );
    for (const match of ranking.matches) {
      const source = sources.find((s) => s.id === match.candidateId);
      if (
        !source ||
        !available.has(source.id) ||
        used.has(source.id) ||
        assignments.has(match.lessonKey)
      )
        continue;
      const lesson = lessons.find((l) => l.key === match.lessonKey);
      if (!lesson) continue;
      used.add(source.id);
      const embedding = await cachedEmbedding(
        [lesson.title, ...lesson.objectives].join("\n"),
        { generationJobId: id },
      );
      assignments.set(match.lessonKey, {
        source,
        quiz: null,
        summary: lesson.objectives.join(" "),
        chunks: [],
        embedding,
      });
    }
  }
  for (const [i, m] of plan.modules.entries())
    await assign(
      m.lessons,
      byModule[i] ?? [],
      initial,
      prefix(id) + "ranking:" + i.toString(),
    );
  const count = plan.modules.reduce((n, m) => n + m.lessons.length, 0);
  const minimum = Math.max(5, Math.ceil(count * 0.7));
  let verifiedCount = initial.sources.length;
  if (assignments.size < minimum) {
    // Only uncovered lessons get a second, lesson-specific web search. Keep their
    // independent BullMQ retries, provider admission and verification on the normal queues.
    const missing = plan.modules.flatMap((m, i) =>
      m.lessons.flatMap((lesson, j) =>
        assignments.has(lesson.key)
          ? []
          : [
              {
                lesson,
                moduleIndex: i,
                item: [i, "FIRECRAWL_SEARCH", j].join("-"),
                // Share module discovery cost across its lessons and keep total
                // verification fan-out within eight candidates per planned lesson.
                remaining:
                  8 - Math.ceil((byModule[i]?.length ?? 0) / m.lessons.length),
              },
            ],
      ),
    );
    const ids = await children(
      job,
      token,
      "lesson-search",
      missing.map(({ item }) => ({ queue: queueNames.sourceDiscover, item })),
    );
    const results = await db.searchCache.findMany({
      where: { id: { in: ids.filter((id) => id !== null) } },
    });
    const options = new Map(
      results.map((row) => [
        row.id,
        z.array(candidateSchema).max(8).parse(row.resultsJson),
      ]),
    );
    const lists = missing.map(({ remaining, moduleIndex }, i) =>
      (options.get(ids[i] ?? "") ?? [])
        .filter((candidate) => permitted(candidate, moduleIndex))
        .slice(0, remaining),
    );
    const recovered = await fetchCandidates(
      job,
      token,
      id,
      "lesson-fetch",
      lists.flat(),
    );
    verifiedCount = new Set(
      [...initial.sources, ...recovered.sources].map((s) => s.id),
    ).size;
    for (const [i, { lesson }] of missing.entries())
      await assign(
        [lesson],
        lists[i] ?? [],
        recovered,
        prefix(id) + "lesson-ranking:" + lesson.key,
      );
  }
  if (assignments.size < minimum) {
    const failures = Object.values(await job.getIgnoredChildrenFailures());
    await job.log(
      `Coverage: ${assignments.size}/${count} lessons, ${verifiedCount} verified sources, ${failures.length} failed dependencies`,
    );
    if (failures.includes("TRANSIENT_PROVIDER_OR_STORAGE_FAILURE"))
      throw new UnrecoverableError("SOURCE_VERIFICATION_RETRIES_EXHAUSTED");
    throw new UnrecoverableError(
      verifiedCount ? "INSUFFICIENT_SOURCE_COVERAGE" : "NO_VERIFIED_SOURCES",
    );
  }
  const enrichment = [...assignments.values()]
    .filter((a) => a.source.contentCompleteness === "FULL_TEXT")
    .map((a) => ({ queue: queueNames.lessonEnrich, item: a.source.id }));
  await children(job, token, "quiz", enrichment);
  await children(
    job,
    token,
    "embed",
    [...assignments.values()].map(({ source }) => ({
      queue: queueNames.embedBatch,
      item: source.id,
    })),
  );
  for (const a of assignments.values())
    a.chunks = await readChunkVectors(a.source);
  for (const a of assignments.values())
    if (a.source.contentCompleteness === "FULL_TEXT") {
      const stored = await getRedis().get(prefix(id) + "lesson:" + a.source.id);
      if (!stored) {
        await job.log(
          "Quiz enrichment unavailable for verified source " + a.source.id,
        );
        continue;
      }
      const artifact = verifyLessonArtifact(
        lessonArtifactSchema.parse(JSON.parse(stored)),
        a.chunks[0]?.text ?? "",
      );
      a.quiz = artifact.quiz;
      a.summary = artifact.summary;
    }
  const vector = await cachedEmbedding(
    topicText(record.topic, record.level, record.steerDirection),
    { generationJobId: id },
  );
  // Make sure every requester's prior-knowledge vectors are cached before assembly, which
  // applies the skips inside its transaction without calling a provider.
  const learners = await db.courseRequest.findMany({
    where: { generationJobId: id, priorKnowledge: { not: null } },
    select: { priorKnowledge: true },
  });
  for (const { priorKnowledge } of learners)
    if (priorKnowledge)
      await priorKnowledgeVectors(priorKnowledge, { generationJobId: id });
  await progress(job, id, "ASSEMBLING", 95);
  await assemble(id, plan, assignments, vector);
  await job.updateProgress({ stage: "ASSEMBLING", pct: 100 });
  await getRedis().publish("progress:" + id, "ready");
}
export async function failCourse(id: string, code: string) {
  const db = getDatabase();
  await db.$transaction(
    async (tx) => {
      const job = await tx.generationJob.findUniqueOrThrow({ where: { id } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${job.cacheKey},0))`;
      await tx.generationJob.updateMany({
        where: { id, status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "FAILED", finishedAt: new Date(), errorCode: code },
      });
    },
    { isolationLevel: "ReadCommitted" },
  );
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
    select: { userId: true },
  });
  if (!owner) return;
  // Keep the unresolved owner until the idempotent Redis refund succeeds. Maintenance can replay it.
  await getRedis().eval(
    "local ip=redis.call('GET',KEYS[2]); if ip then redis.call('ZREM',ip,ARGV[1]);redis.call('DEL',KEYS[2]) end;return redis.call('ZREM',KEYS[1],ARGV[1])",
    2,
    "gen:user:" + owner.userId,
    "gen:refund:" + id,
    id,
  );
  await db.courseRequest.updateMany({
    where: { generationJobId: id },
    data: { resolution: "FAILED", resolvedAt: new Date() },
  });
  await getRedis().publish("progress:" + id, "failed");
}
