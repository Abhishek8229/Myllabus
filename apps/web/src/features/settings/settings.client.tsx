"use client";

import {
  Check,
  Download,
  Globe,
  HardDrive,
  LogOut,
  Mail,
  Trash,
  UserRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { GoogleIcon } from "../../components/icons.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import {
  Avatar,
  Input,
  Label,
  Select,
} from "../../components/ui/primitives.tsx";
import { clearLocal } from "../../lib/local-store.ts";
import { site } from "../../lib/site.ts";
import type { Viewer } from "../auth/session.ts";
import { signOut } from "../auth/components/google-sign-in.client.tsx";
import { saveTimezone } from "../../lib/api.ts";
import { useDashboard } from "../learner/dashboard-state.client.tsx";
import { useApiFailure, useToast } from "../app/providers.client.tsx";
import { useDeviceScope } from "../learner/learner-state.ts";

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-6 border-b border-stone-100 px-6 py-8 last:border-b-0 md:grid-cols-[260px_1fr] sm:px-8">
      <div>
        <h2 className="flex items-center gap-2 font-display text-[16px] font-semibold text-stone-900 [&_svg]:size-4 [&_svg]:text-stone-500">
          {icon}
          {title}
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-stone-600">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SettingsView({ viewer }: { viewer: Viewer }) {
  const router = useRouter();
  const toast = useToast();
  const scope = useDeviceScope();
  const { result, refresh } = useDashboard();
  const handle = useApiFailure();
  const [savingZone, setSavingZone] = useState(false);
  const [savedZone, setSavedZone] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const detected =
    typeof Intl === "undefined"
      ? "UTC"
      : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [detected];
    }
  }, [detected]);
  const timezone = savedZone ?? (result?.ok ? result.data.timezone : "UTC");
  async function changeTimezone(zone: string) {
    setSavingZone(true);
    const saved = await saveTimezone(zone);
    setSavingZone(false);
    if (!saved.ok) {
      handle(saved, { action: "settings" });
      return;
    }
    setSavedZone(saved.data.timezone);
    refresh();
    toast({ tone: "success", title: "Time zone saved" });
  }

  function exportData() {
    const dump: Record<string, unknown> = {};
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(`myllabus:v1:${scope}:`))
        dump[key.replace(`myllabus:v1:${scope}:`, "")] = JSON.parse(
          window.localStorage.getItem(key) ?? "null",
        ) as unknown;
    }
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { exportedAt: new Date().toISOString(), data: dump },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "myllabus-device-data.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="overflow-hidden rounded-3xl bg-white shadow-lift">
      <Section
        icon={<UserRound />}
        title="Profile"
        description="Your name and photo come from your Google account. Update them there."
      >
        <div className="flex items-center gap-4">
          <Avatar
            name={viewer.name}
            image={viewer.image}
            className="size-14 text-base"
          />
          <div className="min-w-0">
            <p className="truncate font-medium text-stone-900">{viewer.name}</p>
            <p className="truncate text-sm text-stone-500">{viewer.email}</p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-stone-500">
              <GoogleIcon className="size-3.5" /> Signed in with Google
            </p>
          </div>
        </div>
        <div className="mt-6 max-w-sm">
          <Label htmlFor="username">Username</Label>
          <div className="mt-2 flex items-center rounded-xl bg-stone-50 ring-1 ring-stone-200">
            <span className="pl-3.5 text-stone-400">@</span>
            <Input
              id="username"
              disabled
              placeholder={viewer.name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "")}
              className="border-0 bg-transparent shadow-none"
            />
          </div>
          <p className="mt-2 text-xs text-stone-500">
            Shown on courses you fork and publish. Choosing a username opens
            soon.
          </p>
        </div>
      </Section>

      <Section
        icon={<Globe />}
        title="Time zone"
        description="Used for streaks, daily activity and calendar exports."
      >
        <div className="max-w-sm">
          <Label htmlFor="tz">Time zone</Label>
          <Select
            id="tz"
            className="mt-2"
            value={timezone}
            disabled={savingZone || !result?.ok}
            onChange={(e) => void changeTimezone(e.target.value)}
          >
            {[...new Set(["UTC", timezone, ...zones])].map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </Select>
          {timezone !== detected ? (
            <button
              type="button"
              className="mt-2 text-xs font-medium text-ember-700 hover:underline"
              onClick={() => {
                if (!savingZone) void changeTimezone(detected);
              }}
            >
              Use this device&apos;s time zone ({detected.replace(/_/g, " ")})
            </button>
          ) : (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-stone-500">
              <Check className="size-3 text-success" /> Matches this device
            </p>
          )}
        </div>
      </Section>

      <Section
        icon={<HardDrive />}
        title="Data on this device"
        description="Notes, progress and activity are saved to your account. You can manage older browser data here."
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportData}>
            <Download /> Download my device data
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setConfirmClear(true);
            }}
          >
            <Trash /> Clear device data
          </Button>
        </div>
      </Section>

      <Section
        icon={<LogOut />}
        title="Session"
        description="Sign out of Myllabus on this browser."
      >
        <Button
          variant="dark"
          onClick={() => {
            void signOut().then(() => {
              router.push("/");
              router.refresh();
            });
          }}
        >
          <LogOut /> Sign out
        </Button>
      </Section>

      <Section
        icon={<Trash />}
        title="Delete account"
        description="Removes your profile, sessions, forks, progress and tutor history. Shared courses stay available to others."
      >
        <div className="rounded-2xl p-4 ring-1 ring-red-200">
          <p className="text-sm text-stone-700">
            Account deletion is handled by email while we build a self-serve
            option. We confirm within two working days.
          </p>
          <a
            href={`mailto:${site.contactEmail}?subject=Delete%20my%20Myllabus%20account&body=Please%20delete%20the%20account%20for%20${encodeURIComponent(viewer.email)}.`}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-medium text-red-700 ring-1 ring-red-200 hover:bg-danger-soft"
          >
            <Mail className="size-4" /> Request account deletion
          </a>
        </div>
      </Section>

      <Dialog
        open={confirmClear}
        onClose={() => {
          setConfirmClear(false);
        }}
        title="Clear data on this device?"
        description="This clears data stored by this browser. Your account data remains available."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setConfirmClear(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                clearLocal(scope);
                setConfirmClear(false);
                toast({ tone: "success", title: "Device data cleared" });
              }}
            >
              <Trash /> Clear data
            </Button>
          </>
        }
      />
    </div>
  );
}
