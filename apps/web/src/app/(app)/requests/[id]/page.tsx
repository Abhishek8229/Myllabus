import { readProgress } from "@myllabus/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatusPanel } from "../../../../features/app/states.tsx";
import { requireViewer } from "../../../../features/auth/session.ts";
import { ProgressTheater } from "../../../../features/progress/progress-theater.client.tsx";
import { progressSchema } from "../../../../lib/api.ts";

export const metadata: Metadata = { title: "Building your course" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireViewer(`/requests/${id}`);
  let initial: Awaited<ReturnType<typeof readProgress>>;
  try {
    initial = await readProgress(viewer.id, id);
  } catch {
    return (
      <section className="bg-page-top pt-16 pb-24">
        <StatusPanel status={503} error="UNAVAILABLE" />
      </section>
    );
  }
  if (!initial) notFound();
  return (
    <section className="bg-page-top min-h-[80dvh] pt-12 pb-24 sm:pt-16">
      <div className="px-4 sm:px-6">
        <ProgressTheater requestId={id} initial={progressSchema.parse(initial)} />
      </div>
    </section>
  );
}
