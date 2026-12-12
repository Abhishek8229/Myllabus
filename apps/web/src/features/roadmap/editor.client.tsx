"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  Pencil,
  RefreshCw,
  Trash,
  X,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.client.tsx";
import { Input, Spinner } from "../../components/ui/primitives.tsx";
import { cn } from "../../lib/cn.ts";
import type { CourseDetail } from "../../lib/course.ts";
import { sourceKind } from "../../lib/course.ts";
import { SourceIcon } from "../courses/course-card.client.tsx";

export type EditCommand =
  | { action: "rename"; target: "module" | "lesson"; id: string; title: string }
  | { action: "remove"; target: "module" | "lesson"; id: string }
  | { action: "reorder"; target: "module"; ids: string[] }
  | { action: "reorder"; target: "lesson"; ids: string[]; moduleId: string }
  | { action: "regenerate"; target: "module" | "lesson"; id: string };

function move<T>(list: T[], index: number, delta: number) {
  const next = [...list];
  const [item] = next.splice(index, 1);
  if (item !== undefined) next.splice(index + delta, 0, item);
  return next;
}

/** Owner-only curriculum editor: rename, remove, reorder and regenerate summaries. */
export function CurriculumEditor({
  course,
  busy,
  onEdit,
}: {
  course: CourseDetail;
  busy: string | null;
  onEdit: (cmd: EditCommand, label: string) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState<{
    id: string;
    target: "module" | "lesson";
    value: string;
  } | null>(null);
  const [removing, setRemoving] = useState<{
    id: string;
    target: "module" | "lesson";
    title: string;
  } | null>(null);
  const [regenerating, setRegenerating] = useState<{
    id: string;
    target: "module" | "lesson";
    title: string;
    count: number;
  } | null>(null);

  async function saveRename() {
    if (!renaming?.value.trim()) return;
    const ok = await onEdit(
      {
        action: "rename",
        target: renaming.target,
        id: renaming.id,
        title: renaming.value.trim(),
      },
      "Renamed",
    );
    if (ok) setRenaming(null);
  }

  const row = (
    target: "module" | "lesson",
    id: string,
    title: string,
    controls: ReactNode,
  ) =>
    renaming?.id === id ? (
      <form
        className="flex flex-1 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void saveRename();
        }}
      >
        <Input
          autoFocus
          value={renaming.value}
          maxLength={200}
          aria-label={`New ${target} title`}
          onChange={(e) => {
            setRenaming({ ...renaming, value: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setRenaming(null);
          }}
          className="h-9 text-sm"
        />
        <Button
          type="submit"
          size="icon-sm"
          aria-label="Save title"
          disabled={busy !== null}
        >
          {busy === id ? <Spinner /> : <Check />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Cancel rename"
          onClick={() => {
            setRenaming(null);
          }}
        >
          <X />
        </Button>
      </form>
    ) : (
      <>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            target === "module"
              ? "font-display text-[15px] font-semibold text-stone-900"
              : "text-sm text-stone-800",
          )}
        >
          {title}
        </span>
        {controls}
      </>
    );

  return (
    <div className="space-y-4">
      <ol className="space-y-4">
        {course.modules.map((m, mi) => (
          <li
            key={m.id}
            className="overflow-hidden rounded-2xl bg-white shadow-card ring-1 ring-ember-200"
          >
            <div className="flex items-center gap-2 border-b border-stone-100 bg-ember-50/50 px-4 py-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ember-100 font-mono text-xs font-semibold text-ember-800">
                {mi + 1}
              </span>
              {row(
                "module",
                m.id,
                m.title,
                <span className="flex shrink-0 items-center gap-0.5">
                  <IconAction
                    label="Move module up"
                    disabled={mi === 0 || busy !== null}
                    onClick={() =>
                      void onEdit(
                        {
                          action: "reorder",
                          target: "module",
                          ids: move(course.modules, mi, -1).map((x) => x.id),
                        },
                        "Module moved",
                      )
                    }
                  >
                    <ArrowUp />
                  </IconAction>
                  <IconAction
                    label="Move module down"
                    disabled={mi === course.modules.length - 1 || busy !== null}
                    onClick={() =>
                      void onEdit(
                        {
                          action: "reorder",
                          target: "module",
                          ids: move(course.modules, mi, 1).map((x) => x.id),
                        },
                        "Module moved",
                      )
                    }
                  >
                    <ArrowDown />
                  </IconAction>
                  <IconAction
                    label="Rename module"
                    disabled={busy !== null}
                    onClick={() => {
                      setRenaming({
                        id: m.id,
                        target: "module",
                        value: m.title,
                      });
                    }}
                  >
                    <Pencil />
                  </IconAction>
                  <IconAction
                    label="Regenerate module summaries"
                    disabled={busy !== null}
                    onClick={() => {
                      setRegenerating({
                        id: m.id,
                        target: "module",
                        title: m.title,
                        count: m.lessons.length,
                      });
                    }}
                  >
                    {busy === m.id ? <Spinner /> : <RefreshCw />}
                  </IconAction>
                  <IconAction
                    label="Remove module"
                    danger
                    disabled={busy !== null}
                    onClick={() => {
                      setRemoving({
                        id: m.id,
                        target: "module",
                        title: m.title,
                      });
                    }}
                  >
                    <Trash />
                  </IconAction>
                </span>,
              )}
            </div>
            <ul className="divide-y divide-stone-100">
              {m.lessons.map((l, li) => (
                <li key={l.id} className="flex items-center gap-2 px-4 py-2.5">
                  <SourceIcon
                    kind={sourceKind(l)}
                    className="size-3.5 shrink-0"
                  />
                  {row(
                    "lesson",
                    l.id,
                    l.title,
                    <span className="flex shrink-0 items-center gap-0.5">
                      <IconAction
                        label="Move lesson up"
                        disabled={li === 0 || busy !== null}
                        onClick={() =>
                          void onEdit(
                            {
                              action: "reorder",
                              target: "lesson",
                              moduleId: m.id,
                              ids: move(m.lessons, li, -1).map((x) => x.id),
                            },
                            "Lesson moved",
                          )
                        }
                      >
                        <ArrowUp />
                      </IconAction>
                      <IconAction
                        label="Move lesson down"
                        disabled={li === m.lessons.length - 1 || busy !== null}
                        onClick={() =>
                          void onEdit(
                            {
                              action: "reorder",
                              target: "lesson",
                              moduleId: m.id,
                              ids: move(m.lessons, li, 1).map((x) => x.id),
                            },
                            "Lesson moved",
                          )
                        }
                      >
                        <ArrowDown />
                      </IconAction>
                      <IconAction
                        label="Rename lesson"
                        disabled={busy !== null}
                        onClick={() => {
                          setRenaming({
                            id: l.id,
                            target: "lesson",
                            value: l.title,
                          });
                        }}
                      >
                        <Pencil />
                      </IconAction>
                      <IconAction
                        label="Regenerate lesson summary"
                        disabled={
                          busy !== null || l.contentCompleteness !== "FULL_TEXT"
                        }
                        onClick={() => {
                          setRegenerating({
                            id: l.id,
                            target: "lesson",
                            title: l.title,
                            count: 1,
                          });
                        }}
                      >
                        {busy === l.id ? <Spinner /> : <RefreshCw />}
                      </IconAction>
                      <IconAction
                        label="Remove lesson"
                        danger
                        disabled={busy !== null}
                        onClick={() => {
                          setRemoving({
                            id: l.id,
                            target: "lesson",
                            title: l.title,
                          });
                        }}
                      >
                        <Trash />
                      </IconAction>
                    </span>,
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <Dialog
        open={removing !== null}
        onClose={() => {
          setRemoving(null);
        }}
        title={`Remove this ${removing?.target ?? "item"}?`}
        description={
          removing
            ? `“${removing.title}” ${removing.target === "module" ? "and all of its lessons " : ""}will be removed from your fork. The original course isn't affected.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setRemoving(null);
              }}
            >
              Keep it
            </Button>
            <Button
              variant="danger"
              disabled={busy !== null}
              onClick={() => {
                if (!removing) return;
                void onEdit(
                  {
                    action: "remove",
                    target: removing.target,
                    id: removing.id,
                  },
                  "Removed",
                ).then((ok) => {
                  if (ok) setRemoving(null);
                });
              }}
            >
              {busy ? <Spinner /> : <Trash />} Remove
            </Button>
          </>
        }
      />

      <Dialog
        open={regenerating !== null}
        onClose={() => {
          setRegenerating(null);
        }}
        title="Regenerate summaries?"
        description={
          regenerating
            ? `We'll rewrite ${regenerating.count === 1 ? "the summary" : `${regenerating.count} summaries`} for “${regenerating.title}” from the pinned source. Quizzes stay as they are. This uses ${regenerating.count} of your daily AI credits.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setRegenerating(null);
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={busy !== null}
              onClick={() => {
                if (!regenerating) return;
                const cmd: EditCommand = {
                  action: "regenerate",
                  target: regenerating.target,
                  id: regenerating.id,
                };
                setRegenerating(null);
                void onEdit(cmd, "Summaries regenerated");
              }}
            >
              <RefreshCw /> Regenerate
            </Button>
          </>
        }
      />
    </div>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-8 place-items-center rounded-lg text-stone-500 transition-colors disabled:opacity-35 [&_svg]:size-3.5",
        danger
          ? "hover:bg-danger-soft hover:text-red-700"
          : "hover:bg-stone-100 hover:text-stone-900",
      )}
    >
      {children}
    </button>
  );
}
