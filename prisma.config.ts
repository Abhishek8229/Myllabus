import "dotenv/config";
import { defineConfig, env } from "prisma/config";

// Prisma 7: the connection URL lives here, not in schema.prisma.
// Locally it comes from .env (see .env.example). On AWS it is injected into the
// migrate task from Secrets Manager. Never hardcode credentials in this file.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
