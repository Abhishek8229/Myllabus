import { describe, expect, it } from "vitest";
import {
  builtByFilters,
  courseTracks,
  libraryTopicKeys,
  sourceFilters,
} from "@myllabus/core";
import {
  builtByOptions,
  courseCount,
  sourceOptions,
  topicOptions,
  trackOptions,
} from "./explore-filters.ts";

const keys = (options: readonly { key: string }[]) =>
  options.map((o) => o.key).filter(Boolean);

describe("explore filter options", () => {
  it("send only values the library search accepts, in the server's order", () => {
    expect(keys(builtByOptions)).toEqual([...builtByFilters]);
    expect(keys(topicOptions)).toEqual([...libraryTopicKeys]);
    expect(keys(trackOptions)).toEqual([...courseTracks]);
  });

  it("offers Any source and every server source filter in order, including Other", () => {
    expect(sourceOptions.map((option) => option.key)).toEqual([
      "",
      ...sourceFilters,
    ]);
    expect(sourceOptions.map((option) => option.label)).toEqual([
      "Any source",
      "Video",
      "Articles",
      "Papers",
      "Q&A",
      "Wiki",
      "GitHub Repos",
      "Other",
    ]);
  });

  it("counts courses in words", () => {
    expect(courseCount(0)).toBe("0 courses");
    expect(courseCount(1)).toBe("1 course");
    expect(courseCount(1200)).toBe("1,200 courses");
  });
});
