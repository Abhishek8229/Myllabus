// `pnpm db:seed` (prisma db seed, configured in prisma.config.ts) runs this file.
// It writes the starter catalog in prisma/seed/courses.ts so the landing page and /explore have
// courses on a fresh install. Running it again changes nothing that already exists.
import "@myllabus/config/local-env";
import { closeDatabase } from "@myllabus/db";
import { seedDatabase } from "./seed/seed.ts";

try {
  const results = await seedDatabase();
  for (const r of results)
    process.stdout.write(
      r.action.padEnd(9) +
        " " +
        r.slug +
        (r.warning ? " (no vectors: " + r.warning + ")" : "") +
        "\n",
    );
  if (results.some((r) => r.warning))
    process.stdout.write(
      "Courses without vectors are browsable, but semantic cache hits and prior-knowledge skips\n" +
        "need embeddings. Configure an embedding provider (or GENERATION_MODE=fixture) and re-run.\n",
    );
} finally {
  await closeDatabase();
}
