import { notFound, redirect } from "next/navigation";
import { loadCourse } from "../../../../features/courses/load-course.ts";
import { coursePath } from "../../../../lib/course.ts";

/** /c/[id] redirects to the canonical /c/[id]/[slug] URL. */
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { result } = await loadCourse(id);
  if (!result.ok && result.status === 404) notFound();
  redirect(result.ok ? coursePath(id, result.value.title) : `/c/${id}/course`);
}
