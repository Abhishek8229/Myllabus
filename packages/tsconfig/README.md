# @myllabus/tsconfig

The shared TypeScript compiler settings. Its one export, `@myllabus/tsconfig/base.json`, holds the
strict options listed in [AGENTS.md section 4](../../AGENTS.md#4-typescript-rules).

## Usage

Every workspace `tsconfig.json`, and the root one, extends the base and adds its `include` list:

```json
{ "extends": "@myllabus/tsconfig/base.json", "include": ["src/**/*.ts", "test/**/*.ts"] }
```

`apps/web` also adds the DOM libraries, `"jsx": "react-jsx"` and the Next.js plugin. The worker's
`tsconfig.build.json` sets `"noEmit": false` and `outDir: "dist"` for its build. Turborepo lists
`base.json` as a global dependency, so a change to it invalidates every cached task.

## Key settings

- `target` and `lib` `ES2024`, `module` `ESNext`, `moduleResolution` `Bundler`, `types: ["node"]`.
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature` and
  `useUnknownInCatchVariables`.
- `verbatimModuleSyntax` and `isolatedModules`, so type-only imports use `import type`.
- `noEmit` and `rewriteRelativeImportExtensions`: sources import each other with `.ts`
  extensions, and a build that emits rewrites them to `.js`.
- `resolveJsonModule`, `skipLibCheck` and `forceConsistentCasingInFileNames`.
