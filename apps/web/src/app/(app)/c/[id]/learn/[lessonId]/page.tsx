import { lifetimePacks } from "@myllabus/config";
import { quizzesEnabled } from "@myllabus/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageBody, PageHero } from "../../../../../../features/app/shell.tsx";
import { StatusPanel } from "../../../../../../features/app/states.tsx";
import { loadCourse } from "../../../../../../features/courses/load-course.ts";
import { StudyRoom } from "../../../../../../features/study/study-room.client.tsx";

interface Params {
  params: Promise<{ id: string; lessonId: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id, lessonId } = await params;
  const { result } = await loadCourse(id);
  if (!result.ok) return { title: "Lesson" };
  const lesson = result.value.modules
    .flatMap((m) => m.lessons)
    .find((l) => l.id === lessonId);
  return {
    title: lesson
      ? `${lesson.title} · ${result.value.title}`
      : result.value.title,
  };
}

export default async function Page({ params }: Params) {
  const { id, lessonId } = await params;
  const { result } = await loadCourse(id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <>
        <PageHero compact title="Lesson" />
        <PageBody>
          <StatusPanel
            status={result.status}
            error={result.error}
            retryAfter={"retryAfter" in result ? result.retryAfter : undefined}
            returnTo={`/c/${id}/learn/${lessonId}`}
          />
        </PageBody>
      </>
    );
  }
  const lesson = result.value.modules
    .flatMap((m) => m.lessons)
    .find((l) => l.id === lessonId);
  if (!lesson) notFound();
  const quizzes = quizzesEnabled(lesson.curatedQuiz ?? false);
  return (
    <div className="bg-study-top pt-4 pb-10">
      {/* Keyed by lesson so every panel starts fresh when the learner moves to another lesson. */}
      <StudyRoom
        key={lessonId}
        course={result.value}
        lessonId={lessonId}
        freeTutorMessages={lifetimePacks.free.tutorMessages}
        quizzes={quizzes}
      />
    </div>
  );
}
