import type { CourseDetail } from "../../lib/course.ts";
import { lessonPath, slugify } from "../../lib/course.ts";
import type { NodeState } from "./node-state.ts";

/**
 * Client-side exports. They mirror the planned GET /api/courses/[id]/export.md and
 * /schedule.ics routes, built from data the page already has, so they work before those routes
 * ship.
 */
export function courseMarkdown(course: CourseDetail, states: Map<string, NodeState>, origin: string) {
  const lines = [`# ${course.title}`, "", course.summary, ""];
  for (const m of course.modules) {
    lines.push(`## ${m.title}`, "");
    for (const l of m.lessons) {
      const s = states.get(l.id);
      const done = s === "completed" || s === "known" || s === "prior-match";
      lines.push(`- [${done ? "x" : " "}] **${l.title}** (${l.estimatedMinutes} min)`);
      if (l.summary) lines.push(`  ${l.summary.replace(/\s+/g, " ")}`);
      lines.push(`  Source: [${l.sourceTitle}](${l.sourceUrl})`, `  Study: ${origin}${lessonPath(course.id, l.id)}`, "");
    }
  }
  lines.push(`---`, `Exported from Myllabus: ${origin}/c/${course.id}/${slugify(course.title)}`);
  return lines.join("\n");
}

export interface Schedule {
  days: number[]; // 0 = Sunday
  minutesPerDay: number;
  time: string; // HH:MM local
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** RFC 5545 calendar of the lessons not yet done, packed into study slots in course order. */
export function courseCalendar(course: CourseDetail, states: Map<string, NodeState>, schedule: Schedule, origin: string) {
  const pending = course.modules.flatMap((m) =>
    m.lessons.filter((l) => {
      const s = states.get(l.id);
      return !(s === "completed" || s === "known" || s === "prior-match");
    }),
  );
  const [hh, mm] = schedule.time.split(":").map(Number);
  const cursor = new Date();
  cursor.setHours(hh ?? 19, mm ?? 0, 0, 0);
  if (cursor.getTime() < Date.now()) cursor.setDate(cursor.getDate() + 1);
  const events: string[] = [];
  let queue = [...pending];
  let guard = 0;
  while (queue.length && guard < 730) {
    guard++;
    if (schedule.days.includes(cursor.getDay())) {
      let budget = schedule.minutesPerDay;
      let start = new Date(cursor);
      while (queue.length) {
        const next = queue[0];
        if (!next) break;
        if (next.estimatedMinutes > budget && budget < schedule.minutesPerDay) break;
        queue = queue.slice(1);
        const end = new Date(start.getTime() + next.estimatedMinutes * 60000);
        events.push(
          [
            "BEGIN:VEVENT",
            `UID:${next.id}@myllabus`,
            `DTSTAMP:${stamp(new Date())}`,
            `DTSTART:${stamp(start)}`,
            `DTEND:${stamp(end)}`,
            `SUMMARY:${escape(`${next.title} · ${course.title}`)}`,
            `DESCRIPTION:${escape(`${next.summary}\n\nStudy: ${origin}${lessonPath(course.id, next.id)}`)}`,
            `URL:${origin}${lessonPath(course.id, next.id)}`,
            "END:VEVENT",
          ].join("\r\n"),
        );
        budget -= next.estimatedMinutes;
        start = end;
        if (budget <= 0) break;
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Myllabus//Study plan//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
}

export function download(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
