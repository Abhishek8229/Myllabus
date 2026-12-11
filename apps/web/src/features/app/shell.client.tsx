"use client";

import {
  ArrowRight,
  ChevronDown,
  Flame,
  LogOut,
  Menu,
  Plus,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { ComponentProps, RefObject } from "react";
import { Wordmark } from "../../components/icons.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Avatar } from "../../components/ui/primitives.tsx";
import type { Limits } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { Viewer } from "../auth/session.ts";
import { signOut } from "../auth/components/google-sign-in.client.tsx";
import { landingSignInHref, landingSignUpHref } from "../../lib/post-auth.ts";
import { useStreak } from "../learner/learner-state.ts";
import { useBalances } from "../learner/balances.client.tsx";
import { PromoForm } from "../learner/promo-form.client.tsx";
import {
  accountMenuLinks,
  headerLinks,
  isActiveRoute,
  logoHref,
  pricingHref,
} from "./nav.ts";
import { useSession } from "./providers.client.tsx";

/**
 * Signed-out auth links. From the landing page both open the free library after sign-in;
 * elsewhere the welcome route decides (/explore for brand-new learners, /me for returning ones).
 */
export function guestAuthLinks(pathname: string | null) {
  return pathname === "/"
    ? { signIn: landingSignInHref, startLearning: landingSignUpHref }
    : { signIn: "/login", startLearning: "/signup" };
}

export function HeaderLogo() {
  const { viewer } = useSession();
  return (
    <Link
      href={logoHref(Boolean(viewer))}
      aria-label={viewer ? "My courses" : "Myllabus home"}
      className="shrink-0"
    >
      <Wordmark />
    </Link>
  );
}

type HeaderLinkProps = Pick<
  ComponentProps<"a">,
  "aria-current" | "children" | "className" | "role"
> & {
  href: string;
  onPricingClick?: () => void;
};

function HeaderLink({ href, onPricingClick, ...props }: HeaderLinkProps) {
  // Native fragment navigation scrolls again even if #pricing is already in the URL.
  if (href === pricingHref)
    return <a href={href} {...props} onClick={onPricingClick} />;
  return <Link href={href} {...props} />;
}

export function HeaderNav() {
  const pathname = usePathname();
  const { viewer } = useSession();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {headerLinks(Boolean(viewer)).map((item) => {
        const active = isActiveRoute(pathname, item.href);
        return (
          <HeaderLink
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "press-spring rounded-full px-3.5 py-1.5 text-sm text-stone-300 ring-1 ring-transparent ring-inset hover:bg-white/[0.06] hover:text-white",
              active &&
                "bg-white/10 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] ring-white/15 backdrop-blur-md hover:bg-white/[0.12]",
            )}
          >
            {item.label}
          </HeaderLink>
        );
      })}
    </nav>
  );
}

export function HeaderActions() {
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
          <QuotaChip />
          <LinkButton href="/new" size="sm" className="hidden sm:inline-flex">
            <Plus /> New course
          </LinkButton>
          <UserMenu viewer={viewer} />
        </>
      ) : (
        <>
          <LinkButton
            href={guest.signIn}
            variant="ghost-dark"
            size="sm"
            className="hidden sm:inline-flex"
          >
            Sign in
          </LinkButton>
          <LinkButton
            href={guest.startLearning}
            size="sm"
            className="hidden sm:inline-flex"
          >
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

function MobileMenu({
  viewer,
  guest,
  open,
  onClose,
}: {
  viewer: Viewer | null;
  guest: ReturnType<typeof guestAuthLinks>;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const primary = headerLinks(Boolean(viewer));
  const secondary = viewer ? accountMenuLinks : [];
  const row =
    "flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium text-stone-800 hover:bg-stone-100";
  return (
    <Dialog open={open} onClose={onClose} variant="right" title="Menu">
      <nav aria-label="Mobile" className="flex flex-col gap-1">
        {primary.map((item) => (
          <HeaderLink
            key={item.href}
            href={item.href}
            className={row}
            onPricingClick={onClose}
          >
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </HeaderLink>
        ))}
        {secondary.length ? <hr className="my-2 border-stone-100" /> : null}
        {secondary.map((item) => (
          <HeaderLink
            key={item.href}
            href={item.href}
            className={cn(row, "font-normal text-stone-700")}
            onPricingClick={onClose}
          >
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </HeaderLink>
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
      if (
        box.current &&
        e.target instanceof Node &&
        !box.current.contains(e.target)
      )
        setOpen(false);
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
      title={
        streak.current
          ? `${streak.current}-day streak`
          : "Finish a lesson today to start a streak"
      }
      className={cn(
        "press-spring hidden h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-medium tabular-nums ring-1 ring-inset sm:inline-flex",
        streak.current
          ? "bg-ember-500/15 text-ember-200 ring-ember-400/30 hover:bg-ember-500/25"
          : "text-stone-400 ring-white/10 hover:text-stone-200",
      )}
    >
      <Flame
        className={cn(
          "size-3.5",
          streak.current ? "fill-ember-400 text-ember-400" : "",
        )}
      />
      {streak.current}
      <span className="sr-only">day streak</span>
    </Link>
  );
}

export function creditLabel(balances: Limits | null) {
  if (!balances) return "Credits";
  if (balances.unlimited) return "Unlimited";
  return `${balances.courseCredits} ${balances.courseCredits === 1 ? "credit" : "credits"}`;
}

function QuotaChip() {
  const { balances, refreshBalances } = useBalances();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = usePopover(box);
  const panel = useId();

  const empty = balances?.unlimited === false && balances.courseCredits === 0;
  const label = creditLabel(balances);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        aria-haspopup="dialog"
        onClick={() => {
          // Re-read on open so the count reflects a course started a moment ago.
          if (!open) refreshBalances();
          setOpen((v) => !v);
        }}
        className={cn(
          "press-spring inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium ring-1 ring-inset",
          empty
            ? "bg-ember-500/15 text-ember-200 ring-ember-400/30"
            : "text-stone-300 ring-white/10 hover:text-white",
          open && !empty && "bg-white/[0.08] text-white",
        )}
      >
        <Sparkles className="size-3.5" />
        <span className="tabular-nums">{label}</span>
        <span className="sr-only">, show balance details</span>
      </button>
      {open ? (
        <div
          id={panel}
          role="dialog"
          aria-label="Lifetime balances"
          className="fixed inset-x-4 top-[4.5rem] z-50 animate-pop rounded-2xl bg-white p-4 text-stone-800 shadow-lift md:absolute md:inset-x-auto md:top-10 md:right-0 md:w-72"
        >
          <p className="font-display text-sm font-semibold">
            {balances && !balances.unlimited ? `${label} left` : label}
          </p>
          <p className="mt-1 text-[13px] leading-5 text-stone-600">
            1 credit = 1 course build.
          </p>
          <p className="mt-2 text-[13px] leading-5 text-stone-600">
            Ready-made courses are always free to open.
          </p>
          {balances ? (
            <p className="mt-3 text-[13px] text-stone-600">
              {balances.unlimited
                ? "Unlimited tutor messages"
                : `${balances.tutorMessages} tutor ${balances.tutorMessages === 1 ? "message" : "messages"} left`}
            </p>
          ) : null}
          <div className="mt-3 border-t border-stone-100 pt-3">
            <PromoForm />
          </div>
          <Link
            href="/#pricing"
            className="mt-3 inline-block text-[13px] font-medium text-ember-700 hover:underline"
          >
            See credit packs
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
      {open ? (
        <AccountMenu
          viewer={viewer}
          onPricingClick={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** The avatar dropdown panel: secondary workspace links and sign out. */
export function AccountMenu({
  viewer,
  onPricingClick,
}: {
  viewer: Viewer;
  onPricingClick: () => void;
}) {
  const router = useRouter();
  return (
    <div
      role="menu"
      aria-label="Account"
      className="absolute top-11 right-0 z-50 w-64 animate-pop overflow-hidden rounded-2xl bg-white text-stone-800 shadow-lift"
    >
      <div className="flex items-center gap-3 border-b border-stone-100 p-4">
        <Avatar name={viewer.name} image={viewer.image} className="size-9" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{viewer.name}</p>
          <p className="truncate text-xs text-stone-500">{viewer.email}</p>
        </div>
      </div>
      <div className="p-1.5">
        {accountMenuLinks.map((item) => (
          <HeaderLink
            role="menuitem"
            key={item.href}
            href={item.href}
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-stone-100"
            onPricingClick={onPricingClick}
          >
            <item.icon className="size-4 text-stone-500" />
            {item.label}
          </HeaderLink>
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
