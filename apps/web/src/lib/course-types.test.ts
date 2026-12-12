import { describe, expect, it } from "vitest";
import {
  courseTypeOptions,
  defaultCourseType,
  intakeInputFrom,
} from "./course-types.ts";
import { intakeInput } from "./api.ts";

describe("course type selector", () => {
  it("offers Crash Course, Essentials and Deep Mastery in that order, with Crash Course selected", () => {
    expect(courseTypeOptions.map((o) => [o.id, o.title, o.badge])).toEqual([
      ["CRASH_COURSE", "Crash Course", "1–3 hrs"],
      ["ESSENTIALS", "Essentials", "4–7 hrs"],
      ["DEEP_MASTERY", "Deep Mastery", "No time limit"],
    ]);
    expect(defaultCourseType).toBe("CRASH_COURSE");
    expect(courseTypeOptions[0]?.id).toBe(defaultCourseType);
  });

  it("submits the default course type with an untouched form", () => {
    const input = intakeInputFrom({
      topic: "  Rust ownership ",
      beginner: true,
      prior: "",
      steer: "",
      courseType: defaultCourseType,
    });
    expect(input).toEqual({
      topic: "Rust ownership",
      startFromBeginner: true,
      courseType: "CRASH_COURSE",
    });
    expect(intakeInput.parse(input)).toEqual(input);
  });

  it("submits the chosen course type alongside prior knowledge and steer direction", () => {
    expect(
      intakeInputFrom({
        topic: "SQL",
        beginner: false,
        prior: " JOINs ",
        steer: " exams ",
        courseType: "DEEP_MASTERY",
      }),
    ).toEqual({
      topic: "SQL",
      startFromBeginner: false,
      courseType: "DEEP_MASTERY",
      priorKnowledge: "JOINs",
      steerDirection: "exams",
    });
  });
});
