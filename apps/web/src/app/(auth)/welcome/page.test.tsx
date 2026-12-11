import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "./page.tsx";
import { AuthPage } from "../../../features/auth/auth-page.tsx";

const state = vi.hoisted(() => ({
  viewer: null as {
    id: string;
    name: string;
    email: string;
    image: string | null;
  } | null,
  history: { enrolled: 0, built: 0 },
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("../../../features/auth/session.ts", () => ({
  getViewer: () => Promise.resolve(state.viewer),
  authAvailable: () => true,
}));
vi.mock("@myllabus/core", () => ({
  learnerHistory: () => Promise.resolve(state.history),
}));

class Redirect extends Error {
  constructor(readonly url: string) {
    super("NEXT_REDIRECT");
  }
}
async function destination(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
  return null;
}
const params = (value: Record<string, string> = {}) => Promise.resolve(value);
const learner = {
  id: "u1",
  name: "Ada",
  email: "ada@example.test",
  image: null,
};

beforeEach(() => {
  state.viewer = learner;
  state.history = { enrolled: 0, built: 0 };
});

describe("post-auth welcome route", () => {
  it("sends a brand-new learner to /explore", async () => {
    expect(await destination(() => Page({ searchParams: params() }))).toBe(
      "/explore",
    );
  });

  it("sends a returning learner to /me", async () => {
    state.history = { enrolled: 1, built: 2 };
    expect(await destination(() => Page({ searchParams: params() }))).toBe(
      "/me",
    );
  });

  it("honors a topic search return path for new and returning learners", async () => {
    const searchParams = () => params({ returnTo: "/new?topic=PostgreSQL" });
    expect(
      await destination(() => Page({ searchParams: searchParams() })),
    ).toBe("/new?topic=PostgreSQL");
    state.history = { enrolled: 5, built: 5 };
    expect(
      await destination(() => Page({ searchParams: searchParams() })),
    ).toBe("/new?topic=PostgreSQL");
  });

  it("asks a signed-out visitor to sign in", async () => {
    state.viewer = null;
    expect(await destination(() => Page({ searchParams: params() }))).toBe(
      "/login",
    );
  });
});

describe("sign-in and sign-up pages for a signed-in visitor", () => {
  it("defer to the welcome route when no page was requested", async () => {
    for (const mode of ["login", "signup"] as const)
      expect(
        await destination(() => AuthPage({ mode, searchParams: params() })),
      ).toBe("/welcome");
  });

  it("follow the landing page to /explore and a topic search to /new", async () => {
    expect(
      await destination(() =>
        AuthPage({
          mode: "login",
          searchParams: params({ returnTo: "/explore" }),
        }),
      ),
    ).toBe("/explore");
    expect(
      await destination(() =>
        AuthPage({
          mode: "signup",
          searchParams: params({ returnTo: "/new?topic=SQL" }),
        }),
      ),
    ).toBe("/new?topic=SQL");
  });
});
