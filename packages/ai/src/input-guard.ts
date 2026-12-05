// Step 2 of the input guard: a small structured classification on the FAST model. The output
// schema is strict, so anything off-contract throws and the caller fails closed.
import { z } from "zod";
import { generateWithLearner } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { prompt } from "./prompts/input-guard.v1.ts";

export const inputCategories = [
  "BOUNDED_COURSE",
  "TOO_BROAD",
  "UNSAFE_EXPLICIT",
  "INVALID_OR_INJECTION",
] as const;
export type InputCategory = (typeof inputCategories)[number];
const suggestion = z
  .string()
  .trim()
  .min(3)
  .max(80)
  .regex(/^[\p{L}\p{N} .,:;'&+#/()-]+$/u);
export const inputClassificationSchema = z
  .strictObject({
    category: z.enum(inputCategories),
    suggestions: z.array(suggestion).max(4),
  })
  .refine(
    (c) =>
      c.category === "TOO_BROAD"
        ? c.suggestions.length >= 3
        : c.suggestions.length === 0,
    { error: "TOO_BROAD needs 3 or 4 suggestions; other categories none" },
  );
export type InputClassification = z.infer<typeof inputClassificationSchema>;
export const inputGuardPromptVersion = "input-guard.v1";

/** Ledgered as INTAKE_NORMALIZE (FAST tier, 1,000 input and 300 output bytes) with its own prompt version. */
export function classifyLearningInput(
  field: "topic" | "search",
  text: string,
  ctx: Context,
) {
  return generateWithLearner(
    "INTAKE_NORMALIZE",
    inputClassificationSchema,
    prompt,
    {
      data: {
        surface: field === "topic" ? "course builder" : "course library search",
      },
      learner: [{ tag: "learner_message", name: field, text }],
    },
    // The deterministic rules ran first; offline runs accept what they left undecided.
    () => ({ category: "BOUNDED_COURSE", suggestions: [] }),
    ctx,
    inputGuardPromptVersion,
  );
}
