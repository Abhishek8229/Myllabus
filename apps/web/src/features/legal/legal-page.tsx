import type { ReactNode } from "react";
import { PageBody, PageHero } from "../app/shell.tsx";
import { site } from "../../lib/site.ts";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

export function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <>
      <PageHero
        eyebrow={`Last updated ${site.updated}`}
        title={title}
        description={intro}
      />
      <PageBody>
        <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-24 rounded-2xl bg-white p-4 shadow-card">
              <p className="px-2 font-mono text-[10px] tracking-[0.16em] text-stone-500 uppercase">
                On this page
              </p>
              <ul className="mt-2 space-y-0.5">
                {sections.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="block rounded-lg px-2 py-1.5 text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                    >
                      {s.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
          <article className="prose-reader rounded-3xl bg-white p-6 shadow-card sm:p-10">
            {sections.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-24">
                <h2>{s.title}</h2>
                {s.body}
              </section>
            ))}
            <hr />
            <p className="text-sm text-stone-500">
              Questions about this page? Email{" "}
              <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.
            </p>
          </article>
        </div>
      </PageBody>
    </>
  );
}
