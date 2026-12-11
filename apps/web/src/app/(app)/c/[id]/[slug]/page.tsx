import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageBody, PageHero } from "../../../../../features/app/shell.tsx";
import { StatusPanel } from "../../../../../features/app/states.tsx";
import { loadCourse } from "../../../../../features/courses/load-course.ts";
import { CourseView } from "../../../../../features/roadmap/course-view.client.tsx";

interface Params {
  params: Promise<{ id: string; slug: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const { result } = await loadCourse(id);
  return result.ok
    ? {
        title: result.value.title,
        description: result.value.summary.slice(0, 160),
      }
    : { title: "Course" };
}

export default async function Page({ params }: Params) {
  const { id, slug } = await params;
  const { result } = await loadCourse(id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <>
        <PageHero compact title="Course" />
        <PageBody>
          <StatusPanel
            status={result.status}
            error={result.error}
            retryAfter={"retryAfter" in result ? result.retryAfter : undefined}
            returnTo={`/c/${id}/${slug}`}
          />
        </PageBody>
      </>
    );
  }
  const course = result.value;
  return (
    <>
      <PageHero
        eyebrow={course.kind === "FORK" ? "Forked course" : "Course roadmap"}
        title={course.title}
        compact
      />
      <PageBody className="motion-safe:animate-fade-up motion-safe:[animation-fill-mode:none]">
        <CourseView key={course.id} course={course} />
      </PageBody>
    </>
  );
}
