import { beforeEach, describe, expect, it, vi } from "vitest";
import { releaseFirecrawl } from "./limits.ts";

const transaction = vi.hoisted(() => ({
  zrem: vi.fn().mockReturnThis(),
  set: vi.fn(),
  eval: vi.fn(),
  exec: vi.fn().mockResolvedValue([]),
}));
vi.mock("./index.ts", () => ({
  getRedis: () => ({ multi: () => transaction }),
}));

const fingerprint = "deadbeef";
const blocked = `fc:key:${fingerprint}:blocked`;

describe("Firecrawl lease release", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("disables a key on HTTP 401", async () => {
    await releaseFirecrawl(fingerprint, "lease", 401, 60000);
    expect(transaction.set).toHaveBeenCalledExactlyOnceWith(
      blocked,
      "disabled",
    );
    expect(transaction.eval).not.toHaveBeenCalled();
  });

  it.each([
    { status: 402, state: "exhausted" },
    { status: 429, state: "cooldown" },
  ])("sets $state on HTTP $status", async ({ status, state }) => {
    await releaseFirecrawl(fingerprint, "lease", status, 3000);
    expect(transaction.eval).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("'PX'"),
      1,
      blocked,
      state,
      status === 402 ? expect.any(Number) : 3000,
    );
    expect(transaction.set).not.toHaveBeenCalled();
  });

  it.each([200, 403, 503])(
    "releases both leases without changing key health on HTTP %i",
    async (status) => {
      await releaseFirecrawl(fingerprint, "lease", status, 3000);
      expect(transaction.zrem.mock.calls).toEqual([
        ["fc:global:leases", "lease"],
        [`fc:key:${fingerprint}:leases`, "lease"],
      ]);
      expect(transaction.set).not.toHaveBeenCalled();
      expect(transaction.eval).not.toHaveBeenCalled();
      expect(transaction.exec).toHaveBeenCalledTimes(1);
    },
  );
});
