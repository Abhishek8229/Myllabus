import type { ReactNode } from "react";
import { PageShell } from "../../features/app/shell.tsx";

export default function Layout({ children }: { children: ReactNode }) {
  return <PageShell>{children}</PageShell>;
}
