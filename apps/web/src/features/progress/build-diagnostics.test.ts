import { describe, expect, it } from "vitest";
import { builderMailto } from "./build-diagnostics.tsx";

describe("build support email", () => {
  it("prefills the request and each service code in an encoded email draft", () => {
    const email = new URL(
      builderMailto("request-123", [
        { label: "Wiro.ai LLM Gateway", code: "HTTP 402" },
        { label: "PostgreSQL database", code: "P1001" },
      ]),
    );
    expect(email.protocol).toBe("mailto:");
    expect(email.pathname).toBe("abhishek.tiwari1339@gmail.com");
    expect(email.searchParams.get("subject")).toContain(
      "Wiro.ai LLM Gateway (HTTP 402) – request-123",
    );
    expect(email.searchParams.get("body")).toContain("Request ID: request-123");
    expect(email.searchParams.get("body")).toContain(
      "Service: PostgreSQL database\r\nError code: P1001",
    );
  });
});
