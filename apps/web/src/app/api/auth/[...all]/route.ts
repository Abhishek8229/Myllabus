import { getAuth } from "@myllabus/core/auth";
import { clientIp } from "@myllabus/core";
import { accessConfig } from "@myllabus/config";
import { jsonBody, failure } from "../../../../features/auth/http.ts";
async function handleAuth(request: Request) {
  const path = new URL(request.url).pathname;
  const allowed =
    request.method === "GET"
      ? ["/api/auth/get-session", "/api/auth/callback/google"]
      : ["/api/auth/sign-in/social", "/api/auth/sign-out"];
  if (!allowed.includes(path)) return new Response(null, { status: 404 });
  if (path === "/api/auth/sign-in/social") {
    try {
      const body = await jsonBody(request);
      if (
        !body ||
        typeof body !== "object" ||
        !("provider" in body) ||
        body.provider !== "google" ||
        "idToken" in body
      )
        return Response.json(
          { error: "GOOGLE_OAUTH_REQUIRED" },
          { status: 400 },
        );
      request = new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify(body),
      });
    } catch (e) {
      return failure(e);
    }
  }
  const incoming = new Headers(request.headers);
  const ip = clientIp(incoming);
  const header = accessConfig().CLIENT_IP_HEADER;
  incoming.delete(header);
  if (ip !== "unknown") incoming.set(header, ip);
  // NextRequest wraps Request. Forward its public fields to the native constructor.
  const { url, method, body } = request;
  const init =
    method === "GET" || method === "HEAD"
      ? { method, headers: incoming }
      : { method, headers: incoming, body, duplex: "half" as const };
  request = new Request(url, init);
  const auth = getAuth();
  return auth
    ? auth.handler(request)
    : Response.json(
        { error: "Google sign-in is unavailable" },
        { status: 503 },
      );
}
export { handleAuth as GET, handleAuth as POST };
