// A trimmed port of the Stageshow kit's script API (kit/act.ts), adapted to this repo's strict
// TypeScript and lint rules. It drives the scene state and the cursor, measures targets, and stops
// the moment its signal aborts. Waits and tweens run on a pausable clock, so the stage's pause
// control and an offscreen stage hold the story where it is instead of resetting it.

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Layout = "wide" | "compact";
export type CursorKind = "pointer" | "hand" | "ibeam";
/** A `data-target` name, or a point in stage pixels. */
export type Target = string | Point;
export type Patch<S> = Partial<S> | ((s: S) => Partial<S>);
type StringKey<S> = {
  [K in keyof S]: S[K] extends string ? K : never;
}[keyof S];

export interface Act<S> {
  readonly signal: AbortSignal;
  readonly layout: Layout;
  /** Merge a patch into scene state. Resolves once it has painted, so rects are fresh. */
  set(patch: Patch<S>): Promise<void>;
  /** Apply a patch with transitions off, for resets nothing on screen should explain. */
  snap(patch: Patch<S>): Promise<void>;
  wait(ms: number): Promise<void>;
  /** Move the cursor in a shallow, hand-like arc. Hovering a target marks it `data-hover`. */
  move(to: Target, opts?: { durationMs?: number }): Promise<void>;
  /** Move (if given a target) and press. The pressed target gets `data-pressed`. */
  click(to?: Target): Promise<void>;
  /** Type text into a string key of state, one character at a time. */
  type(
    key: StringKey<S>,
    text: string,
    opts?: { intervalMs?: number },
  ): Promise<void>;
  /** Where a target is now, in stage pixels. */
  rect(name: string): Rect;
}

export type Script<S> = (act: Act<S>) => Promise<void>;

export class Stopped extends Error {}

export const EMPTY_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 };

export interface ActEnv<S> {
  root: HTMLElement;
  cursor: HTMLElement | null;
  layout: Layout;
  pos: { current: Point };
  isPaused: () => boolean;
  place: (p: Point) => void;
  setState: (update: (s: S) => S) => void;
}

/** A rect in stage pixels: the stage is scaled with a transform, so divide it back out. */
export function rectOf(root: HTMLElement, el: Element): Rect {
  const box = root.getBoundingClientRect();
  const scale = box.width / root.offsetWidth || 1;
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - box.left) / scale,
    y: (r.top - box.top) / scale,
    width: r.width / scale,
    height: r.height / scale,
  };
}

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
// Uneven but repeatable typing rhythm, so every loop types the same way.
const jitter = (i: number) => {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export function createAct<S>(signal: AbortSignal, env: ActEnv<S>): Act<S> {
  const { root, cursor, layout, pos, isPaused, place, setState } = env;
  let hovered: Element | null = null;

  const check = () => {
    if (signal.aborted) throw new Stopped();
  };

  const frame = () =>
    new Promise<number>((resolve, reject) => {
      check();
      const abort = () => {
        cancelAnimationFrame(id);
        reject(new Stopped());
      };
      const id = requestAnimationFrame((t) => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) reject(new Stopped());
        else resolve(t);
      });
      signal.addEventListener("abort", abort, { once: true });
    });

  // Time only passes while the stage is playing: paused or offscreen, every wait holds.
  const elapse = async (ms: number, step?: (t: number) => void) => {
    let done = 0;
    let last = performance.now();
    for (;;) {
      check();
      const t = ms <= 0 ? 1 : Math.min(1, done / ms);
      step?.(t);
      if (t >= 1) return;
      const now = await frame();
      if (!isPaused()) done += now - last;
      last = now;
    }
  };

  const targetEl = (t: Target): Element | null =>
    typeof t === "string" ? root.querySelector(`[data-target="${t}"]`) : null;

  const resolve = (t: Target): Point => {
    if (typeof t !== "string") return t;
    const el = targetEl(t);
    if (!el) return pos.current;
    const r = rectOf(root, el);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  // Hover is the target and every data-target around it, as in a browser.
  const chain = (el: Element | null) => {
    const out: Element[] = [];
    for (let n = el; n && n !== root; n = n.parentElement)
      if (n.hasAttribute("data-target")) out.push(n);
    return out;
  };
  const hover = (el: Element | null) => {
    if (hovered === el) return;
    const next = chain(el);
    for (const n of chain(hovered))
      if (!next.includes(n)) n.removeAttribute("data-hover");
    for (const n of next) n.setAttribute("data-hover", "");
    hovered = el;
  };

  // The cursor's kind follows the innermost element marked data-cursor under it.
  const autoKind = (p: Point) => {
    if (!cursor) return;
    let kind: CursorKind = "pointer";
    for (const el of root.querySelectorAll<HTMLElement>("[data-cursor]")) {
      // A page or popover that has faded out no longer sets the cursor.
      if (el.closest('[data-show="false"]')) continue;
      const r = rectOf(root, el);
      const value = el.dataset["cursor"];
      if (
        p.x >= r.x &&
        p.x <= r.x + r.width &&
        p.y >= r.y &&
        p.y <= r.y + r.height &&
        (value === "hand" || value === "ibeam")
      )
        kind = value;
    }
    if (cursor.dataset["kind"] !== kind) cursor.dataset["kind"] = kind;
  };

  const put = (patch: Patch<S>) => {
    if (signal.aborted) return;
    setState((s) => ({
      ...s,
      ...(typeof patch === "function" ? patch(s) : patch),
    }));
  };

  const act: Act<S> = {
    signal,
    layout,
    async set(patch) {
      check();
      put(patch);
      await frame();
      await frame();
      autoKind(pos.current);
    },
    async snap(patch) {
      check();
      root.setAttribute("data-instant", "");
      try {
        put(patch);
        await frame();
        await frame();
      } finally {
        root.removeAttribute("data-instant");
      }
    },
    wait: (ms) => elapse(ms),
    async move(to, opts) {
      check();
      const from = { ...pos.current };
      const end = resolve(to);
      const dist = Math.hypot(end.x - from.x, end.y - from.y);
      const dest = targetEl(to);
      if (dist < 0.5) {
        hover(dest);
        return;
      }
      const keep = chain(dest);
      hover(chain(hovered).find((n) => keep.includes(n)) ?? null);
      const bow = Math.min(dist * 0.08, 24);
      const nx = -(end.y - from.y) / dist;
      const ny = (end.x - from.x) / dist;
      await elapse(
        opts?.durationMs ?? clamp(260 + dist * 0.9, 300, 700),
        (t) => {
          const e = easeInOutCubic(t);
          const lift = Math.sin(Math.PI * e) * bow;
          const p = {
            x: from.x + (end.x - from.x) * e + nx * lift,
            y: from.y + (end.y - from.y) * e + ny * lift,
          };
          place(p);
          autoKind(p);
        },
      );
      hover(dest);
    },
    async click(to) {
      check();
      if (to !== undefined) {
        await act.move(to);
        await elapse(120);
      }
      const el = to !== undefined ? targetEl(to) : hovered;
      try {
        cursor?.setAttribute("data-pressed", "true");
        el?.setAttribute("data-pressed", "");
        await elapse(110);
      } finally {
        cursor?.removeAttribute("data-pressed");
        el?.removeAttribute("data-pressed");
      }
    },
    async type(key, text, opts) {
      const interval = opts?.intervalMs ?? 40;
      for (let i = 0; i <= text.length; i++) {
        check();
        const value = text.slice(0, i);
        setState((s) => ({ ...s, [key]: value }));
        await elapse(interval * (0.7 + 0.6 * jitter(i)));
      }
    },
    rect(name) {
      const el = targetEl(name);
      return el ? rectOf(root, el) : EMPTY_RECT;
    },
  };
  return act;
}
