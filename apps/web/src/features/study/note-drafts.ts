// Unsaved personal-note drafts, kept outside the notes panel. The study room mounts the panel only
// while the "My notes" tab is open, so state inside it would vanish on every tab switch. A draft
// stays here until a save of exactly that text succeeds, and saves for one lesson run in order.
import { saveNotesRemote } from "../../lib/api.ts";

type SaveResult = Awaited<ReturnType<typeof saveNotesRemote>>;

const drafts = new Map<string, string>();
const pending = new Map<string, Promise<unknown>>();

// Browsers refuse keepalive requests whose bodies exceed 64 KiB in total. Larger notes are still
// sent, as an ordinary request.
const keepaliveBodyLimitBytes = 60_000;

export function noteDraftKey(viewerId: string, lessonId: string) {
  return viewerId + ":" + lessonId;
}

/** The unsaved text for a lesson, or undefined when everything is saved. */
export function readNoteDraft(key: string) {
  return drafts.get(key);
}

/** Records the editor's text; a text equal to the saved note clears the draft. */
export function writeNoteDraft(key: string, text: string, savedText: string) {
  if (text === savedText) drafts.delete(key);
  else drafts.set(key, text);
}

/** Resolves once every save already started for this lesson has finished. */
export function noteSavesSettled(key: string): Promise<void> {
  return (pending.get(key) ?? Promise.resolve()).then(
    () => undefined,
    () => undefined,
  );
}

function fitsKeepalive(text: string) {
  return (
    new TextEncoder().encode(JSON.stringify({ markdown: text })).length <=
    keepaliveBodyLimitBytes
  );
}

/**
 * Saves `text` after any earlier save for the same lesson, so an older text can never land last.
 * With `unloading`, the request starts at once with keepalive, because the page is going away
 * and a queued request would never start.
 */
export function saveNoteDraft(
  key: string,
  lessonId: string,
  text: string,
  options: { keepalive?: boolean; unloading?: boolean } = {},
): Promise<SaveResult> {
  const keepalive =
    (options.keepalive === true || options.unloading === true) &&
    fitsKeepalive(text);
  const send = () =>
    saveNotesRemote(lessonId, text, keepalive ? { keepalive: true } : {});
  const save = (
    options.unloading ? send() : noteSavesSettled(key).then(send)
  ).then((result) => {
    if (result.ok && drafts.get(key) === text) drafts.delete(key);
    return result;
  });
  pending.set(key, save);
  const forget = () => {
    if (pending.get(key) === save) pending.delete(key);
  };
  void save.then(forget, forget);
  return save;
}

/** Saves the unsaved draft, if any. Used when the panel unmounts and when the page hides. */
export function flushNoteDraft(
  key: string,
  lessonId: string,
  options: { unloading?: boolean } = {},
) {
  const text = drafts.get(key);
  if (text === undefined) return null;
  return saveNoteDraft(key, lessonId, text, { keepalive: true, ...options });
}
