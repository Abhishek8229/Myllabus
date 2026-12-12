import {
  BookOpen,
  Compass,
  CreditCard,
  House,
  LayoutGrid,
  Settings,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const pricingHref = "/#pricing";

/** Logged-out marketing header, left side. */
export const marketingLinks: readonly NavLink[] = [
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/#how-it-works", label: "How it works", icon: Sparkles },
  { href: pricingHref, label: "Pricing", icon: LayoutGrid },
];

/** Logged-in workspace header, left side. Everything secondary lives in the avatar menu. */
export const workspaceLinks: readonly NavLink[] = [
  { href: "/me", label: "My courses", icon: BookOpen },
  { href: "/explore", label: "Explore", icon: Compass },
];

/** Avatar dropdown links, in order. "Sign out" follows them as a button. */
export const accountMenuLinks: readonly NavLink[] = [
  { href: "/settings", label: "Settings", icon: Settings },
  { href: pricingHref, label: "Plan & Pricing", icon: CreditCard },
  { href: "/#how-it-works", label: "How it works", icon: Sparkles },
  { href: "/", label: "Landing page", icon: House },
];

export function headerLinks(signedIn: boolean) {
  return signedIn ? workspaceLinks : marketingLinks;
}

/** Signed-in learners land in their workspace; everyone else on the marketing page. */
export function logoHref(signedIn: boolean) {
  return signedIn ? "/me" : "/";
}

/** Exact match or a sub-path ("/me" is active on "/me/..." but not on "/media"). Anchors on the landing page never are. */
export function isActiveRoute(pathname: string | null, href: string) {
  if (!pathname || href.includes("#") || href === "/") return false;
  return pathname === href || pathname.startsWith(href + "/");
}
