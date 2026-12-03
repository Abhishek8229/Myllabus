// A deterministic reading oracle for quiz grounding. It answers each question from the cited
// evidence alone by content-word overlap, which is enough to catch an answer key that points at a
// choice the evidence does not support.
// Number words stay meaningful: "two minor thirds" must not match "a major third".
const stopwords = new Set(
  (
    "a an and are as at be because been but by can do does each every for from has have how if in " +
    "into is it its may more most not of on or other so some such than that the their " +
    "them then there these they this those to too was what when where which while who why " +
    "will with without would you your"
  ).split(" "),
);

function stem(word: string) {
  for (const suffix of ["ing", "ies", "es", "ed", "s"])
    if (word.length > suffix.length + 3 && word.endsWith(suffix))
      return suffix === "ies"
        ? word.slice(0, -3) + "y"
        : word.slice(0, -suffix.length);
  return word;
}

export function contentWords(text: string) {
  return (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [])
    .filter((w) => !stopwords.has(w))
    .map(stem);
}

/** Share of the choice's content words that appear in the evidence, from 0 to 1. */
export function support(choice: string, evidence: string) {
  const words = new Set(contentWords(choice));
  if (!words.size) return 0;
  const available = new Set(contentWords(evidence));
  let found = 0;
  for (const w of words) if (available.has(w)) found++;
  return found / words.size;
}

/** The choice best supported by the evidence, or null when two choices tie for best. */
export function oracleAnswer(
  choices: readonly { id: string; text: string }[],
  evidence: string,
) {
  const scored = choices
    .map((c) => ({ id: c.id, score: support(c.text, evidence) }))
    .sort((a, b) => b.score - a.score);
  const [best, runnerUp] = scored;
  if (!best || runnerUp?.score === best.score) return null;
  return best;
}
