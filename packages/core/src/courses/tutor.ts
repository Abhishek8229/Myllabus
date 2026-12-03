import { z } from "zod";
import { getDatabase, tutorChunks } from "@myllabus/db";
import { tutorReply, vectorModelName } from "@myllabus/ai";
import { cachedEmbedding } from "../intake/generate.ts";
import { admit, AccessError, readable, lessonId } from "./access.ts";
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
    select: { objectives: true, courseId: true },
  });
  if (!lesson) throw new AccessError(404, "NOT_FOUND");
  await admit("tutor", actor, ip);
  return async () => {
    const vector = await cachedEmbedding(message, { userId: actor });
    const chunks = await tutorChunks(id, vector, vectorModelName());
    const history = await db.tutorMessage.findMany({
      where: { thread: { lessonId: id, userId: actor } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { role: true, content: true },
    });
    const reply = await tutorReply(
      message,
      lesson.objectives,
      chunks,
      history.reverse(),
      actor,
    );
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
