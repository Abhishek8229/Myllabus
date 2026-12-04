import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { generationConfig } from "./generation.ts";

export function loadKeyCheckConfig() {
  const envFile = new URL("../../../.env", import.meta.url);
  const exampleFile = new URL("../../../.env.example", import.meta.url);
  const env = existsSync(envFile)
    ? parseEnv(readFileSync(envFile, "utf8"))
    : {};
  const documented = parseEnv(readFileSync(exampleFile, "utf8"));
  const undocumentedCount = Object.keys(env).filter(
    (name) => !Object.hasOwn(documented, name),
  ).length;

  // This standalone command checks the file's credentials even if the shell has
  // older copies set. Environment-only deployments can omit the file.
  Object.assign(process.env, env);
  return { config: generationConfig(), undocumentedCount };
}
