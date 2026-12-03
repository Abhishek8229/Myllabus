export interface ApiFailure {
  ok: false;
  status: number;
  error: string;
  retryAfter?: number;
}

export interface StatusCopy {
  title: string;
  body: string;
}

const codes: Record<string, StatusCopy> = {
  UNAUTHENTICATED: { title: "Sign in to continue", body: "This needs a Myllabus account. Signing in takes one click with Google." },
  FORBIDDEN: { title: "Only the owner can do that", body: "You can read this course, but changes are limited to the person who forked it. Fork your own copy to edit." },
  ORIGIN: { title: "Request blocked", body: "The request came from another site, so we stopped it. Reload this page and try again." },
  NOT_FOUND: { title: "We couldn't find that", body: "It may be private, unpublished or deleted, or the link may be incomplete." },
  STALE_VERSION: { title: "This course changed in another tab", body: "Reload to get the latest version, then make your change again." },
  INVALID_INTAKE: { title: "Check the form", body: "Add a topic. If you unticked “Start from beginner”, tell us what you already know." },
  UNSUPPORTED_TOPIC: { title: "We can't build that course", body: "This topic falls outside what Myllabus covers. Try a different subject." },
  INVALID_EDIT: { title: "That change didn't go through", body: "The edit wasn't valid for this course. Reload and try again." },
  INVALID_REORDER: { title: "Reorder failed", body: "The list changed while you were moving items. Reload and try again." },
  INVALID_FORK: { title: "Fork failed", body: "Something about that request was off. Reload and try again." },
  INVALID_MESSAGE: { title: "Message too long or empty", body: "Ask the tutor something between 1 and 1,500 characters." },
  SOURCE_TEXT_REQUIRED: { title: "No source text to work from", body: "This lesson's source has no transcript or article text, so its summary can't be regenerated." },
  TOO_MANY_LESSONS: { title: "Too many lessons at once", body: "Regenerate a smaller module, or one lesson at a time." },
  TOO_LARGE: { title: "That's too much text", body: "Shorten what you wrote and try again." },
  CONTENT_TYPE: { title: "Request rejected", body: "Reload the page and try again." },
  INVALID_JSON: { title: "Request rejected", body: "Reload the page and try again." },
  RATE_LIMITED: { title: "You've reached a limit", body: "Daily limits keep Myllabus free. You can try again when the timer runs out." },
  HIGH_DEMAND: { title: "New AI work is paused for today", body: "We've used today's AI budget. Existing courses, roadmaps and quizzes still work, and generation resumes tomorrow." },
  UNAVAILABLE: { title: "Something on our side failed", body: "We couldn't reach a service we depend on. Try again in a minute." },
  TUTOR_UNAVAILABLE: { title: "The tutor didn't answer", body: "Your message wasn't lost. Try sending it again." },
  NO_VERIFIED_SOURCES: { title: "Not enough verified sources", body: "We couldn't find enough real videos, articles or READMEs for this topic. A broader or more common topic usually works." },
  GENERATION_QUOTA: { title: "Daily course limit reached", body: "This generation would go past today's limit. Cached courses still open for free." },
  QUIZ_UNAVAILABLE: { title: "The course couldn't be finished", body: "We found sources but couldn't build quizzes from them. Try again, or rephrase the topic." },
  INVALID_MODULE: { title: "The course couldn't be finished", body: "Planning produced a module we couldn't use. Try again." },
};

const statusFallback: Record<number, string> = {
  400: "INVALID_JSON",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "STALE_VERSION",
  413: "TOO_LARGE",
  415: "CONTENT_TYPE",
  422: "INVALID_EDIT",
  429: "RATE_LIMITED",
  503: "UNAVAILABLE",
};

export function describeError(error: string | null | undefined, status?: number): StatusCopy {
  const code = error && codes[error] ? error : status !== undefined ? statusFallback[status] : undefined;
  return (code ? codes[code] : undefined) ?? { title: "Something went wrong", body: "Try again in a moment." };
}

export function formatWait(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}
