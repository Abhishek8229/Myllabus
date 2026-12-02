import { cpSync } from "node:fs";

cpSync(".next/static", ".next/standalone/apps/web/.next/static", {
  recursive: true,
});
