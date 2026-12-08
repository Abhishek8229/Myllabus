import { createHash, timingSafeEqual } from "node:crypto";
import { lifetimePacks, promoConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import type { Prisma } from "@myllabus/db";
import { z } from "zod";
import { AccessError, accessUseCase, admit } from "../courses/access.ts";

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

const codeInput = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{4,64}$/),
});
const digest = (code: string) =>
  createHash("sha256")
    .update("lifetime-promo:v1:" + code.toUpperCase())
    .digest();

export function matchLifetimePromo(
  offer: string,
  config: ReturnType<typeof promoConfig>,
) {
  const offered = digest(offer);
  const codes = {
    developer: config.PROMO_CODE_DEVELOPER,
    starter: config.PROMO_CODE_TESTER,
    builder: config.PROMO_CODE_RECRUITER,
  } as const;
  const pack = (["developer", "starter", "builder"] as const).find(
    (key) => codes[key] && timingSafeEqual(digest(codes[key]), offered),
  );
  return pack ? { pack, codeHash: offered.toString("hex") } : null;
}

export const redeemLifetimePromo = accessUseCase(
  async (actor: string, input: unknown, ip: string) => {
    await admit("edit", actor, ip);
    const parsed = codeInput.safeParse(input);
    const match = parsed.success
      ? matchLifetimePromo(parsed.data.code, promoConfig())
      : null;
    if (!match) throw new AccessError(422, "INVALID_PROMO");
    const { pack, codeHash } = match;
    return getDatabase().$transaction(
      async (tx) => {
        const inserted = await tx.promoRedemption.createMany({
          data: { userId: actor, codeHash, pack },
          skipDuplicates: true,
        });
        const where = { id: actor };
        if (!inserted.count) {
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
