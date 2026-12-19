"use client";

import React, { useMemo, useState } from "react";
import { Link2, MessageSquare, Search, Trash2, Folder as FolderIcon } from "lucide-react";
import type { ArtifactSummary, FileItem } from "@/lib/api";
import { FileTypeIcon, fileTypeLabel, fileTypeOf, formatBytes, formatWhen } from "./FileTypeIcon";
import { APP_NAME } from "@/lib/brand";

type Row = {
  key: string;
  type: string;
  name: string;
  where: string;
  whereKind: "chat" | "folder" | "none";
  size: string;
  when: string;
  shared?: boolean;
  open?: () => void;
  remove?: () => void;
  group: "upload" | "board";
};

const TABS: { id: "all" | "upload" | "board"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "upload", label: "Uploaded" },
  { id: "board", label: "Live boards" },
];

/** Every file in one place: what the person uploaded and what the agent wrote. */
export function FilesPage({
  files,
  pages,
  loading,
  onOpenPage,
  onOpenChat,
  onDeleteFile,
  onEditTable,
}: {
  files: FileItem[];
  pages: ArtifactSummary[];
  loading: boolean;
  onOpenPage: (page: ArtifactSummary) => void;
  onOpenChat: (sessionId: string) => void;
  onDeleteFile: (id: string) => void;
  /** A CSV opens in the source editor. */
  onEditTable: (file: FileItem) => void;
}) {
  const [tab, setTab] = useState<"all" | "upload" | "board">("all");
  const [query, setQuery] = useState("");

  const rows = useMemo<Row[]>(() => {
    const uploaded: Row[] = files.map((f) => ({
      key: `f-${f.id}`,
      type: fileTypeOf(f.name, f.kind),
      name: f.name,
      where: f.folder_name || f.session_title || "",
      whereKind: f.folder_name ? "folder" : f.session_id ? "chat" : "none",
      size: f.kind === "csv" && f.row_count ? `${f.row_count.toLocaleString()} rows` : formatBytes(f.size_bytes),
      when: f.created_at,
      open: f.kind === "csv" ? () => onEditTable(f) : f.session_id ? () => onOpenChat(f.session_id!) : undefined,
      remove: () => onDeleteFile(f.id),
      group: "upload",
    }));
    const boards: Row[] = pages.map((p) => ({
      key: `p-${p.id}`,
      type: p.kind === "dashboard" ? "dashboard" : p.kind === "presentation" ? "presentation" : "board",
      name: p.title,
      where: p.subtitle || "",
      whereKind: "none",
      size: p.sectionCount > 1 ? `${p.sectionCount} sections` : "",
      when: p.updated_at,
      shared: p.shared,
      open: () => onOpenPage(p),
      group: "board",
    }));
    return [...uploaded, ...boards].sort((a, b) => +new Date(b.when) - +new Date(a.when));
  }, [files, pages, onOpenChat, onOpenPage, onDeleteFile, onEditTable]);

  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => (tab === "all" || r.group === tab) && (!q || r.name.toLowerCase().includes(q)));
  const count = (id: string) => (id === "all" ? rows.length : rows.filter((r) => r.group === id).length);

  return (
    <div className="animate-page-in relative z-10 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px] px-6 pt-16 pb-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-medium tracking-[-0.03em] text-[#111113]">Files</h1>
            <p className="mt-1 text-[13px] text-[#7B808A]">Everything you uploaded and every live board {APP_NAME} wrote.</p>
          </div>
          <div className="flex w-[260px] items-center gap-2 rounded-xl border border-[#E6E8EC] bg-white px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search files"
              className="w-full bg-transparent text-[13px] text-[#111113] outline-none placeholder:text-[#9CA3AF]"
            />
          </div>
        </div>

        <div className="mt-6 flex items-center gap-1 border-b border-[#ECEEF2]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-[13px] font-medium transition ${
                tab === t.id ? "border-[#111113] text-[#111113]" : "border-transparent text-[#7B808A] hover:text-[#111113]"
              }`}
            >
              {t.label}
              <span className="ml-1.5 text-[11.5px] text-[#9CA3AF]">{count(t.id)}</span>
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <div className="py-20 text-center text-[13px] text-[#9CA3AF]">
            {loading ? "Loading your files…" : rows.length === 0 ? "No files yet. Attach one in a chat, or ask for a live board." : "No files match."}
          </div>
        ) : (
          <div className="mt-2">
            <div className="grid grid-cols-[minmax(0,1fr)_120px_110px_150px_36px] gap-3 px-3 py-2 text-[11.5px] font-medium text-[#9CA3AF]">
              <span>Name</span>
              <span>Type</span>
              <span>Size</span>
              <span>Added</span>
              <span />
            </div>
            {shown.map((r) => (
              <div
                key={r.key}
                role={r.open ? "button" : undefined}
                tabIndex={r.open ? 0 : undefined}
                onClick={r.open}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && r.open) r.open();
                }}
                className={`group grid grid-cols-[minmax(0,1fr)_120px_110px_150px_36px] items-center gap-3 rounded-xl px-3 py-2 transition hover:bg-[#F6F7F9] ${
                  r.open ? "cursor-pointer" : ""
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <FileTypeIcon type={r.type} size={34} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-[#111113]">{r.name}</span>
                    {(r.where || r.shared) && (
                      <span className="flex items-center gap-1 truncate text-[11.5px] text-[#8A8F98]">
                        {r.whereKind === "folder" && <FolderIcon className="h-3 w-3 shrink-0" />}
                        {r.whereKind === "chat" && <MessageSquare className="h-3 w-3 shrink-0" />}
                        <span className="truncate">{r.where}</span>
                        {r.shared && (
                          <span className="ml-1 inline-flex shrink-0 items-center gap-1 text-[#047857]">
                            <Link2 className="h-3 w-3" />
                            Shared
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </span>
                <span className="truncate text-[12.5px] text-[#52565E]">{fileTypeLabel(r.type)}</span>
                <span className="truncate text-[12.5px] text-[#52565E] tabular-nums">{r.size || "—"}</span>
                <span className="truncate text-[12.5px] text-[#52565E]">{formatWhen(r.when)}</span>
                <span className="flex justify-end">
                  {r.remove && (
                    <button
                      type="button"
                      title="Delete file"
                      onClick={(e) => {
                        e.stopPropagation();
                        r.remove!();
                      }}
                      className="cursor-pointer rounded-lg p-1.5 text-[#9CA3AF] opacity-0 transition group-hover:opacity-100 hover:bg-[#FEF3F2] hover:text-[#B42318]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
