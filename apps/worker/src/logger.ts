import { getRuntimeConfig } from "@myllabus/config";
import pino from "pino";

const { LOG_LEVEL, NODE_ENV } = getRuntimeConfig();

/** The worker's JSON logger on stdout. Silent under the test runner so suites stay readable. */
export const logger = pino({
  level: NODE_ENV === "test" ? "silent" : LOG_LEVEL,
  redact: [
    "*.apiKey",
    "*.token",
    "authorization",
    "cookie",
    "FIRECRAWL_API_KEYS",
  ],
});
