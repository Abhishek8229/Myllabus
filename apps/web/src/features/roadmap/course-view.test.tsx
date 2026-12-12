// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { CourseDetail } from "../../lib/course.ts";
import { CourseView } from "./course-view.client.tsx";
import { markRoadmapArrival } from "./roadmap-arrival.ts";

const { push, forkCourseAction, openSignIn, refresh, toast, handle, session } =
  vi.hoisted(() => {
    const session: { viewer: { id: string } | null } = { viewer: null };
    return {
      push: vi.fn(),
      forkCourseAction: vi.fn(),
      openSignIn: vi.fn(),
      refresh: vi.fn(),
      toast: vi.fn(),
      handle: vi.fn(),
      session,
    };
  });

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../app/providers.client.tsx", () => ({
  useSession: () => session,
  useSignIn: () => openSignIn,
  useToast: () => toast,
  useApiFailure: () => handle,
}));
vi.mock("../forks/actions.ts", () => ({ forkCourseAction }));
vi.mock("../learner/dashboard-state.client.tsx", () => ({
  useDashboard: () => ({ refresh }),
}));
vi.mock("../learner/learner-state.ts", () => ({
  useCourseVisit: vi.fn(),
  useProgress: () => ({ progress: {}, setStatus: vi.fn() }),
}));
vi.mock("../courses/course-card.client.tsx", () => ({
  UpvoteButton: () => null,
}));
vi.mock("./build-panel.client.tsx", () => ({ BuildPanel: () => null }));
vi.mock("./tree.client.tsx", () => ({
  LessonDrawer: () => null,
  OutlineView: () => null,
  SkillTree: () => null,
  TopicDrawer: () => null,
  TreeLegend: () => null,
}));

const course: CourseDetail = {
  id: "course-id",
  title: "Test course",
  summary: "Test syllabus",
  prerequisites: ["Basic SQL", "PostgreSQL basics"],
  status: "PUBLISHED",
  visibility: "PUBLIC",
  kind: "CANONICAL",
  level: "BEGINNER",
  estimatedMinutes: 15,
  upvoteCount: 0,
  forkCount: 0,
  enrollmentCount: 0,
  parentCourseId: null,
  rootCourseId: null,
  version: 1,
  track: "ESSENTIALS",
  shortForTrack: false,
  build: null,
  isOwner: false,
  viewerUpvoted: false,
  edges: [],
  modules: [
    {
      id: "module-id",
      title: "Module",
      position: 1024,
      lessons: [
        {
          id: "lesson-id",
          title: "Lesson",
          position: 1024,
          summary: "Summary",
          objectives: [],
          sourceUrl: "https://example.com/lesson",
          sourceType: "WEB_ARTICLE",
          sourceTitle: "Lesson source",
          sourceAuthor: null,
          sourceLicense: null,
          youtubeVideoId: null,
          videoStartSeconds: null,
          videoEndSeconds: null,
          contentCompleteness: "FULL_TEXT",
          estimatedMinutes: 15,
          alternates: [],
        },
      ],
    },
  ],
};

it("offers the syllabus once after a build and restores the fork flow on a regular visit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  session.viewer = { id: "learner" };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const consoleError = vi.spyOn(console, "error");
  const button = (name: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (element) => element.textContent.trim() === name,
    );

  try {
    markRoadmapArrival(course.id, true);
    act(() => {
      root.render(<CourseView key="post-build" course={course} />);
    });
    await act(async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
    expect(container.textContent).toContain("Start learning");
    const prerequisites = container.querySelector(
      '[aria-label="Prerequisites"]',
    );
    expect(
      Array.from(
        prerequisites?.querySelectorAll("li") ?? [],
        (item) => item.textContent,
      ),
    ).toEqual(["Basic SQL", "PostgreSQL basics"]);
    expect(button("Fork & improve")).toBeUndefined();
    const syllabus = container.querySelector<HTMLElement>(
      '[aria-label="Course syllabus"]',
    );
    if (!syllabus) throw new Error("Missing course syllabus");
    const scroll = vi.spyOn(syllabus, "scrollIntoView");
    container.querySelector("a")?.focus();
    act(() => {
      button("Check out syllabus")?.click();
    });
    expect(scroll).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(syllabus);

    act(() => {
      root.render(<CourseView key="regular" course={course} />);
    });
    expect(container.textContent).toContain("Start learning");
    expect(button("Check out syllabus")).toBeUndefined();
    act(() => {
      button("Fork & improve")?.click();
    });
    expect(container.querySelector("dialog[open]")?.textContent).toContain(
      "Fork this course?",
    );
    forkCourseAction.mockResolvedValue({ ok: true, value: { id: "fork-id" } });
    await act(async () => {
      button("Create my fork")?.click();
      await Promise.resolve();
    });
    expect(forkCourseAction).toHaveBeenCalledWith(course.id);
    expect(push).toHaveBeenCalledWith("/c/fork-id/test-course");

    session.viewer = null;
    act(() => {
      root.render(
        <CourseView
          key="signed-out"
          course={{ ...course, prerequisites: [] }}
        />,
      );
    });
    expect(container.querySelector('[aria-label="Prerequisites"]')).toBeNull();
    act(() => {
      button("Fork & improve")?.click();
    });
    expect(openSignIn).toHaveBeenCalledOnce();
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    act(() => {
      root.unmount();
    });
    container.remove();
    session.viewer = null;
    consoleError.mockRestore();
    vi.unstubAllGlobals();
  }
});
