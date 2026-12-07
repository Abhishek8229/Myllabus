// What the fallback banner beside the build tracker shows. Pure, so the locking rules are unit
// tested: the banner is always rendered, blurred and inert while the build is healthy, and
// unblurs with the exact failing or exhausted services once a build hits a 24-hour cap or an
// error. The limited-source continuation stays locked whenever an essential service fails.

export type ServiceState = "ok" | "throttled" | "error" | "exhausted" | "down";
export interface ServiceStatus {
  service: string;
  label: string;
  essential: boolean;
  state: ServiceState;
  /** HTTP status of the last failure, when known. */
  status?: number;
  code?: string;
  /** Which cap window is spent, for example "searches" or "credits". */
  window?: string;
  scope?: string;
  resetAt?: string;
}
export interface FallbackInput {
  request: { status: "WAITING" | "READY" | "FAILED"; error: string | null };
  build: {
    status: string;
    pauseReason: string | null;
    exhaustedProvider: string | null;
  } | null;
  services: readonly ServiceStatus[];
}
export type FallbackReason = "healthy" | "failed" | "exhausted" | "error";

const failing = (s: ServiceStatus) =>
  s.state === "error" || s.state === "down" || s.state === "exhausted";

export function fallbackView({ request, build, services }: FallbackInput) {
  const problems = services.filter((s) => s.state !== "ok");
  const essentialDown = services.some((s) => s.essential && failing(s));
  const exhausted = problems.filter((s) => s.state === "exhausted");
  // A timeout pause is the normal long-course path; any other pause is a cap or an error.
  const buildBlocked =
    build?.status === "PAUSED" &&
    build.pauseReason !== null &&
    build.pauseReason !== "SESSION_TIMEOUT";
  const waitingOnFailure =
    request.status === "WAITING" && problems.some(failing);
  const active =
    request.status === "FAILED" || buildBlocked || waitingOnFailure;
  const reason: FallbackReason = !active
    ? "healthy"
    : exhausted.length ||
        build?.pauseReason === "PROVIDER_EXHAUSTED" ||
        build?.pauseReason === "BUDGET_EXHAUSTED"
      ? "exhausted"
      : request.status === "FAILED"
        ? "failed"
        : "error";
  // The queue waits for this provider's reset before starting the build again.
  const blockedProvider =
    (buildBlocked ? build.exhaustedProvider : null) ??
    exhausted[0]?.service ??
    problems.find(failing)?.service ??
    null;
  return {
    active,
    reason,
    error: request.error,
    problems,
    essentialDown,
    blockedProvider,
    /** "Continue with limited sources": available only while active and no core service fails. */
    limited: {
      locked: !active || essentialDown,
      reason: essentialDown
        ? ("essential-down" as const)
        : !active
          ? ("healthy" as const)
          : null,
    },
  };
}
export type FallbackView = ReturnType<typeof fallbackView>;
