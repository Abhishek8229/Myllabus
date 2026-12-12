"use client";

import type { ComponentProps } from "react";
import { LinkButton } from "../../components/ui/button.tsx";
import { landingSignUpHref } from "../../lib/post-auth.ts";
import { useSession } from "../app/providers.client.tsx";

/**
 * A landing-page call to action. Signed-in learners go straight to `href`; signed-out visitors
 * create their account first and then land in the free library.
 */
export function LandingStartLink({
  href,
  ...props
}: ComponentProps<typeof LinkButton>) {
  const { viewer } = useSession();
  return <LinkButton href={viewer ? href : landingSignUpHref} {...props} />;
}
