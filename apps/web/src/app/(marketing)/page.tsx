import { accessConfig } from "@myllabus/config";
import { ArrowRight, BadgeCheck, ChevronDown, FileText, GitFork, Layers, Link2, ListChecks, MonitorPlay, Plus, Zap } from "lucide-react";
import Link from "next/link";
import { GitHubIcon, YouTubeIcon } from "../../components/icons.tsx";
import { LinkButton } from "../../components/ui/button.tsx";
import { SectionEyebrow } from "../../components/ui/primitives.tsx";
import { SiteFooter } from "../../features/app/shell.tsx";
import { HeroPromptBox } from "../../features/landing/prompt-box.client.tsx";
import { LandingStartLink } from "../../features/landing/start-link.client.tsx";
import { exampleTopics } from "../../lib/topics.ts";
import { PricingCards } from "../../features/landing/pricing.client.tsx";
import type { PlanLimits } from "../../features/landing/pricing.client.tsx";
import { TrendingCourses } from "../../features/landing/trending.client.tsx";
import { WorkflowShowcase } from "../../features/landing/workflow.client.tsx";
import { site } from "../../lib/site.ts";

function limits(): PlanLimits & { reads: number; edits: number } {
  try {
    const c = accessConfig();
    return {
      generations: c.LIMIT_COURSE_GENERATIONS_PER_DAY,
      tutor: c.LIMIT_TUTOR_MESSAGES_PER_DAY,
      tutorBurst: c.LIMIT_TUTOR_BURST_PER_MINUTE,
      forks: c.LIMIT_FORKS_PER_DAY,
      artifacts: c.LIMIT_AI_ARTIFACTS_PER_DAY,
      reads: c.LIMIT_READS_PER_DAY,
      edits: c.LIMIT_EDITS_PER_DAY,
    };
  } catch {
    return { generations: 3, tutor: 30, tutorBurst: 5, forks: 20, artifacts: 40, reads: 3000, edits: 300 };
  }
}

const promises = [
  {
    icon: Link2,
    title: "Every link is real",
    body: "Lesson sources come from YouTube, GitHub and the page itself. The model chooses among verified candidates by ID and never types a URL.",
  },
  {
    icon: Zap,
    title: "Popular courses open instantly",
    body: "If someone already built a course close to yours, you get it right away, and it doesn't count toward your daily limit.",
  },
  {
    icon: ListChecks,
    title: "Quizzes you can check",
    body: "Each of the five questions quotes the sentence in the source that proves the answer, so you can see why you were wrong.",
  },
  {
    icon: GitFork,
    title: "Fork it and make it yours",
    body: "Copy any public course into a private draft, then rename, reorder or remove lessons and publish your version.",
  },
];

const faqs = [
  {
    q: "Is Myllabus really free?",
    a: "Yes. Learning on the Free plan costs nothing, and opening a course someone else already built never uses your limits. Pro and credits will pay for the AI models and web-scraping APIs behind brand-new courses for people who build a lot.",
  },
  {
    q: "Where do the lessons come from?",
    a: "From public YouTube videos, web articles and GitHub READMEs. Every lesson shows its title, author and license next to an Open Original Source button, and videos play through YouTube's privacy-enhanced embed.",
  },
  {
    q: "Why do I wait about 15 seconds even when a course already exists?",
    a: "That time applies what you told us you already know, marks those lessons as known on your roadmap, and prepares your first lesson. It also means nobody can tell from timing whether a topic was requested before.",
  },
  {
    q: "What happens when I hit a daily limit?",
    a: "You see exactly when it resets. Everything you already have keeps working: courses, roadmaps, notes and quizzes. Only brand-new generations and tutor messages pause.",
  },
  {
    q: "Can I change a course?",
    a: "Courses that Myllabus builds are shared, so they stay as they are. Fork one to get a private copy you can rename, reorder, trim and republish.",
  },
  {
    q: "Can I run it myself?",
    a: `Yes. Myllabus is open source under the ${site.licenseName} license. Bring your own model and scraping keys, and run it with Docker Compose or on any container host.`,
  },
];

export default function Home() {
  const plan = limits();
  return (
    <>
      <main id="main">
        {/* Hero: black navbar flows through warm ember into white. */}
        <section className="bg-hero relative overflow-hidden pt-16 pb-28 sm:pt-24 sm:pb-36">
          <div aria-hidden="true" className="grid-dots mask-fade-b absolute inset-x-0 top-0 h-[480px] opacity-25 mix-blend-overlay" />
          <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6">
            <a
              href={site.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex animate-blur-in items-center gap-2 rounded-full bg-ink-950/55 py-1 pr-3 pl-1 text-[13px] font-medium text-white ring-1 ring-white/30 backdrop-blur transition-colors hover:bg-ink-950/70 hover:ring-white/50"
            >
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-ember-700">Open source</span>
              Free to learn, free to self-host
              <ArrowRight className="size-3.5" />
            </a>
            <h1 className="mt-7 animate-blur-in text-on-ember font-display text-[44px] leading-[1.02] font-bold tracking-[-0.03em] text-white [animation-delay:80ms] sm:text-[72px]">
              Free courses.
              <br />
              <span className="text-ink-950 [text-shadow:none]">Built around you.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl animate-blur-in text-[17px] leading-8 font-medium text-ink-950/85 [animation-delay:160ms]">
              Say what you want to learn and what you already know. Myllabus turns real YouTube videos, articles and GitHub READMEs into a skill tree, then helps you through it with notes, quizzes and a tutor.
            </p>
            <div className="mt-10">
              <HeroPromptBox />
            </div>
            <div className="mt-6 flex animate-blur-in flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] text-stone-700 [animation-delay:320ms]">
              <span className="inline-flex items-center gap-1.5">
                <YouTubeIcon className="text-red-600" /> YouTube videos
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileText className="size-4 text-stone-600" /> Web articles
              </span>
              <span className="inline-flex items-center gap-1.5">
                <GitHubIcon /> GitHub READMEs
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BadgeCheck className="size-4 text-ember-700" /> Checked before you see them
              </span>
            </div>
          </div>
          <div aria-hidden="true" className="mask-fade-x relative mt-16 overflow-hidden">
            <div className="flex w-max animate-marquee gap-3">
              {[...exampleTopics, ...exampleTopics].map((t, i) => (
                <span key={i} className="rounded-full bg-white/70 px-4 py-2 text-sm whitespace-nowrap text-stone-700 ring-1 ring-stone-900/[0.06] backdrop-blur">
                  {t}
                </span>
              ))}
            </div>
          </div>
        </section>

        <div className="bg-soft-center">
          {/* How it works */}
          <section id="how-it-works" className="scroll-mt-20 py-20 sm:py-28">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
              <div className="max-w-2xl">
                <SectionEyebrow>How it works</SectionEyebrow>
                <h2 className="mt-3 font-display text-3xl font-semibold text-stone-900 sm:text-[42px] sm:leading-[1.1]">From a sentence to a course you can study tonight</h2>
                <p className="mt-4 text-[17px] leading-8 text-stone-600">Four steps, and you only do the first one.</p>
              </div>
              <div className="mt-12">
                <WorkflowShowcase />
              </div>
            </div>
          </section>

          {/* Product demo slot */}
          <section aria-labelledby="demo-title" className="pb-20 sm:pb-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="text-center">
                <SectionEyebrow>Product tour</SectionEyebrow>
                <h2 id="demo-title" className="mt-3 font-display text-3xl font-semibold text-stone-900 sm:text-[42px]">
                  See a course come together
                </h2>
              </div>
              {/* Stageshow demo mount point. Replace the placeholder inside #product-demo with the embed. */}
              <div id="product-demo" data-slot="stageshow-demo" className="mt-10 overflow-hidden rounded-[28px] bg-white p-2 shadow-lift ring-1 ring-stone-900/[0.04]">
                <div className="flex items-center gap-1.5 px-3 py-2.5">
                  <span className="size-2.5 rounded-full bg-stone-300" />
                  <span className="size-2.5 rounded-full bg-stone-300" />
                  <span className="size-2.5 rounded-full bg-stone-300" />
                  <span className="mx-auto rounded-md bg-stone-100 px-10 py-1 font-mono text-[11px] text-stone-500">myllabus.app</span>
                </div>
                <div className="relative grid aspect-[16/9] place-items-center overflow-hidden rounded-[22px] bg-gradient-to-br from-ember-50 via-white to-stone-100">
                  <div aria-hidden="true" className="grid-dots absolute inset-0 opacity-60" />
                  <div className="relative flex flex-col items-center gap-4 px-6 text-center">
                    <span className="relative grid size-16 place-items-center rounded-full bg-white shadow-lift">
                      <span className="absolute inset-0 animate-pulse-ring rounded-full ring-2 ring-ember-300" />
                      <MonitorPlay className="size-6 text-ember-600" />
                    </span>
                    <p className="font-display text-lg font-semibold text-stone-900">The guided tour lands here soon</p>
                    <p className="max-w-sm text-sm leading-6 text-stone-600">Until then, the fastest tour is building a course yourself. It takes about 15 seconds when the course already exists.</p>
                    <LandingStartLink href="/new" variant="dark" size="sm">
                      <Plus /> Try it now
                    </LandingStartLink>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Promises */}
          <section className="pb-20 sm:pb-28">
            <div className="mx-auto grid max-w-7xl gap-4 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
              {promises.map((p) => (
                <div key={p.title} className="rounded-2xl bg-white p-6 shadow-card">
                  <span className="grid size-10 place-items-center rounded-xl bg-ember-50 text-ember-700 ring-1 ring-ember-100">
                    <p.icon className="size-5" />
                  </span>
                  <h3 className="mt-5 font-display text-[17px] font-semibold text-stone-900">{p.title}</h3>
                  <p className="mt-2 text-[15px] leading-7 text-stone-600">{p.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Trending */}
          <section aria-labelledby="trending-title" className="pb-20 sm:pb-28">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <SectionEyebrow>Trending</SectionEyebrow>
                  <h2 id="trending-title" className="mt-3 font-display text-3xl font-semibold text-stone-900 sm:text-[42px]">
                    What people are learning
                  </h2>
                </div>
                <Link href="/explore" className="inline-flex items-center gap-1.5 text-sm font-medium text-ember-700 hover:text-ember-800">
                  Browse the library <ArrowRight className="size-4" />
                </Link>
              </div>
              <div className="mt-10">
                <TrendingCourses />
              </div>
            </div>
          </section>

          {/* Pricing */}
          <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 pb-20 sm:pb-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="mx-auto max-w-2xl text-center">
                <SectionEyebrow>Pricing</SectionEyebrow>
                <h2 id="pricing-title" className="mt-3 font-display text-3xl font-semibold text-stone-900 sm:text-[42px] sm:leading-[1.1]">
                  Learning is free. Building a lot costs a little.
                </h2>
                <p className="mt-4 text-[17px] leading-8 text-stone-600">
                  Each new course calls language models and scraping APIs. Free covers most learners. Pro and credits cover people who build every day.
                </p>
              </div>
              <div className="mt-12">
                <PricingCards limits={plan} />
              </div>
              <div className="mt-8 grid gap-4 rounded-2xl bg-white/70 p-6 ring-1 ring-stone-200 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="flex items-start gap-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink-900 text-white">
                    <GitHubIcon />
                  </span>
                  <div>
                    <p className="font-display font-semibold text-stone-900">Self-host it with your own keys</p>
                    <p className="mt-1 text-sm leading-6 text-stone-600">
                      Run Myllabus on your own server with OpenAI, Anthropic, Gemini, Bedrock or a local model. You set the limits.
                    </p>
                  </div>
                </div>
                <a href={site.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-900 hover:text-ember-700">
                  Read the setup guide <ArrowRight className="size-4" />
                </a>
              </div>
              <details className="group mt-4 rounded-2xl bg-white/70 ring-1 ring-stone-200">
                <summary className="flex items-center justify-between gap-4 p-5 font-medium text-stone-900 [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-2">
                    <Layers className="size-4 text-stone-500" /> Every Free plan limit
                  </span>
                  <ChevronDown className="size-4 text-stone-500 transition-transform group-open:rotate-180" />
                </summary>
                <div className="overflow-x-auto px-5 pb-5">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead className="text-xs text-stone-500">
                      <tr>
                        <th className="py-2 font-medium">Action</th>
                        <th className="py-2 font-medium">Per account, per day</th>
                        <th className="py-2 font-medium">Also</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-stone-700">
                      <tr><td className="py-2.5">Brand-new courses</td><td className="font-mono">{plan.generations}</td><td>Cached courses are free</td></tr>
                      <tr><td className="py-2.5">Tutor messages</td><td className="font-mono">{plan.tutor}</td><td>{plan.tutorBurst} a minute</td></tr>
                      <tr><td className="py-2.5">Summary regenerations</td><td className="font-mono">{plan.artifacts}</td><td>On forks you own</td></tr>
                      <tr><td className="py-2.5">Forks</td><td className="font-mono">{plan.forks}</td><td></td></tr>
                      <tr><td className="py-2.5">Edits</td><td className="font-mono">{plan.edits}</td><td></td></tr>
                      <tr><td className="py-2.5">Page reads</td><td className="font-mono">{plan.reads}</td><td>Signed out: 60 a minute</td></tr>
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs text-stone-500">Limits reset on a rolling 24-hour window. Shared networks also have a per-address cap.</p>
                </div>
              </details>
            </div>
          </section>

          {/* FAQ */}
          <section aria-labelledby="faq-title" className="pb-24 sm:pb-32">
            <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]">
              <div>
                <SectionEyebrow>FAQ</SectionEyebrow>
                <h2 id="faq-title" className="mt-3 font-display text-3xl font-semibold text-stone-900 sm:text-[42px] sm:leading-[1.1]">
                  Questions people ask first
                </h2>
                <p className="mt-4 text-[15px] leading-7 text-stone-600">
                  Something else?{" "}
                  <a className="font-medium text-ember-700 underline underline-offset-2" href={`${site.repoUrl}/discussions`} target="_blank" rel="noreferrer">
                    Ask on GitHub
                  </a>
                  .
                </p>
              </div>
              <div className="divide-y divide-stone-200 rounded-2xl bg-white px-6 shadow-card">
                {faqs.map((f) => (
                  <details key={f.q} className="group py-5">
                    <summary className="flex items-center justify-between gap-6 font-display text-[16px] font-semibold text-stone-900 [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-600 transition-transform group-open:rotate-45">
                        <Plus className="size-4" />
                      </span>
                    </summary>
                    <p className="mt-3 pr-10 text-[15px] leading-7 text-stone-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Bottom CTA: white flows into dark ember and then the black footer. */}
        <section className="bg-cta pt-40 pb-28 text-center sm:pt-44">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="text-on-ember font-display text-[34px] leading-[1.1] font-bold tracking-tight text-white sm:text-[54px]">Start from what you already know</h2>
            <p className="mx-auto mt-5 max-w-xl text-[17px] leading-8 font-medium text-ink-950/85">Skip the lessons you&apos;d sleep through. Your first course is about 15 seconds away.</p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <LandingStartLink href="/new" size="lg" variant="secondary" className="shadow-lift">
                Build my first course <ArrowRight />
              </LandingStartLink>
              <LinkButton href="/explore" size="lg" variant="ghost-ember">
                Browse courses
              </LinkButton>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter fade={false} />
    </>
  );
}
