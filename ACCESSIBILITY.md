# Accessibility

Myllabus is a learning tool, so people need to be able to use it with a keyboard, a screen
reader, magnification, captions or reduced motion. This page states the goal, what is in place
today, the known gaps, and how to report a barrier.

## Goal

The web app aims to meet [WCAG 2.2](https://www.w3.org/TR/WCAG22/) Level AA. Myllabus is
pre-alpha and has not had a formal accessibility audit, so it does not claim conformance yet.

## What is in place

- Pages declare their language (`lang="en"`) and use `main`, `nav`, `header` and `footer`
  landmarks. The app shell has a "Skip to content" link as its first focusable element.
- Many icon-only and custom controls carry an `aria-label`, and text meant only for assistive
  technology uses the `sr-only` class.
- Animations respect `prefers-reduced-motion`: with reduced motion enabled, animations and
  transitions are effectively turned off.
- Every lesson shows its source's title and author as text, with a link to the original. Lessons
  whose source has no transcript or text are labeled "No transcript", so learners know the tutor
  and notes have less to work with.
- Video lessons use YouTube's privacy-enhanced embed, which includes YouTube's own player
  controls and captions.

## Known gaps

- There are no automated accessibility checks in CI yet, and no manual screen reader test pass
  has been recorded.
- Captions and transcripts for video lessons depend on the creator and on YouTube. Myllabus cannot
  add captions to a video that has none.
- The interface is available in English only.
- The roadmap view presents the course's prerequisite graph visually. Its keyboard and screen
  reader experience has not been reviewed yet.

Contributions in these areas are welcome. Issues about them carry the
[`accessibility`](https://github.com/Abhishek8229/Myllabus/labels/accessibility) label.

## Reporting a barrier

Open an [accessibility report](https://github.com/Abhishek8229/Myllabus/issues/new?template=accessibility.yml)
and include:

- the page or feature, and what you were trying to do;
- what happened, and what you expected;
- your browser, operating system and any assistive technology (with versions), such as NVDA,
  JAWS, VoiceOver, TalkBack, Dragon or a screen magnifier.

If you prefer not to use GitHub, email abhishek.tiwari1339@gmail.com with the subject
`Accessibility`. Accessibility bugs that block a learner from completing a lesson are treated
with the same priority as functional bugs.

## For contributors

- Use native elements (`button`, `a`, `label`, `input`) before ARIA, and give every control an
  accessible name.
- Keep focus visible and in a logical order, and make every action reachable by keyboard.
- Check text contrast against WCAG AA (4.5:1 for normal text, 3:1 for large text and UI
  components).
- Keep motion within the existing reduced-motion rules in `apps/web/src/app/globals.css`.
- Prefer queries such as `getByRole` in component tests, so tests fail when an element loses its
  accessible role or name.
