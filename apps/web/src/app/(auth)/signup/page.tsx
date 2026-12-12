import type { Metadata } from "next";
import { AuthPage } from "../../../features/auth/auth-page.tsx";

export const metadata: Metadata = { title: "Create your account" };

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AuthPage mode="signup" searchParams={searchParams} />;
}
