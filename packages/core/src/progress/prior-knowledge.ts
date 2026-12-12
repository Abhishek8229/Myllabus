// "What Have You Learned So Far?" matching (ARCHITECTURE.md section 5.1). The learner's text is
// split into at most 20 statements, embedded in one batch, and compared with each lesson embedding
// by an exact scan. No model call is involved, so the decision is deterministic for given vectors.
export const maxPriorKnowledgeStatements = 20;

const listBreaks = "\n;,•";
const isSpace = (char: string) => /\s/.test(char);
/**
 * Splits exactly like `text.split(/[\n;,•]+|[.!?](?=\s|$)|\s+(?:and|&)\s+/i)`. Written out
 * because the leading `\s+` rescans a whitespace run from each of its positions (CodeQL
 * js/polynomial-redos). Whether a run separates "and" or "&" depends only on where it ends, so
 * each run is scanned once.
 */
export function splitPriorKnowledgeText(text: string) {
  const parts: string[] = [];
  let runEnd = -1;
  let conjunctionEnd = -1;
  const spaceEnd = (from: number) => {
    let end = from;
    while (end < text.length && isSpace(text.charAt(end))) end++;
    return end;
  };
  const separatorEnd = (at: number) => {
    const char = text.charAt(at);
    if (listBreaks.includes(char)) {
      let end = at + 1;
      while (end < text.length && listBreaks.includes(text.charAt(end))) end++;
      return end;
    }
    if (".!?".includes(char))
      return at + 1 === text.length || isSpace(text.charAt(at + 1))
        ? at + 1
        : -1;
    if (!isSpace(char)) return -1;
    if (at >= runEnd) {
      runEnd = spaceEnd(at);
      const word = /^and$/i.test(text.slice(runEnd, runEnd + 3))
        ? 3
        : text.charAt(runEnd) === "&"
          ? 1
          : 0;
      const after = runEnd + word;
      conjunctionEnd =
        word && isSpace(text.charAt(after)) ? spaceEnd(after) : -1;
    }
    return conjunctionEnd;
  };
  let start = 0;
  for (let at = 0; at < text.length;) {
    const end = separatorEnd(at);
    if (end === -1) {
      at++;
      continue;
    }
    parts.push(text.slice(start, at));
    start = at = end;
  }
  parts.push(text.slice(start));
  return parts;
}

export function splitPriorKnowledge(text: string) {
  const statements: string[] = [];
  const seen = new Set<string>();
  // Sentence ends need trailing whitespace so names such as "Node.js" stay whole.
  for (const part of splitPriorKnowledgeText(text)) {
    const statement = part
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
    const key = statement.toLowerCase();
    if (statement.length < 3 || seen.has(key)) continue;
    seen.add(key);
    statements.push(statement);
    if (statements.length === maxPriorKnowledgeStatements) break;
  }
  return statements;
}

export function cosineDistance(a: readonly number[], b: readonly number[]) {
  if (a.length !== b.length) throw new Error("Vector dimensions differ");
  let dot = 0,
    left = 0,
    right = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i] ?? 0;
    dot += x * y;
    left += x * x;
    right += y * y;
  }
  if (!left || !right) return 1;
  return 1 - dot / Math.sqrt(left * right);
}

export interface PriorKnowledgeMatch {
  lessonId: string;
  distance: number;
  /** Index of the closest statement. */
  statement: number;
}

/** Lessons within `maxDistance` of any statement, in lesson order. */
export function matchPriorKnowledge(
  lessons: readonly { id: string; vector: readonly number[] }[],
  statements: readonly (readonly number[])[],
  maxDistance: number,
): PriorKnowledgeMatch[] {
  const matches: PriorKnowledgeMatch[] = [];
  for (const lesson of lessons) {
    let best: PriorKnowledgeMatch | undefined;
    for (const [statement, vector] of statements.entries()) {
      const distance = cosineDistance(lesson.vector, vector);
      if (!best || distance < best.distance)
        best = { lessonId: lesson.id, distance, statement };
    }
    if (best && best.distance <= maxDistance) matches.push(best);
  }
  return matches;
}
