"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, FolderOpen, Loader2, Minus, Search, X } from "lucide-react";
import type { FolderItem, SourceItem } from "@/lib/api";
import { FileTypeIcon, FolderGlyph, fileTypeLabel, fileTypeOf, formatBytes } from "@/components/files/FileTypeIcon";

/** A square tick box: empty, ticked, or a dash when only some of a group is ticked. */
function Tick({ state, locked = false }: { state: "on" | "off" | "some"; locked?: boolean }) {
  const filled = state !== "off";
  return (
    <span
      aria-hidden="true"
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition ${
        filled
          ? locked
            ? "border-[#9CA3AF] bg-[#9CA3AF] text-white"
            : "border-[#111113] bg-[#111113] text-white"
          : "border-[#CBD0D8] bg-white group-hover:border-[#111113]"
      }`}
    >
      {state === "on" && <Check className="h-3 w-3" strokeWidth={3} />}
      {state === "some" && <Minus className="h-3 w-3" strokeWidth={3} />}
    </span>
  );
}

const sizeOf = (f: SourceItem) =>
  f.kind === "csv" && f.row_count ? `${f.row_count.toLocaleString()} rows` : formatBytes(f.size_bytes);

/**
 * Choose files from the person's folders for the chat. It opens on the list
 * of folders; a folder opens to its files, which are ticked one by one or all
 * at once. Ticks are kept while moving between folders, and nothing changes
 * until the button at the bottom is pressed. Files the chat already has are
 * ticked when it opens, so clearing a tick takes that file out of the chat.
 */
export function FolderFilePicker({
  folders,
  attachedIds,
  mountedFolderIds,
  onClose,
  onApply,
  onOpenFolders,
}: {
  folders: FolderItem[];
  /** Files the chat already has, one by one. */
  attachedIds: Set<string>;
  /** Folders the chat has as a whole: their files are in the chat and cannot be cleared here. */
  mountedFolderIds: Set<string>;
  onClose: () => void;
  onApply: (change: { add: string[]; remove: string[] }) => Promise<void>;
  onOpenFolders: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(attachedIds));
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const folder = folders.find((f) => f.id === openId) || null;
  const folderLocked = folder ? mountedFolderIds.has(folder.id) : false;
  const files = folder?.files || [];
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return words ? files.filter((f) => f.name.toLowerCase().includes(words)) : files;
  }, [files, filter]);

  const add = useMemo(() => [...picked].filter((id) => !attachedIds.has(id)), [picked, attachedIds]);
  const remove = useMemo(() => [...attachedIds].filter((id) => !picked.has(id)), [picked, attachedIds]);
  const changed = add.length + remove.length > 0;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const shownPicked = shown.filter((f) => picked.has(f.id)).length;
  const allState: "on" | "off" | "some" = shown.length > 0 && shownPicked === shown.length ? "on" : shownPicked > 0 ? "some" : "off";
  const toggleAll = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (allState === "on") shown.forEach((f) => next.delete(f.id));
      else shown.forEach((f) => next.add(f.id));
      return next;
    });

  const apply = async () => {
    if (!changed || saving) return;
    setSaving(true);
    try {
      await onApply({ add, remove });
      onClose();
    } catch {
      // The caller has said what went wrong; the ticks stay so nothing is lost.
      setSaving(false);
    }
  };

  const actionLabel =
    remove.length === 0
      ? `Attach ${add.length || ""} file${add.length === 1 ? "" : "s"}`.replace("  ", " ")
      : add.length === 0
        ? `Remove ${remove.length} file${remove.length === 1 ? "" : "s"}`
        : "Save changes";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#111113]/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Attach from folders"
        className="animate-page-in flex h-[min(620px,calc(100vh-48px))] w-full max-w-[720px] flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_30px_80px_-20px_rgba(17,17,19,0.35)]"
      >
        {/* Head: where you are, and the way back */}
        <div className="flex shrink-0 items-center gap-2 px-5 pt-4 pb-3">
          {folder && (
            <button
              type="button"
              title="All folders"
              onClick={() => {
                setOpenId(null);
                setFilter("");
              }}
              className="-ml-1.5 cursor-pointer rounded-lg p-1.5 text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[16px] font-medium tracking-[-0.02em] text-[#111113]">
              {folder ? folder.name : "Attach from folders"}
            </h2>
            <p className="truncate text-[12px] text-[#7B808A]">
              {folder
                ? `${files.length} file${files.length === 1 ? "" : "s"} in this folder`
                : "Open a folder and choose the files this chat should read."}
            </p>
          </div>
          <button
            type="button"
            title="Close"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-[#7B808A] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {!folder ? (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-[#EEF0F3] px-4 py-4">
            {folders.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <FolderGlyph size={84} />
                <div>
                  <div className="text-[14px] font-medium text-[#111113]">No folders yet</div>
                  <div className="mt-0.5 text-[12.5px] text-[#7B808A]">Create a folder, add files to it, and attach them to any chat.</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFolders();
                  }}
                  className="mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#2A2B30]"
                >
                  <FolderOpen className="h-4 w-4" />
                  Go to Folders
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                {folders.map((f) => {
                  const all = f.files || [];
                  const whole = mountedFolderIds.has(f.id);
                  const count = whole ? all.length : all.filter((x) => picked.has(x.id)).length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setOpenId(f.id);
                        setFilter("");
                      }}
                      className="group relative flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl px-3 py-4 text-center transition hover:bg-[#F6F7F9]"
                    >
                      {count > 0 && (
                        <span className="absolute top-2.5 right-2.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#111113] px-1.5 text-[10.5px] font-semibold text-white tabular-nums">
                          {count}
                        </span>
                      )}
                      <span className="transition group-hover:-translate-y-0.5">
                        <FolderGlyph size={84} />
                      </span>
                      <span className="w-full">
                        <span className="block truncate text-[13.5px] font-medium text-[#111113]">{f.name}</span>
                        <span className="block truncate text-[11.5px] text-[#8A8F98]">
                          {all.length} file{all.length === 1 ? "" : "s"}
                          {count > 0 ? ` · ${count} chosen` : ""}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <>
            {files.length > 0 && (
              <div className="flex shrink-0 items-center gap-3 border-t border-[#EEF0F3] px-5 py-2.5">
                <button
                  type="button"
                  onClick={toggleAll}
                  disabled={folderLocked || shown.length === 0}
                  className="group inline-flex cursor-pointer items-center gap-2.5 rounded-lg py-1 pr-2 text-[12.5px] font-medium text-[#111113] disabled:cursor-default disabled:opacity-50"
                >
                  <Tick state={folderLocked ? "on" : allState} locked={folderLocked} />
                  {allState === "on" && !folderLocked ? "Clear all" : "Select all"}
                  <span className="font-normal text-[#8A8F98]">
                    {folderLocked ? "" : `${shownPicked} of ${shown.length}`}
                  </span>
                </button>
                <label className="ml-auto flex h-8 w-[220px] items-center gap-2 rounded-xl border border-[#E6E8EC] bg-[#F9FAFB] px-2.5 transition focus-within:border-[#111113] focus-within:bg-white">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
                  <input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Find a file"
                    className="w-full bg-transparent text-[12.5px] text-[#111113] outline-none placeholder:text-[#9CA3AF]"
                  />
                </label>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-[#EEF0F3] px-3 py-2">
              {folderLocked && (
                <div className="mx-2 mt-1 mb-2 rounded-xl bg-[#F6F7F9] px-3 py-2 text-[12px] text-[#52565E]">
                  This whole folder is attached to the chat. Remove the folder from the message box to choose single files.
                </div>
              )}
              {files.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
                  <div className="text-[13.5px] font-medium text-[#111113]">This folder is empty</div>
                  <div className="text-[12.5px] text-[#7B808A]">Add files to it on the Folders page.</div>
                </div>
              ) : shown.length === 0 ? (
                <div className="py-14 text-center text-[12.5px] text-[#7B808A]">No file here matches “{filter.trim()}”.</div>
              ) : (
                shown.map((f) => {
                  const type = fileTypeOf(f.name, f.kind);
                  const on = folderLocked || picked.has(f.id);
                  const size = sizeOf(f);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={folderLocked}
                      onClick={() => toggle(f.id)}
                      className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition disabled:cursor-default ${
                        on && !folderLocked ? "bg-[#F4F6F9]" : "hover:bg-[#F6F7F9]"
                      }`}
                    >
                      <Tick state={on ? "on" : "off"} locked={folderLocked} />
                      <FileTypeIcon type={type} size={38} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-[#111113]">{f.name}</span>
                        <span className="block truncate text-[11.5px] text-[#8A8F98]">
                          {fileTypeLabel(type)}
                          {size ? ` · ${size}` : ""}
                        </span>
                      </span>
                      {attachedIds.has(f.id) && picked.has(f.id) && (
                        <span className="shrink-0 rounded-full bg-[#ECFBF2] px-2 py-0.5 text-[10.5px] font-medium text-[#047857]">In this chat</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Foot: what will happen, and the button that does it */}
        <div className="flex shrink-0 items-center gap-3 border-t border-[#EEF0F3] bg-[#FBFBFC] px-5 py-3">
          <div className="min-w-0 flex-1 truncate text-[12.5px] text-[#52565E]">
            {picked.size === 0
              ? "No files chosen"
              : `${picked.size} file${picked.size === 1 ? "" : "s"} chosen`}
            {remove.length > 0 ? ` · ${remove.length} will be removed from the chat` : ""}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 cursor-pointer items-center rounded-xl px-3 text-[13px] font-medium text-[#52565E] transition hover:bg-[#F0F1F4] hover:text-[#111113]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void apply()}
            disabled={!changed || saving}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-4 text-[13px] font-medium text-white transition hover:bg-[#2A2B30] disabled:cursor-not-allowed disabled:opacity-35"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {changed ? actionLabel : "Attach files"}
          </button>
        </div>
      </div>
    </div>
  );
}
