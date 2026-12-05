"use client";

import { ArrowRight, ChevronDown, Flame, LogOut, Menu, Plus, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { RefObject } from "react";
import { Wordmark } from "../../components/icons.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Avatar } from "../../components/ui/primitives.tsx";
import { fetchLimits } from "../../lib/api.ts";
import type { Limits } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { formatWait } from "../../lib/errors.ts";
import type { Viewer } from "../auth/session.ts";
import { signOut } from "../auth/components/google-sign-in.client.tsx";
import { landingSignInHref, landingSignUpHref } from "../../lib/post-auth.ts";
import { useLimitHits, useStreak } from "../learner/learner-state.ts";
import { accountMenuLinks, headerLinks, isActiveRoute, logoHref } from "./nav.ts";
import { useSession } from "./providers.client.tsx";

/**
 * Signed-out auth links. From the landing page both open the free library after sign-in;
 * elsewhere the welcome route decides (/explore for brand-new learners, /me for returning ones).
 */
export function guestAuthLinks(pathname: string | null) {
  return pathname === "/" ? { signIn: landingSignInHref, startLearning: landingSignUpHref } : { signIn: "/login", startLearning: "/signup" };
}

export function HeaderLogo() {
  const { viewer } = useSession();
  return (
    <Link href={logoHref(Boolean(viewer))} aria-label={viewer ? "My courses" : "Myllabus home"} className="shrink-0">
      <Wordmark />
    </Link>
  );
}

export function HeaderNav() {
  const pathname = usePathname();
  const { viewer } = useSession();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {headerLinks(Boolean(viewer)).map((item) => {
        const active = isActiveRoute(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-sm text-stone-300 ring-1 ring-transparent transition-[background-color,color,box-shadow] ring-inset hover:bg-white/[0.06] hover:text-white",
              active && "bg-white/10 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] ring-white/15 backdrop-blur-md hover:bg-white/[0.12]",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function HeaderActions({ dailyGenerations }: { dailyGenerations: number }) {
  const { viewer } = useSession();
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  const [path, setPath] = useState(pathname);
  const guest = guestAuthLinks(pathname);
  // Close the mobile menu after navigation (state adjusted during render, not in an effect).
  if (path !== pathname) {
    setPath(pathname);
    setDrawer(false);
  }

  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      {viewer ? (
        <>
          <StreakBadge />
          <QuotaChip dailyGenerations={dailyGenerations} />
          <LinkButton href="/new" size="sm" className="hidden sm:inline-flex">
            <Plus /> New course
          </LinkButton>
          <UserMenu viewer={viewer} />
        </>
      ) : (
        <>
          <LinkButton href={guest.signIn} variant="ghost-dark" size="sm" className="hidden sm:inline-flex">
            Sign in
          </LinkButton>
          <LinkButton href={guest.startLearning} size="sm" className="hidden sm:inline-flex">
            Start learning <ArrowRight />
          </LinkButton>
        </>
      )}
      <Button
        variant="ghost-dark"
        size="icon-sm"
        className="md:hidden"
        aria-label="Open menu"
        onClick={() => {
          setDrawer(true);
        }}
      >
        <Menu />
      </Button>
      <MobileMenu
        viewer={viewer}
        guest={guest}
        open={drawer}
        onClose={() => {
          setDrawer(false);
        }}
      />
    </div>
  );
}

function MobileMenu({ viewer, guest, open, onClose }: { viewer: Viewer | null; guest: ReturnType<typeof guestAuthLinks>; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const primary = headerLinks(Boolean(viewer));
  const secondary = viewer ? accountMenuLinks : [];
  const row = "flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-stone-800 hover:bg-stone-100";
  return (
    <Dialog open={open} onClose={onClose} variant="right" title="Menu">
      <nav aria-label="Mobile" className="flex flex-col gap-1">
        {primary.map((item) => (
          <Link key={item.href} href={item.href} className={row}>
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </Link>
        ))}
        {secondary.length ? <hr className="my-2 border-stone-100" /> : null}
        {secondary.map((item) => (
          <Link key={item.href} href={item.href} className={cn(row, "font-normal text-stone-700")}>
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="mt-6 grid gap-2">
        {viewer ? (
          <>
            <LinkButton href="/new" size="lg">
              <Plus /> New course
            </LinkButton>
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                void signOut().then(() => {
                  router.push("/");
                  router.refresh();
                });
              }}
            >
              <LogOut /> Sign out
            </Button>
          </>
        ) : (
          <>
            <LinkButton href={guest.startLearning} size="lg">
              Start learning <ArrowRight />
            </LinkButton>
            <LinkButton href={guest.signIn} variant="outline" size="lg">
              Sign in
            </LinkButton>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Closes a popover on an outside click, Escape, or navigation. */
function usePopover(box: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [path, setPath] = useState(pathname);
  if (path !== pathname) {
    setPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key);
    };
  }, [open, box]);
  return [open, setOpen] as const;
}

function StreakBadge() {
  const streak = useStreak();
  return (
    <Link
      href="/me"
      title={streak.current ? `${streak.current}-day streak` : "Finish a lesson today to start a streak"}
      className={cn(
        "hidden h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-medium tabular-nums ring-1 ring-inset transition-colors sm:inline-flex",
        streak.current ? "bg-ember-500/15 text-ember-200 ring-ember-400/30 hover:bg-ember-500/25" : "text-stone-400 ring-white/10 hover:text-stone-200",
      )}
    >
      <Flame className={cn("size-3.5", streak.current ? "fill-ember-400 text-ember-400" : "")} />
      {streak.current}
      <span className="sr-only">day streak</span>
    </Link>
  );
}

/**
 * The chip label and popover copy for the daily new-course limit. Each generation rolls back 24
 * hours after it was used, so `resetsAt` is when the next one returns.
 */
export function quotaSummary(limits: Limits | null, dailyGenerations: number, blockedUntil: number, now: number) {
  const total = limits?.gen.limit ?? dailyGenerations;
  const resetsAt = limits?.gen.resetsAt ? Date.parse(limits.gen.resetsAt) : 0;
  const waitUntil = blockedUntil > now ? blockedUntil : resetsAt > now ? resetsAt : 0;
  const left = blockedUntil > now ? 0 : limits ? Math.max(0, limits.gen.limit - limits.gen.used) : null;
  const wait = waitUntil ? formatWait((waitUntil - now) / 1000) : null;
  return {
    blocked: left === 0,
    label: left === null ? `${total}/day` : left === 0 && wait ? wait : `${left} left`,
    headline: left === null ? `${total} new courses a day` : `${left} of ${total} new courses left`,
    rollover:
      left === 0 && wait
        ? `You've used today's new courses. The next one is back in ${wait}.`
        : wait
          ? `Your next used course comes back in ${wait}. Each one rolls over 24 hours after you start it.`
          : "Each new course you start rolls over 24 hours later.",
  };
}

function QuotaChip({ dailyGenerations }: { dailyGenerations: number }) {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [hits] = useLimitHits();
  const [now, setNow] = useState(() => Date.now());
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = usePopover(box);
  const panel = useId();

  const load = useCallback(() => {
    void fetchLimits().then((r) => {
      if (r.ok) setLimits(r.data);
    });
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(() => {
      setNow(Date.now());
    }, 15000);
    return () => {
      window.clearInterval(t);
    };
  }, [load]);

  const blockedUntil = hits["gen"] ? Date.parse(hits["gen"]) : 0;
  const summary = quotaSummary(limits, dailyGenerations, blockedUntil, now);

  return (
    <div ref={box} className="relative hidden md:block">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        aria-haspopup="dialog"
        onClick={() => {
          // Re-read on open so the count reflects a course started a moment ago.
          if (!open) {
            setNow(Date.now());
            load();
          }
          setOpen((v) => !v);
        }}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium ring-1 ring-inset transition-colors",
          summary.blocked ? "bg-ember-500/15 text-ember-200 ring-ember-400/30" : "text-stone-300 ring-white/10 hover:text-white",
          open && !summary.blocked && "bg-white/[0.08] text-white",
        )}
      >
        {summary.blocked ? <Timer className="size-3.5" /> : <Sparkles className="size-3.5" />}
        <span className="tabular-nums">{summary.label}</span>
        <span className="sr-only">new course generations, show details</span>
      </button>
      {open ? (
        <div id={panel} role="dialog" aria-label="Daily limit" className="absolute top-10 right-0 z-50 w-72 animate-pop rounded-2xl bg-white p-4 text-stone-800 shadow-lift">
          <p className="font-display text-sm font-semibold">{summary.headline}</p>
          <p className="mt-1 text-[13px] leading-5 text-stone-600">{summary.rollover}</p>
          <p className="mt-2 text-[13px] leading-5 text-stone-600">Opening a course someone already built never counts.</p>
          {limits ? (
            <p className="mt-3 text-[13px] text-stone-600">
              Tutor: {Math.max(0, limits.tutor.limit - limits.tutor.used)} of {limits.tutor.limit} messages left
            </p>
          ) : null}
          <Link href="/#pricing" className="mt-3 inline-block text-[13px] font-medium text-ember-700 hover:underline">
            See all limits
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function UserMenu({ viewer }: { viewer: Viewer }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = usePopover(box);
  return (
    <div ref={box} className="relative hidden sm:block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="flex items-center gap-1 rounded-full p-0.5 pr-1.5 text-stone-300 ring-1 ring-white/10 hover:text-white hover:ring-white/25"
      >
        <Avatar name={viewer.name} image={viewer.image} className="size-7" />
        <ChevronDown className="size-3.5" />
      </button>
      {open ? <AccountMenu viewer={viewer} /> : null}
    </div>
  );
}

/** The avatar dropdown panel: secondary workspace links and sign out. */
export function AccountMenu({ viewer }: { viewer: Viewer }) {
  const router = useRouter();
  return (
    <div role="menu" aria-label="Account" className="absolute top-11 right-0 z-50 w-64 animate-pop overflow-hidden rounded-2xl bg-white text-stone-800 shadow-lift">
      <div className="flex items-center gap-3 border-b border-stone-100 p-4">
        <Avatar name={viewer.name} image={viewer.image} className="size-9" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{viewer.name}</p>
          <p className="truncate text-xs text-stone-500">{viewer.email}</p>
        </div>
      </div>
      <div className="p-1.5">
        {accountMenuLinks.map((item) => (
          <Link role="menuitem" key={item.href} href={item.href} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-stone-100">
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </Link>
        ))}
      </div>
      <div className="border-t border-stone-100 p-1.5">
        <button
          role="menuitem"
          type="button"
          onClick={() => {
            void signOut().then(() => {
              router.push("/");
              router.refresh();
            });
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-stone-100"
        >
          <LogOut className="size-4 text-stone-500" />
          Sign out
        </button>
      </div>
    </div>
  );
}
