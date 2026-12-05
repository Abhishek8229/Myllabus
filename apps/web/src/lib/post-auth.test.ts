import { describe, expect, it } from "vitest";
import { authCallbackPath, landingSignInHref, landingSignUpHref, postAuthPath, topicSearchPath, welcomePath } from "./post-auth.ts";

const brandNew = { enrolled: 0, built: 0 };

describe("post-auth destination", () => {
  it("sends brand-new learners to the free library", () => {
    expect(postAuthPath(undefined, brandNew)).toBe("/explore");
    expect(postAuthPath(welcomePath, brandNew)).toBe("/explore");
  });

  it("sends returning learners with an enrolled or built course to their courses", () => {
    expect(postAuthPath(undefined, { enrolled: 2, built: 0 })).toBe("/me");
    expect(postAuthPath(undefined, { enrolled: 0, built: 1 })).toBe("/me");
  });

  it("carries a landing-page topic search to /new for every learner", () => {
    const search = topicSearchPath("  Rust ownership & borrowing ");
    expect(search).toBe("/new?topic=Rust%20ownership%20%26%20borrowing");
    expect(postAuthPath(search, brandNew)).toBe(search);
    expect(postAuthPath(search, { enrolled: 4, built: 4 })).toBe(search);
    expect(topicSearchPath("   ")).toBe("/new");
  });

  it("opens the free library after landing-page Sign in and Start learning, even for returning learners", () => {
    expect(landingSignInHref).toBe("/login?returnTo=%2Fexplore");
    expect(landingSignUpHref).toBe("/signup?returnTo=%2Fexplore");
    expect(postAuthPath("/explore", { enrolled: 3, built: 1 })).toBe("/explore");
  });

  it("keeps deep links and refuses off-site return paths", () => {
    expect(postAuthPath("/c/abc/rust", { enrolled: 1, built: 0 })).toBe("/c/abc/rust");
    expect(postAuthPath("//evil.example", brandNew)).toBe("/explore");
    expect(postAuthPath("https://evil.example", { enrolled: 1, built: 0 })).toBe("/me");
  });

  it("asks Google to return to the welcome route when the flow named no page", () => {
    expect(authCallbackPath(undefined)).toBe(welcomePath);
    expect(authCallbackPath("/explore")).toBe("/explore");
    expect(authCallbackPath("//evil.example")).toBe(welcomePath);
  });
});
