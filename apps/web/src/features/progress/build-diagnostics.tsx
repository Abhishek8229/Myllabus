import { Mail } from "lucide-react";
import { buttonClass } from "../../components/ui/button.tsx";
import type { FailureDetail } from "../../lib/api.ts";

const explanations: Record<string, string> = {
  "HTTP 401": "Authentication failed",
  "HTTP 402": "The provider requires payment or credits",
  "HTTP 403": "The provider denied access",
  "HTTP 408": "The request timed out",
  "HTTP 429": "The provider is rate limiting requests",
  "HTTP 502": "The service returned a gateway error",
  "HTTP 503": "The service is unavailable",
  "HTTP 504": "The gateway timed out",
  PROVIDER_CAP_EXCEEDED: "The service reached its usage limit",
  INVALID_PROVIDER_RESPONSE:
    "The service returned data the build could not use",
};

export function BuildDiagnostics({
  details,
}: {
  details: readonly FailureDetail[];
}) {
  return (
    <ul className="space-y-2 text-sm">
      {details.map(({ label, code }) => (
        <li
          key={`${label}-${code}`}
          className="rounded-xl bg-stone-50 px-3 py-2 text-stone-700 ring-1 ring-stone-200"
        >
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-stone-900">{label}</span>
            <code className="text-xs break-all text-red-700">{code}</code>
          </p>
          {explanations[code] ? (
            <p className="mt-1 text-stone-600">{explanations[code]}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function builderMailto(
  requestId: string,
  details: readonly FailureDetail[],
) {
  const first = details[0];
  const subject = first
    ? `Myllabus build failed – ${first.label} (${first.code}) – ${requestId}`
    : `Myllabus build failed – ${requestId}`;
  const lines = details.map(
    ({ label, code }) => `Service: ${label}\r\nError code: ${code}`,
  );
  const body = [
    "Hi, my Myllabus course build needs help.",
    `Request ID: ${requestId}`,
    ...lines,
  ].join("\r\n\r\n");
  return `mailto:abhishek.tiwari1339@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function BuilderContact({
  requestId,
  details,
}: {
  requestId: string;
  details: readonly FailureDetail[];
}) {
  return (
    <a
      href={builderMailto(requestId, details)}
      className={buttonClass(
        "primary",
        "lg",
        "h-auto min-h-12 max-w-full py-2 text-center whitespace-normal",
      )}
    >
      <Mail aria-hidden="true" /> Contact our builder to get it resolved
    </a>
  );
}
