import { accessConfig } from "@myllabus/config";
import type { Metadata } from "next";
import { PageBody, PageHero } from "../../../features/app/shell.tsx";
import { requireViewer } from "../../../features/auth/session.ts";
import { IntakeForm } from "../../../features/intake/intake-form.client.tsx";

export const metadata: Metadata = { title: "New course" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = params["topic"];
  const topic = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const viewer = await requireViewer(topic ? `/new?topic=${encodeURIComponent(topic)}` : "/new");
  let daily = 3;
  try {
    daily = accessConfig().LIMIT_COURSE_GENERATIONS_PER_DAY;
  } catch {
    // Use the documented default.
  }
  return (
    <>
      <PageHero
        eyebrow="Course creator"
        title={`What's next, ${viewer.name.split(" ")[0] ?? "learner"}?`}
        description="Tell us the topic and where you're starting. We'll find real lessons for it and lay them out as a skill tree."
      />
      <PageBody>
        <IntakeForm initialTopic={topic} dailyGenerations={daily} />
      </PageBody>
    </>
  );
}
