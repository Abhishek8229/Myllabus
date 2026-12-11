// One redemption model for every promo code. Two catalogs feed it:
//   queue     PROMO_CODES (CODE or CODE:maxRedemptions): a fallback-banner priority-lane pass
//   lifetime  PROMO_CODE_DEVELOPER / _TESTER / _RECRUITER: Unlimited, Starter or Builder
// Both share the input rule, normalization, constant-time matching and the promo_redemptions
// claim. Each catalog keeps the hash namespace it has always used, so existing rows still
// identify a code that a learner already redeemed.
import { createHash, timingSafeEqual } from "node:crypto";
import { promoCodePattern } from "@myllabus/config";
import type { FallbackConfig, promoConfig } from "@myllabus/config";
import type { Prisma } from "@myllabus/db";
import { z } from "zod";

export const promoNamespaces = {
  queue: "promo:v1:",
  lifetime: "lifetime-promo:v1:",
} as const;
export type PromoKind = keyof typeof promoNamespaces;
export type LifetimePack = "developer" | "starter" | "builder";

export type PromoOffer =
  | { kind: "queue"; code: string; maxRedemptions: number | null }
  | { kind: "lifetime"; code: string; pack: LifetimePack };
export type QueueOffer = Extract<PromoOffer, { kind: "queue" }>;
export type LifetimeOffer = Extract<PromoOffer, { kind: "lifetime" }>;

/** The request body of both redemption endpoints. */
export const promoCodeInput = z.strictObject({
  code: z.string().trim().regex(promoCodePattern),
});

/** Codes are case-insensitive and ignore surrounding whitespace. */
export function normalizePromoCode(code: string) {
  return code.trim().toUpperCase();
}

/** The SHA-256 digest stored in promo_redemptions.code_hash; the code itself is never stored. */
export function promoCodeHash(kind: PromoKind, code: string) {
  return createHash("sha256")
    .update(promoNamespaces[kind] + normalizePromoCode(code))
    .digest("hex");
}

export function queueOffers(
  codes: FallbackConfig["PROMO_CODES"],
): QueueOffer[] {
  return codes.map((c) => ({
    kind: "queue",
    code: c.code,
    maxRedemptions: c.maxRedemptions,
  }));
}

/** The configured lifetime codes; an empty variable disables its pack. */
export function lifetimeOffers(
  config: ReturnType<typeof promoConfig>,
): LifetimeOffer[] {
  const codes = [
    ["developer", config.PROMO_CODE_DEVELOPER],
    ["starter", config.PROMO_CODE_TESTER],
    ["builder", config.PROMO_CODE_RECRUITER],
  ] as const;
  return codes.flatMap(([pack, code]) =>
    code ? [{ kind: "lifetime" as const, code, pack }] : [],
  );
}

/**
 * The offer an entered code redeems, with the digest to record. Digests are compared in
 * constant time, so response timing reveals nothing about valid codes.
 */
export function matchPromo<O extends PromoOffer>(
  offered: string,
  offers: readonly O[],
): { offer: O; codeHash: string } | null {
  const entered = new Map<PromoKind, Buffer>();
  for (const offer of offers) {
    const theirs = Buffer.from(promoCodeHash(offer.kind, offer.code), "hex");
    let ours = entered.get(offer.kind);
    if (!ours) {
      ours = Buffer.from(promoCodeHash(offer.kind, offered), "hex");
      entered.set(offer.kind, ours);
    }
    if (timingSafeEqual(theirs, ours))
      return { offer, codeHash: ours.toString("hex") };
  }
  return null;
}

export type PromoClaim = "claimed" | "used" | "exhausted";

/**
 * Records one redemption inside the caller's transaction, which then applies the grant.
 * "used": this learner already redeemed this code, or (lifetime) already holds this pack.
 * "exhausted": the code reached maxRedemptions. Concurrent claims of a code are serialized.
 */
export async function claimPromo(
  tx: Prisma.TransactionClient,
  claim: {
    userId: string;
    codeHash: string;
    pack: LifetimePack | null;
    maxRedemptions: number | null;
  },
): Promise<PromoClaim> {
  const { userId, codeHash, pack, maxRedemptions } = claim;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${codeHash},7))`;
  const used = await tx.promoRedemption.findUnique({
    where: { userId_codeHash: { userId, codeHash } },
    select: { id: true },
  });
  if (used) return "used";
  if (
    maxRedemptions !== null &&
    (await tx.promoRedemption.count({ where: { codeHash } })) >= maxRedemptions
  )
    return "exhausted";
  // A rotated lifetime code for a pack the learner already holds hits (user_id, pack).
  const inserted = await tx.promoRedemption.createMany({
    data: { userId, codeHash, pack },
    skipDuplicates: true,
  });
  return inserted.count ? "claimed" : "used";
}
