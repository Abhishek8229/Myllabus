import { learnerHistory } from "@myllabus/core";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "../../../features/auth/session.ts";
import { postAuthPath } from "../../../lib/post-auth.ts";

export const metadata: Metadata = { title: "Welcome" };

/** Google sign-in returns here when the flow named no page; it forwards to the right home. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  redirect(postAuthPath(params["returnTo"], await learnerHistory(viewer.id)));
}
