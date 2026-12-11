// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotesPanel } from "./panels.client.tsx";

vi.mock("../app/providers.client.tsx", () => ({
  useSession: () => ({ viewer: { id: "ada" } }),
  useSignIn: () => vi.fn(),
  useApiFailure: () => vi.fn(),
  useNow: () => Date.now(),
  Countdown: () => null,
}));
vi.mock("../learner/balances.client.tsx", () => ({ useBalances: () => null }));

interface Sent {
  url: string;
  method: string;
  markdown: string | null;
  keepalive: boolean;
}

let root: Root;
let container: HTMLDivElement;
let sent: Sent[];
let stored: Map<string, string>;
let failSaves: boolean;

const lessonUrl = (lessonId: string) => `/api/lessons/${lessonId}/notes`;
const saves = () => sent.filter((s) => s.method !== "GET");

beforeEach(() => {
  sent = [];
  stored = new Map();
  failSaves = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body =
      typeof init.body === "string"
        ? (JSON.parse(init.body) as { markdown: string })
        : null;
    sent.push({
      url: input,
      method,
      markdown: body?.markdown ?? null,
      keepalive: init.keepalive === true,
    });
    if (method === "GET")
      return Promise.resolve(
        Response.json({ markdown: stored.get(input) ?? "", updatedAt: null }),
      );
    if (failSaves)
      return Promise.resolve(
        Response.json({ error: "UNAVAILABLE" }, { status: 503 }),
      );
    const markdown = body?.markdown ?? "";
    stored.set(input, markdown);
    return Promise.resolve(
      Response.json({ markdown, updatedAt: "2026-12-11T12:00:00.000Z" }),
    );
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 6; i++)
    await act(async () => {
      await Promise.resolve();
    });
}
/** Renders the study tabs' notes panel, or another tab, which unmounts it. */
async function show(tab: "notes" | "summary", lessonId: string) {
  await act(() => {
    root.render(
      tab === "notes" ? <NotesPanel lessonId={lessonId} /> : <p>Summary</p>,
    );
    return Promise.resolve();
  });
  await settle();
}
function editor() {
  const area = container.querySelector("textarea");
  if (!area) throw new Error("The notes editor is not open");
  return area;
}
async function type(value: string) {
  const area = editor();
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return Promise.resolve();
  });
}

describe("My notes across study tab switches", () => {
  it("saves an edit made less than 700 ms before switching tabs and shows it on return", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await show("notes", "lesson-a");
    await type("Ownership moves values");
    await act(() => {
      vi.advanceTimersByTime(300);
      return Promise.resolve();
    });
    expect(saves()).toEqual([]);
    await show("summary", "lesson-a");
    expect(saves()).toEqual([
      {
        url: lessonUrl("lesson-a"),
        method: "PUT",
        markdown: "Ownership moves values",
        keepalive: true,
      },
    ]);
    expect(stored.get(lessonUrl("lesson-a"))).toBe("Ownership moves values");
    // The pending debounce did not fire later and save a second time.
    await act(() => {
      vi.advanceTimersByTime(2000);
      return Promise.resolve();
    });
    expect(saves()).toHaveLength(1);

    await show("notes", "lesson-a");
    expect(editor().value).toBe("Ownership moves values");
    expect(sent.at(-1)).toMatchObject({ method: "GET" });
  });

  it("keeps a draft whose save failed and retries it when the tab opens again", async () => {
    await show("notes", "lesson-b");
    failSaves = true;
    await type("Borrowing rules");
    await show("summary", "lesson-b");
    expect(saves()).toHaveLength(1);
    expect(stored.has(lessonUrl("lesson-b"))).toBe(false);

    failSaves = false;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await show("notes", "lesson-b");
    expect(editor().value).toBe("Borrowing rules");
    expect(container.textContent).toContain("Unsaved changes");
    await act(() => {
      vi.advanceTimersByTime(700);
      return Promise.resolve();
    });
    await settle();
    expect(saves().at(-1)).toMatchObject({
      method: "PUT",
      markdown: "Borrowing rules",
    });
    expect(stored.get(lessonUrl("lesson-b"))).toBe("Borrowing rules");
  });

  it("flushes the pending draft with keepalive when the page is hidden", async () => {
    await show("notes", "lesson-c");
    await type("Lifetimes annotate references");
    await act(() => {
      window.dispatchEvent(new Event("pagehide"));
      return Promise.resolve();
    });
    await settle();
    expect(saves()).toEqual([
      {
        url: lessonUrl("lesson-c"),
        method: "PUT",
        markdown: "Lifetimes annotate references",
        keepalive: true,
      },
    ]);
    // Once saved, switching tabs has nothing left to send.
    await show("summary", "lesson-c");
    expect(saves()).toHaveLength(1);
  });

  it("sends nothing when the note did not change", async () => {
    stored.set(lessonUrl("lesson-d"), "Already saved");
    await show("notes", "lesson-d");
    expect(editor().value).toBe("Already saved");
    await type("Already saved!");
    await type("Already saved");
    await show("summary", "lesson-d");
    expect(saves()).toEqual([]);
  });
});
