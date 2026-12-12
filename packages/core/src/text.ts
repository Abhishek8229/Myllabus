/**
 * `text` without its trailing run of whitespace and of the characters in `chars`: what
 * `text.replace(/[\s<chars>]+$/, "")` returns. An unanchored `[...]+$` rescans the run from each
 * of its positions when something else ends the text (CodeQL js/polynomial-redos); this walks
 * back from the end once.
 */
export function trimEndOf(text: string, chars: string) {
  let end = text.length;
  while (end > 0) {
    const char = text.charAt(end - 1);
    if (!chars.includes(char) && !/\s/.test(char)) break;
    end--;
  }
  return text.slice(0, end);
}
