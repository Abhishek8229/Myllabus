import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGoogleAuthConfig } from "./index.ts";

describe("Google sign-in configuration", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("BETTER_AUTH_URL", undefined);
    vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "test-client-id");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "test-client-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses APP_URL as the default OAuth origin", () => {
    expect(getGoogleAuthConfig()?.baseURL).toBe("http://localhost:3000");
  });

  it("uses the configured Better Auth URL when provided", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://myllabus.example.test");
    expect(getGoogleAuthConfig()?.baseURL).toBe(
      "https://myllabus.example.test",
    );
  });

  it.each([
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "BETTER_AUTH_SECRET",
  ])("keeps sign-in unavailable when %s is empty", (variable) => {
    vi.stubEnv(variable, "");
    expect(getGoogleAuthConfig()).toBeUndefined();
  });

  it("rejects a configured secret shorter than 32 characters", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "too-short");
    expect(() => getGoogleAuthConfig()).toThrow();
  });
});
