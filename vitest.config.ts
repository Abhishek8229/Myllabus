import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          exclude: ["**/node_modules/**", "**/dist/**", "**/*.int.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: [
            "packages/**/*.int.test.ts",
            "apps/**/*.int.test.ts",
            "prisma/**/*.int.test.ts",
          ],
          // Provisions an isolated, migrated PostgreSQL database and Redis database per file.
          setupFiles: ["./test/integration.setup.ts"],
          hookTimeout: 180_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
