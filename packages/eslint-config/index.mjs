import nextVitals from "eslint-config-next/core-web-vitals";
import boundaries from "eslint-plugin-boundaries";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";

const root = fileURLToPath(new URL("../../", import.meta.url));
const layers = {
  web: ["core", "config"],
  worker: ["core", "ingest", "ai", "queue", "db", "config"],
  core: ["db", "ai", "queue", "config"],
  ingest: ["config"],
  // The model gateway enforces the shared Redis caps for the LLM and embeddings.
  ai: ["config", "queue"],
  queue: ["config"],
  db: ["config"],
  config: [],
};
const appLayers = ["web", "worker"];
const sourcePatterns = Object.entries(layers).map(([type]) => ({
  type,
  pattern: `${appLayers.includes(type) ? "apps" : "packages"}/${type}`,
}));
const typedFiles = ["**/*.ts", "**/*.tsx"];
const nextRules = nextVitals
  .filter(
    (entry) => entry.name === "next" || entry.name === "next/core-web-vitals",
  )
  .map((entry) => ({ ...entry, files: ["apps/web/**/*.{ts,tsx}"] }));

export default [
  {
    ignores: [
      "**/.next/**",
      "**/.turbo/**",
      "**/dist/**",
      "**/src/generated/**",
      "**/next-env.d.ts",
    ],
  },
  ...nextRules,
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    settings: {
      next: {
        rootDir: fileURLToPath(new URL("../../apps/web/", import.meta.url)),
      },
    },
    rules: { "@next/next/no-html-link-for-pages": "off" },
  },
  ...[
    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
  ].map((entry) => ({ ...entry, files: typedFiles })),
  {
    files: typedFiles,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: root,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true, allowAny: false },
      ],
      "no-console": "error",
    },
  },
  {
    files: ["apps/**/src/**/*.{ts,tsx}", "packages/**/src/**/*.{ts,tsx}"],
    ignores: ["packages/config/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read environment variables through @myllabus/config.",
        },
      ],
    },
  },
  {
    files: ["apps/**/src/**/*.{ts,tsx}", "packages/**/src/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "boundaries/root-path": root,
      "boundaries/elements": sourcePatterns,
      "boundaries/files": [
        {
          category: "queue-producers",
          pattern: "packages/queue/src/producers/**",
        },
        { category: "ai-tutor", pattern: "packages/ai/src/tutor/**" },
        { category: "db-ingest", pattern: "packages/db/src/ingest/**" },
        { category: "db-ledger", pattern: "packages/db/src/ledger/**" },
      ],
      "import/resolver": {
        node: { extensions: [".ts", ".tsx", ".js", ".mjs"] },
      },
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            ...Object.entries(layers).map(([from, to]) => ({
              from: { element: { type: from } },
              allow: { to: { element: { types: [from, ...to] } } },
            })),
            {
              from: { element: { type: "web" } },
              allow: {
                to: { element: { type: "db" } },
                dependency: { kind: "type" },
              },
            },
            {
              from: { element: { type: "web" } },
              allow: {
                to: { file: { categories: ["queue-producers", "ai-tutor"] } },
              },
            },
            {
              from: { element: { type: "ai" } },
              allow: { to: { file: { categories: "db-ledger" } } },
            },
            {
              from: { element: { type: "ingest" } },
              allow: { to: { file: { categories: "db-ingest" } } },
            },
          ],
        },
      ],
    },
  },
  ...Object.entries(layers).map(([from, permitted]) => ({
    files: [
      `${appLayers.includes(from) ? "apps" : "packages"}/${from}/src/**/*.{ts,tsx}`,
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...Object.keys(layers)
              .filter((to) => from !== to && !permitted.includes(to))
              .map((to) => ({
                name: `@myllabus/${to}`,
                ...(from === "web" && to === "db"
                  ? { allowTypeImports: true }
                  : {}),
                message: "Follow the workspace dependency rules in AGENTS.md.",
              })),
          ],
          patterns: [
            {
              group: [
                "@myllabus/*/*",
                ...(from === "ai" ? ["!@myllabus/db/ledger"] : []),
                ...(permitted.includes("core") ? ["!@myllabus/core/auth"] : []),
                ...(from === "web" ? ["!@myllabus/core/billing"] : []),
              ],
              message: "Import from an entry point in the package exports map.",
            },
          ],
        },
      ],
    },
  })),
];
