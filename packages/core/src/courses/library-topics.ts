// Topic families for the /explore "Topics" filter. Courses carry no category column, so a
// course belongs to every family whose keywords appear as whole words in its title, topic or
// tags. "other" holds the courses no family claims. The web app keeps the display labels
// (apps/web/src/lib/explore-filters.ts) under the same keys, in the same order.
export const libraryTopics = [
  {
    key: "programming",
    keywords: [
      "programming",
      "software",
      "coding",
      "code",
      "python",
      "javascript",
      "typescript",
      "java",
      "rust",
      "golang",
      "kotlin",
      "swift",
      "ruby",
      "php",
      "haskell",
      "scala",
      "elixir",
      "c#",
      "c++",
      "algorithm",
      "algorithms",
      "data structures",
      "compiler",
      "compilers",
      "git",
    ],
  },
  {
    key: "web",
    keywords: [
      "web",
      "html",
      "css",
      "frontend",
      "front end",
      "backend",
      "back end",
      "react",
      "nextjs",
      "next.js",
      "vue",
      "angular",
      "svelte",
      "node",
      "nodejs",
      "node.js",
      "accessibility",
      "http",
      "api",
      "apis",
      "graphql",
    ],
  },
  {
    key: "data-ai",
    keywords: [
      "ai",
      "artificial intelligence",
      "machine learning",
      "deep learning",
      "neural network",
      "neural networks",
      "data science",
      "data analysis",
      "analytics",
      "llm",
      "llms",
      "nlp",
      "computer vision",
      "pandas",
      "pytorch",
      "tensorflow",
      "reinforcement learning",
    ],
  },
  {
    key: "databases",
    keywords: [
      "database",
      "databases",
      "sql",
      "postgresql",
      "postgres",
      "mysql",
      "sqlite",
      "nosql",
      "mongodb",
      "redis",
      "data modeling",
    ],
  },
  {
    key: "cloud-devops",
    keywords: [
      "cloud",
      "aws",
      "azure",
      "gcp",
      "devops",
      "docker",
      "kubernetes",
      "terraform",
      "linux",
      "ci/cd",
      "serverless",
      "networking",
      "distributed systems",
    ],
  },
  {
    key: "security",
    keywords: [
      "security",
      "cybersecurity",
      "cryptography",
      "encryption",
      "privacy",
      "penetration testing",
      "malware analysis",
      "authentication",
    ],
  },
  {
    key: "mathematics",
    keywords: [
      "math",
      "maths",
      "mathematics",
      "algebra",
      "linear algebra",
      "calculus",
      "geometry",
      "statistics",
      "probability",
      "number theory",
      "discrete math",
      "trigonometry",
    ],
  },
  {
    key: "physics",
    keywords: [
      "physics",
      "quantum",
      "mechanics",
      "thermodynamics",
      "relativity",
      "electromagnetism",
      "astronomy",
      "astrophysics",
      "optics",
    ],
  },
  {
    key: "chemistry",
    keywords: [
      "chemistry",
      "organic chemistry",
      "biochemistry",
      "chemical",
      "molecules",
    ],
  },
  {
    key: "biology-health",
    keywords: [
      "biology",
      "genetics",
      "anatomy",
      "physiology",
      "medicine",
      "medical",
      "neuroscience",
      "ecology",
      "health",
      "nutrition",
      "microbiology",
      "evolution",
    ],
  },
  {
    key: "engineering",
    keywords: [
      "engineering",
      "electronics",
      "electrical",
      "robotics",
      "embedded",
      "circuits",
      "mechanical engineering",
      "civil engineering",
      "control systems",
      "signal processing",
    ],
  },
  {
    key: "business-finance",
    keywords: [
      "business",
      "finance",
      "accounting",
      "economics",
      "marketing",
      "management",
      "entrepreneurship",
      "startup",
      "startups",
      "investing",
      "product management",
      "sales",
    ],
  },
  {
    key: "design",
    keywords: [
      "design",
      "ux",
      "ui",
      "user experience",
      "typography",
      "figma",
      "graphic design",
      "illustration",
      "product design",
    ],
  },
  {
    key: "humanities",
    keywords: [
      "history",
      "philosophy",
      "literature",
      "writing",
      "ethics",
      "religion",
      "classics",
      "mythology",
      "rhetoric",
    ],
  },
  {
    key: "social-sciences",
    keywords: [
      "psychology",
      "sociology",
      "political science",
      "politics",
      "law",
      "anthropology",
      "geography",
      "education",
    ],
  },
  {
    key: "languages",
    keywords: [
      "language learning",
      "linguistics",
      "grammar",
      "english",
      "spanish",
      "french",
      "german",
      "japanese",
      "chinese",
      "mandarin",
      "korean",
      "italian",
      "portuguese",
      "arabic",
      "hindi",
    ],
  },
  {
    key: "arts-music",
    keywords: [
      "music",
      "music theory",
      "photography",
      "film",
      "drawing",
      "painting",
      "guitar",
      "piano",
      "animation",
    ],
  },
] as const satisfies readonly { key: string; keywords: readonly string[] }[];

export type LibraryTopicKey = (typeof libraryTopics)[number]["key"];
/** Every filter value: the families, then "other" for courses none of them claim. */
export const libraryTopicKeys: readonly (LibraryTopicKey | "other")[] = [
  ...libraryTopics.map((t) => t.key),
  "other",
];

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A PostgreSQL ARE that matches any of the keywords as whole words (`\m` and `\M` mark word
 * starts and ends), case-insensitively with `~*`. Keywords ending in a symbol ("c++", "c#")
 * cannot end on a word boundary, so they use a non-letter lookahead instead.
 */
export function keywordPattern(keywords: readonly string[]) {
  const words = keywords.map((word) =>
    /\w$/.test(word) ? escape(word) + "\\M" : escape(word) + "(?![a-z0-9])",
  );
  return "\\m(" + words.join("|") + ")";
}

/** The pattern for a filter value; "other" gets every family's keywords, to negate. */
export function topicPattern(key: LibraryTopicKey | "other") {
  if (key === "other")
    return keywordPattern(libraryTopics.flatMap((t) => t.keywords));
  const topic = libraryTopics.find((t) => t.key === key);
  return keywordPattern(topic?.keywords ?? []);
}
