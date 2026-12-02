import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

const file = new URL("../../../.env", import.meta.url);

if (existsSync(file)) {
  loadEnvFile(file);
}
