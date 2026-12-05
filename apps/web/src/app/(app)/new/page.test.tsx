// @vitest-environment happy-dom

import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Core from "@myllabus/core";
import { AppProviders } from "../../../features/app/providers.client.tsx";
import Page from "./page.tsx";

type MatchResult = { ok: true; value: unknown } | { ok: false; error: string };
const state = vi.hoisted(() => {
  const none = (): MatchResult => ({ ok: true, value: null });
  const calls: string[] = [];
  return { match: none(), calls, viewer: { id: "u1", name: "Ada Lovelace", email: "ada@example.test", image: null } };
});
const matchingCourse: MatchResult = {
  ok: true,
  value: { id: "0190a000-0000-7000-8000-000000000001", title: "SQL joins", summary: "Join tables.", level: "BEGINNER", lessonCount: 6, estimatedMinutes: 60 },
};
const hourMs = 60 * 60 * 1000;

vi.mock("next/navigation", () => ({
  usePathname: () => "/new",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("../../../features/auth/session.ts", () => ({
  requireViewer: () => Promise.resolve(state.viewer),
  requestIp: () => Promise.resolve("203.0.113.9"),
}));
vi.mock("@myllabus/core", async (original) => ({
  // The real, pure input rules; only the database-backed match is stubbed.
  previewTopicNotice: (await original<typeof Core>()).previewTopicNotice,
  findCourseMatch: (_user: string, _ip: string, topic: string) => {
    state.calls.push(topic);
    return Promise.resolve(state.match);
  },
}));

let root: Root;
let container: HTMLDivElement;

async function visit(query: Record<string, string> = {}) {
  act(() => {
    root.render(null);
  });
  const page = await Page({ searchParams: Promise.resolve(query) });
  await act(() => {
    root.render(
      <StrictMode>
        <AppProviders viewer={state.viewer} authAvailable>{page}</AppProviders>
      </StrictMode>,
    );
    return Promise.resolve();
  });
}

function popup() {
  return container.querySelector<HTMLDialogElement>("dialog[open]");
}

function expectTopicFocus() {
  const topic = container.querySelector('input[placeholder="Any topic"]');
  expect(topic).not.toBeNull();
  expect(document.activeElement).toBe(topic);
}

beforeEach(() => {
  state.match = { ok: true, value: null };
  state.calls = [];
  state.viewer.id = "u1";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 503 })));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(0);
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("/new arrival", () => {
  it("checks a searched topic first and opens the match-found popup", async () => {
    state.match = matchingCourse;
    await visit({ topic: "SQL joins" });
    expect(state.calls).toEqual(["SQL joins"]);
    expect(popup()?.textContent).toContain("Congratulations! We found a matching course");
  });

  it("shows the free-library popup when a searched topic has no match", async () => {
    await visit({ topic: "Watercolor landscapes" });
    expect(popup()?.textContent).toContain("Hundreds of free courses are already waiting");
  });

  it("shows the free-library popup on a direct visit without checking for a match", async () => {
    await visit();
    expect(state.calls).toEqual([]);
    expect(popup()?.textContent).toContain("Hundreds of free courses are already waiting");
  });

  it("shows the input guard on arrival and skips the match for an explicit or invalid topic", async () => {
    await visit({ topic: "asjdja" });
    expect(state.calls).toEqual([]);
    expect(container.textContent).toContain("Enter a real learning topic");
    expect(popup()).toBeNull();
    await visit({ topic: "Complete Computer Science" });
    expect(container.textContent).toContain("a whole degree, not one course");
    expect(container.textContent).toContain("Data Structures and Algorithms");
  });

  it("falls back to the free-library popup when the match check fails", async () => {
    state.match = { ok: false, error: "RATE_LIMITED" };
    await visit({ topic: "SQL" });
    expect(popup()?.textContent).toContain("Hundreds of free courses are already waiting");
  });

  it("shares three displays between both popups and restores slots as timestamps expire", async () => {
    vi.setSystemTime(hourMs);
    state.match = matchingCourse;
    await visit({ topic: "SQL joins" });
    expect(popup()?.textContent).toContain("Course match");

    vi.setSystemTime(2 * hourMs);
    await visit();
    expect(popup()?.textContent).toContain("Free course library");

    vi.setSystemTime(3 * hourMs);
    await visit({ topic: "SQL joins" });
    expect(popup()?.textContent).toContain("Course match");

    vi.setSystemTime(25 * hourMs - 1);
    await visit();
    expect(popup()).toBeNull();
    expectTopicFocus();
    expect(container.querySelector("aside h2")?.textContent).toBe("Your course may already exist");

    await visit({ topic: "SQL joins" });
    expect(popup()).toBeNull();
    expectTopicFocus();
    expect(state.calls).toEqual(["SQL joins", "SQL joins", "SQL joins"]);

    vi.setSystemTime(25 * hourMs);
    await visit();
    expect(popup()?.textContent).toContain("Free course library");
    await visit();
    expect(popup()).toBeNull();
    expectTopicFocus();

    vi.setSystemTime(49 * hourMs);
    for (let visitNumber = 1; visitNumber <= 3; visitNumber++) {
      await visit();
      expect(popup()?.textContent).toContain("Free course library");
    }
    await visit();
    expect(popup()).toBeNull();
    expectTopicFocus();
  });

  it("uses a separate allowance for each signed-in learner on the same browser", async () => {
    for (let visitNumber = 1; visitNumber <= 3; visitNumber++) await visit();

    state.viewer.id = "u2";
    await visit();
    expect(popup()?.textContent).toContain("Free course library");

    state.viewer.id = "u1";
    await visit();
    expect(popup()).toBeNull();
    expectTopicFocus();
  });

  it("focuses the topic when browser storage is unavailable", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    await visit();
    expect(popup()).toBeNull();
    expectTopicFocus();
  });

  it("returns focus to the topic after dismissal", async () => {
    await visit();
    const dismiss = Array.from(popup()?.querySelectorAll("button") ?? []).find((button) => button.textContent === "Dismiss");
    expect(dismiss).toBeDefined();
    act(() => {
      dismiss?.click();
    });
    expect(popup()).toBeNull();
    expectTopicFocus();
  });
});
