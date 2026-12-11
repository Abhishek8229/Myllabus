import type { BuildState } from "../../lib/api.ts";
import type { CourseDetail, CourseLesson } from "../../lib/course.ts";

export type RoadmapTopic = BuildState["topics"][number];

type RoadmapEntry =
  | { key: string; lesson: CourseLesson; topic: RoadmapTopic | undefined }
  | { key: string; lesson: null; topic: RoadmapTopic };

export function roadmapModules(course: CourseDetail, build: BuildState | null) {
  const savedLessons = new Map(
    course.build?.topics.map((topic) => [topic.key, topic.lessonId]),
  );
  return course.modules.map((module) => {
    const lessons = new Map(
      module.lessons.map((lesson) => [lesson.id, lesson]),
    );
    const entries: RoadmapEntry[] = [];
    for (const topic of build?.topics ?? []) {
      if (topic.moduleId !== module.id) continue;
      const lessonId = topic.lessonId ?? savedLessons.get(topic.key);
      const lesson = lessonId ? lessons.get(lessonId) : undefined;
      if (lesson) lessons.delete(lesson.id);
      entries.push({
        key: `topic:${topic.key}`,
        lesson: lesson ?? null,
        topic,
      });
    }
    for (const lesson of lessons.values())
      entries.push({ key: lesson.id, lesson, topic: undefined });
    return { id: module.id, title: module.title, entries };
  });
}

export type RoadmapModule = ReturnType<typeof roadmapModules>[number];
