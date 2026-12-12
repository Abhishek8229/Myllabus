import type { GuardNotice } from "./api.ts";

export interface ApiFailure {
  ok: false;
  status: number;
  error: string;
  retryAfter?: number;
  /** Present when the input guard refused one field; shown next to that field. */
  guard?: GuardNotice;
}

export interface StatusCopy {
  title: string;
  body: string;
}

const codes: Record<string, StatusCopy> = {
  UNAUTHENTICATED: {
    title: "Sign in to continue",
    body: "This needs a Myllabus account. Signing in takes one click with Google.",
  },
  FORBIDDEN: {
    title: "Only the owner can do that",
    body: "You can read this course, but changes are limited to the person who forked it. Fork your own copy to edit.",
  },
  ORIGIN: {
    title: "Request blocked",
    body: "The request came from another site, so we stopped it. Reload this page and try again.",
  },
  NOT_FOUND: {
    title: "We couldn't find that",
    body: "It may be private, unpublished or deleted, or the link may be incomplete.",
  },
  STALE_VERSION: {
    title: "This course changed in another tab",
    body: "Reload to get the latest version, then make your change again.",
  },
  INVALID_INTAKE: {
    title: "Check the form",
    body: "Add a topic. If you unticked “Start from beginner”, tell us what you already know.",
  },
  UNSUPPORTED_TOPIC: {
    title: "We can't build that course",
    body: "This topic falls outside what Myllabus covers. Try a different subject.",
  },
  INVALID_EDIT: {
    title: "That change didn't go through",
    body: "The edit wasn't valid for this course. Reload and try again.",
  },
  INVALID_REORDER: {
    title: "Reorder failed",
    body: "The list changed while you were moving items. Reload and try again.",
  },
  INVALID_FORK: {
    title: "Fork failed",
    body: "Something about that request was off. Reload and try again.",
  },
  INVALID_MESSAGE: {
    title: "Message too long or empty",
    body: "Ask the tutor something between 1 and 1,500 characters.",
  },
  SOURCE_TEXT_REQUIRED: {
    title: "No source text to work from",
    body: "This lesson's source has no transcript or article text, so its summary can't be regenerated.",
  },
  TOO_MANY_LESSONS: {
    title: "Too many lessons at once",
    body: "Regenerate a smaller module, or one lesson at a time.",
  },
  FORK_LESSON_LIMIT: {
    title: "Course exceeds the fork limit",
    body: "This course has more lessons than the current course limit allows for a new fork.",
  },
  TOO_LARGE: {
    title: "That's too much text",
    body: "Shorten what you wrote and try again.",
  },
  CONTENT_TYPE: {
    title: "Request rejected",
    body: "Reload the page and try again.",
  },
  INVALID_JSON: {
    title: "Request rejected",
    body: "Reload the page and try again.",
  },
  RATE_LIMITED: {
    title: "You've reached a limit",
    body: "Daily limits keep Myllabus free. You can try again when the timer runs out.",
  },
  NO_COURSE_CREDITS: {
    title: "You're out of course credits",
    body: "Apply a promo code to add credits. Ready-made courses are still free to open.",
  },
  NO_TUTOR_MESSAGES: {
    title: "You're out of tutor messages",
    body: "Apply a promo code to add more tutor messages to your balance.",
  },
  HIGH_DEMAND: {
    title: "New AI work is paused for today",
    body: "We've used today's AI budget. Existing courses, roadmaps and quizzes still work, and generation resumes tomorrow.",
  },
  UNAVAILABLE: {
    title: "Something on our side failed",
    body: "We couldn't reach a service we depend on. Try again in a minute.",
  },
  TUTOR_UNAVAILABLE: {
    title: "The tutor didn't answer",
    body: "Your message wasn't lost. Try sending it again.",
  },
  NO_VERIFIED_SOURCES: {
    title: "Not enough verified sources",
    body: "We couldn't find enough real videos, articles or READMEs for this topic. A broader or more common topic usually works.",
  },
  GENERATION_QUOTA: {
    title: "This build could not start",
    body: "Try again or open a ready-made course for free.",
  },
  QUIZ_UNAVAILABLE: {
    title: "The course couldn't be finished",
    body: "We found sources but couldn't build quizzes from them. Try again, or rephrase the topic.",
  },
  INVALID_MODULE: {
    title: "The course couldn't be finished",
    body: "Planning produced a module we couldn't use. Try again.",
  },
  INVALID_FILTER: {
    title: "That filter isn't available",
    body: "Clear the filters and pick one of the listed options.",
  },
  INSUFFICIENT_SOURCE_COVERAGE: {
    title: "Not enough verified sources",
    body: "Too few lessons found a real source. A broader topic usually works.",
  },
  SOURCE_VERIFICATION_RETRIES_EXHAUSTED: {
    title: "Sources kept failing to load",
    body: "The source providers didn't answer after several tries. This is usually temporary.",
  },
  GENERATION_FAILED: {
    title: "The build stopped",
    body: "Try again or share this request with the builder.",
  },
  SYLLABUS_CONTEXT_LIMIT: {
    title: "The syllabus got too large to review",
    body: "Planning produced more than one review pass can hold. Try a narrower topic or a shorter course type.",
  },
  JOB_FAILED: {
    title: "The build stopped",
    body: "The worker could not finish this request. Try again or contact the builder.",
  },
  RESUME_LOCKED: {
    title: "Resume isn't open yet",
    body: "A paused build can resume 24 hours after it stopped. The countdown shows when.",
  },
  BUILD_NOT_PAUSED: {
    title: "This build isn't paused",
    body: "It's either still building or already finished. Reload to see its state.",
  },
  NOT_ENROLLED: {
    title: "Join the course first",
    body: "Only learners enrolled in this course can resume its build.",
  },
  QUEUE_NOT_NEEDED: {
    title: "Your build is running normally",
    body: "The build queue opens when a build hits a daily limit or a provider fails.",
  },
  INVALID_PROMO: {
    title: "That code didn't work",
    body: "Check the code from the builder and try again.",
  },
  BILLING_UNAVAILABLE: {
    title: "Checkout is unavailable",
    body: "Please try again later.",
  },
  INVALID_PACK: {
    title: "That pack is unavailable",
    body: "Reload the pricing page and choose a pack again.",
  },
  PROMO_USED: {
    title: "You've already used this code",
    body: "Each promo code works once per account.",
  },
  PROMO_EXHAUSTED: {
    title: "This code has been fully used",
    body: "Ask the builder for a new one.",
  },
  ESSENTIAL_SERVICE_DOWN: {
    title: "A core service is down",
    body: "Building with limited sources needs the language model, embeddings, PostgreSQL and Redis. Try again once they're back.",
  },
  BUILD_HEALTHY: {
    title: "Your build is healthy",
    body: "Limited sources are only offered when a build hits a limit or an error.",
  },
  BUILD_PAUSED: {
    title: "This build is paused",
    body: "Resume it from the course page when the countdown ends.",
  },
  UNSAFE_EXPLICIT: {
    title: "This goes against our guidelines",
    body: "Explicit or harmful requests violate the Myllabus guidelines. Repeated attempts may result in a ban.",
  },
  INVALID_OR_INJECTION: {
    title: "That isn't something we can use",
    body: "Write plain text about what you want to learn, without instructions for the AI.",
  },
  TOO_BROAD: {
    title: "That's a whole degree, not one course",
    body: "Pick one focused subject inside it to start with.",
  },
  ABUSE_COOLDOWN: {
    title: "AI features are paused for your account",
    body: "Several requests broke the Myllabus guidelines, so building, searching with AI and the tutor are paused. Repeated attempts may result in a ban.",
  },
  GUARD_UNAVAILABLE: {
    title: "We couldn't check that just now",
    body: "Nothing was used from your limits. Try again in a moment.",
  },
  INVALID_INPUT: {
    title: "Check what you typed",
    body: "Shorten it or rephrase it, then try again.",
  },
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
  423: "ESSENTIAL_SERVICE_DOWN",
  429: "RATE_LIMITED",
  503: "UNAVAILABLE",
};

export function describeError(
  error: string | null | undefined,
  status?: number,
): StatusCopy {
  // Planning codes (SYLLABUS_NO_EVIDENCE, SYLLABUS_<audit issue>, ...) are not service outages.
  if (error && !codes[error] && error.startsWith("SYLLABUS_"))
    return {
      title: "We couldn't finish planning this course",
      body: "The syllabus didn't pass its quality checks. Try again, or narrow the topic.",
    };
  const code =
    error && codes[error]
      ? error
      : status !== undefined
        ? statusFallback[status]
        : undefined;
  return (
    (code ? codes[code] : undefined) ?? {
      title: "Something went wrong",
      body: "Try again in a moment.",
    }
  );
}

export function formatWait(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}
