import { z } from "zod";
import { cappedProviders, serviceLabel } from "./provider-caps.ts";
import type { GenerationConfig } from "./generation.ts";

export const dependencyServiceSchema = z.enum([
  ...cappedProviders,
  "postgres",
  "redis",
  "queue",
]);
export const buildDiagnosticSchema = z.object({
  service: dependencyServiceSchema,
  code: z.string().regex(/^(?:HTTP [1-5]\d{2}|[A-Z0-9_]{2,48})$/),
});
export const buildDiagnosticsSchema = z
  .array(buildDiagnosticSchema)
  .max(dependencyServiceSchema.options.length);
export type BuildDiagnostic = z.infer<typeof buildDiagnosticSchema>;
export type DependencyService = BuildDiagnostic["service"];

export function dependencyLabel(
  service: DependencyService,
  c: GenerationConfig,
) {
  if (service === "postgres") return "PostgreSQL database";
  if (service === "queue") return "BullMQ build queue";
  return serviceLabel(service, c);
}

const errorFields = z.object({
  name: z.string().optional(),
  code: z.string().optional(),
  errorCode: z.string().optional(),
  originalCode: z.string().optional(),
  cause: z.unknown(),
});
const connectionCodes =
  /^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EPIPE|EAI_AGAIN)$/;

function parseErrorFields(value: unknown) {
  // Zod's object schema accepts records. Driver errors also put fields on Error instances.
  const record =
    value instanceof Error
      ? {
          name: value.name,
          cause: value.cause,
          code: "code" in value ? value.code : undefined,
          errorCode: "errorCode" in value ? value.errorCode : undefined,
          originalCode:
            "originalCode" in value ? value.originalCode : undefined,
        }
      : value;
  return errorFields.safeParse(record).data;
}

/** Report library codes from known infrastructure errors. Never expose driver messages. */
export function infrastructureFailure(
  error: unknown,
): BuildDiagnostic | undefined {
  const fields = parseErrorFields(error);
  const origin = dependencyOrigin(error);
  const cause = parseErrorFields(fields?.cause);
  const code = fields?.errorCode ?? fields?.code;
  if (
    fields?.name?.startsWith("PrismaClient") ||
    fields?.name === "DriverAdapterError" ||
    origin === "postgres"
  ) {
    const state = cause?.originalCode;
    return {
      service: "postgres",
      code:
        code && /^P\d{4}$/.test(code)
          ? code
          : state && /^[0-9A-Z]{5}$/.test(state)
            ? state
            : "DATABASE_ERROR",
    };
  }
  const message = error instanceof Error ? error.message : "";
  const redisCommandCode =
    message === "Command timed out"
      ? "REDIS_COMMAND_TIMEOUT"
      : message === "Connection is closed."
        ? "REDIS_CONNECTION_CLOSED"
        : undefined;
  if (
    origin === "redis" ||
    (origin === "queue" && code && connectionCodes.test(code)) ||
    redisCommandCode ||
    ["ReplyError", "MaxRetriesPerRequestError", "ParserError"].includes(
      fields?.name ?? "",
    )
  ) {
    const redisCode =
      /^(NOAUTH|WRONGPASS|READONLY|CLUSTERDOWN|LOADING|OOM|BUSY|MISCONF|NOPERM|NOSCRIPT|MOVED|ASK)\b/.exec(
        message,
      )?.[1];
    return {
      service: "redis",
      code:
        redisCode ??
        redisCommandCode ??
        (code && connectionCodes.test(code)
          ? code
          : fields?.name === "MaxRetriesPerRequestError"
            ? "REDIS_RETRY_LIMIT"
            : "REDIS_ERROR"),
    };
  }
  if (
    message === "MISSING_WORKER_LOCK" ||
    (origin === "queue" && message.startsWith("Missing lock for job "))
  )
    return { service: "queue", code: "MISSING_WORKER_LOCK" };
  if (origin === "queue") return { service: "queue", code: "QUEUE_ERROR" };
  return undefined;
}

export function readBuildDiagnostics(value: string | null | undefined) {
  if (!value) return [];
  try {
    return (
      z
        .object({ dependencies: buildDiagnosticsSchema })
        .safeParse(JSON.parse(value)).data?.dependencies ?? []
    );
  } catch {
    return [];
  }
}

// Preserve error classes for provider retry, skip and backoff handling.
const origins = new WeakMap<Error, DependencyService>();

export function dependencyOrigin(
  error: unknown,
): DependencyService | undefined {
  if (!(error instanceof Error)) return undefined;
  return (
    origins.get(error) ??
    (error.cause instanceof Error ? origins.get(error.cause) : undefined)
  );
}

export async function withDependency<T>(
  service: DependencyService,
  run: () => Promise<T> | T,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && !dependencyOrigin(error))
      origins.set(error, service);
    throw error;
  }
}
