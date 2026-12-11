import type { Metadata } from "next";
import { LegalPage } from "../../../features/legal/legal-page.tsx";
import { site } from "../../../lib/site.ts";

export const metadata: Metadata = { title: "Terms of Use" };

export default function Page() {
  return (
    <LegalPage
      title="Terms of Use"
      intro="The rules for using Myllabus. They're short because the deal is simple: learn freely, respect the people whose work the lessons come from, and don't abuse the free limits."
      sections={[
        {
          id: "the-service",
          title: "The service",
          body: (
            <p>
              Myllabus organizes publicly available learning material into
              courses. It doesn&apos;t host videos or claim ownership of
              articles and READMEs; every lesson links to its original source.
              Courses are generated automatically and can contain mistakes, so
              check anything important against the source.
            </p>
          ),
        },
        {
          id: "accounts",
          title: "Your account",
          body: (
            <p>
              You sign in with Google and are responsible for activity on your
              account. You must be old enough to consent to data processing
              where you live. One account per person.
            </p>
          ),
        },
        {
          id: "acceptable-use",
          title: "Acceptable use",
          body: (
            <ul>
              <li>
                Don&apos;t try to get around daily limits, for example by
                scripting requests or creating extra accounts.
              </li>
              <li>
                Don&apos;t request courses meant to cause harm, such as weapons
                or self-harm instructions. These are refused.
              </li>
              <li>
                Don&apos;t use forks to publish content you don&apos;t have the
                right to share.
              </li>
              <li>
                Don&apos;t probe, overload or attack the service or the
                providers it calls.
              </li>
            </ul>
          ),
        },
        {
          id: "your-content",
          title: "Forks and what you write",
          body: (
            <p>
              You keep ownership of edits you make to forks and of your notes.
              By publishing a fork as Public or Unlisted, you let other learners
              read and fork it. Tutor conversations are private to you.
            </p>
          ),
        },
        {
          id: "sources",
          title: "Third-party sources",
          body: (
            <p>
              Videos, articles and READMEs belong to their authors and are
              subject to their licenses and the terms of the sites that host
              them. If you own content that appears in a lesson and want it
              removed, email{" "}
              <a
                href={`mailto:${site.contactEmail}?subject=Content%20takedown`}
              >
                {site.contactEmail}
              </a>{" "}
              and we&apos;ll exclude it from future courses.
            </p>
          ),
        },
        {
          id: "plans",
          title: "Plans and limits",
          body: (
            <p>
              The Free plan has daily limits listed on the pricing section of
              the home page. Limits can change to keep the service affordable.
              Paid plans, when available, will show their price and terms before
              you pay.
            </p>
          ),
        },
        {
          id: "open-source",
          title: "Open source",
          body: (
            <p>
              The Myllabus software is released under the {site.licenseName}{" "}
              license at{" "}
              <a href={site.repoUrl}>{site.repoUrl.replace("https://", "")}</a>.
              These terms cover this hosted service, not your use of the code.
            </p>
          ),
        },
        {
          id: "warranty",
          title: "No warranty",
          body: (
            <p>
              Myllabus is provided as is, without warranties. To the extent the
              law allows, we aren&apos;t liable for losses from using it,
              including relying on generated summaries, quizzes or tutor
              answers.
            </p>
          ),
        },
        {
          id: "changes",
          title: "Changes",
          body: (
            <p>
              We&apos;ll update the date at the top when these terms change.
              Continuing to use Myllabus after a change means you accept the new
              terms.
            </p>
          ),
        },
      ]}
    />
  );
}
