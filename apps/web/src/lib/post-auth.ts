// Where a learner lands after signing in or signing up.
import { safeReturnTo } from "./course.ts";

/**
 * The route that picks a destination after Google sign-in when the flow named none. It runs on
 * the server once the session exists, so it can tell brand-new learners from returning ones.
 */
export const welcomePath = "/welcome";

/** Sign-in and sign-up started from the landing page open the free library. */
export const landingAuthReturn = "/explore";
export const landingSignInHref = `/login?returnTo=${encodeURIComponent(landingAuthReturn)}`;
export const landingSignUpHref = `/signup?returnTo=${encodeURIComponent(landingAuthReturn)}`;

/** A landing-page topic search ("Build my course") goes to the course creator with the topic. */
export function topicSearchPath(topic: string) {
  const value = topic.trim();
  return value ? `/new?topic=${encodeURIComponent(value)}` : "/new";
}

/** The Better Auth callback for a sign-in: the requested page, or the welcome route to decide. */
export function authCallbackPath(returnTo: string | string[] | undefined) {
  return safeReturnTo(returnTo, welcomePath);
}

export interface LearnerHistory {
  enrolled: number;
  built: number;
}

/**
 * An explicit return path wins (a course page, a topic search, the landing page's /explore).
 * Otherwise brand-new learners (nothing enrolled, nothing built) explore the free library first,
 * and returning learners go to their courses.
 */
export function postAuthPath(
  returnTo: string | string[] | undefined,
  history: LearnerHistory,
) {
  const explicit = safeReturnTo(returnTo, "");
  if (
    explicit &&
    explicit !== welcomePath &&
    !explicit.startsWith(welcomePath + "?")
  )
    return explicit;
  return history.enrolled > 0 || history.built > 0 ? "/me" : "/explore";
}
