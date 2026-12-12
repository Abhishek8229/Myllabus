import { Compass, Plus } from "lucide-react";
import { LinkButton } from "../components/ui/button.tsx";
import { PageShell } from "../features/app/shell.tsx";

export default function NotFound() {
  return (
    <PageShell>
      <section className="bg-page-top pt-20 pb-32">
        <div className="mx-auto max-w-2xl px-4 text-center">
          <p className="font-mono text-[11px] font-semibold tracking-[0.18em] text-ink-950 uppercase">
            Error 404
          </p>
          <h1 className="text-on-ember mt-3 font-display text-4xl font-bold text-white sm:text-5xl">
            This page isn&apos;t on the map
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[17px] leading-8 font-medium text-ink-950/85">
            The course may be private or deleted, or the link may be cut short.
            Try the library, or build the course you were looking for.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <LinkButton href="/explore" variant="secondary" size="lg">
              <Compass /> Explore courses
            </LinkButton>
            <LinkButton href="/new" size="lg">
              <Plus /> Build a course
            </LinkButton>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
