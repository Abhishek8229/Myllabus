"use client";

import {
  CircleAlert,
  Compass,
  ListOrdered,
  LockKeyhole,
  Mail,
  ServerCrash,
  ShieldCheck,
  Ticket,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LinkedInIcon } from "../../components/icons.tsx";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import {
  Badge,
  Input,
  Label,
  Spinner,
} from "../../components/ui/primitives.tsx";
import {
  continueLimited,
  fetchFallback,
  redeemPromoCode,
  setQueued,
} from "../../lib/api.ts";
import type { FallbackState, QueueState, ServiceView } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { describeError } from "../../lib/errors.ts";
import {
  Countdown,
  useApiFailure,
  useToast,
} from "../app/providers.client.tsx";
import { bannerCopy } from "./banner-copy.ts";
import {
  BuildDiagnostics,
  BuilderContact,
} from "../progress/build-diagnostics.tsx";

type Loaded =
  | { kind: "loading" }
  | { kind: "ready"; data: FallbackState }
  | { kind: "down"; services: ServiceView[]; code: string };

const stateLabel: Record<ServiceView["state"], string> = {
  ok: "Healthy",
  throttled: "Throttled",
  error: "Error",
  exhausted: "24-hour cap reached",
  down: "Down",
};
const windowLabel: Record<string, string> = {
  searches: "daily searches",
  units: "daily quota units",
  credits: "daily credits",
  daily: "daily requests",
  usd: "daily budget",
  budget: "daily AI budget",
  hourly: "hourly requests",
};

/**
 * The permanent fallback banner beside the build tracker. While the build is healthy it stays
 * blurred and inert but readable, so learners know the options exist. When a build hits a
 * 24-hour cap or an error it unblurs with the exact services involved and three recovery
 * options, plus a "not recommended" limited-source continuation at the bottom that stays
 * locked whenever an essential service (LLM, embeddings, PostgreSQL, Redis) fails.
 */
export function FallbackBanner({ requestId }: { requestId: string }) {
  const router = useRouter();
  const toast = useToast();
  const handle = useApiFailure();
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState("");

  const load = useCallback(async () => {
    const r = await fetchFallback(requestId);
    if (r.ok) setState({ kind: "ready", data: r.data });
    else if (r.status >= 500 || r.status === 0)
      setState({
        kind: "down",
        services: r.services ?? [],
        code: r.status ? `HTTP ${String(r.status)}` : "NETWORK_ERROR",
      });
  }, [requestId]);

  useEffect(() => {
    let live = true;
    const tick = () => {
      if (live) void load();
    };
    tick();
    const t = window.setInterval(tick, 6000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [load]);

  // The queue started this learner's build under a new request: follow it.
  const started =
    state.kind === "ready" ? state.data.queue?.startedRequestId : null;
  useEffect(() => {
    if (started && started !== requestId) router.push(`/requests/${started}`);
  }, [started, requestId, router]);

  const data = state.kind === "ready" ? state.data : null;
  const active = state.kind === "down" || data?.active === true;
  const copy = bannerCopy(active, data?.reason ?? "error");
  const essentialDown = state.kind === "down" || data?.essentialDown === true;
  const problems =
    state.kind === "down"
      ? state.services.filter((s) => s.state !== "ok")
      : (data?.problems ?? []);
  const diagnostics = data?.diagnostics ?? [];
  const contactDetails = diagnostics.length
    ? diagnostics
    : problems.map((p) => ({
        label: p.label,
        code: p.status
          ? `HTTP ${String(p.status)}`
          : (p.code ?? "SERVICE_UNAVAILABLE"),
      }));
  if (!contactDetails.length && active)
    contactDetails.push({
      label: state.kind === "down" ? "Build status API" : "Course build",
      code:
        state.kind === "down"
          ? state.code
          : (data?.error ?? "GENERATION_FAILED"),
    });
  const queue = data?.queue ?? null;
  const topic = data?.topic ?? "";

  async function queueAction(join: boolean) {
    setBusy("queue");
    const r = await setQueued(requestId, join);
    setBusy(null);
    if (!r.ok) handle(r, { action: "edit" });
    else await load();
  }
  async function redeem() {
    if (!code.trim()) return;
    setBusy("promo");
    const r = await redeemPromoCode(requestId, code.trim());
    setBusy(null);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    setCode("");
    toast({
      tone: "success",
      title: "Promo code applied",
      body: "You're in the priority lane.",
    });
    await load();
  }
  async function limited() {
    setBusy("limited");
    const r = await continueLimited(requestId);
    setBusy(null);
    if (!r.ok) {
      handle(r, { action: "edit" });
      return;
    }
    toast({
      tone: "info",
      title: "Continuing with limited sources",
      body: "Expect fewer source types and some lessons without a verified source.",
    });
    if (r.data.requestId !== requestId)
      router.push(`/requests/${r.data.requestId}`);
    else await load();
  }

  return (
    <aside
      aria-label="Fallback options"
      className="relative rounded-3xl bg-white p-5 shadow-lift ring-1 ring-stone-200/70 lg:sticky lg:top-24"
    >
      {!active ? (
        <p className="sr-only" role="status">
          Your build is healthy. Fallback options unlock if a daily limit or an
          error stops it.
        </p>
      ) : null}
      <div
        inert={!active}
        aria-hidden={!active}
        data-state={active ? "active" : "standby"}
        className={cn(
          "transition-[filter,opacity] duration-500",
          !active && "pointer-events-none blur-[1.2px] select-none opacity-80",
        )}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-xl ring-1",
              active
                ? "bg-ember-50 text-ember-700 ring-ember-200"
                : "bg-stone-50 text-stone-500 ring-stone-200",
            )}
          >
            {active ? (
              <TriangleAlert className="size-5" />
            ) : (
              <ShieldCheck className="size-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[11px] tracking-[0.16em] text-stone-500 uppercase">
              {copy.eyebrow}
            </p>
            <h2 className="font-display text-lg font-semibold text-stone-900">
              {copy.title}
            </h2>
          </div>
        </div>

        <div className="mt-4 space-y-2" role={active ? "alert" : undefined}>
          {active ? (
            <>
              {diagnostics.length ? (
                <BuildDiagnostics details={diagnostics} />
              ) : data?.error ? (
                <p className="text-sm text-stone-700">
                  <span className="font-mono text-xs text-red-700">
                    {data.error}
                  </span>{" "}
                  · {describeError(data.error, 503).body}
                </p>
              ) : null}
              {problems.length ? (
                <ul className="space-y-1.5">
                  {problems.map((p) => (
                    <li
                      key={p.service}
                      className="rounded-xl bg-stone-50 p-2.5 text-[13px] ring-1 ring-stone-200"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-stone-900">
                          {p.label}
                        </span>
                        <Badge
                          tone={
                            p.state === "exhausted" || p.state === "down"
                              ? "danger"
                              : "ember"
                          }
                        >
                          {stateLabel[p.state]}
                        </Badge>
                        {p.essential ? <Badge tone="dark">Core</Badge> : null}
                      </div>
                      <p className="mt-1 text-stone-600">
                        {p.window
                          ? `Used up its ${windowLabel[p.window] ?? p.window}. `
                          : ""}
                        {p.status
                          ? `Last response HTTP ${String(p.status)}. `
                          : p.code
                            ? `${p.code}. `
                            : ""}
                        {p.state === "down" ? "Not reachable right now." : ""}
                      </p>
                      {p.resetAt ? (
                        <Countdown
                          key={p.resetAt}
                          until={Date.parse(p.resetAt)}
                          prefix="Resets in"
                          className="mt-0.5 text-xs text-ember-700"
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : !data?.error && !diagnostics.length ? (
                <BuildDiagnostics details={contactDetails} />
              ) : null}
            </>
          ) : (
            <p className="text-sm leading-6 text-stone-600">
              All services are answering. If a provider reaches its 24-hour cap
              or fails, these options unlock here with the exact details.
            </p>
          )}
        </div>
        {active ? (
          <div className="mt-4 [&>a]:w-full">
            <BuilderContact requestId={requestId} details={contactDetails} />
          </div>
        ) : null}

        <ol className="mt-5 space-y-3">
          <li className="rounded-2xl p-3.5 ring-1 ring-stone-200">
            <p className="font-mono text-[10px] tracking-[0.16em] text-stone-500 uppercase">
              Option 1
            </p>
            <p className="mt-0.5 text-sm font-semibold text-stone-900">
              Explore existing courses
            </p>
            <p className="mt-0.5 text-[13px] text-stone-600">
              Verified courses open instantly and never wait for quotas.
            </p>
            <LinkButton
              href={
                topic ? `/explore?q=${encodeURIComponent(topic)}` : "/explore"
              }
              variant="outline"
              size="sm"
              className="mt-2.5"
            >
              <Compass /> Explore courses
            </LinkButton>
          </li>
          <li className="rounded-2xl p-3.5 ring-1 ring-stone-200">
            <p className="font-mono text-[10px] tracking-[0.16em] text-stone-500 uppercase">
              Option 2
            </p>
            <p className="mt-0.5 text-sm font-semibold text-stone-900">
              Join the build queue
            </p>
            <QueueStatus queue={queue} />
            <div className="mt-2.5 flex gap-2">
              {queue?.status === "WAITING" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void queueAction(false)}
                >
                  Leave queue
                </Button>
              ) : (
                <Button
                  variant="dark"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void queueAction(true)}
                >
                  {busy === "queue" ? <Spinner /> : <ListOrdered />} Join queue
                </Button>
              )}
            </div>
          </li>
          <li className="rounded-2xl p-3.5 ring-1 ring-stone-200">
            <p className="font-mono text-[10px] tracking-[0.16em] text-stone-500 uppercase">
              Option 3
            </p>
            <p className="mt-0.5 text-sm font-semibold text-stone-900">
              Ask the builder for access
            </p>
            <p className="mt-0.5 text-[13px] text-stone-600">
              Message the builder for a promo code, then redeem it here.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {data?.contact.gmail ? (
                <LinkButton
                  href={data.contact.gmail}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  variant="outline"
                  size="sm"
                >
                  <Mail /> Gmail
                </LinkButton>
              ) : null}
              {data?.contact.linkedin ? (
                <LinkButton
                  href={data.contact.linkedin}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  variant="outline"
                  size="sm"
                >
                  <LinkedInIcon /> LinkedIn
                </LinkButton>
              ) : null}
            </div>
            <form
              className="mt-3"
              onSubmit={(e) => {
                e.preventDefault();
                void redeem();
              }}
            >
              <Label htmlFor="promo-code" className="text-[13px]">
                Promo code
              </Label>
              <div className="mt-1 flex gap-2">
                <Input
                  id="promo-code"
                  value={code}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setCode(e.target.value);
                  }}
                  placeholder="BUILDER-CODE"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={
                    busy !== null ||
                    !code.trim() ||
                    data?.contact.promoEnabled === false
                  }
                >
                  {busy === "promo" ? <Spinner /> : <Ticket />} Redeem
                </Button>
              </div>
            </form>
          </li>
        </ol>

        <div className="mt-5 border-t border-dashed border-stone-200 pt-4">
          <div
            className={cn(
              "relative rounded-2xl bg-stone-50 p-3.5 ring-1 ring-stone-200",
              essentialDown && "pointer-events-none blur-[1.2px] select-none",
            )}
            inert={essentialDown}
            aria-hidden={essentialDown}
          >
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-red-700 uppercase">
              <CircleAlert className="size-3.5" /> Not recommended
            </p>
            <p className="mt-1 text-sm font-semibold text-stone-900">
              Continue with limited sources
            </p>
            <p className="mt-0.5 text-[13px] leading-5 text-stone-600">
              Builds now from the providers that still work. Expect fewer source
              types, weaker matches and more topics without a verified source.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2.5"
              disabled={
                busy !== null ||
                data?.limited.locked !== false ||
                data.limitedSources
              }
              onClick={() => void limited()}
            >
              {busy === "limited" ? <Spinner /> : null}{" "}
              {data?.limitedSources ? "Limited sources on" : "Continue anyway"}
            </Button>
          </div>
          {essentialDown && active ? (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-stone-600">
              <LockKeyhole className="mt-0.5 size-3.5 shrink-0" /> Locked while
              a core service (LLM proxy, embeddings, PostgreSQL or Redis) is
              failing.
            </p>
          ) : null}
        </div>
        {state.kind === "down" ? (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-stone-500">
            <ServerCrash className="size-3.5" /> Myllabus couldn&apos;t read
            your build. Retrying.
          </p>
        ) : null}
      </div>
    </aside>
  );
}

function QueueStatus({ queue }: { queue: QueueState | null }) {
  if (!queue)
    return (
      <p className="mt-0.5 text-[13px] text-stone-600">
        Save your place. Your build starts by itself as soon as the blocking
        quota resets.
      </p>
    );
  if (queue.status === "STARTED")
    return (
      <p className="mt-0.5 text-[13px] font-medium text-success">
        Your build has started.
      </p>
    );
  return (
    <p className="mt-0.5 text-[13px] text-stone-700" aria-live="polite">
      You&apos;re{" "}
      <strong className="font-semibold text-stone-900">
        #{queue.position ?? "?"}
      </strong>{" "}
      of {queue.waiting} in line
      {queue.priority ? " (priority lane)" : ""}. It starts automatically when
      quotas reset.
    </p>
  );
}
