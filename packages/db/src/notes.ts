import type { Prisma } from "./index.ts";
interface Note {
  markdown: string;
  updatedAt: Date;
}
export async function findPersonalNote(
  tx: Prisma.TransactionClient,
  user: string,
  lesson: string,
) {
  const [note] = await tx.$queryRaw<
    Note[]
  >`SELECT markdown,updated_at AS "updatedAt" FROM x_personal_lesson_notes WHERE user_id=${user} AND lesson_id=${lesson}::uuid`;
  return note;
}
export async function putPersonalNote(
  tx: Prisma.TransactionClient,
  user: string,
  lesson: string,
  markdown: string,
) {
  const [note] = await tx.$queryRaw<
    Note[]
  >`INSERT INTO x_personal_lesson_notes(user_id,lesson_id,markdown) VALUES (${user},${lesson}::uuid,${markdown})
 ON CONFLICT(user_id,lesson_id) DO UPDATE SET markdown=EXCLUDED.markdown,updated_at=now()
 RETURNING markdown,updated_at AS "updatedAt"`;
  if (!note) throw new Error("Notes write returned no record");
  return note;
}
export async function deletePersonalNote(
  tx: Prisma.TransactionClient,
  user: string,
  lesson: string,
) {
  await tx.$executeRaw`DELETE FROM x_personal_lesson_notes WHERE user_id=${user} AND lesson_id=${lesson}::uuid`;
}
