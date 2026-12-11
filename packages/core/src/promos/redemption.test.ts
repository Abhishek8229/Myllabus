import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Prisma } from "@myllabus/db";
import { matchLifetimePromo } from "../progress/balances.ts";
import {
  claimPromo,
  lifetimeOffers,
  matchPromo,
  promoCodeHash,
  promoCodeInput,
  queueOffers,
} from "./redemption.ts";

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const lifetime = {
  PROMO_CODE_DEVELOPER: "dev-private",
  PROMO_CODE_TESTER: "tester-private",
  PROMO_CODE_RECRUITER: "recruiter-private",
};
const queue = [
  { code: "builder-pass", maxRedemptions: 2 },
  { code: "open-pass", maxRedemptions: null },
];

describe("promo code input and hashing", () => {
  it("accepts the configured code format, trimmed, for both endpoints", () => {
    expect(promoCodeInput.parse({ code: "  Builder-Pass " })).toEqual({
      code: "Builder-Pass",
    });
    for (const code of ["", "abc", "x".repeat(65), "has space", "semi;colon"])
      expect(promoCodeInput.safeParse({ code }).success, code).toBe(false);
    expect(
      promoCodeInput.safeParse({ code: "builder-pass", extra: 1 }).success,
    ).toBe(false);
  });

  it("keeps each catalog's stored digest, so existing redemptions still count", () => {
    expect(promoCodeHash("queue", " builder-pass ")).toBe(
      sha256("promo:v1:BUILDER-PASS"),
    );
    expect(promoCodeHash("lifetime", "Tester-Private")).toBe(
      sha256("lifetime-promo:v1:TESTER-PRIVATE"),
    );
    expect(promoCodeHash("queue", "same-code")).not.toBe(
      promoCodeHash("lifetime", "same-code"),
    );
  });
});

describe("queue priority codes", () => {
  it("matches PROMO_CODES case-insensitively with their redemption cap", () => {
    expect(matchPromo("BUILDER-PASS", queueOffers(queue))).toEqual({
      offer: { kind: "queue", code: "builder-pass", maxRedemptions: 2 },
      codeHash: sha256("promo:v1:BUILDER-PASS"),
    });
    expect(
      matchPromo("open-pass", queueOffers(queue))?.offer.maxRedemptions,
    ).toBeNull();
    expect(matchPromo("nope", queueOffers(queue))).toBeNull();
    expect(matchPromo("builder-pass", queueOffers([]))).toBeNull();
  });

  it("never redeems a lifetime code as a queue pass, or the reverse", () => {
    expect(
      matchPromo(lifetime.PROMO_CODE_DEVELOPER, queueOffers(queue)),
    ).toBeNull();
    expect(matchPromo("builder-pass", lifetimeOffers(lifetime))).toBeNull();
  });
});

describe("lifetime pack codes", () => {
  it("maps each env-configured code to Unlimited, Starter or Builder", () => {
    expect(
      matchPromo("DEV-PRIVATE", lifetimeOffers(lifetime))?.offer.pack,
    ).toBe("developer");
    expect(
      matchPromo("tester-private", lifetimeOffers(lifetime))?.offer.pack,
    ).toBe("starter");
    expect(
      matchPromo("Recruiter-Private", lifetimeOffers(lifetime))?.offer.pack,
    ).toBe("builder");
    expect(matchLifetimePromo("tester-private", lifetime)).toEqual({
      pack: "starter",
      codeHash: sha256("lifetime-promo:v1:TESTER-PRIVATE"),
    });
  });

  it("disables a pack whose variable is empty", () => {
    const offers = lifetimeOffers({ ...lifetime, PROMO_CODE_DEVELOPER: "" });
    expect(offers.map((o) => o.pack)).toEqual(["starter", "builder"]);
    expect(matchPromo("", offers)).toBeNull();
  });
});

/** promo_redemptions in memory, with the same unique keys as the table. */
function redemptionTable(
  rows: { userId: string; codeHash: string; pack: string | null }[] = [],
) {
  const log: string[] = [];
  const tx = {
    $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      log.push("lock " + strings.join("$") + " " + String(values[0]));
      return Promise.resolve(1);
    },
    promoRedemption: {
      findUnique: ({
        where,
      }: {
        where: { userId_codeHash: { userId: string; codeHash: string } };
      }) => {
        const { userId, codeHash } = where.userId_codeHash;
        return Promise.resolve(
          rows.find((r) => r.userId === userId && r.codeHash === codeHash) ??
            null,
        );
      },
      count: ({ where }: { where: { codeHash: string } }) =>
        Promise.resolve(
          rows.filter((r) => r.codeHash === where.codeHash).length,
        ),
      createMany: ({
        data,
      }: {
        data: { userId: string; codeHash: string; pack: string | null };
      }) => {
        const clash = rows.some(
          (r) =>
            r.userId === data.userId &&
            (r.codeHash === data.codeHash ||
              (data.pack !== null && r.pack === data.pack)),
        );
        if (!clash) rows.push(data);
        log.push("insert " + String(!clash));
        return Promise.resolve({ count: clash ? 0 : 1 });
      },
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, rows, log };
}

describe("claiming a redemption", () => {
  const passHash = promoCodeHash("queue", "builder-pass");

  it("serializes claims per code, then records the first use", async () => {
    const { tx, rows, log } = redemptionTable();
    expect(
      await claimPromo(tx, {
        userId: "cy",
        codeHash: passHash,
        pack: null,
        maxRedemptions: 2,
      }),
    ).toBe("claimed");
    expect(log[0]).toBe(
      `lock SELECT pg_advisory_xact_lock(hashtextextended($,7)) ${passHash}`,
    );
    expect(rows).toEqual([{ userId: "cy", codeHash: passHash, pack: null }]);
  });

  it("refuses a second use by the same learner and a code past its cap", async () => {
    const { tx } = redemptionTable([
      { userId: "cy", codeHash: passHash, pack: null },
      { userId: "ben", codeHash: passHash, pack: null },
    ]);
    const claim = (userId: string) =>
      claimPromo(tx, {
        userId,
        codeHash: passHash,
        pack: null,
        maxRedemptions: 2,
      });
    expect(await claim("cy")).toBe("used");
    expect(await claim("ana")).toBe("exhausted");
    expect(
      await claimPromo(tx, {
        userId: "ana",
        codeHash: passHash,
        pack: null,
        maxRedemptions: null,
      }),
    ).toBe("claimed");
  });

  it("grants each lifetime pack once per learner, even through a rotated code", async () => {
    const { tx, rows } = redemptionTable();
    const original = promoCodeHash("lifetime", "tester-private");
    const rotated = promoCodeHash("lifetime", "tester-rotated");
    const claim = (userId: string, codeHash: string) =>
      claimPromo(tx, {
        userId,
        codeHash,
        pack: "starter",
        maxRedemptions: null,
      });
    expect(await claim("ada", original)).toBe("claimed");
    expect(await claim("ada", original)).toBe("used");
    expect(await claim("ada", rotated)).toBe("used");
    expect(await claim("lin", rotated)).toBe("claimed");
    expect(rows.map((r) => [r.userId, r.pack])).toEqual([
      ["ada", "starter"],
      ["lin", "starter"],
    ]);
  });
});
