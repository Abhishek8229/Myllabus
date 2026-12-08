import { z } from "zod";

export const lifetimePacks = {
  free: { amountPaise: 0, courseCredits: 2, tutorMessages: 3 },
  starter: { amountPaise: 17900, courseCredits: 5, tutorMessages: 40 },
  builder: { amountPaise: 26900, courseCredits: 10, tutorMessages: 100 },
} as const;

const code = z
  .string()
  .trim()
  .regex(/^(?:[A-Za-z0-9_-]{4,64})?$/)
  .default("");
const schema = z
  .object({
    PROMO_CODE_DEVELOPER: code,
    PROMO_CODE_TESTER: code,
    PROMO_CODE_RECRUITER: code,
  })
  .refine((values) => {
    const configured = Object.values(values).filter(Boolean);
    return (
      new Set(configured.map((value) => value.toUpperCase())).size ===
      configured.length
    );
  }, "Configure a different code for each promo");

export const promoConfig = () => schema.parse(process.env);
