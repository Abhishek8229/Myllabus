import { expect, it } from "vitest";
import { matchesRazorpaySignature } from "./signatures.ts";

it("matches the HMAC-SHA256 digest and rejects changes to the signed bytes", () => {
  const digest =
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843";
  expect(
    matchesRazorpaySignature("what do ya want for nothing?", digest, "Jefe"),
  ).toBe(true);
  expect(
    matchesRazorpaySignature("what do ya want for nothing?\n", digest, "Jefe"),
  ).toBe(false);
  expect(
    matchesRazorpaySignature("what do ya want for nothing?", digest, "other"),
  ).toBe(false);
});

it("rejects absent, malformed and wrong-length signatures before comparison", () => {
  for (const signature of [
    null,
    "",
    "not hex",
    "a".repeat(63),
    "a".repeat(65),
    "z".repeat(64),
  ])
    expect(matchesRazorpaySignature("body", signature, "secret")).toBe(false);
});
