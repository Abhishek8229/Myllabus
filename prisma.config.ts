import "dotenv/config";
import { getOptionalDatabaseUrl } from "@myllabus/config";
import { defineConfig } from "prisma/config";

// Prisma 7: the connection URL lives here, not in schema.prisma.
// Locally it comes from .env (see .env.example). On AWS it is injected into the
// migrate task from Secrets Manager. Never hardcode credentials in this file.
const url = getOptionalDatabaseUrl();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // `pnpm db:seed`: the idempotent offline flagship catalog. Node 24 runs TypeScript directly.
    seed: "node prisma/seed.ts",
  },
  ...(url === undefined ? {} : { datasource: { url } }),
});
