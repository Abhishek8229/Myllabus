// /explore discovery bar options. The server (`searchCourses` in packages/core) validates every
// value and owns the ranking and topic keywords; these entries are display copy only.

export interface FilterOption {
  key: string;
  label: string;
}

/** URL keys for the filters, in the order the bar shows them. */
export const filterKeys = [
  "by",
  "category",
  "track",
  "level",
  "source",
] as const;
export type FilterKey = (typeof filterKeys)[number];

export const builtByOptions: readonly FilterOption[] = [
  { key: "", label: "All" },
  { key: "platform", label: "Platform Default" },
  { key: "community", label: "Community Built" },
  { key: "mine", label: "Built by Me" },
];

/** Keys match `libraryTopicKeys` in packages/core, in the same order. */
export const topicOptions: readonly FilterOption[] = [
  { key: "", label: "All topics" },
  { key: "programming", label: "Programming" },
  { key: "web", label: "Web Development" },
  { key: "data-ai", label: "Data Science & AI" },
  { key: "databases", label: "Databases" },
  { key: "cloud-devops", label: "Cloud & DevOps" },
  { key: "security", label: "Cybersecurity" },
  { key: "mathematics", label: "Mathematics" },
  { key: "physics", label: "Physics & Astronomy" },
  { key: "chemistry", label: "Chemistry" },
  { key: "biology-health", label: "Biology & Health" },
  { key: "engineering", label: "Engineering" },
  { key: "business-finance", label: "Business & Finance" },
  { key: "design", label: "Design" },
  { key: "humanities", label: "Humanities" },
  { key: "social-sciences", label: "Social Sciences" },
  { key: "languages", label: "Languages" },
  { key: "arts-music", label: "Arts & Music" },
  { key: "other", label: "Other" },
];

/** In library rank order. */
export const trackOptions: readonly FilterOption[] = [
  { key: "", label: "Any track" },
  { key: "DEEP_MASTERY", label: "Deep Mastery" },
  { key: "ESSENTIALS", label: "Essentials" },
  { key: "CRASH_COURSE", label: "Crash Course" },
];

/** In library rank order. */
export const levelOptions: readonly FilterOption[] = [
  { key: "", label: "All levels" },
  { key: "ADVANCED", label: "Advanced" },
  { key: "INTERMEDIATE", label: "Intermediate" },
  { key: "BEGINNER", label: "Beginner" },
];

export const sourceOptions: readonly FilterOption[] = [
  { key: "", label: "Any source" },
  { key: "video", label: "Video" },
  { key: "article", label: "Articles" },
  { key: "paper", label: "Papers" },
  { key: "qa", label: "Q&A" },
  { key: "wiki", label: "Wiki" },
  { key: "repo", label: "GitHub Repos" },
  { key: "other", label: "Other" },
];

export const filterOptions: Record<
  FilterKey,
  { label: string; options: readonly FilterOption[] }
> = {
  by: { label: "Built by", options: builtByOptions },
  category: { label: "Topics", options: topicOptions },
  track: { label: "Track", options: trackOptions },
  level: { label: "Level", options: levelOptions },
  source: { label: "Source", options: sourceOptions },
};

export const trackLabels: Record<
  "DEEP_MASTERY" | "ESSENTIALS" | "CRASH_COURSE",
  string
> = {
  DEEP_MASTERY: "Deep Mastery",
  ESSENTIALS: "Essentials",
  CRASH_COURSE: "Crash Course",
};

/** "1 course", "12 courses". */
export function courseCount(total: number) {
  return `${total.toLocaleString("en-US")} ${total === 1 ? "course" : "courses"}`;
}
