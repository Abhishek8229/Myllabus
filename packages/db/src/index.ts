import { getDatabaseUrl } from "@myllabus/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.ts";

export type {
  PaymentOrder,
  Prisma,
  SourceType,
} from "./generated/prisma/client.ts";
export {
  findPersonalNote,
  putPersonalNote,
  deletePersonalNote,
} from "./notes.ts";
export { copyCurriculum } from "./vector/fork.ts";

let database: PrismaClient | undefined;

export function createDatabase(connectionString = getDatabaseUrl()) {
  const adapter = new PrismaPg({
    connectionString,
    connectionTimeoutMillis: 2_000,
  });
  return new PrismaClient({ adapter });
}

export function getDatabase() {
  database ??= createDatabase();
  return database;
}

export async function pingDatabase() {
  await getDatabase().$queryRaw`SELECT 1`;
}

export async function closeDatabase() {
  await database?.$disconnect();
  database = undefined;
}
export {
  indexCourse,
  tutorChunks,
  indexSource,
  indexLesson,
  lessonEmbeddings,
  nearestCourse,
  rankEvidence,
} from "./vector/generation.ts";
