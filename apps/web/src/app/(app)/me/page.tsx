import { Plus, Settings } from "lucide-react";
import type { Metadata } from "next";
import { LinkButton } from "../../../components/ui/button.tsx";
import { Avatar } from "../../../components/ui/primitives.tsx";
import { PageBody, PageHero } from "../../../features/app/shell.tsx";
import { requireViewer } from "../../../features/auth/session.ts";
import { Dashboard } from "../../../features/dashboard/dashboard.client.tsx";

export const metadata: Metadata = { title: "My courses" };

export default async function Page() {
  const viewer = await requireViewer("/me");
  return (
    <>
      <PageHero
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <Avatar name={viewer.name} image={viewer.image} className="size-5 text-[9px]" /> {viewer.email}
          </span>
        }
        title="My courses"
        description="Pick up where you left off, manage your forks and check on courses you've asked for."
        actions={
          <>
            <LinkButton href="/settings" variant="ghost-ember">
              <Settings /> Settings
            </LinkButton>
            <LinkButton href="/new" variant="secondary">
              <Plus /> New course
            </LinkButton>
          </>
        }
      />
      <PageBody>
        <Dashboard />
      </PageBody>
    </>
  );
}
