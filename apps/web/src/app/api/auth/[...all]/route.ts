import { getAuth } from "@myllabus/core/auth";

function handleAuth(request: Request) {
  const auth = getAuth();
  if (!auth) {
    return Response.json(
      { error: "Google sign-in is unavailable" },
      { status: 503 },
    );
  }
  return auth.handler(request);
}

export { handleAuth as GET, handleAuth as POST };
