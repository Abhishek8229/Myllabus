import Link from "next/link";
import type { ReactNode } from "react";
import { GitHubIcon, Wordmark } from "../../components/icons.tsx";
import { SectionEyebrow } from "../../components/ui/primitives.tsx";
import { cn } from "../../lib/cn.ts";
import { site } from "../../lib/site.ts";
import { HeaderActions, HeaderLogo, HeaderNav } from "./shell.client.tsx";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950">
      <a
        href="#main"
        className="sr-only rounded-md bg-white px-3 py-2 text-sm text-stone-900 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <HeaderLogo />
        <HeaderNav />
        <div className="ml-auto">
          <HeaderActions />
        </div>
      </div>
    </header>
  );
}

const footerColumns = [
  {
    title: "Product",
    links: [
      { href: "/new", label: "New course" },
      { href: "/explore", label: "Explore courses" },
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#pricing", label: "Pricing and limits" },
    ],
  },
  {
    title: "Open source",
    links: [
      { href: site.repoUrl, label: "Source code", external: true },
      {
        href: `${site.repoUrl}#self-hosting`,
        label: "Self-hosting",
        external: true,
      },
      {
        href: `${site.repoUrl}/blob/main/.env.example`,
        label: "Bring your own keys",
        external: true,
      },
      {
        href: `${site.repoUrl}/issues`,
        label: "Report an issue",
        external: true,
      },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      {
        href: `mailto:${site.contactEmail}?subject=Content%20takedown`,
        label: "Content takedown",
        external: true,
      },
    ],
  },
];

/** Black footer. `fade` adds the white-to-ember-to-black transition used after white pages. */
export function SiteFooter({ fade = true }: { fade?: boolean }) {
  return (
    <footer className="text-stone-400">
      {fade ? <div aria-hidden="true" className="bg-footer-fade h-40" /> : null}
      <div className="bg-ink-950">
        <div className="mx-auto max-w-7xl px-4 pt-14 pb-10 sm:px-6">
          <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
            <div className="max-w-xs">
              <Wordmark />
              <p className="mt-4 text-sm leading-6">
                {site.tagline} Every lesson links to the video, article or
                README it came from.
              </p>
              <a
                href={site.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="press-spring mt-5 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-300 ring-1 ring-white/10 hover:text-white hover:ring-white/25"
              >
                <GitHubIcon /> Star on GitHub
              </a>
            </div>
            {footerColumns.map((col) => (
              <div key={col.title}>
                <SectionEyebrow className="text-stone-200">
                  {col.title}
                </SectionEyebrow>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      {"external" in l ? (
                        <a
                          href={l.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm hover:text-white"
                        >
                          {l.label}
                        </a>
                      ) : (
                        <Link
                          href={l.href}
                          className="text-sm hover:text-white"
                        >
                          {l.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-14 flex flex-col gap-3 border-t border-white/[0.07] pt-6 text-xs sm:flex-row sm:items-center sm:justify-between">
            <p>
              © {new Date().getFullYear()} {site.copyrightHolder}. Released
              under the {site.licenseName} license.
            </p>
            <p className="text-stone-400">
              Video plays on YouTube. Articles and READMEs belong to their
              authors.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}

/** Internal page hero: dark top flowing through warm orange into white, matching the landing page. */
export function PageHero({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
  compact = false,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <section
      className={cn(
        "bg-page-top",
        compact ? "pt-12 pb-24" : "pt-14 pb-32",
        className,
      )}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl animate-blur-in">
            {eyebrow ? (
              <div className="mb-3 text-sm font-semibold text-ink-950/85">
                {eyebrow}
              </div>
            ) : null}
            <h1 className="text-on-ember font-display text-3xl font-semibold text-white sm:text-[40px] sm:leading-[1.1]">
              {title}
            </h1>
            {description ? (
              <div className="mt-3 max-w-2xl text-[15px] leading-7 font-medium text-ink-950/85">
                {description}
              </div>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
          ) : null}
        </div>
        {children}
      </div>
    </section>
  );
}

export function PageBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative mx-auto -mt-20 max-w-7xl px-4 sm:px-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Main landmark plus the fading black footer, used by every route group except the landing page. */
export function PageShell({ children }: { children: ReactNode }) {
  return (
    <>
      <main id="main" className="min-h-[60dvh]">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
