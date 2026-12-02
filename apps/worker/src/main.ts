import { getRuntimeConfig } from "@myllabus/config";
import { checkReadiness } from "@myllabus/core";
import { closeDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { createServer } from "node:http";
import pino from "pino";
import { startGenerationWorkers } from "./processors/workers.ts";

const { PORT, WORKER_PORT, LOG_LEVEL } = getRuntimeConfig();
const port = WORKER_PORT ?? PORT;
const logger = pino({
  level: LOG_LEVEL,
  redact: [
    "*.apiKey",
    "*.token",
    "authorization",
    "cookie",
    "FIRECRAWL_API_KEYS",
  ],
});
const workers = startGenerationWorkers(() => {
  logger.warn("Generation worker connection unavailable");
});
void workers.catch(() => {
  logger.error("Generation worker startup failed");
  shutdown();
  process.exitCode = 1;
});

const server = createServer((request, response) => {
  response.setHeader("Content-Type", "application/json");
  if (request.method === "GET" && request.url === "/health") {
    response.end(JSON.stringify({ status: "ok" }));
  } else if (request.method === "GET" && request.url === "/ready") {
    void checkReadiness()
      .catch(() => false)
      .then((ready) => {
        response.statusCode = ready ? 200 : 503;
        response.end(
          JSON.stringify({ status: ready ? "ready" : "unavailable" }),
        );
      });
  } else {
    response.statusCode = 404;
    response.end(JSON.stringify({ status: "not found" }));
  }
});

async function closeResources() {
  try {
    const stop = await workers;
    await stop();
  } finally {
    closeRedis();
    await closeDatabase();
  }
}

function shutdown() {
  server.close(() => {
    void closeResources().catch(() => {
      logger.error("Worker shutdown failed");
      process.exitCode = 1;
    });
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
server.on("error", (error) => {
  logger.error({ error }, "Worker health server failed");
  process.exitCode = 1;
  shutdown();
});
server.listen(port, "0.0.0.0", () => {
  logger.info({ port }, "Worker health server listening");
});
