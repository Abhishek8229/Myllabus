import { accessConfig, generationConfig } from "@myllabus/config";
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
  const lesson = result.value.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId);
  return { title: lesson ? `${lesson.title} · ${result.value.title}` : result.value.title };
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
          <StatusPanel status={result.status} error={result.error} retryAfter={"retryAfter" in result ? result.retryAfter : undefined} returnTo={`/c/${id}/learn/${lessonId}`} />
        </PageBody>
      </>
    );
  }
  if (!result.value.modules.some((m) => m.lessons.some((l) => l.id === lessonId))) notFound();
  let tutorDaily = 30;
  let tutorBurst = 5;
  try {
    const c = accessConfig();
    tutorDaily = c.LIMIT_TUTOR_MESSAGES_PER_DAY;
    tutorBurst = c.LIMIT_TUTOR_BURST_PER_MINUTE;
  } catch {
    // Documented defaults.
  }
  // Quizzes are paused: the tab returns only when QUIZ_GENERATION_ENABLED is "true".
  let quizzes = false;
  try {
    quizzes = generationConfig().QUIZ_GENERATION_ENABLED;
  } catch {
    // Paused by default.
  }
  return (
    <div className="bg-study-top pt-4 pb-10">
      {/* Keyed by lesson so every panel starts fresh when the learner moves to another lesson. */}
      <StudyRoom key={lessonId} course={result.value} lessonId={lessonId} tutorDaily={tutorDaily} tutorBurst={tutorBurst} quizzes={quizzes} />
    </div>
  );
}
