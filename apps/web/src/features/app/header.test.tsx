import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "../auth/session.ts";
import { accountMenuLinks, isActiveRoute, logoHref, marketingLinks, workspaceLinks } from "./nav.ts";
import { AppProviders } from "./providers.client.tsx";
import { AccountMenu, HeaderActions, HeaderLogo, HeaderNav, quotaSummary } from "./shell.client.tsx";

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

const learner: Viewer = { id: "u1", name: "Ada Lovelace", email: "ada@example.test", image: null };

/** Markup of `node` alone, rendered inside the real providers (whose sign-in dialog is cut away). */
function render(node: ReactNode, viewer: Viewer | null, pathname = "/") {
  navigation.pathname = pathname;
  const html = renderToStaticMarkup(
    <AppProviders viewer={viewer} authAvailable>
      <output>{node}</output>
    </AppProviders>,
  );
  return /<output>(.*)<\/output>/s.exec(html)?.[1] ?? "";
}
const decode = (s: string) => s.replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
/** Anchors in document order. */
function links(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map(([, attrs = "", inner = ""]) => ({
    href: decode(/href="([^"]*)"/.exec(attrs)?.[1] ?? ""),
    label: text(inner),
    current: attrs.includes('aria-current="page"'),
  }));
}
/** The header bar only, without the closed mobile drawer that renders inside a <dialog>. */
const bar = (html: string) => html.split("<dialog")[0] ?? "";

beforeEach(() => {
  navigation.pathname = "/";
});

describe("logged-out marketing header", () => {
  it("links the logo home and shows Explore, How it works and Pricing", () => {
    expect(links(render(<HeaderLogo />, null)).map((l) => l.href)).toEqual(["/"]);
    expect(links(render(<HeaderNav />, null, "/explore")).map((l) => [l.href, l.label])).toEqual([
      ["/explore", "Explore"],
      ["/#how-it-works", "How it works"],
      ["/#pricing", "Pricing"],
    ]);
  });

  it("offers Sign in and one Start learning call to action that open the free library from the landing page", () => {
    const html = render(<HeaderActions dailyGenerations={3} />, null, "/");
    expect(links(bar(html)).map((l) => [l.href, l.label])).toEqual([
      ["/login?returnTo=%2Fexplore", "Sign in"],
      ["/signup?returnTo=%2Fexplore", "Start learning"],
    ]);
    expect(text(html)).not.toContain("New course");
    expect(text(html)).not.toContain("Settings");
    expect(html).not.toContain('aria-label="Account menu"');
  });

  it("lets the welcome route choose the destination when signing in from other pages", () => {
    const html = render(<HeaderActions dailyGenerations={3} />, null, "/explore");
    expect(links(bar(html)).map((l) => l.href)).toEqual(["/login", "/signup"]);
  });
});

describe("logged-in workspace header", () => {
  it("links the logo to the workspace and shows only My courses and Explore", () => {
    expect(links(render(<HeaderLogo />, learner))[0]?.href).toBe("/me");
    expect(links(render(<HeaderNav />, learner)).map((l) => [l.href, l.label])).toEqual([
      ["/me", "My courses"],
      ["/explore", "Explore"],
    ]);
  });

  it("marks only the current route with the active pill", () => {
    const onMe = links(render(<HeaderNav />, learner, "/me"));
    expect(onMe.map((l) => l.current)).toEqual([true, false]);
    const onExplore = links(render(<HeaderNav />, learner, "/explore/rust"));
    expect(onExplore.map((l) => l.current)).toEqual([false, true]);
    expect(links(render(<HeaderNav />, learner, "/settings")).some((l) => l.current)).toBe(false);
    const active = /<a[^>]*aria-current="page"[^>]*>/.exec(render(<HeaderNav />, learner, "/me"))?.[0] ?? "";
    expect(active).toContain("backdrop-blur-md");
    expect(active).toContain("bg-white/10");
  });

  it("shows the streak, the daily limit, one New course button and the avatar menu", () => {
    const html = bar(render(<HeaderActions dailyGenerations={3} />, learner, "/me"));
    expect(links(html).map((l) => [l.href, l.label])).toEqual([
      ["/me", "0 day streak"],
      ["/new", "New course"],
    ]);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(text(html)).toContain("3/day");
    expect(html).toContain('aria-label="Account menu"');
    expect(text(html)).not.toMatch(/Sign in|Start learning|Settings|How it works/);
  });

  it("keeps secondary links and sign out in the avatar menu", () => {
    const html = render(<AccountMenu viewer={learner} />, learner);
    expect(links(html).map((l) => [l.href, l.label])).toEqual([
      ["/settings", "Settings"],
      ["/#pricing", "Plan & Pricing"],
      ["/#how-it-works", "How it works"],
      ["/", "Landing page"],
    ]);
    expect(html.match(/role="menuitem"/g)).toHaveLength(5);
    expect(text(html)).toContain("Sign out");
    expect(text(html)).toContain("ada@example.test");
  });

  it("puts the same links in the mobile drawer", () => {
    const drawer = html("<dialog", render(<HeaderActions dailyGenerations={3} />, learner));
    expect(links(drawer).map((l) => l.label)).toEqual(["My courses", "Explore", "Settings", "Plan & Pricing", "How it works", "Landing page", "New course"]);
    expect(text(drawer)).toContain("Sign out");
    const guest = html("<dialog", render(<HeaderActions dailyGenerations={3} />, null));
    expect(links(guest).map((l) => l.label)).toEqual(["Explore", "How it works", "Pricing", "Start learning", "Sign in"]);
  });
});

function html(from: string, markup: string) {
  return markup.slice(markup.indexOf(from));
}

describe("navigation model", () => {
  it("separates the marketing and workspace link sets", () => {
    expect(logoHref(false)).toBe("/");
    expect(logoHref(true)).toBe("/me");
    expect(marketingLinks.map((l) => l.label)).toEqual(["Explore", "How it works", "Pricing"]);
    expect(workspaceLinks.map((l) => l.label)).toEqual(["My courses", "Explore"]);
    expect(accountMenuLinks.map((l) => l.label)).toEqual(["Settings", "Plan & Pricing", "How it works", "Landing page"]);
  });

  it("matches exact routes and sub-paths, never landing-page anchors", () => {
    expect(isActiveRoute("/me", "/me")).toBe(true);
    expect(isActiveRoute("/me/forks", "/me")).toBe(true);
    expect(isActiveRoute("/media", "/me")).toBe(false);
    expect(isActiveRoute("/", "/#pricing")).toBe(false);
    expect(isActiveRoute("/", "/")).toBe(false);
    expect(isActiveRoute(null, "/me")).toBe(false);
  });
});

describe("daily limit popover", () => {
  const now = Date.parse("2026-12-04T10:00:00.000Z");
  const limits = (used: number, resetsAt: string | null) => ({
    gen: { used, limit: 3, resetsAt },
    tutor: { used: 0, limit: 30, resetsAt: null },
  });

  it("shows how many are left and when the next one rolls over", () => {
    const summary = quotaSummary(limits(1, "2026-12-04T13:12:00.000Z"), 3, 0, now);
    expect(summary.label).toBe("2 left");
    expect(summary.headline).toBe("2 of 3 new courses left");
    expect(summary.rollover).toContain("3h 12m");
    expect(summary.blocked).toBe(false);
  });

  it("explains the rolling window before any course is used", () => {
    const summary = quotaSummary(limits(0, null), 3, 0, now);
    expect(summary.label).toBe("3 left");
    expect(summary.rollover).toBe("Each new course you start rolls over 24 hours later.");
  });

  it("counts down to the next course when the limit is spent", () => {
    const spent = quotaSummary(limits(3, "2026-12-04T10:45:00.000Z"), 3, 0, now);
    expect(spent).toMatchObject({ blocked: true, label: "45m 00s" });
    expect(spent.rollover).toContain("back in 45m 00s");
    const hit = quotaSummary(null, 3, now + 90_000, now);
    expect(hit).toMatchObject({ blocked: true, label: "1m 30s" });
  });
});
