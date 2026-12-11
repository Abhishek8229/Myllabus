import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GuardNotice as Notice } from "../../lib/api.ts";
import { GuardNotice } from "./guard-notice.tsx";

const render = (notice: Notice) =>
  renderToStaticMarkup(
    <GuardNotice notice={notice} onPick={() => undefined} />,
  );
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
const base = { suggestions: [], selfHarm: false };

describe("guard notice", () => {
  it("shows a red policy warning with the ban notice for explicit input", () => {
    const search = render({
      ...base,
      field: "search",
      verdict: "UNSAFE_EXPLICIT",
    });
    expect(search).toContain('role="alert"');
    expect(search).toContain("bg-danger-soft");
    expect(text(search)).toContain(
      "Explicit or harmful searches violate the Myllabus guidelines. Repeated attempts may result in a ban.",
    );
    expect(
      text(render({ ...base, field: "topic", verdict: "UNSAFE_EXPLICIT" })),
    ).toContain("Explicit or harmful requests violate");
  });

  it("offers support instead of a ban warning for self-harm wording", () => {
    const html = text(
      render({
        ...base,
        field: "tutorMessage",
        verdict: "UNSAFE_EXPLICIT",
        selfHarm: true,
      }),
    );
    expect(html).toContain("local crisis line");
    expect(html).not.toContain("ban");
  });

  it("asks for a real learning topic, or for plain text in written fields", () => {
    expect(
      text(
        render({ ...base, field: "topic", verdict: "INVALID_OR_INJECTION" }),
      ),
    ).toContain("Enter a real learning topic");
    expect(
      text(
        render({ ...base, field: "search", verdict: "INVALID_OR_INJECTION" }),
      ),
    ).toContain("Enter a real learning topic");
    for (const field of [
      "priorKnowledge",
      "steerDirection",
      "tutorMessage",
    ] as const)
      expect(
        text(render({ ...base, field, verdict: "INVALID_OR_INJECTION" })),
      ).toContain("Use plain, valid text");
  });

  it("turns each too-broad suggestion into a clickable pill", () => {
    const html = render({
      ...base,
      field: "topic",
      verdict: "TOO_BROAD",
      suggestions: [
        "Cell Biology",
        "Genetics and Heredity",
        "Ecology and Evolution",
      ],
    });
    expect(text(html)).toContain("That's a whole degree, not one course");
    expect(text(html)).toContain("Learn it in batches");
    expect(html.match(/<button type="button"[^>]*rounded-full/g)).toHaveLength(
      3,
    );
    expect(
      text(
        render({
          ...base,
          field: "search",
          verdict: "TOO_BROAD",
          suggestions: ["Cell Biology", "Genetics", "Ecology"],
        }),
      ),
    ).toContain("Results for the broad search are below");
  });
});
