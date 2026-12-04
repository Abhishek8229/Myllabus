// The two ways to produce what the suites score. Offline replays recorded model responses and the
// production fixture generators, with no network, database or keys. Live calls the configured
// providers through the production gateway, so budgets and the usage ledger still apply.
import type { Plan, Quiz } from "@myllabus/ai";
import {
  embedTexts,
  fixtureEmbedding,
  fixtureQuiz,
  generateLessonArtifact,
  planCourse,
  rankSources,
} from "@myllabus/ai";
import {
  generationConfig,
  getOptionalDatabaseUrl,
  getOptionalRedisUrl,
} from "@myllabus/config";
import type { Fixture, FixtureCandidate } from "./fixtures.ts";
import { planLessons } from "./fixtures.ts";

export interface QuizSample {
  lesson: string;
  /** Where the quiz came from: a recorded response, the fixture generator or a live model. */
  origin: "recorded" | "fixture-generator" | "live";
  /** The raw model output; suites run it through the production schema and verifier. */
  quiz: unknown;
  source: string;
}

export interface Model {
  mode: "offline" | "live";
  embeddingModel: string;
  /** Cosine distance at or below which a statement skips a lesson for this embedding model. */
  skipThreshold: number;
  plan(fixture: Fixture): Promise<Plan>;
  /** Lesson key to candidate id, as SOURCE_RANK returns it for each module. */
  select(
    fixture: Fixture,
  ): Promise<{ lessonKey: string; candidateId: string }[]>;
  quizzes(fixture: Fixture): Promise<QuizSample[]>;
  embed(texts: string[]): Promise<number[][]>;
}

/**
 * Operating threshold for the offline `fixture/hash-v1` embedder, a hashed bag of words. Its
 * distances are not comparable with a neural model's, so live runs use
 * PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE for the configured model instead.
 */
export const offlineSkipThreshold = 0.6;

function source(fixture: Fixture, lesson: string) {
  return fixture.candidates.find((c) => c.id === fixture.selection[lesson]);
}

function fullTextLessons(fixture: Fixture) {
  return Object.keys(fixture.selection).flatMap((lesson) => {
    const candidate = source(fixture, lesson);
    return candidate?.completeness === "FULL_TEXT"
      ? [{ lesson, candidate }]
      : [];
  });
}

export const offlineModel: Model = {
  mode: "offline",
  embeddingModel: "fixture/hash-v1",
  skipThreshold: offlineSkipThreshold,
  plan: (fixture) => Promise.resolve(fixture.plan),
  select: (fixture) =>
    Promise.resolve(
      Object.entries(fixture.selection).map(([lessonKey, candidateId]) => ({
        lessonKey,
        candidateId,
      })),
    ),
  quizzes(fixture) {
    const recorded = source(fixture, fixture.recordedQuiz.lesson);
    const samples: QuizSample[] = recorded
      ? [
          {
            lesson: fixture.recordedQuiz.lesson,
            origin: "recorded",
            quiz: fixture.recordedQuiz.quiz,
            source: recorded.text,
          },
        ]
      : [];
    for (const { lesson, candidate } of fullTextLessons(fixture))
      samples.push({
        lesson,
        origin: "fixture-generator",
        quiz: fixtureQuiz(candidate.text),
        source: candidate.text,
      });
    return Promise.resolve(samples);
  },
  embed: (texts) => Promise.resolve(texts.map(fixtureEmbedding)),
};

/** Reasons the live model cannot run with the current environment. Empty when it can. */
export function liveRequirements() {
  const missing: string[] = [];
  const c = generationConfig();
  if (c.GENERATION_MODE !== "live") missing.push("GENERATION_MODE=live");
  if (!getOptionalDatabaseUrl())
    missing.push("DATABASE_URL (the usage ledger enforces budgets)");
  if (!getOptionalRedisUrl())
    missing.push("REDIS_URL (live model calls pass the shared provider caps)");
  if (!c.LLM_MODEL_FAST) missing.push("LLM_MODEL_FAST");
  if (!c.LLM_MODEL_SMART) missing.push("LLM_MODEL_SMART");
  const keys = {
    openai: c.OPENAI_API_KEY ? "" : "OPENAI_API_KEY",
    anthropic: c.ANTHROPIC_API_KEY ? "" : "ANTHROPIC_API_KEY",
    google: c.GOOGLE_GENERATIVE_AI_API_KEY
      ? ""
      : "GOOGLE_GENERATIVE_AI_API_KEY",
    "openai-compatible": c.OPENAI_COMPATIBLE_BASE_URL
      ? ""
      : "OPENAI_COMPATIBLE_BASE_URL",
    // Bedrock can use the AWS credential chain, such as an IAM role.
    bedrock: "",
  } as const;
  for (const provider of new Set([c.LLM_PROVIDER, c.EMBEDDING_PROVIDER])) {
    const key = keys[provider];
    if (key) missing.push(key);
  }
  for (const model of [c.LLM_MODEL_FAST, c.LLM_MODEL_SMART])
    if (model && !c.MODEL_PRICES_JSON[c.LLM_PROVIDER + "/" + model])
      missing.push(
        "MODEL_PRICES_JSON entry for " + c.LLM_PROVIDER + "/" + model,
      );
  if (!c.MODEL_PRICES_JSON[c.EMBEDDING_PROVIDER + "/" + c.EMBEDDING_MODEL])
    missing.push(
      "MODEL_PRICES_JSON entry for " +
        c.EMBEDDING_PROVIDER +
        "/" +
        c.EMBEDDING_MODEL,
    );
  return missing;
}

function rankingCandidates(candidates: FixtureCandidate[]) {
  return candidates.map((c) => ({
    candidateId: c.id,
    title: c.title,
    // The worker sends a bounded excerpt of the verified text.
    excerpt: c.text.slice(0, 900),
    minutes: c.minutes,
    sourceType: c.type,
    completeness: c.completeness,
  }));
}

export function liveModel(quizzesPerFixture: number): Model {
  const c = generationConfig();
  // Candidate ids must be UUIDs in the SOURCE_RANK schema, as url_cache ids are in production.
  const uuidFor = (fixture: Fixture, id: string) => {
    const index = fixture.candidates.findIndex(
      (candidate) => candidate.id === id,
    );
    return (
      "00000000-0000-4000-8000-" + (index + 1).toString().padStart(12, "0")
    );
  };
  return {
    mode: "live",
    embeddingModel: c.EMBEDDING_PROVIDER + "/" + c.EMBEDDING_MODEL,
    skipThreshold: c.PRIOR_KNOWLEDGE_SKIP_MAX_DISTANCE,
    plan: (fixture) =>
      planCourse(
        {
          topic: fixture.topic,
          level: fixture.level,
          steerDirection: fixture.steerDirection ?? null,
        },
        {},
      ),
    async select(fixture) {
      const matches: { lessonKey: string; candidateId: string }[] = [];
      const lessons = planLessons(fixture.plan);
      for (const [index] of fixture.plan.modules.entries()) {
        const pool = fixture.candidates.filter(
          (candidate) => candidate.module === index,
        );
        if (!pool.length) continue;
        const ids = new Map(
          pool.map((candidate) => [
            uuidFor(fixture, candidate.id),
            candidate.id,
          ]),
        );
        const ranking = await rankSources(
          lessons
            .filter((l) => l.module === index)
            .map((l) => ({ key: l.key, title: l.title })),
          rankingCandidates(pool).map((r) => ({
            ...r,
            candidateId: uuidFor(fixture, r.candidateId),
          })),
          {},
        );
        for (const match of ranking.matches)
          matches.push({
            lessonKey: match.lessonKey,
            // Unknown ids stay visible so the suite can count them as invalid.
            candidateId:
              ids.get(match.candidateId) ?? "unknown:" + match.candidateId,
          });
      }
      return matches;
    },
    async quizzes(fixture) {
      const lessons = planLessons(fixture.plan);
      const ordered = fullTextLessons(fixture).sort(
        (a, b) =>
          Number(b.lesson === fixture.recordedQuiz.lesson) -
          Number(a.lesson === fixture.recordedQuiz.lesson),
      );
      const samples: QuizSample[] = [];
      for (const { lesson, candidate } of ordered.slice(0, quizzesPerFixture)) {
        const title =
          lessons.find((l) => l.key === lesson)?.title ?? candidate.title;
        let quiz: Quiz | { error: string };
        try {
          // The gateway verifies evidence and rejects links; a rejection counts as a failure.
          quiz = (await generateLessonArtifact(title, candidate.text, {})).quiz;
        } catch (error) {
          quiz = { error: error instanceof Error ? error.message : "UNKNOWN" };
        }
        samples.push({ lesson, origin: "live", quiz, source: candidate.text });
      }
      return samples;
    },
    async embed(texts) {
      const vectors: number[][] = [];
      for (let offset = 0; offset < texts.length; offset += 96)
        vectors.push(
          ...(await embedTexts(texts.slice(offset, offset + 96), {})),
        );
      return vectors;
    },
  };
}
