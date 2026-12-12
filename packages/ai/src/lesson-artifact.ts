import { z } from "zod";
import { generate, boundedText, rejectLinks } from "./gateway.ts";
import type { Context } from "./gateway.ts";
import { lessonArtifactSchema, verifyLessonArtifact } from "./schemas.ts";
import { prompt } from "./prompts/lesson-quiz.v3.ts";

const isSpace = (char: string) => /\s/u.test(char);
/**
 * First index at or after `from` whose character is in `stops`, or the text length. Calls must
 * not go backwards; a scan is reused while `from` stays inside it, so all calls together are
 * linear in the text length.
 */
function stopScanner(text: string, stops: string) {
  let found = -1;
  return (from: number) => {
    if (from > found) {
      found = from;
      while (found < text.length && !stops.includes(text.charAt(found)))
        found++;
    }
    return found;
  };
}
/**
 * Splits exactly like `text.split(/\r?\n|(?<=[.!?])\s+|\[[^\]\n]*\]\([^\n)]*\)/u)`: at line
 * breaks, at whitespace after a sentence end and around Markdown links. Written out because that
 * expression rescans the text from every "[" when a link never closes (CodeQL
 * js/polynomial-redos). A link attempt fails or succeeds by the first "]" (then the first ")")
 * after it, so the scans are shared.
 */
export function splitPassages(text: string) {
  const parts: string[] = [];
  const linkText = stopScanner(text, "]\n");
  const linkUrl = stopScanner(text, ")\n");
  const linkEnd = (at: number) => {
    const close = linkText(at + 1);
    if (text.charAt(close) !== "]" || text.charAt(close + 1) !== "(") return -1;
    const end = linkUrl(close + 2);
    return text.charAt(end) === ")" ? end + 1 : -1;
  };
  const separatorEnd = (at: number) => {
    const char = text.charAt(at);
    if (char === "\n") return at + 1;
    if (char === "\r" && text.charAt(at + 1) === "\n") return at + 2;
    if (at > 0 && ".!?".includes(text.charAt(at - 1)) && isSpace(char)) {
      let end = at + 1;
      while (end < text.length && isSpace(text.charAt(end))) end++;
      return end;
    }
    return char === "[" ? linkEnd(at) : -1;
  };
  let start = 0;
  for (let at = 0; at < text.length;) {
    const end = separatorEnd(at);
    if (end === -1) {
      at++;
      continue;
    }
    parts.push(text.slice(start, at));
    start = at = end;
  }
  parts.push(text.slice(start));
  return parts;
}

export function evidencePassages(source: string) {
  // Each selectable passage remains a literal substring of chunk zero.
  return splitPassages(boundedText(source, 8500))
    .map((part) => part.trim().slice(0, 500))
    .filter((part) => {
      if (part.split(/\s+/u).length < 3) return false;
      try {
        rejectLinks(part);
        return true;
      } catch {
        return false;
      }
    })
    .slice(0, 48);
}

// Function words only. Negations and numbers stay, so "not one" never matches "one".
const fillers = new Set(
  "a an the and or of to in on at by for with as is are was were be it its this that has have".split(
    " ",
  ),
);
function terms(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\d]+/gu) ?? []
  ).filter((word) => !fillers.has(word));
}
/** True when the phrase's words appear in the passage as one contiguous run. */
export function statedIn(phrase: string, passage: string) {
  const needle = terms(phrase);
  if (!needle.length) return false;
  return (" " + terms(passage).join(" ") + " ").includes(
    " " + needle.join(" ") + " ",
  );
}
/** Word stem used to compare an alternative with a passage regardless of word order. */
function stem(word: string) {
  for (const suffix of ["ing", "ies", "es", "ed", "s"])
    if (word.length > suffix.length + 3 && word.endsWith(suffix))
      return suffix === "ies"
        ? word.slice(0, -3) + "y"
        : word.slice(0, -suffix.length);
  return word;
}
const questionWords = new Set(
  "how what when where which who why do does not more most other some such than then there these they those so too may can".split(
    " ",
  ),
);
/** Share of the phrase's content words found anywhere in the passage, from 0 to 1. */
export function overlap(phrase: string, passage: string) {
  const content = (text: string) =>
    new Set(
      terms(text)
        .filter((w) => !questionWords.has(w))
        .map(stem),
    );
  const words = content(phrase);
  if (!words.size) return 1;
  const available = content(passage);
  let found = 0;
  for (const w of words) if (available.has(w)) found++;
  return found / words.size;
}

/**
 * Builds a usable question when its cited passage states the answer word for word and at least
 * three alternatives are mostly words the passage does not contain. An alternative made of the
 * passage's own words (a reordered pair, or another fact it states) could be read as correct,
 * so the evidence alone would not single out the key. Returns the first three such
 * alternatives, or null when the question cannot be grounded.
 */
export function groundedQuestion(
  passage: string,
  question: { correctAnswer: string; alternatives: readonly string[] },
) {
  if (!statedIn(question.correctAnswer, passage)) return null;
  const seen = new Set([terms(question.correctAnswer).join(" ")]);
  const kept: string[] = [];
  for (const alt of question.alternatives) {
    const key = terms(alt).join(" ");
    if (
      !key ||
      seen.has(key) ||
      statedIn(alt, passage) ||
      overlap(alt, passage) >= 0.8
    )
      continue;
    seen.add(key);
    kept.push(alt);
    if (kept.length === 3) return kept;
  }
  return null;
}

export async function generateLessonArtifact(
  title: string,
  source: string,
  ctx: Context,
) {
  const passages = evidencePassages(source);
  if (!passages.length) throw new Error("NO_QUIZ_EVIDENCE");
  const reference = z
    .number()
    .int()
    .min(0)
    .max(passages.length - 1);
  const answer = z.string().trim().min(1).max(300);
  const draftSchema = z.strictObject({
    summary: z.string().trim().min(1).max(800),
    summaryPassage: reference,
    // More drafts than the quiz needs, so a few ungrounded questions can be dropped.
    questions: z
      .array(
        z.strictObject({
          passage: reference,
          prompt: z.string().trim().min(1).max(500),
          correctAnswer: answer,
          // Extra alternatives let one that restates the passage be dropped.
          alternatives: z.array(answer).min(3).max(6),
          explanation: z.string().trim().min(1).max(500),
        }),
      )
      .min(5)
      .max(8),
  });
  function assemble(draft: z.infer<typeof draftSchema>) {
    const usable = draft.questions
      .flatMap((q) => {
        const alternatives = groundedQuestion(passages[q.passage] ?? "", q);
        return alternatives ? [{ ...q, alternatives }] : [];
      })
      .slice(0, 5);
    if (usable.length < 5) throw new Error("INVALID_QUIZ_EVIDENCE");
    return verifyLessonArtifact(
      lessonArtifactSchema.parse({
        summary: draft.summary,
        evidence: passages[draft.summaryPassage],
        quiz: {
          version: 1,
          questions: usable.map((q, i) => {
            const options = [q.correctAnswer, ...q.alternatives].sort();
            const correct = options.indexOf(q.correctAnswer);
            return {
              id: "q" + i.toString(),
              prompt: q.prompt,
              choices: options.map((text, j) => ({
                id: "c" + j.toString(),
                text,
              })),
              correctChoiceId: "c" + correct.toString(),
              explanation: q.explanation,
              evidence: passages[q.passage],
              sourceRef: { chunkOrdinal: 0 },
            };
          }),
        },
      }),
      source,
    );
  }
  return generate(
    "LESSON_QUIZ",
    draftSchema,
    prompt,
    { title, passages: passages.map((text, id) => ({ id, text })) },
    () => ({
      summary: passages[0],
      summaryPassage: 0,
      questions: Array.from({ length: 5 }, (_, i) => {
        const passage = i % passages.length;
        const text = passages[passage] ?? "";
        // Cut at a word boundary so the answer stays a word-for-word phrase.
        const cut =
          text.length <= 300 ? text : text.slice(0, text.lastIndexOf(" ", 300));
        return {
          passage,
          prompt:
            "Which statement is supported by passage " +
            (passage + 1).toString() +
            "?",
          correctAnswer: cut,
          alternatives: [
            "The passage reverses this rule.",
            "The passage excludes this case.",
            "The passage specifies the opposite result.",
          ],
          explanation: passages[passage],
        };
      }),
    }),
    ctx,
    "v3",
    assemble,
  );
}
