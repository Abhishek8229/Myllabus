import type { Metadata } from "next";
import { LegalPage } from "../../../features/legal/legal-page.tsx";
import { site } from "../../../lib/site.ts";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Page() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="What Myllabus stores about you, why, and how to get it removed. The short version: your Google name, email and photo, what you study, and what you ask the tutor."
      sections={[
        {
          id: "what-we-collect",
          title: "What we collect",
          body: (
            <>
              <p>
                When you sign in with Google we receive your name, email address
                and profile photo. We don&apos;t receive your Google password or
                access to anything else in your Google account.
              </p>
              <p>While you use Myllabus we store:</p>
              <ul>
                <li>
                  the topics you request, what you write in “What have you
                  learned so far?” and any steer direction;
                </li>
                <li>
                  the courses you enrol in, forks you create and changes you
                  make to them;
                </li>
                <li>tutor questions and replies for each lesson;</li>
                <li>
                  quiz attempts, lesson progress and study activity used for
                  streaks;
                </li>
                <li>
                  a session record with your IP address and browser user agent,
                  so you stay signed in.
                </li>
              </ul>
            </>
          ),
        },
        {
          id: "on-your-device",
          title: "Data kept on your device",
          body: (
            <p>
              Some learner features save to your browser&apos;s local storage:
              personal notes, lesson progress, streak activity, recent courses
              and your request list. This data stays on that device until you
              clear it in Settings or in your browser. As these features move to
              your account, we&apos;ll update this page.
            </p>
          ),
        },
        {
          id: "how-we-use-it",
          title: "How we use it",
          body: (
            <ul>
              <li>To build and personalize your courses and roadmap.</li>
              <li>
                To answer tutor questions using the lesson&apos;s source and
                your recent messages in that lesson.
              </li>
              <li>
                To enforce daily limits. Rate limits key on your account and on
                a one-way hash of your IP address.
              </li>
              <li>
                To keep the service secure and to understand cost and
                reliability, using aggregate logs.
              </li>
            </ul>
          ),
        },
        {
          id: "ai-providers",
          title: "AI and data providers",
          body: (
            <p>
              Course planning, summaries, quizzes and tutor replies are produced
              by a language model provider chosen by whoever runs this Myllabus
              server (for example OpenAI, Anthropic, Google or Amazon Bedrock).
              The text you type into intake or the tutor is sent to that
              provider. Source discovery uses the YouTube Data API, GitHub and
              web-scraping services; these receive search queries and page
              addresses, not your identity.
            </p>
          ),
        },
        {
          id: "sharing",
          title: "Who can see your data",
          body: (
            <p>
              Courses you publish as Public or Unlisted can be read by others;
              drafts and Private forks are visible only to you. We don&apos;t
              sell personal data or show ads. We share data only with the
              infrastructure and AI providers above, or when the law requires
              it.
            </p>
          ),
        },
        {
          id: "retention",
          title: "Retention and deletion",
          body: (
            <p>
              Your data stays while your account exists. Email{" "}
              <a
                href={`mailto:${site.contactEmail}?subject=Delete%20my%20account`}
              >
                {site.contactEmail}
              </a>{" "}
              to delete your account; we remove your profile, sessions, forks,
              progress and tutor history. Shared courses that Myllabus built
              aren&apos;t personal data and remain available to other learners.
            </p>
          ),
        },
        {
          id: "cookies",
          title: "Cookies",
          body: (
            <p>
              Myllabus uses one essential, HTTP-only session cookie to keep you
              signed in. There are no advertising or tracking cookies. YouTube
              lessons play through youtube-nocookie.com, YouTube&apos;s
              privacy-enhanced embed.
            </p>
          ),
        },
        {
          id: "self-hosted",
          title: "Self-hosted copies",
          body: (
            <p>
              Myllabus is open source. If you use a copy run by someone else,
              that operator controls your data and its policy applies.
            </p>
          ),
        },
      ]}
    />
  );
}
