// Both seed commands publish the same offline catalog.
import "@myllabus/config/local-env";
import { closeDatabase } from "@myllabus/db";
import { publishFlagships } from "./publish-flagships.ts";

try {
  const args = process.argv.slice(2);
  await publishFlagships(args[0] === "--flagships" ? args.slice(1) : args);
} finally {
  await closeDatabase();
}
