"use client";

import {
  ArrowRight,
  BadgeCheck,
  Clock,
  Coins,
  Library,
  ListTree,
  PartyPopper,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { z } from "zod";
import { Button, LinkButton } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { cn } from "../../lib/cn.ts";
import { coursePath, formatMinutes, levelLabel } from "../../lib/course.ts";
import { readLocal, scopeKey, writeLocal } from "../../lib/local-store.ts";

/** A ready course for the searched topic, as `findCourseMatch` in packages/core returns it. */
export interface MatchedCourse {
  id: string;
  title: string;
  summary: string;
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  lessonCount: number;
  estimatedMinutes: number;
}

const arrivalWindowMs = 24 * 60 * 60 * 1000;
const arrivalTimestamps = z.array(z.int().nonnegative());

/** Both arrival popups share one allowance for this learner on this browser. */
export function ArrivalPopup({
  userId,
  topic,
  match,
  onDismiss,
}: {
  userId: string;
  topic: string;
  match: MatchedCourse | null;
  onDismiss: () => void;
}) {
  const [state, setState] = useState<
    "checking" | "open" | "closed" | "suppressed"
  >("checking");
  useEffect(() => {
    let active = true;
    const key = scopeKey(userId, "new-arrival-popups");
    const check = () => {
      if (!active) return;
      const now = Date.now();
      const recent = readLocal(key, arrivalTimestamps, []).filter(
        (shownAt) => shownAt > now - arrivalWindowMs,
      );
      // If the display cannot be recorded, let the learner start typing immediately.
      const allowed = recent.length < 3 && writeLocal(key, [...recent, now]);
      setState(allowed ? "open" : "suppressed");
    };
    // Serialize the read and write across tabs where Web Locks are available. The deferred
    // check also lets React clean up its first effect in Strict Mode before a slot is used.
    const locks = navigator.locks as LockManager | null | undefined;
    const decision =
      locks?.request(`myllabus:${key}`, check) ?? Promise.resolve().then(check);
    void decision.catch(() => {
      if (active) setState("suppressed");
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const close = () => {
    setState("closed");
  };
  // Runs after the dialog's own effect has closed it, so focus lands outside the modal.
  useEffect(() => {
    if (state === "closed" || state === "suppressed") onDismiss();
  }, [state, onDismiss]);

  if (state === "checking" || state === "suppressed") return null;
  const open = state === "open";
  return match ? (
    <MatchFoundPopup open={open} onClose={close} topic={topic} match={match} />
  ) : (
    <FreeLibraryPopup open={open} onClose={close} topic={topic} />
  );
}

// Shared surface for both cards: the warm-white, rounded-3xl card language of /new.
const surface =
  "rounded-3xl bg-linear-to-b from-ember-50/60 via-white to-white shadow-lift";
const heading =
  "block text-xl leading-snug text-balance text-stone-900 sm:text-[22px]";
const pill = "rounded-full px-5";

function Eyebrow({
  tone,
  icon: Icon,
  children,
}: {
  tone: "green" | "ember";
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[0.16em] uppercase ring-1 ring-inset",
        tone === "green"
          ? "bg-green-50 text-green-700 ring-green-200/80"
          : "bg-ember-50 text-ember-700 ring-ember-200/70",
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {children}
    </span>
  );
}

function MetaPill({
  icon: Icon,
  children,
}: {
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-stone-600 ring-1 ring-stone-200/80 ring-inset">
      {Icon ? (
        <Icon className="size-3.5 text-stone-400" aria-hidden="true" />
      ) : null}
      {children}
    </span>
  );
}

function DismissButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="danger-soft" className={pill} onClick={onClose}>
      Dismiss
    </Button>
  );
}

export function MatchFoundPopup({
  open,
  onClose,
  topic,
  match,
}: {
  open: boolean;
  onClose: () => void;
  topic: string;
  match: MatchedCourse;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      className={cn(surface, "ring-1 ring-green-200/80")}
      eyebrow={
        <Eyebrow tone="green" icon={PartyPopper}>
          Course match
        </Eyebrow>
      }
      title={
        <span className={heading}>
          Congratulations! We found a matching course
        </span>
      }
      description={
        <>
          Someone already built a course for{" "}
          <strong className="font-semibold text-stone-800">“{topic}”</strong>.
          It&apos;s free, opens instantly and uses zero credits.
        </>
      }
      footer={
        <>
          <DismissButton onClose={onClose} />
          <LinkButton
            href={coursePath(match.id, match.title)}
            variant="success-soft"
            className={pill}
          >
            Open this course <ArrowRight />
          </LinkButton>
        </>
      }
    >
      <div className="rounded-2xl bg-stone-50/80 p-4 ring-1 ring-stone-200/70 ring-inset">
        <p className="flex items-center gap-1.5 text-xs font-medium text-green-700">
          <BadgeCheck className="size-3.5" aria-hidden="true" /> Ready to start
        </p>
        <p className="mt-1.5 font-display text-[17px] leading-snug font-semibold text-balance text-stone-900">
          {match.title}
        </p>
        <p className="mt-1.5 line-clamp-3 text-sm leading-6 text-stone-600">
          {match.summary}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <MetaPill>{levelLabel(match.level)}</MetaPill>
          <MetaPill icon={ListTree}>{match.lessonCount} lessons</MetaPill>
          {match.estimatedMinutes ? (
            <MetaPill icon={Clock}>
              {formatMinutes(match.estimatedMinutes)}
            </MetaPill>
          ) : null}
        </div>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-stone-500">
        Want your own take instead? Dismiss this and build a fresh course below.
      </p>
    </Dialog>
  );
}

const perks = [
  { icon: Coins, label: "Zero credits" },
  { icon: Zap, label: "Opens instantly" },
  { icon: BadgeCheck, label: "Verified sources" },
];

export function FreeLibraryPopup({
  open,
  onClose,
  topic,
}: {
  open: boolean;
  onClose: () => void;
  topic: string;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      className={cn(surface, "ring-1 ring-stone-200/70")}
      eyebrow={
        <Eyebrow tone="ember" icon={Library}>
          Free course library
        </Eyebrow>
      }
      title={
        <span className={heading}>
          Hundreds of free courses are already waiting
        </span>
      }
      description={
        topic ? (
          <>
            Nothing ready-made for{" "}
            <strong className="font-semibold text-stone-800">“{topic}”</strong>{" "}
            yet, so it&apos;s yours to build. Before you spend a credit, take a
            look: courses from Myllabus and other learners are free to open
            right now.
          </>
        ) : (
          "Before you build, take a look around. Courses from Myllabus and other learners are free to open right now, and your topic might already be there."
        )
      }
      footer={
        <>
          <DismissButton onClose={onClose} />
          <LinkButton href="/explore" variant="success-soft" className={pill}>
            Explore free courses <ArrowRight />
          </LinkButton>
        </>
      }
    >
      <ul className="flex flex-wrap gap-2">
        {perks.map((p) => (
          <li
            key={p.label}
            className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-700 ring-1 ring-stone-200/70 ring-inset"
          >
            <p.icon className="size-3.5 text-ember-600" aria-hidden="true" />
            {p.label}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
