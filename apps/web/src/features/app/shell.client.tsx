"use client";

import { BookOpen, ChevronDown, Compass, Flame, LayoutGrid, LogOut, Menu, Plus, Settings, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GitHubIcon } from "../../components/icons.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Avatar } from "../../components/ui/primitives.tsx";
import { fetchLimits } from "../../lib/api.ts";
import type { Limits } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { formatWait } from "../../lib/errors.ts";
import { site } from "../../lib/site.ts";
import { signOut } from "../auth/components/google-sign-in.client.tsx";
import { useLimitHits, useStreak } from "../learner/learner-state.ts";
import { useSession, useSignIn } from "./providers.client.tsx";

const nav = [
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/#how-it-works", label: "How it works", icon: Sparkles },
  { href: "/#pricing", label: "Pricing", icon: LayoutGrid },
];

export function HeaderNav() {
  const pathname = usePathname();
  const { viewer } = useSession();
  const items = viewer ? [...nav.slice(0, 1), { href: "/me", label: "My courses", icon: BookOpen }, ...nav.slice(1)] : nav;
  return (
    <nav aria-label="Main" className="hidden items-center gap-0.5 md:flex">
      {items.map((item) => {
        const active = item.href.startsWith("/#") ? false : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm text-stone-300 transition-colors hover:bg-white/[0.07] hover:text-white",
              active && "bg-white/[0.08] text-white",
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
  const openSignIn = useSignIn();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  const [path, setPath] = useState(pathname);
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
        </>
      ) : null}
      <Button
        size="sm"
        className="hidden sm:inline-flex"
        onClick={() => {
          if (viewer) router.push("/new");
          else openSignIn({ reason: "Sign in to build a course. It's free, and courses other learners already built open instantly.", returnTo: "/new" });
        }}
      >
        <Plus /> New course
      </Button>
      {viewer ? (
        <UserMenu />
      ) : (
        <LinkButton href="/login" variant="ghost-dark" size="sm" className="hidden sm:inline-flex">
          Sign in
        </LinkButton>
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
      <Dialog
        open={drawer}
        onClose={() => {
          setDrawer(false);
        }}
        variant="right"
        title="Menu"
      >
        <nav aria-label="Mobile" className="flex flex-col gap-1">
          {[...nav.slice(0, 1), ...(viewer ? [{ href: "/me", label: "My courses", icon: BookOpen }, { href: "/settings", label: "Settings", icon: Settings }] : []), ...nav.slice(1)].map((item) => (
            <Link key={item.href} href={item.href} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-stone-800 hover:bg-stone-100">
              <item.icon className="size-4 text-stone-500" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="mt-6 grid gap-2">
          <LinkButton href={viewer ? "/new" : "/login?returnTo=%2Fnew"} size="lg">
            <Plus /> New course
          </LinkButton>
          {viewer ? (
            <Button
              variant="outline"
              size="lg"
              onClick={() => {
                void signOut().then(() => {
                  router.refresh();
                });
              }}
            >
              <LogOut /> Sign out
            </Button>
          ) : (
            <LinkButton href="/login" variant="outline" size="lg">
              Sign in
            </LinkButton>
          )}
        </div>
      </Dialog>
    </div>
  );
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

function QuotaChip({ dailyGenerations }: { dailyGenerations: number }) {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [hits] = useLimitHits();
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void fetchLimits().then((r) => {
      if (live && r.ok) setLimits(r.data);
    });
    const t = window.setInterval(() => {
      setNow(Date.now());
    }, 15000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => {
      document.removeEventListener("mousedown", close);
    };
  }, [open]);

  const blockedUntil = hits["gen"] ? Date.parse(hits["gen"]) : 0;
  const blocked = blockedUntil > now;
  const left = limits ? Math.max(0, limits.gen.limit - limits.gen.used) : null;
  const label = blocked ? formatWait((blockedUntil - now) / 1000) : left !== null ? `${left} left` : `${dailyGenerations}/day`;

  return (
    <div ref={box} className="relative hidden lg:block">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
        }}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium ring-1 ring-inset transition-colors",
          blocked ? "bg-ember-500/15 text-ember-200 ring-ember-400/30" : "text-stone-300 ring-white/10 hover:text-white",
        )}
      >
        {blocked ? <Timer className="size-3.5" /> : <Sparkles className="size-3.5" />}
        <span className="tabular-nums">{label}</span>
        <span className="sr-only">new course generations</span>
      </button>
      {open ? (
        <div className="absolute top-10 right-0 z-50 w-72 animate-pop rounded-2xl bg-white p-4 text-stone-800 shadow-lift">
          <p className="font-display text-sm font-semibold">New courses today</p>
          <p className="mt-1 text-[13px] leading-5 text-stone-600">
            {blocked
              ? `You've used today's generations. More open in ${formatWait((blockedUntil - now) / 1000)}.`
              : left !== null
                ? `${left} of ${limits?.gen.limit ?? dailyGenerations} left.`
                : `You can start ${dailyGenerations} brand-new courses a day.`}{" "}
            Opening a course someone already built never counts.
          </p>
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

function UserMenu() {
  const { viewer } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [path, setPath] = useState(pathname);
  if (path !== pathname) {
    setPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!viewer) return null;
  return (
    <div ref={box} className="relative hidden sm:block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="flex items-center gap-1 rounded-full p-0.5 pr-1.5 text-stone-300 ring-1 ring-white/10 hover:text-white hover:ring-white/25"
      >
        <Avatar name={viewer.name} image={viewer.image} className="size-7" />
        <ChevronDown className="size-3.5" />
      </button>
      {open ? (
        <div role="menu" className="absolute top-11 right-0 z-50 w-64 animate-pop overflow-hidden rounded-2xl bg-white text-stone-800 shadow-lift">
          <div className="flex items-center gap-3 border-b border-stone-100 p-4">
            <Avatar name={viewer.name} image={viewer.image} className="size-9" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{viewer.name}</p>
              <p className="truncate text-xs text-stone-500">{viewer.email}</p>
            </div>
          </div>
          <div className="p-1.5">
            {[
              { href: "/me", label: "My courses", icon: BookOpen },
              { href: "/new", label: "New course", icon: Plus },
              { href: "/settings", label: "Settings", icon: Settings },
            ].map((item) => (
              <Link role="menuitem" key={item.href} href={item.href} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-stone-100">
                <item.icon className="size-4 text-stone-500" />
                {item.label}
              </Link>
            ))}
            <a role="menuitem" href={site.repoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-stone-100">
              <GitHubIcon className="text-stone-500" />
              Source code
            </a>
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
      ) : null}
    </div>
  );
}
