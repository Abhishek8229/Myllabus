import { lifetimePacks, promoConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { AccessError, accessUseCase, admit } from "../courses/access.ts";
import {
  claimPromo,
  lifetimeOffers,
  matchPromo,
  promoCodeInput,
} from "../promos/redemption.ts";

const balanceFields = {
  courseCredits: true,
  tutorMessages: true,
  unlimited: true,
} as const;

export const learnerLimits = accessUseCase(
  async (actor: string, ip: string) => {
    await admit("read", actor, ip);
    return getDatabase().user.findUniqueOrThrow({
      where: { id: actor },
      select: balanceFields,
    });
  },
);

/** Decrement atomically. The caller commits this with admission to the build or tutor. */
export async function spendBalance(
  tx: Prisma.TransactionClient,
  actor: string,
  balance: "courseCredits" | "tutorMessages",
): Promise<boolean> {
  const changed = await tx.user.updateMany({
    where: { id: actor, unlimited: false, [balance]: { gt: 0 } },
    data: { [balance]: { decrement: 1 } },
  });
  if (changed.count) return true;
  const user = await tx.user.findUnique({
    where: { id: actor },
    select: { unlimited: true },
  });
  if (user?.unlimited) return false;
  throw new AccessError(
    429,
    balance === "courseCredits" ? "NO_COURSE_CREDITS" : "NO_TUTOR_MESSAGES",
  );
}

/**
 * Matches an entered code against the configured lifetime packs through the shared redemption
 * model (../promos/redemption.ts). Null when no pack uses that code.
 */
export function matchLifetimePromo(
  offer: string,
  config: ReturnType<typeof promoConfig>,
) {
  const match = matchPromo(offer, lifetimeOffers(config));
  return match ? { pack: match.offer.pack, codeHash: match.codeHash } : null;
}

export const redeemLifetimePromo = accessUseCase(
  async (actor: string, input: unknown, ip: string) => {
    await admit("edit", actor, ip);
    const parsed = promoCodeInput.safeParse(input);
    const match = parsed.success
      ? matchLifetimePromo(parsed.data.code, promoConfig())
      : null;
    if (!match) throw new AccessError(422, "INVALID_PROMO");
    const { pack, codeHash } = match;
    return getDatabase().$transaction(
      async (tx) => {
        const claim = await claimPromo(tx, {
          userId: actor,
          codeHash,
          pack,
          maxRedemptions: null,
        });
        const where = { id: actor };
        // Redeeming again, or a rotated code for a pack already held, is not an error.
        if (claim !== "claimed") {
          const balances = await tx.user.findUniqueOrThrow({
            where,
            select: balanceFields,
          });
          return { ...balances, pack, applied: false };
        }
        const data =
          pack === "developer"
            ? { unlimited: true }
            : {
                courseCredits: { increment: lifetimePacks[pack].courseCredits },
                tutorMessages: { increment: lifetimePacks[pack].tutorMessages },
              };
        const balances = await tx.user.update({
          where,
          data,
          select: balanceFields,
        });
        return { ...balances, pack, applied: true };
      },
      { isolationLevel: "ReadCommitted" },
    );
  },
);
