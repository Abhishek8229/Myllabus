import { findCourseMatch, previewTopicNotice } from "@myllabus/core";
import type { Metadata } from "next";
import { displayedDailyGenerationLimit, PageBody, PageHero } from "../../../features/app/shell.tsx";
import { requestIp, requireViewer } from "../../../features/auth/session.ts";
import type { MatchedCourse } from "../../../features/intake/arrival-popup.client.tsx";
import { IntakeForm } from "../../../features/intake/intake-form.client.tsx";

export const metadata: Metadata = { title: "New course" };

/** A searched topic is checked against the library before the creator opens. A failed check is treated as no match. */
async function matchFor(userId: string, topic: string): Promise<MatchedCourse | null> {
  if (!topic.trim()) return null;
  try {
    const result = await findCourseMatch(userId, await requestIp(), topic);
    return result.ok ? result.value : null;
  } catch {
    return null;
  }
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = params["topic"];
  const topic = ((Array.isArray(raw) ? raw[0] : raw) ?? "").slice(0, 200);
  const viewer = await requireViewer(topic ? `/new?topic=${encodeURIComponent(topic)}` : "/new");
  // A carried-over topic gets the input rules on arrival (a page load never raises the abuse
  // flag). Explicit or invalid topics skip the library match; the build still re-checks on submit.
  const guard = topic.trim() ? previewTopicNotice(topic) : null;
  const match = guard && guard.verdict !== "TOO_BROAD" ? null : await matchFor(viewer.id, topic);
  return (
    <>
      <PageHero
        eyebrow="Course creator"
        title={`What's next, ${viewer.name.split(" ")[0] ?? "learner"}?`}
        description="Tell us the topic and where you're starting. We'll find real lessons for it and lay them out as a skill tree."
      />
      <PageBody>
        <IntakeForm
          key={`${viewer.id}:${topic}`}
          userId={viewer.id}
          initialTopic={topic}
          match={match}
          initialGuard={guard}
          dailyGenerations={displayedDailyGenerationLimit()}
        />
      </PageBody>
    </>
  );
}
