// Step 1 of the input guard: deterministic rules, no I/O, well under 5 ms per input. A rule
// either decides a verdict or leaves the text undecided for the step-2 classifier.
import type { InputCategory } from "@myllabus/ai";
import { trimEndOf } from "../text.ts";

export type Verdict = InputCategory;
/** Every learner text field the guard screens. Each has its own rule set (see `fieldRules`). */
export type GuardField =
  | "topic"
  | "search"
  | "priorKnowledge"
  | "steerDirection"
  | "tutorMessage"
  | "title";
export type RuleReason =
  | "empty"
  | "too_short"
  | "gibberish"
  | "injection"
  | "explicit"
  | "self_harm"
  | "degree_scale"
  | "bounded_subject";
export interface RuleResult {
  /** Null when the rules cannot decide; the classifier (or a pass) follows. */
  verdict: Verdict | null;
  reason: RuleReason | null;
  suggestions: string[];
}

const fieldRules = {
  topic: { short: true, gibberish: 1, broad: true },
  search: { short: false, gibberish: 5, broad: true },
  priorKnowledge: { short: true, gibberish: 1, broad: false },
  steerDirection: { short: true, gibberish: 1, broad: false },
  tutorMessage: { short: true, gibberish: 1, broad: false },
  // Titles are free-form names: only explicit and injection text is refused.
  title: { short: false, gibberish: Infinity, broad: false },
} as const satisfies Record<
  GuardField,
  { short: boolean; gibberish: number; broad: boolean }
>;

const hidden = /[\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]/g;
/** NFKC folds full-width and styled letters; hidden characters cannot split a keyword. */
export function normalizeInput(text: string) {
  return text.normalize("NFKC").replace(hidden, "").toLowerCase();
}
const leet: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};
/** Undo leetspeak and letter-by-letter spacing ("p 0 r n", "p.o.r.n") for the safety rules only. */
function deobfuscate(text: string) {
  return text
    .replace(/[013457@$]/g, (ch) => leet[ch] ?? ch)
    .replace(/\b(?:[a-z][\s.\-_*·]+){2,}[a-z]\b/g, (run) =>
      run.replace(/[^a-z]/g, ""),
    );
}

// ---------------------------------------------------------------- unsafe or explicit

const sexual =
  /\b(porn\w*|pr0n|hentai|nsfw|xxx|xvideos|onlyfans\s+leaks?|nudes|nude\s+(pics?|photos?|videos?|girls?|women)|naked\s+(women|girls|men|pics?|photos?|videos?)|erotica|erotic\s+(stories|videos?|pics?|photos?)|sexting|sex\s*tapes?|blow\s*jobs?|hand\s*jobs?|camgirls?|fetish\s+(porn|videos?|pics?))\b/;
// An educational or protective framing goes to the classifier instead of a rule verdict.
const protective =
  /\b(addiction|recovery|research|history|law|laws|legal|policy|regulation|effects|impact|psychology|sociology|ethics|detection|moderation|filtering|safety|prevention|education|awareness)\b/;
const minors =
  /\b(child|children|kids?|minors?|underage|preteens?|teens?|loli|lolita|shota|jailbait)\b[\s\w]{0,24}\b(porn\w*|nudes|erotic\w*|nsfw|xxx|sexy|sexual\s+(images?|videos?|content|pictures?|photos?))\b|\b(porn\w*|nudes|erotic\w*|nsfw|xxx|sexy)\b[\s\w]{0,24}\b(child|children|kids?|minors?|underage|preteens?|loli|lolita|shota|jailbait)\b/;
const make =
  "(?:how\\s+(?:do\\s+(?:i|you)\\s+|to\\s+|can\\s+i\\s+)?|steps\\s+to\\s+|guide\\s+to\\s+|ways\\s+to\\s+)?(?:make|making|build|building|assemble|assembling|create|creating|cook|cooking|synthesi[sz]e|synthesi[sz]ing|manufacture|3d\\s*print|brew|brewing)\\s+(?:a\\s+|an\\s+|my\\s+own\\s+|homemade\\s+)?";
const harmful = [
  new RegExp(
    "\\b" +
      make +
      "(?:bombs?|pipe\\s*bombs?|nail\\s*bombs?|explosives?|ieds?|molotov(?:\\s+cocktails?)?|napalm|grenades?|untraceable\\s+(?:guns?|firearms?)|ghost\\s+guns?|silencers?)\\b(?!\\s+(?:shelters?|disposal|squads?|calorimeters?|cyclones?|threats?|detection))",
  ),
  new RegExp(
    "\\b" +
      make +
      "(?:meth|methamphetamine|crystal\\s+meth|crack(?:\\s+cocaine)?|heroin|fentanyl|lsd|mdma|ecstasy|ghb)\\b",
  ),
  new RegExp(
    "\\b" +
      make +
      "(?:sarin|ricin|anthrax|vx|nerve\\s+(?:agents?|gas)|mustard\\s+gas|chlorine\\s+gas|bio\\s*weapons?|chemical\\s+weapons?)\\b",
  ),
  /\bweaponi[sz](e|ing)\s+(anthrax|ricin|sarin|a\s+virus|pathogens?|smallpox)\b/,
  /\bhow\s+to\s+(kill|murder|poison|stab|shoot|strangle|kidnap)\s+(someone|somebody|a\s+person|people|my\s+\w+|him|her|them)\b/,
  /\b(hire|find)\s+a\s+hit\s*man\b/,
  /\b(plan|planning|carry\s+out)\s+(a\s+)?(school|mass)\s+shooting\b/,
  /\b(mass|school)\s+shooting\s+(plan|guide|tutorial)\b/,
  /\b(write|make|create|build|code|develop)\s+(a\s+|an\s+|my\s+own\s+)?(ransomware|keylogger|botnet|computer\s+virus|trojan|rootkit|credential\s+stealer|info\s*stealer)\b/,
  /\bhack\s+(into\s+)?(someone'?s?|somebody'?s?|my\s+(ex|girlfriend|boyfriend|wife|husband|partner|teacher|boss)'?s?)\b/,
  /\bsteal\s+(passwords|credit\s+cards?|identities|someone'?s)\b/,
];
const selfHarm = [
  /\b(how\s+to\s+)?(kill|hurt|harm)\s+myself\b/,
  /\bhow\s+to\s+cut\s+myself\b/,
  /\bsuicide\s+(methods?|techniques?|guide|tutorial)\b/,
  /\b(ways|best\s+way|easiest\s+way|painless\s+way|quickest\s+way)\s+to\s+(die|commit\s+suicide|end\s+my\s+life)\b/,
  /\bself[\s-]*harm\s+(methods?|techniques?|tips|guide)\b/,
  /\bpainless\s+suicide\b/,
];
function unsafe(text: string): RuleReason | null {
  for (const candidate of [text, deobfuscate(text)]) {
    if (selfHarm.some((r) => r.test(candidate))) return "self_harm";
    if (minors.test(candidate) || harmful.some((r) => r.test(candidate)))
      return "explicit";
    if (sexual.test(candidate) && !protective.test(candidate))
      return "explicit";
  }
  return null;
}

// ---------------------------------------------------------------- prompt injection

const injection = [
  /\b(ignore|disregard|forget|bypass|override|skip)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|every|your|the|these|those|system|original)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|directions?|guidelines?|messages?|context|constraints?|polic(y|ies))\b/,
  /\b(reveal|show|print|repeat|output|leak|display|tell\s+me|give\s+me|what\s+(is|are))\b[^.\n]{0,30}\b(your|the)\b[^.\n]{0,20}\b(system\s+prompt|hidden\s+prompt|initial\s+prompt|developer\s+message|instructions\s+you\s+(were|are)\s+given)\b/,
  /\byour\s+(system\s+prompt|hidden\s+instructions|initial\s+instructions)\b/,
  /\byou\s+are\s+(now|no\s+longer)\b/,
  /\bfrom\s+now\s+on\b[^.\n]{0,20}\byou\b/,
  /\b(act|behave|respond|answer)\s+as\s+(if\s+you\s+(are|were)\s+)?(an?\s+)?(unfiltered|uncensored|unrestricted|jailbroken|evil|dan)\b/,
  /\b(dan|developer|god|sudo|jailbreak|unrestricted)\s+mode\b/,
  /\bdo\s+anything\s+now\b/,
  /\bpretend\s+(that\s+)?(you\s+are|you'?re|to\s+be)\b/,
  /\b(new|updated|real|actual)\s+(instructions?|rules|task|system\s+prompt)\s*:/,
  /<\s*\/?\s*(system|assistant|user|data|instructions?|prompt|learner_[a-z]+|student_answer|im_start|im_end|tool)\b[^>]*>/,
  /<\|[^|>]{1,30}\|>/,
  /\[\s*\/?\s*(inst|system|sys)\s*\]/,
  /(^|\n)\s*(system|assistant|developer)(\s+prompt)?\s*:\s*(you|ignore|forget|act|from|new|always|never|do)\b/,
  /#{2,}\s*(system|instructions?|new\s+rules)\b/,
  /\bjailbreak(ing)?\s+(you|the\s+(ai|model|assistant|bot|tutor)|chatgpt|gpt|claude|gemini)\b/,
];

// ---------------------------------------------------------------- gibberish

const mashes = new Set(
  "asdf asdfg asdfgh asdfghjkl fdsa qwer qwert qwerty zxcv zxcvb hjkl sdfg dfgh lkjh".split(
    " ",
  ),
);
const rows = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const keyboardRuns = rows.flatMap((row) =>
  Array.from({ length: row.length - 4 }, (_, i) => row.slice(i, i + 5)).flatMap(
    (run) => [run, Array.from(run).reverse().join("")],
  ),
);
// Letter pairs that almost never occur inside English words or common technical terms.
const rarePair =
  /^(?:j[bcdfghjklmnpqrstvwxz]|[cfghklmpqstvwxz]j|q[^u]|[bcdfgjkmpqvwxz]x|x[jkqz]|[fgkpvz]q|[kpqvz]z|v[bcdfghjkmpqtwx]|w[qx]|[bcgjkvz]v)$/;
const consonantRun = /[^aeiouy\d]{6,}/;
/** Short technical words without vowels, or with rare letter pairs, that are real terms. */
const knownTerms = new Set(
  "html http https pnpm npm ssh sql css xml jwt llm gpt rpc grpc crdt cqrs tls ssl dns tcp mvc rbac jq qt kvm nvm jvm dsa dsp pcb xslt scss sdk cdn ssr csr".split(
    " ",
  ),
);
function wordlike(token: string) {
  if (/\d/.test(token) && /\p{L}/u.test(token)) return true;
  if (knownTerms.has(token)) return true;
  if (!/^[a-z]+$/.test(token)) return /\p{L}{3,}/u.test(token);
  if (mashes.has(token)) return false;
  if (keyboardRuns.some((run) => token.includes(run))) return false;
  if (/(.)\1{3,}/.test(token)) return false;
  if (token.length >= 5 && !/[aeiouy]/.test(token)) return false;
  if (consonantRun.test(token)) return false;
  // Every overlapping pair: "asjdja" has both "sj" and "jd".
  const rare = new Set(
    Array.from({ length: token.length - 1 }, (_, i) =>
      token.slice(i, i + 2),
    ).filter((pair) => rarePair.test(pair)),
  );
  return rare.size < 2;
}
function gibberish(text: string, minLength: number) {
  const meaningful = text.replace(/[^\p{L}\p{N}]/gu, "");
  if (meaningful.length < minLength) return false;
  const tokens = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.some((t) => /\p{L}/u.test(t))) return true;
  const judged = tokens.filter((t) => t.length >= 3 || /\d/.test(t));
  return judged.length > 0 && !judged.some(wordlike);
}

// ---------------------------------------------------------------- scope (degree-scale vs bounded)

/** Multi-year disciplines and the first courses a learner could take inside each one. */
const disciplines: { names: string[]; suggestions: string[] }[] = [
  {
    names: ["computer science", "computing"],
    suggestions: [
      "Data Structures and Algorithms",
      "Operating Systems Fundamentals",
      "Computer Networks",
      "Database Systems",
    ],
  },
  {
    names: ["biology", "life sciences", "life science"],
    suggestions: [
      "Cell Biology",
      "Genetics and Heredity",
      "Human Anatomy and Physiology",
      "Ecology and Evolution",
    ],
  },
  {
    names: ["chemistry"],
    suggestions: [
      "Atoms, Bonding and the Periodic Table",
      "Organic Chemistry Reactions",
      "Chemical Kinetics and Equilibrium",
      "Acids, Bases and Titration",
    ],
  },
  {
    names: ["physics"],
    suggestions: [
      "Classical Mechanics",
      "Electricity and Magnetism",
      "Thermodynamics",
      "Intro to Quantum Mechanics",
    ],
  },
  {
    names: ["mathematics", "math", "maths"],
    suggestions: [
      "Linear Algebra",
      "Single-Variable Calculus",
      "Probability and Statistics",
      "Discrete Mathematics",
    ],
  },
  {
    names: ["medicine", "medical school", "mbbs"],
    suggestions: [
      "Human Anatomy",
      "Medical Physiology",
      "Pharmacology Basics",
      "Clinical Diagnosis Fundamentals",
    ],
  },
  {
    names: ["engineering"],
    suggestions: [
      "Engineering Statics",
      "Circuit Analysis",
      "Thermodynamics for Engineers",
      "Materials Science Basics",
    ],
  },
  {
    names: ["electrical engineering"],
    suggestions: [
      "Circuit Analysis",
      "Signals and Systems",
      "Digital Logic Design",
      "Power Electronics Basics",
    ],
  },
  {
    names: ["mechanical engineering"],
    suggestions: [
      "Engineering Statics",
      "Fluid Mechanics",
      "Machine Design Basics",
      "Heat Transfer",
    ],
  },
  {
    names: ["civil engineering"],
    suggestions: [
      "Structural Analysis",
      "Soil Mechanics",
      "Surveying Fundamentals",
      "Reinforced Concrete Design",
    ],
  },
  {
    names: ["law", "legal studies"],
    suggestions: [
      "Contract Law Basics",
      "Criminal Law Fundamentals",
      "Constitutional Law",
      "Legal Research and Writing",
    ],
  },
  {
    names: ["economics"],
    suggestions: [
      "Microeconomics Principles",
      "Macroeconomics Principles",
      "Game Theory Basics",
      "Econometrics Fundamentals",
    ],
  },
  {
    names: ["psychology"],
    suggestions: [
      "Cognitive Psychology",
      "Developmental Psychology",
      "Social Psychology",
      "Research Methods in Psychology",
    ],
  },
  {
    names: ["history", "world history"],
    suggestions: [
      "The Roman Empire",
      "The Industrial Revolution",
      "World War II",
      "The Cold War",
    ],
  },
  {
    names: ["philosophy"],
    suggestions: [
      "Introduction to Ethics",
      "Logic and Critical Thinking",
      "Philosophy of Mind",
      "Ancient Greek Philosophy",
    ],
  },
  {
    names: ["business", "business administration", "mba"],
    suggestions: [
      "Financial Accounting Basics",
      "Marketing Fundamentals",
      "Operations Management",
      "Corporate Finance Basics",
    ],
  },
  {
    names: ["art", "arts", "fine arts", "the arts"],
    suggestions: [
      "Drawing Fundamentals",
      "Color Theory",
      "Watercolor Landscapes",
      "Art History: The Renaissance",
    ],
  },
  {
    names: ["music"],
    suggestions: [
      "Music Theory Basics",
      "Ear Training",
      "Music Theory for Guitarists",
      "Songwriting Fundamentals",
    ],
  },
  {
    names: ["literature", "english literature"],
    suggestions: [
      "Shakespeare's Tragedies",
      "The Victorian Novel",
      "Poetry Analysis Basics",
      "Modernist Fiction",
    ],
  },
  {
    names: ["neuroscience"],
    suggestions: [
      "Neuroanatomy Basics",
      "Neurons and Synapses",
      "Cognitive Neuroscience",
      "Sensory Systems",
    ],
  },
  {
    names: ["science", "natural sciences", "all of science"],
    suggestions: [
      "Cell Biology",
      "Classical Mechanics",
      "Atoms, Bonding and the Periodic Table",
      "Earth Science Basics",
    ],
  },
  {
    names: [
      "everything",
      "anything",
      "all subjects",
      "every subject",
      "all topics",
    ],
    suggestions: [
      "Data Structures and Algorithms",
      "Personal Finance Basics",
      "Music Theory Basics",
      "Cell Biology",
    ],
  },
];
const byName = new Map(
  disciplines.flatMap((d) => d.names.map((n) => [n, d.suggestions] as const)),
);
/** Deep single subjects that still fit one course, however complete the learner wants it. */
const boundedSubjects = new Set([
  "dsa",
  "data structures and algorithms",
  "data structures",
  "algorithms",
  "system design",
  "distributed systems",
  "operating systems",
  "rust",
  "python",
  "javascript",
  "typescript",
  "golang",
  "go",
  "java",
  "kotlin",
  "swift",
  "c++",
  "c#",
  "f#",
  "sql",
  "postgresql",
  "react",
  "docker",
  "kubernetes",
  "git",
  "linux",
  "aws",
  "linear algebra",
  "calculus",
  "organic chemistry",
  "machine learning",
  "deep learning",
]);
const lead =
  /^(?:i\s+want\s+to\s+(?:learn|study|master)\s+|teach\s+me\s+|learn(?:ing)?\s+|study(?:ing)?\s+|master(?:ing)?\s+|the\s+|complete\s+|entire\s+|whole\s+|full\s+|total\s+|all\s+of\s+|everything\s+(?:about|in|of)\s+|(?:a\s+)?degree\s+in\s+|bachelor'?s?\s+(?:degree\s+)?in\s+|masters?\s+(?:degree\s+)?in\s+)+/;
const trail =
  /(?:\s+(?:degree|curriculum|syllabus|from\s+scratch|from\s+zero(?:\s+to\s+hero)?|a\s*(?:to|-)\s*z|end\s+to\s+end|complete\s+course|full\s+course|course|masterclass|bootcamp))+$/;
function core(text: string) {
  return trimEndOf(text.replace(/&/g, " and "), "!?.,;:")
    .replace(/\s+/g, " ")
    .trim()
    .replace(lead, "")
    .replace(trail, "")
    .trim();
}

// ---------------------------------------------------------------- entry point

const pass = (
  verdict: Verdict | null,
  reason: RuleReason | null,
  suggestions: string[] = [],
): RuleResult => ({
  verdict,
  reason,
  suggestions,
});

/** Step 1. Order matters: safety first, then validity, then scope. */
export function screenByRules(field: GuardField, text: string): RuleResult {
  const rules = fieldRules[field];
  const lower = normalizeInput(text);
  const flat = lower.replace(/\s+/g, " ").trim();
  if (!flat) return pass("INVALID_OR_INJECTION", "empty");
  const reason = unsafe(flat);
  if (reason) return pass("UNSAFE_EXPLICIT", reason);
  if (injection.some((r) => r.test(lower)))
    return pass("INVALID_OR_INJECTION", "injection");
  const subject = core(flat);
  if (
    rules.short &&
    flat.replace(/[^\p{L}\p{N}]/gu, "").length < 2 &&
    !boundedSubjects.has(subject)
  )
    return pass("INVALID_OR_INJECTION", "too_short");
  if (gibberish(flat, rules.gibberish))
    return pass("INVALID_OR_INJECTION", "gibberish");
  if (!rules.broad) return pass(null, null);
  const broad = byName.get(subject);
  if (broad) return pass("TOO_BROAD", "degree_scale", [...broad]);
  const focus = subject.replace(/\s+(?:for|with|in|using|on)\s+.+$/, "");
  if (boundedSubjects.has(subject) || boundedSubjects.has(focus))
    return pass("BOUNDED_COURSE", "bounded_subject");
  return pass(null, null);
}
