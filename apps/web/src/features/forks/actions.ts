"use server";
import { headers } from "next/headers";
import { getAuth } from "@myllabus/core/auth";
import { clientIp, editCourse, forkCourse } from "@myllabus/core";
async function mutation(
  id: string,
  command: { kind: "fork" } | { kind: "edit"; input: unknown },
) {
  const incoming = await headers();
  try {
    const session = await getAuth()?.api.getSession({ headers: incoming });
    if (!session)
      return { ok: false, status: 401, error: "UNAUTHENTICATED" } as const;
    const ip = clientIp(incoming);
    return command.kind === "fork"
      ? await forkCourse(session.user.id, id, ip)
      : await editCourse(session.user.id, id, command.input, ip);
  } catch {
    return { ok: false, status: 503, error: "UNAVAILABLE" } as const;
  }
}
export async function forkCourseAction(courseId: string) {
  return mutation(courseId, { kind: "fork" });
}
export async function editCourseAction(courseId: string, input: unknown) {
  return mutation(courseId, { kind: "edit", input });
}
