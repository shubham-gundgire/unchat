"use client";

import React, { useRef, useState } from "react";
import { ChevronRight, Loader2, Plus, Trash2, Upload } from "lucide-react";
import type { FolderItem } from "@/lib/api";
import { FileTypeIcon, FolderGlyph, fileTypeLabel, fileTypeOf, formatBytes, formatWhen } from "./FileTypeIcon";

/** Folders as in a file manager: a grid of folders, then the files inside one. */
export function FoldersPage({
  folders,
  uploading,
  onCreateFolder,
  onDeleteFolder,
  onUploadToFolder,
  onDeleteFile,
  onEditTable,
}: {
  folders: FolderItem[];
  uploading: boolean;
  onCreateFolder: (name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onUploadToFolder: (folderId: string, files: File[]) => Promise<void>;
  onDeleteFile: (id: string) => void;
  /** A CSV opens in the source editor; `all` is every CSV in its folder, shown as sheets. */
  onEditTable: (file: { id: string; name: string }, all: { id: string; name: string }[], folderName: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const folder = folders.find((f) => f.id === openId) || null;
  const files = folder?.files || [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    await onCreateFolder(clean);
    setName("");
    setCreating(false);
  };

  return (
    <div className="animate-page-in relative z-10 flex-1 overflow-y-auto">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".csv,.tsv,.pdf,.docx,.pptx,.txt,.md,.json"
        className="hidden"
        onChange={async (e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = "";
          if (picked.length && folder) await onUploadToFolder(folder.id, picked);
        }}
      />
      <div className="mx-auto w-full max-w-[1180px] px-6 pt-16 pb-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-1.5 text-[24px] font-medium tracking-[-0.03em] text-[#111113]">
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className={folder ? "cursor-pointer text-[#9CA3AF] transition hover:text-[#111113]" : "cursor-default"}
              >
                Folders
              </button>
              {folder && (
                <>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[#C4C8D0]" />
                  <span className="truncate">{folder.name}</span>
                </>
              )}
            </h1>
            <p className="mt-1 text-[13px] text-[#7B808A]">
              {folder
                ? `${files.length} file${files.length === 1 ? "" : "s"}. Attach them to a chat from the + button in the message box.`
                : "Keep files together and attach them to any chat from the + button in the message box."}
            </p>
          </div>

          {folder ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#2A2B30] disabled:opacity-50"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Upload
              </button>
              <button
                type="button"
                title="Delete folder"
                onClick={async () => {
                  await onDeleteFolder(folder.id);
                  setOpenId(null);
                }}
                className="cursor-pointer rounded-xl p-2 text-[#9CA3AF] transition hover:bg-[#FEF3F2] hover:text-[#B42318]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#111113] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#2A2B30]"
            >
              <Plus className="h-4 w-4" />
              New folder
            </button>
          )}
        </div>

        {!folder && (
          <div key="grid" className="animate-page-in mt-8 grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-3">
            {creating && (
              <form onSubmit={submit} className="flex flex-col items-center gap-2 rounded-2xl bg-[#F6F7F9] px-3 py-5">
                <FolderGlyph size={132} />
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => {
                    if (!name.trim()) setCreating(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setCreating(false);
                  }}
                  placeholder="Folder name"
                  className="w-full rounded-lg border border-[#D0D5DD] bg-white px-2 py-1 text-center text-[12.5px] outline-none focus:border-[#111113]"
                />
              </form>
            )}
            {folders.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOpenId(f.id)}
                className="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl px-3 py-5 text-center transition hover:bg-[#F6F7F9]"
              >
                <span className="transition group-hover:-translate-y-0.5">
                  <FolderGlyph size={132} />
                </span>
                <span className="w-full">
                  <span className="block truncate text-[14px] font-medium text-[#111113]">{f.name}</span>
                  <span className="block text-[11.5px] text-[#8A8F98]">
                    {(f.files || []).length} file{(f.files || []).length === 1 ? "" : "s"}
                  </span>
                </span>
              </button>
            ))}
            {folders.length === 0 && !creating && (
              <div className="col-span-full py-20 text-center text-[13px] text-[#9CA3AF]">No folders yet. Create one to keep files together.</div>
            )}
          </div>
        )}

        {folder && (
          <div key={folder.id} className="animate-page-in mt-6">
            {files.length === 0 ? (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-[#D5D9E0] py-16 text-[13px] text-[#7B808A] transition hover:border-[#111113] hover:text-[#111113]"
              >
                <Upload className="h-5 w-5" />
                This folder is empty. Upload CSV, PDF, text or Markdown files.
              </button>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                {files.map((f) => {
                  const type = fileTypeOf(f.name, f.kind);
                  const size = f.kind === "csv" && f.row_count ? `${f.row_count.toLocaleString()} rows` : formatBytes(f.size_bytes);
                  return (
                    <div
                      key={f.id}
                      title={f.kind === "csv" ? `${f.name}\nAdded ${formatWhen(f.created_at)}\nClick to edit` : `${f.name}\nAdded ${formatWhen(f.created_at)}`}
                      role={f.kind === "csv" ? "button" : undefined}
                      tabIndex={f.kind === "csv" ? 0 : undefined}
                      onClick={
                        f.kind === "csv"
                          ? () => onEditTable(f, files.filter((x) => x.kind === "csv").map((x) => ({ id: x.id, name: x.name })), folder?.name || "Folder")
                          : undefined
                      }
                      onKeyDown={(e) => {
                        if (f.kind === "csv" && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onEditTable(f, files.filter((x) => x.kind === "csv").map((x) => ({ id: x.id, name: x.name })), folder?.name || "Folder");
                        }
                      }}
                      className={`group relative flex flex-col items-center gap-2 rounded-2xl px-3 py-5 text-center transition hover:bg-[#F6F7F9] ${f.kind === "csv" ? "cursor-pointer" : ""}`}
                    >
                      <FileTypeIcon type={type} size={96} />
                      <span className="w-full">
                        <span className="block truncate text-[13.5px] font-medium text-[#111113]">{f.name}</span>
                        <span className="block truncate text-[11.5px] text-[#8A8F98]">
                          {fileTypeLabel(type)}
                          {size ? ` · ${size}` : ""}
                        </span>
                      </span>
                      <button
                        type="button"
                        title="Delete file"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFile(f.id);
                        }}
                        className="absolute top-2 right-2 cursor-pointer rounded-lg p-1.5 text-[#9CA3AF] opacity-0 transition group-hover:opacity-100 hover:bg-[#FEF3F2] hover:text-[#B42318]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
