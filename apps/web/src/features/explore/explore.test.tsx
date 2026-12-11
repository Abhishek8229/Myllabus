// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourseCard } from "../../lib/api.ts";
import { ExploreLibrary } from "./explore.client.tsx";

// A URL-backed stand-in for the App Router: replace() changes the search params and re-renders.
const nav = vi.hoisted(() => ({
  search: "",
  listeners: new Set<() => void>(),
  replaced: [] as string[],
}));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    nav.listeners.add(listener);
    return () => {
      nav.listeners.delete(listener);
    };
  };
  return {
    usePathname: () => "/explore",
    useRouter: () => ({
      replace: (url: string) => {
        nav.replaced.push(url);
        nav.search = new URL(url, "http://localhost").search;
        for (const listener of nav.listeners) listener();
      },
    }),
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(subscribe, () => nav.search)),
  };
});

const id = (n: number) =>
  `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
function card(n: number, patch: Partial<CourseCard> = {}): CourseCard {
  return {
    id: id(n),
    title: `Course ${String(n)}`,
    summary: "A course.",
    level: "BEGINNER",
    estimatedMinutes: 60,
    lessonCount: 5,
    upvoteCount: 0,
    forkCount: 0,
    enrollmentCount: 0,
    sourceMix: ["article"],
    kind: "CANONICAL",
    platform: false,
    track: "CRASH_COURSE",
    forkedFrom: null,
    viewerUpvoted: false,
    ...patch,
  };
}
const items = [
  card(1, {
    title: "PostgreSQL query performance",
    platform: true,
    track: "DEEP_MASTERY",
    level: "INTERMEDIATE",
  }),
  card(2, { title: "Community SQL joins" }),
];

let root: Root;
let container: HTMLDivElement;
let requests: URL[];
let total: number;

async function render() {
  await act(() => {
    root.render(<ExploreLibrary />);
    return Promise.resolve();
  });
  await settle();
}
/** Lets the stubbed fetch resolve and React commit the result. */
async function settle() {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await Promise.resolve();
    });
}
const lastQuery = () => Object.fromEntries(requests.at(-1)?.searchParams ?? []);
const buttonNamed = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === name,
  ) ?? null;
function labelledBy(control: Element) {
  const ids = control.getAttribute("aria-labelledby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent.trim());
}
function dropdown(label: string) {
  const controls = [...container.querySelectorAll("button[role='combobox']")];
  const control = controls.find((button) => labelledBy(button)[0] === label);
  if (!control) throw new Error(`No ${label} dropdown`);
  return control;
}
const selectedLabel = (label: string) => labelledBy(dropdown(label))[1];
async function openOptions(label: string) {
  const control = dropdown(label);
  await click(control);
  const list = document.getElementById(
    control.getAttribute("aria-controls") ?? "",
  );
  if (list?.getAttribute("role") !== "listbox")
    throw new Error(`No ${label} listbox`);
  return [...list.querySelectorAll("[role='option']")];
}
async function optionLabels(label: string) {
  const options = await openOptions(label);
  await click(dropdown(label));
  return options.map((option) => option.textContent.trim());
}
async function choose(label: string, optionLabel: string) {
  const options = await openOptions(label);
  await click(
    options.find((option) => option.textContent.trim() === optionLabel) ?? null,
  );
}
async function click(el: Element | null) {
  if (!(el instanceof HTMLElement)) throw new Error("Missing control");
  await act(() => {
    el.click();
    return Promise.resolve();
  });
  await settle();
}
async function type(text: string) {
  const input = container.querySelector<HTMLInputElement>("#explore-q");
  if (!input) throw new Error("Missing search box");
  // React tracks the value it last rendered, so typing goes through the native setter.
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the input as `this`
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  await act(() => {
    setValue?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return Promise.resolve();
  });
}
const countText = () =>
  container.querySelector("[aria-live='polite']")?.textContent ?? "";

beforeEach(() => {
  nav.search = "";
  nav.replaced = [];
  requests = [];
  total = 2;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", (input: string) => {
    const url = new URL(input, "http://localhost");
    requests.push(url);
    return Promise.resolve(Response.json({ items, nextCursor: null, total }));
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("/explore discovery bar", () => {
  it("keeps a highlighted Ultimate Courses pill beside Trending, Top and New, outside any dropdown", async () => {
    await render();
    const ultimate = buttonNamed("Ultimate Courses");
    expect(ultimate?.getAttribute("aria-pressed")).toBe("false");
    expect(ultimate?.className).toMatch(/ring-ember-300/);
    expect(ultimate?.closest("[role='combobox']")).toBeNull();
    expect(ultimate?.querySelector("svg")).not.toBeNull();
    const sorts = [
      ...container.querySelectorAll("[role='group'][aria-label='Sort'] button"),
    ];
    expect(
      sorts.map((b) => [b.textContent, b.getAttribute("aria-pressed")]),
    ).toEqual([
      ["Trending", "true"],
      ["Top", "false"],
      ["New", "false"],
    ]);
    // Pressing Ultimate shows only platform courses, in the Built by filter too, and toggles off.
    await click(ultimate);
    expect(lastQuery()).toMatchObject({ by: "platform", sort: "trending" });
    expect(buttonNamed("Ultimate Courses")?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(buttonNamed("Ultimate Courses")?.className).toContain("btn-ember");
    expect(selectedLabel("Built by")).toBe("Platform Default");
    await click(buttonNamed("Ultimate Courses"));
    expect(lastQuery()).not.toHaveProperty("by");
    await click(buttonNamed("Top"));
    expect(lastQuery()).toMatchObject({ sort: "top" });
  });

  it("offers the five filter dropdowns with their options in order", async () => {
    await render();
    expect(await optionLabels("Built by")).toEqual([
      "All",
      "Platform Default",
      "Community Built",
      "Built by Me",
    ]);
    expect(await optionLabels("Track")).toEqual([
      "Any track",
      "Deep Mastery",
      "Essentials",
      "Crash Course",
    ]);
    expect(await optionLabels("Level")).toEqual([
      "All levels",
      "Advanced",
      "Intermediate",
      "Beginner",
    ]);
    expect(await optionLabels("Source")).toEqual([
      "Any source",
      "Video",
      "Articles",
      "Papers",
      "Q&A",
      "Wiki",
      "GitHub Repos",
      "Other",
    ]);
    const topics = await optionLabels("Topics");
    expect(topics[0]).toBe("All topics");
    expect(topics.at(-1)).toBe("Other");
    expect(topics).toEqual(
      expect.arrayContaining([
        "Programming",
        "Data Science & AI",
        "Mathematics",
        "Physics & Astronomy",
        "Biology & Health",
        "Business & Finance",
        "Design",
        "Humanities",
      ]),
    );
    for (const [label, option, key, value] of [
      ["Built by", "Community Built", "by", "community"],
      ["Topics", "Mathematics", "category", "mathematics"],
      ["Track", "Essentials", "track", "ESSENTIALS"],
      ["Level", "Advanced", "level", "ADVANCED"],
      ["Source", "GitHub Repos", "source", "repo"],
    ] as const) {
      await choose(label, option);
      expect(lastQuery()).toMatchObject({ [key]: value });
    }
    expect(lastQuery()).toMatchObject({
      by: "community",
      category: "mathematics",
      track: "ESSENTIALS",
      level: "ADVANCED",
      source: "repo",
    });
  });

  it("requests every Source selection and clears it for Any source", async () => {
    await render();
    const sources = [
      ["Video", "video"],
      ["Articles", "article"],
      ["Papers", "paper"],
      ["Q&A", "qa"],
      ["Wiki", "wiki"],
      ["GitHub Repos", "repo"],
      ["Other", "other"],
    ] as const;
    for (const [label, source] of sources) {
      await choose("Source", label);
      expect(selectedLabel("Source")).toBe(label);
      expect(new URLSearchParams(nav.search).get("source")).toBe(source);
      expect(lastQuery()).toHaveProperty("source", source);
    }
    await choose("Source", "Any source");
    expect(nav.search).toBe("");
    expect(lastQuery()).not.toHaveProperty("source");
  });

  it("shows the live matching count and a one-click Reset only while a search or filter is active", async () => {
    total = 37;
    await render();
    expect(countText()).toBe("37 courses match");
    expect(buttonNamed("Reset")).toBeNull();

    total = 1;
    await choose("Level", "Advanced");
    expect(countText()).toBe("1 course matches");
    expect(buttonNamed("Reset")).not.toBeNull();
    await choose("Track", "Deep Mastery");
    await click(buttonNamed("Ultimate Courses"));

    total = 37;
    await click(buttonNamed("Reset"));
    expect(nav.search).toBe("");
    expect(lastQuery()).toEqual({ sort: "trending", limit: "12" });
    expect(countText()).toBe("37 courses match");
    expect(buttonNamed("Reset")).toBeNull();
    expect(selectedLabel("Level")).toBe("All levels");

    // Typing a search is enough to offer Reset, which also empties the box.
    await type("postgres");
    expect(buttonNamed("Reset")).not.toBeNull();
    await click(buttonNamed("Reset"));
    expect(container.querySelector<HTMLInputElement>("#explore-q")?.value).toBe(
      "",
    );
    expect(buttonNamed("Reset")).toBeNull();
  });

  it("keeps the server's ranked order and gives platform courses a distinct highlighted card", async () => {
    await render();
    const cards = [...container.querySelectorAll("article")];
    expect(cards.map((c) => c.querySelector("h3")?.textContent)).toEqual([
      "PostgreSQL query performance",
      "Community SQL joins",
    ]);
    const [platform, community] = cards;
    expect(platform?.dataset["platform"]).toBe("true");
    expect(platform?.className).toMatch(/ring-2 ring-ember-300/);
    expect(platform?.textContent).toContain("Powered by Myllabus");
    expect(platform?.textContent).toContain("Deep Mastery");
    expect(community?.dataset["platform"]).toBeUndefined();
    expect(community?.textContent).not.toContain("Powered by Myllabus");
    expect(community?.textContent).toContain("Crash Course");
  });

  it("reads filters from the URL, mapping the old readme source to GitHub Repos", async () => {
    nav.search = "?q=sql&by=mine&source=readme&track=CRASH_COURSE";
    await render();
    expect(lastQuery()).toMatchObject({
      q: "sql",
      by: "mine",
      source: "repo",
      track: "CRASH_COURSE",
    });
    expect(selectedLabel("Source")).toBe("GitHub Repos");
    expect(selectedLabel("Built by")).toBe("Built by Me");
    expect(buttonNamed("Reset")).not.toBeNull();
  });
});
