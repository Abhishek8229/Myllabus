import { checkReadiness } from "@myllabus/core";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (await checkReadiness()) {
      return Response.json({ status: "ready" });
    }
  } catch {
    // Invalid service configuration is reported as unavailable.
  }
  return Response.json({ status: "unavailable" }, { status: 503 });
}
