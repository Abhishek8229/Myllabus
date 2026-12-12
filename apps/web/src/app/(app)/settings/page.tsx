import type { Metadata } from "next";
import { PageBody, PageHero } from "../../../features/app/shell.tsx";
import { requireViewer } from "../../../features/auth/session.ts";
import { SettingsView } from "../../../features/settings/settings.client.tsx";

export const metadata: Metadata = { title: "Settings" };

export default async function Page() {
  const viewer = await requireViewer("/settings");
  return (
    <>
      <PageHero
        eyebrow="Account"
        title="Settings"
        description="Your profile, time zone and the data Myllabus keeps."
        compact
      />
      <PageBody className="max-w-5xl">
        <SettingsView viewer={viewer} />
      </PageBody>
    </>
  );
}
