import { getAuth } from "@myllabus/core/auth";
import { submitCourse, BudgetExceeded } from "@myllabus/core";
export async function POST(request: Request) {
  const auth = getAuth();
  const session = await auth?.api.getSession({ headers: request.headers });
  if (!session)
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return Response.json({ error: "ORIGIN" }, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return Response.json({ error: "CONTENT_TYPE" }, { status: 415 });
  let input: unknown;
  try {
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = request.body?.getReader();
    if (!reader)
      return Response.json({ error: "INVALID_JSON" }, { status: 400 });
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 16384) {
        await reader.cancel();
        return Response.json({ error: "TOO_LARGE" }, { status: 413 });
      }
      parts.push(chunk.value);
    }
    input = JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    return Response.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  try {
    const result = await submitCourse(session.user.id, input);
    return Response.json(result, { status: result.ok ? 202 : 422 });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof BudgetExceeded
            ? "HIGH_DEMAND"
            : "GENERATION_UNAVAILABLE",
      },
      { status: 503 },
    );
  }
}
