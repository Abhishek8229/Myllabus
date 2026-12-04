import { describe, expect, it } from "vitest";
import { fixturePlan } from "@myllabus/ai";
import {
  capPlan,
  resumeAvailableAt,
  resumeState,
  sessionExpired,
  sessionWindow,
  syllabusTopics,
} from "./session.ts";

const minutes = (n: number) => n * 60000;

describe("long-course build sessions", () => {
  it("opens a 15-minute window and pauses only once the deadline has passed", () => {
    const start = new Date("2026-12-04T10:00:00.000Z");
    const { sessionDeadlineAt } = sessionWindow(start, minutes(15));
    expect(sessionDeadlineAt.toISOString()).toBe("2026-12-04T10:15:00.000Z");
    expect(
      sessionExpired(
        new Date(start.getTime() + minutes(14)),
        sessionDeadlineAt,
      ),
    ).toBe(false);
    expect(sessionExpired(sessionDeadlineAt, sessionDeadlineAt)).toBe(true);
  });

  it("unlocks resume exactly 24 hours after the build stopped at its first unbuilt topic", () => {
    const pausedAt = new Date("2026-12-04T10:15:03.000Z");
    const unlock = resumeAvailableAt(pausedAt, 24 * 3600000);
    expect(unlock.getTime() - pausedAt.getTime()).toBe(86400000);
    const paused = { status: "PAUSED", resumeAvailableAt: unlock };
    expect(resumeState(paused, new Date(unlock.getTime() - 90000))).toEqual({
      canResume: false,
      retryAfterSeconds: 90,
    });
    expect(resumeState(paused, unlock)).toEqual({
      canResume: true,
      retryAfterSeconds: 0,
    });
    expect(
      resumeState({ status: "BUILDING", resumeAvailableAt: null }, unlock)
        .canResume,
    ).toBe(false);
  });

  it("compresses legacy dependencies while retaining the transfer task and objectives", () => {
    const plan = fixturePlan("PostgreSQL");
    const capped = capPlan(plan, 3);
    const lessons = capped.modules.flatMap((m) => m.lessons);
    expect(lessons).toHaveLength(3);
    expect(lessons.map((t) => t.key)).toEqual(
      expect.arrayContaining(["lesson-0", "lesson-5"]),
    );
    expect(lessons.flatMap((t) => t.objectives)).toEqual(
      plan.modules.flatMap((m) => m.lessons.flatMap((t) => t.objectives)),
    );
    expect(capPlan(plan, 40)).toEqual(plan);
  });

  it("orders topics by module then lesson", () => {
    expect(
      syllabusTopics(fixturePlan("SQL")).map((t) => [
        t.position,
        t.moduleIndex,
        t.lessonIndex,
      ]),
    ).toEqual([
      [0, 0, 0],
      [1, 0, 1],
      [2, 0, 2],
      [3, 1, 0],
      [4, 1, 1],
      [5, 1, 2],
    ]);
  });
});
