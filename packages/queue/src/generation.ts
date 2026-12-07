import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { z } from "zod";
import { getRedisUrl, withDependency } from "@myllabus/config";
import { getRedis } from "./index.ts";
import { queueNames } from "./names.ts";
export { queueNames };
export type QueueName = (typeof queueNames)[keyof typeof queueNames];
export const generationPayload = z.object({ generationId: z.uuid() });
export const stagePayload = generationPayload.extend({
  itemId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
});
export const options = {
  attempts: 5,
  keepLogs: 20,
  backoff: { type: "exponential", delay: 1000, jitter: 0.5 },
  removeOnComplete: { age: 86400, count: 10000 },
  removeOnFail: { age: 604800, count: 5000 },
};
const queues = new Map<QueueName, Queue>();
export function queueFor(name: QueueName) {
  const existing = queues.get(name);
  if (existing) return existing;
  const queue = new Queue(name, {
    connection: getRedis(),
    defaultJobOptions: options,
  });
  queues.set(name, queue);
  return queue;
}
export function workerConnection() {
  return new Redis(getRedisUrl(), { maxRetriesPerRequest: null });
}
/** BullMQ ID of a generation's parent job. Resumed sessions get a new ID (session 2 onward). */
export function generationJobId(generationId: string, session = 1) {
  return (
    "course-generate-" +
    generationId +
    (session > 1 ? "-s" + String(session) : "")
  );
}
export async function enqueueGeneration(generationId: string, session = 1) {
  await queueFor(queueNames.courseGenerate).add(
    "generate",
    generationPayload.parse({ generationId }),
    { jobId: generationJobId(generationId, session) },
  );
}
export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close()));
  queues.clear();
}
export async function cachedValue<T>(
  key: string,
  schema: z.ZodType<T>,
  ttlSeconds: number,
  load: () => Promise<T>,
) {
  const encoded = await withDependency("redis", () => getRedis().get(key));
  if (encoded !== null) return schema.parse(JSON.parse(encoded));
  const value = schema.parse(await load());
  await withDependency("redis", () =>
    getRedis().set(key, JSON.stringify(value), "EX", ttlSeconds),
  );
  return value;
}
