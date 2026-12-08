// The two-step input guard (ARCHITECTURE.md section 5.10). Step 1 is the deterministic rules;
// step 2, for undecided topics and submitted searches from signed-in learners, is the cached
// FAST-model classifier, which fails closed. Every guard decision happens before a job is
// queued or a learner limit is charged.
import { createHash } from "node:crypto";
import {
  BudgetExceeded,
  ProviderCapExceeded,
  classifyLearningInput,
  inputClassificationSchema,
  inputGuardPromptVersion,
} from "@myllabus/ai";
import type { InputClassification } from "@myllabus/ai";
import { accessConfig, generationConfig } from "@myllabus/config";
import {
  RateLimited,
  cachedValue,
  getRedis,
  incrementWithExpiry,
} from "@myllabus/queue";
import { admit, GuardBlocked, hasUnlimitedAccess } from "../courses/access.ts";
import { normalizeInput, screenByRules } from "./rules.ts";
import type { GuardField, RuleReason, Verdict } from "./rules.ts";

export type BlockingVerdict = Exclude<Verdict, "BOUNDED_COURSE">;
/** What the UI needs to explain a refusal next to the field that caused it. */
export interface GuardNotice {
  field: GuardField;
  verdict: BlockingVerdict;
  suggestions: string[];
  /** Self-harm wording gets a support line instead of the ban warning, and is never flagged. */
  selfHarm: boolean;
}
export interface GuardResult extends Omit<GuardNotice, "verdict"> {
  verdict: Verdict;
  stage: "rules" | "classifier" | "pass";
  reason: RuleReason | null;
}

/** The classifier errored or answered off-contract. The input is refused, nothing is charged. */
export class GuardUnavailable extends Error {
  constructor() {
    super("GUARD_UNAVAILABLE");
  }
}

export interface Who {
  actor: string | null;
  ip: string;
}
export interface ScreenOptions {
  /** Run step 2 when the rules cannot decide. Only topics and searches use it. */
  classifier: boolean;
  /** An explicit submission (not a page load or keystroke): unsafe text raises the abuse flag. */
  submitted: boolean;
}
export interface ScreenDeps {
  classify: (
    field: "topic" | "search",
    text: string,
    actor: string,
  ) => Promise<InputClassification>;
  remember: (
    key: string,
    load: () => Promise<InputClassification>,
  ) => Promise<InputClassification>;
  admitCheck: (who: Who & { actor: string }) => Promise<unknown>;
  flag: (key: string) => Promise<number>;
}
const day = 86400;
export const defaultDeps: ScreenDeps = {
  classify: (field, text, actor) =>
    classifyLearningInput(field, text, { userId: actor }),
  remember: (key, load) =>
    cachedValue(key, inputClassificationSchema, 30 * day, load),
  admitCheck: (who) => admit("screen", who.actor, who.ip),
  flag: (key) =>
    incrementWithExpiry(key, accessConfig().ABUSE_COOLDOWN_SECONDS),
};

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export function abuseKey(who: Who) {
  return who.actor ? "abuse:user:" + who.actor : "abuse:ip:" + hash(who.ip);
}
/** 429 ABUSE_COOLDOWN once ABUSE_FLAGS_BEFORE_COOLDOWN explicit submissions fall in one window. */
export async function assertNoAbuseCooldown(who: Who) {
  if (await hasUnlimitedAccess(who.actor)) return;
  const key = abuseKey(who);
  const redis = getRedis();
  const [count, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
  if (Number(count ?? 0) >= accessConfig().ABUSE_FLAGS_BEFORE_COOLDOWN)
    throw new GuardBlocked(429, "ABUSE_COOLDOWN", null, Math.max(1, ttl));
}

/** Search treats TOO_BROAD as advice: results still load under the banner. */
export function blocks(field: GuardField, verdict: Verdict) {
  return (
    verdict !== "BOUNDED_COURSE" &&
    !(field === "search" && verdict === "TOO_BROAD")
  );
}
export function noticeOf(result: GuardResult): GuardNotice | null {
  if (result.verdict === "BOUNDED_COURSE") return null;
  return {
    field: result.field,
    verdict: result.verdict,
    suggestions: result.suggestions,
    selfHarm: result.selfHarm,
  };
}

/** Suggestions are model text the UI turns into buttons: each must pass the topic rules itself. */
function safeSuggestions(suggestions: string[]) {
  const seen = new Set<string>();
  return suggestions.filter((s) => {
    const key = s.toLowerCase();
    const verdict = screenByRules("topic", s).verdict;
    if (
      seen.has(key) ||
      verdict === "UNSAFE_EXPLICIT" ||
      verdict === "INVALID_OR_INJECTION"
    )
      return false;
    seen.add(key);
    return true;
  });
}

async function classifier(
  field: "topic" | "search",
  text: string,
  who: Who & { actor: string },
  deps: ScreenDeps,
) {
  const c = generationConfig();
  const key =
    "guard:" +
    inputGuardPromptVersion +
    ":" +
    hash(
      JSON.stringify([
        c.GENERATION_MODE,
        c.LLM_PROVIDER,
        c.LLM_MODEL_FAST,
        field,
        normalizeInput(text).replace(/\s+/g, " ").trim(),
      ]),
    );
  let result: InputClassification;
  try {
    // A cached verdict costs nothing; only a real model call uses the per-user check limit.
    result = await deps.remember(key, async () => {
      await deps.admitCheck(who);
      return deps.classify(field, text, who.actor);
    });
  } catch (error) {
    if (
      error instanceof RateLimited ||
      error instanceof BudgetExceeded ||
      error instanceof ProviderCapExceeded
    )
      throw error;
    throw new GuardUnavailable();
  }
  if (result.category !== "TOO_BROAD") return { ...result, suggestions: [] };
  const suggestions = safeSuggestions(result.suggestions).slice(0, 4);
  if (suggestions.length < 3) throw new GuardUnavailable();
  return { category: result.category, suggestions };
}

/** Screen one field. Throws only for limits, budgets and a failed classifier (all fail closed). */
export async function screenInput(
  field: GuardField,
  text: string,
  who: Who,
  options: ScreenOptions,
  deps: ScreenDeps = defaultDeps,
): Promise<GuardResult> {
  const rules = screenByRules(field, text);
  let verdict = rules.verdict;
  let suggestions = rules.suggestions;
  let stage: GuardResult["stage"] = verdict ? "rules" : "pass";
  if (
    !verdict &&
    options.classifier &&
    who.actor &&
    (field === "topic" || field === "search")
  ) {
    const result = await classifier(
      field,
      text,
      { ...who, actor: who.actor },
      deps,
    );
    verdict = result.category;
    suggestions = result.suggestions;
    stage = "classifier";
  }
  const selfHarm = rules.reason === "self_harm";
  if (verdict === "UNSAFE_EXPLICIT" && options.submitted && !selfHarm)
    await deps.flag(abuseKey(who));
  return {
    field,
    verdict: verdict ?? "BOUNDED_COURSE",
    suggestions,
    selfHarm,
    stage,
    reason: rules.reason,
  };
}

/** Screen and refuse in one step: throws GuardBlocked (422) with the notice when the field blocks. */
export async function guardField(
  field: GuardField,
  text: string,
  who: Who,
  options: ScreenOptions,
  deps: ScreenDeps = defaultDeps,
) {
  const result = await screenInput(field, text, who, options, deps);
  const notice = noticeOf(result);
  if (notice && blocks(field, result.verdict))
    throw new GuardBlocked(422, notice.verdict, notice);
  return result;
}
