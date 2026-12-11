import type { Metadata } from "next";
import { AuthPage } from "../../../features/auth/auth-page.tsx";

export const metadata: Metadata = { title: "Sign in" };

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AuthPage mode="login" searchParams={searchParams} />;
}
