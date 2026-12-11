import { z } from "zod";
import { promoCodePattern } from "./promos.ts";

const code = z.string().regex(promoCodePattern);
const promoCodes = z
  .string()
  .default("")
  .transform((raw, ctx) => {
    const entries: { code: string; maxRedemptions: number | null }[] = [];
    for (const item of raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const [name = "", uses] = item.split(":");
      const parsedCode = code.safeParse(name);
      const parsedUses = z.coerce
        .number()
        .int()
        .min(1)
        .max(1000000)
        .optional()
        .safeParse(uses);
      if (!parsedCode.success || !parsedUses.success) {
        ctx.addIssue({ code: "custom", message: "Invalid PROMO_CODES entry" });
        return z.NEVER;
      }
      entries.push({
        code: parsedCode.data,
        maxRedemptions: parsedUses.data ?? null,
      });
    }
    return entries;
  });
const schema = z.object({
  /** Comma-separated `CODE` or `CODE:maxRedemptions`. Server-side only; never NEXT_PUBLIC_. */
  PROMO_CODES: promoCodes,
  /** Where the fallback banner's Gmail link writes to. Empty hides the link. */
  BUILDER_CONTACT_EMAIL: z.union([z.literal(""), z.email()]).default(""),
  /** The builder's LinkedIn page. Empty hides the link. */
  BUILDER_LINKEDIN_URL: z
    .union([
      z.literal(""),
      z.url({
        protocol: /^https$/,
        hostname: /^(?:[a-z]{2,3}\.)?linkedin\.com$/,
      }),
    ])
    .default(""),
});
export const fallbackConfig = () => schema.parse(process.env);
export type FallbackConfig = ReturnType<typeof fallbackConfig>;
