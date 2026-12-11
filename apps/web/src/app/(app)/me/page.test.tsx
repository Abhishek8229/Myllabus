import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Page from "./page.tsx";

vi.mock("../../../features/auth/session.ts", () => ({
  requireViewer: () =>
    Promise.resolve({
      id: "u1",
      name: "Ada Lovelace",
      email: "ada@example.test",
      image: null,
    }),
}));
vi.mock("../../../features/dashboard/dashboard.client.tsx", () => ({
  Dashboard: () => null,
}));

describe("/me header", () => {
  it("keeps Settings and leaves New course to the top navbar", async () => {
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('href="/settings"');
    expect(html).not.toContain('href="/new"');
    expect(html).not.toContain("New course");
  });
});
