import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { LinkButton } from "../../../components/ui/button.tsx";
import { PageBody, PageHero } from "../../../features/app/shell.tsx";
import { ExploreLibrary } from "../../../features/explore/explore.client.tsx";

export const metadata: Metadata = { title: "Explore courses" };

export default function Page() {
  return (
    <>
      <PageHero
        eyebrow="Community library"
        title="Explore courses"
        description="Courses other learners built and forked, ranked by upvotes. Open any of them for free, or fork one and make it yours."
        actions={
          <LinkButton href="/new" variant="secondary">
            <Plus /> Build a course
          </LinkButton>
        }
      />
      <PageBody>
        <Suspense>
          <ExploreLibrary />
        </Suspense>
      </PageBody>
    </>
  );
}
