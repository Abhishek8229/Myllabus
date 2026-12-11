import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppProviders } from "../features/app/providers.client.tsx";
import { SiteHeader } from "../features/app/shell.tsx";
import { authAvailable, getViewer } from "../features/auth/session.ts";

export const metadata: Metadata = {
  title: {
    default: "Myllabus: free courses, built around you",
    template: "%s · Myllabus",
  },
  description:
    "Tell Myllabus what you want to learn and what you already know. It builds a skill-tree course from real YouTube videos, articles and GitHub READMEs, with notes, quizzes and a tutor.",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0b",
  width: "device-width",
  initialScale: 1,
};

// Every page reads the session, so every page renders per request. That also gives each
// response a fresh CSP nonce, which the strict script policy in proxy.ts requires.
export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const viewer = await getViewer();
  return (
    <html lang="en">
      <body className="min-h-dvh bg-white">
        <AppProviders viewer={viewer} authAvailable={authAvailable()}>
          <SiteHeader />
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
