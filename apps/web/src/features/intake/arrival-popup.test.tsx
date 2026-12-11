import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  ArrivalPopup,
  FreeLibraryPopup,
  MatchFoundPopup,
} from "./arrival-popup.client.tsx";
import type { MatchedCourse } from "./arrival-popup.client.tsx";

const course: MatchedCourse = {
  id: "0190a000-0000-7000-8000-000000000001",
  title: "PostgreSQL query performance",
  summary: "Read query plans and choose the right index.",
  level: "BEGINNER",
  lessonCount: 12,
  estimatedMinutes: 150,
};
const render = (topic: string, match: MatchedCourse | null) =>
  renderToStaticMarkup(
    match ? (
      <MatchFoundPopup open onClose={vi.fn()} topic={topic} match={match} />
    ) : (
      <FreeLibraryPopup open onClose={vi.fn()} topic={topic} />
    ),
  );
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
/** The opening tag of the link or button whose own text starts with `label`. */
function control(html: string, label: string) {
  const at = html.search(new RegExp(">\\s*" + label + "\\s*(<|$)"));
  const start = Math.max(
    html.lastIndexOf("<a ", at),
    html.lastIndexOf("<button", at),
  );
  return html.slice(start, html.indexOf(">", start) + 1);
}

it("waits for the browser allowance check before rendering either popup", () => {
  for (const match of [course, null]) {
    expect(
      renderToStaticMarkup(
        <ArrivalPopup
          userId="u1"
          topic="PostgreSQL"
          match={match}
          onDismiss={vi.fn()}
        />,
      ),
    ).toBe("");
  }
});

describe("match-found popup", () => {
  const html = render("PostgreSQL query tuning", course);

  it("congratulates the learner on a warm-white card with a soft green border and eyebrow", () => {
    expect(text(html)).toContain("Congratulations! We found a matching course");
    expect(text(html)).toContain("PostgreSQL query performance");
    expect(text(html)).toContain("12 lessons");
    expect(text(html)).toContain("“PostgreSQL query tuning”");
    expect(html).toMatch(
      /class="[^"]*rounded-3xl[^"]*from-ember-50\/60[^"]*ring-green-200\/80/,
    );
    // The eyebrow pill sits above the heading, not inside it.
    expect(html.indexOf("Course match")).toBeLessThan(html.indexOf("<h2"));
    expect(/<h2[^>]*>(.*?)<\/h2>/s.exec(html)?.[1]).not.toContain(
      "Course match",
    );
    expect(html).toMatch(
      /class="[^"]*rounded-full[^"]*bg-green-50[^"]*"[^>]*>.*?Course match/s,
    );
  });

  it("links to the course with a green button and dismisses with a red one", () => {
    const open = control(html, "Open this course");
    expect(open).toContain(
      `href="/c/${course.id}/postgresql-query-performance"`,
    );
    expect(open).toMatch(/bg-green-100[^"]*text-green-800/);
    expect(open).toContain("rounded-full");
    const dismiss = control(html, "Dismiss");
    expect(dismiss).toContain("<button");
    expect(dismiss).toMatch(/bg-red-50[^"]*text-red-700/);
    expect(dismiss).toContain("rounded-full");
    expect(text(html)).not.toContain("Hundreds of free courses");
  });
});

describe("free-library popup", () => {
  it("is the default for a direct visit, with a green /explore button and a red Dismiss", () => {
    const html = render("", null);
    expect(text(html)).toContain(
      "Hundreds of free courses are already waiting",
    );
    expect(text(html)).not.toContain("Congratulations");
    const explore = control(html, "Explore free courses");
    expect(explore).toContain('href="/explore"');
    expect(explore).toMatch(
      /bg-green-100[^"]*rounded-full|rounded-full[^"]*bg-green-100/,
    );
    expect(control(html, "Dismiss")).toMatch(
      /bg-red-50[^"]*rounded-full|rounded-full[^"]*bg-red-50/,
    );
    expect(html).toMatch(/class="[^"]*rounded-3xl[^"]*ring-stone-200\/70/);
    expect(html.indexOf("Free course library")).toBeLessThan(
      html.indexOf("<h2"),
    );
    // Feature pills are warm neutral.
    expect(html).toMatch(
      /<li class="[^"]*rounded-full bg-stone-100[^"]*">.*?Zero credits/s,
    );
  });

  it("names a searched topic that has no match yet", () => {
    const html = render("Watercolor landscapes", null);
    expect(text(html)).toContain(
      "Nothing ready-made for “Watercolor landscapes” yet",
    );
    expect(control(html, "Explore free courses")).toContain('href="/explore"');
  });
});
