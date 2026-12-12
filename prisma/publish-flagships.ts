import { parseArgs } from "node:util";
import { getDatabase } from "@myllabus/db";
import { advancedDsaCpp } from "./flagships/advanced-dsa-cpp/course.ts";
import { aiEngineering } from "./flagships/ai-engineering/course.ts";
import { appSecDevSecOps } from "./flagships/appsec-devsecops/course.ts";
import { validateFlagship } from "./flagships/catalog.ts";
import { cloudEngineering } from "./flagships/cloud-engineering/course.ts";
import { contextEngineering } from "./flagships/context-engineering/course.ts";
import { coreCs } from "./flagships/core-cs/course.ts";
import { fullStackTypeScript } from "./flagships/full-stack-typescript/course.ts";
import { systemDesign } from "./flagships/system-design/course.ts";
import { seedCourse } from "./seed/seed.ts";

export const catalog = [
  advancedDsaCpp,
  systemDesign,
  aiEngineering,
  fullStackTypeScript,
  coreCs,
  cloudEngineering,
  contextEngineering,
  appSecDevSecOps,
];

export async function publishFlagships(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      check: { type: "boolean" },
      course: { type: "string", multiple: true },
    },
  });
  const requested = new Set(values.course ?? catalog.map(({ slug }) => slug));
  const batch = catalog.filter(({ slug }) => requested.delete(slug));
  if (requested.size)
    throw new Error("Unknown flagship course: " + [...requested].join(", "));
  for (const course of batch) validateFlagship(course);
  for (const course of batch) {
    if (values.check) {
      process.stdout.write(`checked   ${course.slug}\n`);
      continue;
    }
    const result = await seedCourse(getDatabase(), course, new Date());
    process.stdout.write(`${result.action.padEnd(9)} ${result.slug}\n`);
    if (result.action === "taken") process.exitCode = 1;
  }
}
