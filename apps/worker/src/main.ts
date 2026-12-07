import { getRuntimeConfig } from "@myllabus/config";
import { checkReadiness } from "@myllabus/core";
import { closeDatabase } from "@myllabus/db";
import { closeRedis } from "@myllabus/queue";
import { createServer } from "node:http";
import { logger } from "./logger.ts";
import { startGenerationWorkers } from "./processors/workers.ts";

const { PORT, WORKER_PORT } = getRuntimeConfig();
const port = WORKER_PORT ?? PORT;
const workers = startGenerationWorkers(() => {
  logger.warn("Generation worker connection unavailable");
});
// Settles to null when startup failed, so shutdown does not rethrow the startup error.
const stopWorkers = workers.catch((err: unknown) => {
  logger.error({ err }, "Generation worker startup failed");
  process.exitCode = 1;
  shutdown();
  return null;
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
    const stop = await stopWorkers;
    if (stop) await stop();
  } finally {
    closeRedis();
    await closeDatabase();
  }
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  // The callback also runs (with ERR_SERVER_NOT_RUNNING) if the server never started.
  server.close(() => {
    void closeResources().catch((err: unknown) => {
      logger.error({ err }, "Worker shutdown failed");
      process.exitCode = 1;
    });
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
server.on("error", (err) => {
  logger.error({ err }, "Worker health server failed");
  process.exitCode = 1;
  shutdown();
});
server.listen(port, "0.0.0.0", () => {
  logger.info({ port }, "Worker health server listening");
});
