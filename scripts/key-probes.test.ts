import { afterEach, expect, it, vi } from "vitest";
import { generationConfig } from "@myllabus/config";
import { apiChecks, httpProbe } from "./key-probes.ts";

afterEach(() => vi.unstubAllGlobals());

it("reports only allowlisted numeric quota headers and excludes the error body", async () => {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(
    new Response("Provider echoed a credential", {
      status: 401,
      headers: {
        "x-ratelimit-remaining": "12",
        "x-ratelimit-remaining-tokens": "echoed-credential",
        location: "https://example.test/?key=echoed-credential",
      },
    }),
  );
  vi.stubGlobal("fetch", transport);
  const inspect = vi.fn(() => ({ passed: true }));
  await expect(httpProbe("https://example.test", inspect)).resolves.toEqual({
    passed: false,
    status: 401,
    quota: "remaining=12",
    detail: "HTTP request failed",
  });
  expect(inspect).not.toHaveBeenCalled();
  expect(transport.mock.calls[0]?.[1]?.redirect).toBe("manual");
});

it("keeps Firecrawl key results separate and rejects a Stack Exchange error in HTTP 200", async () => {
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ success: true, data: { remainingCredits: 100 } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json({ error_id: 400, quota_remaining: 100 }),
    );
  vi.stubGlobal("fetch", transport);
  const config = {
    ...generationConfig(),
    FIRECRAWL_API_KEYS: ["fixture-first", "fixture-second"],
    STACKEXCHANGE_KEY: "fixture-stack",
  };
  const checks = apiChecks(config).filter(
    ({ label }) => label.startsWith("Firecrawl") || label === "Stack Exchange",
  );
  const results = await Promise.all(
    checks.map(({ run }) => {
      if (!run) throw new Error("Expected a configured fixture key");
      return run();
    }),
  );
  expect(results).toEqual([
    { passed: true, status: 200, quota: "credits=100" },
    { passed: false, status: 401, quota: "", detail: "HTTP request failed" },
    {
      passed: false,
      status: 200,
      quota: "",
      detail: "Question or quota missing",
    },
  ]);
  expect(
    transport.mock.calls
      .slice(0, 2)
      .map(([, init]) => new Headers(init?.headers).get("Authorization")),
  ).toEqual(["Bearer fixture-first", "Bearer fixture-second"]);
});
