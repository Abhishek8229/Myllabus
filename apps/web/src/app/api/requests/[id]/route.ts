import { getAuth } from "@myllabus/core/auth";
import { admit, clientIp } from "@myllabus/core";
import { failure } from "../../../../features/auth/http.ts";
import { readProgress } from "@myllabus/core";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getAuth()?.api.getSession({ headers: request.headers });
  if (!session)
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  try {
    await admit("read", session.user.id, clientIp(request.headers));
  } catch (error) {
    return failure(error);
  }
  const result = await readProgress(session.user.id, (await context.params).id);
  return result
    ? Response.json(result, {
        headers: { "Cache-Control": "private, no-store" },
      })
    : Response.json({ error: "NOT_FOUND" }, { status: 404 });
}
