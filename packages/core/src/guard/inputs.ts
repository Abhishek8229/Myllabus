// Guard entry points used by the intake, the library search, the check endpoint and the quiz.
import { z } from "zod";
import { accessConfig } from "@myllabus/config";
import { getRedis, incrementWithExpiry, RateLimited } from "@myllabus/queue";
import {
  accessUseCase,
  admit,
  AccessError,
  hasUnlimitedAccess,
} from "../courses/access.ts";
import type { Intake } from "../intake/brief.ts";
import { screenByRules } from "./rules.ts";
import {
  assertNoAbuseCooldown,
  blocks,
  noticeOf,
  screenInput,
} from "./screen.ts";
import type { GuardNotice, ScreenDeps, Who } from "./screen.ts";

/**
 * The /new intake: the rules screen all three learner fields (topic, "What have you learned so
 * far?", steer direction); only an undecided topic goes to the classifier. Returns the first
 * refusal, in form order, or null. Runs before any cache lookup, job or limit charge.
 */
export async function screenIntake(
  data: Pick<Intake, "topic" | "priorKnowledge" | "steerDirection">,
  who: Who,
  deps?: ScreenDeps,
): Promise<GuardNotice | null> {
  const options = { classifier: false, submitted: true };
  const fields = [
    ["topic", data.topic],
    ["priorKnowledge", data.priorKnowledge],
    ["steerDirection", data.steerDirection],
  ] as const;
  let undecidedTopic = false;
  for (const [field, text] of fields) {
    if (text === undefined) continue;
    const result = await screenInput(field, text, who, options, deps);
    const notice = noticeOf(result);
    if (notice && blocks(field, result.verdict)) return notice;
    if (field === "topic") undecidedTopic = result.stage === "pass";
  }
  if (!undecidedTopic) return null;
  const result = await screenInput(
    "topic",
    data.topic,
    who,
    { classifier: true, submitted: true },
    deps,
  );
  return noticeOf(result);
}

/** For a page render (/new?topic=): rules only, never flags abuse. */
export function previewTopicNotice(topic: string): GuardNotice | null {
  const rules = screenByRules("topic", topic);
  if (!rules.verdict || rules.verdict === "BOUNDED_COURSE") return null;
  return {
    field: "topic",
    verdict: rules.verdict,
    suggestions: rules.suggestions,
    selfHarm: rules.reason === "self_harm",
  };
}

const checkSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("topic"), text: z.string().max(200) }),
  z.strictObject({ field: z.literal("search"), text: z.string().max(160) }),
]);
/**
 * POST /api/guard: the explicit-submit check behind the landing-page topic box and the library
 * search. Signed-out visitors get the rules; signed-in learners also get the classifier.
 */
export const checkInput = accessUseCase(
  async (actor: string | null, ip: string, input: unknown) => {
    const parsed = checkSchema.safeParse(input);
    if (!parsed.success) throw new AccessError(422, "INVALID_INPUT");
    await admit("read", actor, ip);
    const who = { actor, ip };
    await assertNoAbuseCooldown(who);
    const result = await screenInput(parsed.data.field, parsed.data.text, who, {
      classifier: true,
      submitted: true,
    });
    return {
      field: result.field,
      verdict: result.verdict,
      blocked: blocks(result.field, result.verdict),
      suggestions: result.suggestions,
      selfHarm: result.selfHarm,
    };
  },
);

/** At most LIMIT_QUIZ_ATTEMPTS_PER_LESSON_PER_HOUR graded attempts per learner and lesson. */
export async function admitQuizAttempt(actor: string, lessonId: string) {
  if (await hasUnlimitedAccess(actor)) return;
  const key = "quiz:attempts:" + actor + ":" + lessonId;
  const count = await incrementWithExpiry(key, 3600);
  if (count > accessConfig().LIMIT_QUIZ_ATTEMPTS_PER_LESSON_PER_HOUR)
    throw new RateLimited(Math.max(1, await getRedis().ttl(key)));
}
