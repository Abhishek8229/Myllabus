import { z } from "zod";
import { admit } from "@myllabus/queue";
import { getDatabase, tutorChunks } from "@myllabus/db";
import { tutorReply, vectorModelName } from "@myllabus/ai";
import { cachedEmbedding } from "../intake/generate.ts";
import { assertNoAbuseCooldown, guardField } from "../guard/screen.ts";
import { AccessError, readable, lessonId } from "./access.ts";
import { spendBalance } from "../progress/balances.ts";
import { curatedArtifactModel } from "./curated.ts";

async function lessonContext(
  id: string,
  message: string,
  actor: string,
  curated: boolean,
) {
  if (curated)
    return getDatabase().$queryRaw<{ id: string; text: string }[]>`
      SELECT id, text FROM lesson_chunks WHERE lesson_id=${id}::uuid
      ORDER BY ts_rank(to_tsvector('english', text), plainto_tsquery('english', ${message})) DESC,
        ordinal LIMIT 6
    `;
  const vector = await cachedEmbedding(message, { userId: actor });
  return tutorChunks(id, vector, vectorModelName());
}

/** The server's own words for an off-topic turn; the model's answer text is not shown. */
export function offTopicReply(objectives: string[]) {
  const focus = objectives[0];
  return (
    "I can only help with this lesson" +
    (focus ? ": " + focus.replace(/[.\s]+$/, "") : "") +
    ". Ask about its ideas, examples or source."
  );
}

/**
 * Admits one tutor turn. Order: parse and cap the message, verify the lesson from the database,
 * check the abuse cooldown, run the input rules, and only then charge the tutor limit. A refused
 * message costs no tutor message.
 */
export async function prepareTutor(
  actor: string,
  id: string,
  input: unknown,
  ip: string,
) {
  const db = getDatabase();
  const parsed = z
    .strictObject({ message: z.string().trim().min(1).max(1500) })
    .safeParse(input);
  if (!parsed.success) throw new AccessError(422, "INVALID_MESSAGE");
  const message = parsed.data.message;
  const where = { id: lessonId(id), course: readable(actor) };
  const lesson = await db.lesson.findFirst({
    where,
    select: { objectives: true, courseId: true, aiNotesModel: true },
  });
  if (!lesson) throw new AccessError(404, "NOT_FOUND");
  const who = { actor, ip };
  await assertNoAbuseCooldown(who);
  await guardField("tutorMessage", message, who, {
    classifier: false,
    submitted: true,
  });
  await db.$transaction(
    async (tx) => {
      if (await spendBalance(tx, actor, "tutorMessages"))
        await admit("tutor", actor, ip);
    },
    { isolationLevel: "ReadCommitted" },
  );
  return async () => {
    const chunks = await lessonContext(
      id,
      message,
      actor,
      lesson.aiNotesModel === curatedArtifactModel,
    );
    const history = await db.tutorMessage.findMany({
      where: { thread: { lessonId: id, userId: actor } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { role: true, content: true },
    });
    const model = await tutorReply(
      message,
      lesson.objectives,
      chunks,
      history.reverse(),
      actor,
    );
    const reply = model.onTopic
      ? { answer: model.answer, citations: model.citations, onTopic: true }
      : {
          answer: offTopicReply(lesson.objectives),
          citations: [],
          onTopic: false,
        };
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM courses WHERE id=${lesson.courseId}::uuid FOR SHARE`;
        if (!(await tx.lesson.findFirst({ where, select: { id: true } })))
          throw new AccessError(404, "NOT_FOUND");
        const thread = await tx.tutorThread.upsert({
          where: { userId_lessonId: { userId: actor, lessonId: id } },
          create: { userId: actor, lessonId: id },
          update: { updatedAt: new Date() },
        });
        await tx.tutorMessage.createMany({
          data: [
            { threadId: thread.id, role: "USER", content: message },
            {
              threadId: thread.id,
              role: "ASSISTANT",
              content: reply.answer,
              citedChunkIds: reply.citations,
            },
          ],
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
    return reply;
  };
}
