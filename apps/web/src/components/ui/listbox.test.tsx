// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Listbox } from "./listbox.client.tsx";

const options = [
  { key: "", label: "All levels" },
  { key: "ADVANCED", label: "Advanced" },
  { key: "INTERMEDIATE", label: "Intermediate" },
  { key: "BEGINNER", label: "Beginner" },
];

let root: Root;
let container: HTMLDivElement;
let picked: string[];

function Harness() {
  const [value, setValue] = useState("");
  return (
    <>
      <Listbox
        label="Level"
        value={value}
        options={options}
        onChange={(next) => {
          picked.push(next);
          setValue(next);
        }}
      />
      <p id="outside">Outside</p>
    </>
  );
}

const trigger = () => {
  const el = container.querySelector<HTMLButtonElement>(
    "button[role='combobox']",
  );
  if (!el) throw new Error("Missing trigger");
  return el;
};
const listbox = () => container.querySelector("[role='listbox']");
const active = () =>
  document.getElementById(trigger().getAttribute("aria-activedescendant") ?? "")
    ?.textContent;
async function key(name: string) {
  await act(() => {
    trigger().dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
    return Promise.resolve();
  });
}
async function run(fn: () => void) {
  await act(() => {
    fn();
    return Promise.resolve();
  });
}

beforeEach(() => {
  picked = [];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(<Harness />);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("Listbox", () => {
  it("renders a pill trigger named by its label and value, closed until used", () => {
    expect(trigger().getAttribute("aria-haspopup")).toBe("listbox");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(trigger().className).toContain("rounded-full");
    const names = (trigger().getAttribute("aria-labelledby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(names).toEqual(["Level", "All levels"]);
    expect(listbox()).toBeNull();
  });

  it("opens a floating panel that marks the selected option and picks with the keyboard", async () => {
    await key("ArrowDown");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    const panel = listbox()?.parentElement;
    expect(panel?.className).toMatch(
      /rounded-2xl[^"]*shadow-lift|shadow-lift[^"]*rounded-2xl/,
    );
    expect(panel?.className).toContain("animate-pop");
    expect(container.querySelector("[aria-selected='true']")?.textContent).toBe(
      "All levels",
    );
    expect(active()).toBe("All levels");
    await key("ArrowDown");
    await key("ArrowDown");
    expect(active()).toBe("Intermediate");
    await key("End");
    expect(active()).toBe("Beginner");
    await key("Home");
    await key("ArrowDown");
    await key("Enter");
    expect(picked).toEqual(["ADVANCED"]);
    expect(listbox()).toBeNull();
    expect(trigger().dataset["filtered"]).toBe("true");
    expect(trigger().className).toContain("bg-ember-50");
    await key(" ");
    expect(container.querySelector("[aria-selected='true']")?.textContent).toBe(
      "Advanced",
    );
  });

  it("jumps by typed letters and closes on Escape or an outside click without picking", async () => {
    await key("b");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(active()).toBe("Beginner");
    await key("Escape");
    expect(listbox()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await run(() => {
      trigger().click();
    });
    expect(listbox()).not.toBeNull();
    await run(() => {
      document
        .getElementById("outside")
        ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(listbox()).toBeNull();
    expect(picked).toEqual([]);
  });

  it("picks an option with the mouse and ignores re-picking the current value", async () => {
    await run(() => {
      trigger().click();
    });
    const option = [
      ...container.querySelectorAll<HTMLElement>("[role='option']"),
    ].find((o) => o.textContent === "Intermediate");
    await run(() => {
      option?.click();
    });
    expect(picked).toEqual(["INTERMEDIATE"]);
    await run(() => {
      trigger().click();
    });
    await run(() => {
      container.querySelector<HTMLElement>("[aria-selected='true']")?.click();
    });
    expect(picked).toEqual(["INTERMEDIATE"]);
  });
});
