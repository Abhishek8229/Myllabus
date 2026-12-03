import { getGoogleAuthConfig } from "@myllabus/config";
import { clientIp } from "@myllabus/core";
import { getAuth } from "@myllabus/core/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export interface Viewer {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

/** Server-only: the signed-in user, or null when signed out or when auth is unreachable. */
export async function getViewer(): Promise<Viewer | null> {
  const incoming = await headers();
  try {
    const session = await getAuth()?.api.getSession({ headers: incoming });
    if (!session) return null;
    return {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      image: session.user.image ?? null,
    };
  } catch {
    return null;
  }
}

export function authAvailable() {
  try {
    return Boolean(getGoogleAuthConfig());
  } catch {
    return false;
  }
}

export async function requestIp() {
  return clientIp(await headers());
}

/** Redirects signed-out visitors to /login with a return path. */
export async function requireViewer(returnTo: string) {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  return viewer;
}
