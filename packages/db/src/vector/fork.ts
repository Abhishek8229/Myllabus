import { uuidv7 } from "uuidv7";
import type { Prisma } from "../index.ts";
// Copy pinned content, including unsupported pgvector fields. No learner tables participate.
export async function copyCurriculum(
  tx: Prisma.TransactionClient,
  source: string,
  target: string,
) {
  const [modules, lessons, links, chunks] = await Promise.all([
    tx.module.findMany({ where: { courseId: source }, select: { id: true } }),
    tx.lesson.findMany({ where: { courseId: source }, select: { id: true } }),
    tx.practiceLink.findMany({
      where: { lesson: { courseId: source } },
      select: { id: true },
    }),
    tx.lessonChunk.findMany({
      where: { lesson: { courseId: source } },
      select: { id: true },
    }),
  ]);
  const ids = JSON.stringify(
    Object.fromEntries(
      [...modules, ...lessons, ...links, ...chunks].map(({ id }) => [
        id,
        uuidv7(),
      ]),
    ),
  );
  await tx.$executeRaw`UPDATE courses t SET topic_embedding=s.topic_embedding,embedding_model=s.embedding_model,updated_at=now() FROM courses s WHERE s.id=${source}::uuid AND t.id=${target}::uuid`;
  await tx.$executeRaw`INSERT INTO modules SELECT (jsonb_populate_record(m,jsonb_build_object('id',${ids}::jsonb->>m.id::text,'course_id',${target}::uuid,'created_at',now(),'updated_at',now()))).* FROM modules m WHERE course_id=${source}::uuid`;
  await tx.$executeRaw`INSERT INTO lessons SELECT (jsonb_populate_record(l,jsonb_build_object('id',${ids}::jsonb->>l.id::text,'module_id',${ids}::jsonb->>l.module_id::text,'course_id',${target}::uuid,'created_at',now(),'updated_at',now()))).* FROM lessons l WHERE course_id=${source}::uuid`;
  await tx.$executeRaw`INSERT INTO lesson_alternates SELECT (jsonb_populate_record(a,jsonb_build_object('lesson_id',${ids}::jsonb->>a.lesson_id::text,'created_at',now()))).* FROM lesson_alternates a JOIN lessons l ON l.id=a.lesson_id WHERE l.course_id=${source}::uuid`;
  await tx.$executeRaw`INSERT INTO practice_links SELECT (jsonb_populate_record(p,jsonb_build_object('id',${ids}::jsonb->>p.id::text,'lesson_id',${ids}::jsonb->>p.lesson_id::text,'created_at',now()))).* FROM practice_links p JOIN lessons l ON l.id=p.lesson_id WHERE l.course_id=${source}::uuid`;
  await tx.$executeRaw`INSERT INTO lesson_chunks SELECT (jsonb_populate_record(c,jsonb_build_object('id',${ids}::jsonb->>c.id::text,'lesson_id',${ids}::jsonb->>c.lesson_id::text,'created_at',now()))).* FROM lesson_chunks c JOIN lessons l ON l.id=c.lesson_id WHERE l.course_id=${source}::uuid`;
  await tx.$executeRaw`INSERT INTO skill_tree_edges(course_id,from_lesson_id,to_lesson_id) SELECT ${target}::uuid,(${ids}::jsonb->>from_lesson_id::text)::uuid,(${ids}::jsonb->>to_lesson_id::text)::uuid FROM skill_tree_edges WHERE course_id=${source}::uuid`;
}
