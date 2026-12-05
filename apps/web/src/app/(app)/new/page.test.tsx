import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../../features/app/providers.client.tsx";
import Page from "./page.tsx";

type MatchResult = { ok: true; value: unknown } | { ok: false; error: string };
const state = vi.hoisted(() => {
  const none = (): MatchResult => ({ ok: true, value: null });
  const calls: string[] = [];
  return { match: none(), calls };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/new",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("../../../features/auth/session.ts", () => ({
  requireViewer: () => Promise.resolve({ id: "u1", name: "Ada Lovelace", email: "ada@example.test", image: null }),
  requestIp: () => Promise.resolve("203.0.113.9"),
}));
vi.mock("@myllabus/core", () => ({
  findCourseMatch: (_user: string, _ip: string, topic: string) => {
    state.calls.push(topic);
    return Promise.resolve(state.match);
  },
}));

async function visit(query: Record<string, string> = {}) {
  const page = await Page({ searchParams: Promise.resolve(query) });
  return renderToStaticMarkup(
    <AppProviders viewer={{ id: "u1", name: "Ada Lovelace", email: "ada@example.test", image: null }} authAvailable>
      {page}
    </AppProviders>,
  ).replace(/<[^>]+>/g, " ");
}

beforeEach(() => {
  state.match = { ok: true, value: null };
  state.calls = [];
});

describe("/new arrival", () => {
  it("checks a searched topic first and opens the match-found popup", async () => {
    state.match = {
      ok: true,
      value: { id: "0190a000-0000-7000-8000-000000000001", title: "SQL joins", summary: "Join tables.", level: "BEGINNER", lessonCount: 6, estimatedMinutes: 60 },
    };
    const page = await visit({ topic: "SQL joins" });
    expect(state.calls).toEqual(["SQL joins"]);
    expect(page).toContain("Congratulations! We found a matching course");
    expect(page).not.toContain("Hundreds of free courses");
  });

  it("shows the free-library popup when a searched topic has no match", async () => {
    const page = await visit({ topic: "Watercolor landscapes" });
    expect(page).toContain("Hundreds of free courses are already waiting");
    expect(page).not.toContain("Congratulations");
  });

  it("shows the free-library popup on a direct visit without checking for a match", async () => {
    const page = await visit();
    expect(state.calls).toEqual([]);
    expect(page).toContain("Hundreds of free courses are already waiting");
  });

  it("falls back to the free-library popup when the match check fails", async () => {
    state.match = { ok: false, error: "RATE_LIMITED" };
    expect(await visit({ topic: "SQL" })).toContain("Hundreds of free courses are already waiting");
  });
});
