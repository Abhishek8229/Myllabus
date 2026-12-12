import { readProgress, serviceHealth } from "@myllabus/core";
import { infrastructureFailure } from "@myllabus/config";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireViewer } from "../../../../features/auth/session.ts";
import {
  FailureCard,
  ProgressTheater,
} from "../../../../features/progress/progress-theater.client.tsx";
import { FallbackBanner } from "../../../../features/fallback/fallback-banner.client.tsx";
import { progressSchema } from "../../../../lib/api.ts";

export const metadata: Metadata = { title: "Building your course" };

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const viewer = await requireViewer(`/requests/${id}`);
  let initial: Awaited<ReturnType<typeof readProgress>>;
  try {
    initial = await readProgress(viewer.id, id);
  } catch (error) {
    const services = await serviceHealth().catch(() => []);
    const diagnostics = services
      .filter(({ state }) => state === "down")
      .map(({ label, code }) => ({
        label,
        code: code ?? "SERVICE_UNAVAILABLE",
      }));
    const failure = infrastructureFailure(error);
    if (!diagnostics.length)
      diagnostics.push({
        label:
          failure?.service === "postgres"
            ? "PostgreSQL database"
            : "Build status API",
        code: failure?.code ?? "STATUS_UNAVAILABLE",
      });
    return (
      <section className="bg-page-top pt-16 pb-24 px-4">
        <FailureCard
          requestId={id}
          error="UNAVAILABLE"
          topic={null}
          diagnostics={diagnostics}
          unreadable
        />
      </section>
    );
  }
  if (!initial) notFound();
  // The tracker is unchanged; the fallback banner sits beside it (below it on small screens).
  return (
    <section className="bg-page-top min-h-[80dvh] pt-12 pb-24 sm:pt-16">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <ProgressTheater
          requestId={id}
          initial={progressSchema.parse(initial)}
        />
        <FallbackBanner requestId={id} />
      </div>
    </section>
  );
}
