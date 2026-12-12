import type { FallbackState } from "../../lib/api.ts";

export interface BannerCopy {
  eyebrow: string;
  title: string;
}

/**
 * The banner heading. "High traffic" is only true when a quota or budget is spent; a failed
 * build or a failing service says so instead of blaming traffic.
 */
export function bannerCopy(
  active: boolean,
  reason: FallbackState["reason"],
): BannerCopy {
  if (!active)
    return { eyebrow: "Standby", title: "If your build hits a limit" };
  switch (reason) {
    case "exhausted":
      return { eyebrow: "High traffic", title: "Your build hit a limit" };
    case "failed":
      return { eyebrow: "Build failed", title: "Your build stopped" };
    case "error":
    case "healthy":
      return { eyebrow: "Service problem", title: "A service is failing" };
  }
}
