import { getDatabase as getDatabaseForTutor } from "../index.ts";
import type { Prisma } from "../index.ts";
type Tx = Prisma.TransactionClient;
export function vectorLiteral(values: number[]) {
  if (
    values.length !== 1024 ||
    !values.every(Number.isFinite) ||
    !values.some((n) => n !== 0)
  )
    throw new Error("Invalid embedding");
  return "[" + values.join(",") + "]";
}
async function searchSettings(tx: Tx) {
  await tx.$executeRaw`SET LOCAL hnsw.ef_search = 100`;
  await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = relaxed_order`;
}
export async function nearestCourse(
  tx: Tx,
  values: number[],
  model: string,
  level: string,
  threshold: number,
  policy: {
    compatibilityKey: string;
    language: string;
    seedCompatible: boolean;
    seedCutoff: Date;
  },
) {
  await searchSettings(tx);
  const rows = await tx.$queryRaw<
    { id: string; distance: number }[]
  >`SELECT id, topic_embedding <=> ${vectorLiteral(values)}::vector AS distance FROM courses
 WHERE kind='CANONICAL' AND status='PUBLISHED' AND deleted_at IS NULL AND level=${level}::course_level AND language=${policy.language} AND ((compatibility_key=${policy.compatibilityKey} AND valid_until>now()) OR (${policy.seedCompatible} AND family_key IS NULL AND slug LIKE 'seed-%' AND created_at>${policy.seedCutoff})) AND embedding_model=${model}
 ORDER BY topic_embedding <=> ${vectorLiteral(values)}::vector LIMIT 1`;
  const row = rows[0];
  return row && row.distance <= threshold ? row : undefined;
}
export async function indexSource(
  tx: Tx,
  id: string,
  hash: string,
  values: number[],
  model: string,
  threshold: number,
  /** False for documents whose text does not identify their content (see contentIdentity). */
  comparable: boolean,
) {
  await searchSettings(tx);
  // Only full-text documents are merged, and only into other full-text documents.
  const exact = comparable
    ? await tx.urlCache.findFirst({
        where: {
          contentHash: hash,
          id: { not: id },
          status: "OK",
          contentCompleteness: "FULL_TEXT",
          expiresAt: { gt: new Date() },
          embeddingModel: model,
          duplicateOfId: null,
        },
        orderBy: { createdAt: "asc" },
      })
    : null;
  const rows =
    exact || !comparable
      ? []
      : await tx.$queryRaw<
          { id: string; distance: number }[]
        >`SELECT id, embedding <=> ${vectorLiteral(values)}::vector AS distance FROM url_cache WHERE status='OK' AND content_completeness='FULL_TEXT' AND expires_at > now() AND duplicate_of_id IS NULL AND id <> ${id}::uuid AND embedding_model=${model}
 ORDER BY embedding <=> ${vectorLiteral(values)}::vector LIMIT 1`;
  const row = rows[0];
  const duplicate =
    exact?.id ?? (row && row.distance <= threshold ? row.id : null);
  await tx.$executeRaw`UPDATE url_cache SET duplicate_of_id=${duplicate}::uuid, embedding=${vectorLiteral(values)}::vector, embedding_model=${model}, updated_at=now() WHERE id=${id}::uuid`;
  return duplicate;
}
export async function tutorChunks(
  lessonId: string,
  values: number[],
  model: string,
) {
  const db = getDatabaseForTutor();
  return db.$queryRaw<
    { id: string; text: string }[]
  >`SELECT id,text FROM lesson_chunks WHERE lesson_id=${lessonId}::uuid AND embedding_model=${model} AND embedding IS NOT NULL ORDER BY embedding <=> ${vectorLiteral(values)}::vector LIMIT 6`;
}
export async function indexCourse(
  tx: Tx,
  id: string,
  values: number[],
  model: string,
) {
  await tx.$executeRaw`UPDATE courses SET topic_embedding=${vectorLiteral(values)}::vector, embedding_model=${model}, updated_at=now() WHERE id=${id}::uuid`;
}
export async function indexLesson(
  tx: Tx,
  lessonId: string,
  embedding: number[],
  model: string,
  chunks: number[][],
) {
  await tx.$executeRaw`UPDATE lessons SET embedding=${vectorLiteral(embedding)}::vector, embedding_model=${model}, updated_at=now() WHERE id=${lessonId}::uuid`;
  for (const [ordinal, values] of chunks.entries())
    await tx.$executeRaw`UPDATE lesson_chunks SET embedding=${vectorLiteral(values)}::vector, embedding_model=${model}
      WHERE lesson_id=${lessonId}::uuid AND ordinal=${ordinal}`;
}

/** Lesson embeddings of one course for the given model, for exact in-process matching. */
export async function lessonEmbeddings(
  tx: Tx,
  courseId: string,
  model: string,
) {
  const rows = await tx.$queryRaw<
    { id: string; embedding: string }[]
  >`SELECT id, embedding::text AS embedding FROM lessons WHERE course_id=${courseId}::uuid AND embedding_model=${model} AND embedding IS NOT NULL ORDER BY position`;
  // pgvector's text form, for example "[1,0.5,-2e-05]", is a JSON array of numbers.
  return rows.map((row) => {
    const vector: unknown = JSON.parse(row.embedding);
    if (!isVector(vector)) throw new Error("Invalid stored embedding");
    return { id: row.id, vector };
  });
}
function isVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 1024 &&
    value.every((n: unknown) => typeof n === "number" && Number.isFinite(n))
  );
}

/** Reciprocal rank fusion over bounded verified evidence candidates, using both independent ranks. */
export async function rankEvidence(
  ids: string[],
  query: string,
  values: number[],
  model: string,
) {
  const db = getDatabaseForTutor();
  return db.$queryRaw<{ id: string }[]>`WITH eligible AS (
    SELECT id, embedding, to_tsvector('simple',coalesce(title,'') || ' ' || left(coalesce(content_markdown,''),6000)) AS doc
    FROM url_cache WHERE id=ANY(${ids}::uuid[]) AND status='OK' AND expires_at>now() AND embedding_model=${model} AND duplicate_of_id IS NULL
  ), ranked AS (SELECT id, rank() OVER (ORDER BY ts_rank(doc,plainto_tsquery('simple',${query})) DESC) AS lex,
    rank() OVER (ORDER BY embedding <=> ${vectorLiteral(values)}::vector) AS sem FROM eligible)
  SELECT id FROM ranked ORDER BY 1.0/(60+lex)+1.0/(60+sem) DESC,id LIMIT 4`;
}
