"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Plus,
  Globe,
  ArrowUp,
  Loader2,
  X,
  Folder,
  Paperclip,
  ChevronDown,
  Check,
} from "lucide-react";
import { ThemePicker } from "./ThemePicker";
import { ClaudeIcon, GeminiIcon } from "@/components/BrandIcons";
import type { DesignSystem, ThemeId } from "@/lib/themes";
import { pictureUrl, type FolderItem, type ModelId, type SourceItem } from "@/lib/api";
import { FileTypeIcon, FolderGlyph, fileTypeOf } from "@/components/files/FileTypeIcon";

const MODELS: {
  id: ModelId;
  name: string;
  provider: "claude" | "gemini";
}[] = [
  { id: "claude-sonnet", name: "Claude Sonnet", provider: "claude" },
  { id: "claude-haiku", name: "Claude Haiku", provider: "claude" },
  { id: "gemini-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "gemini" },
];

/** One thing the chat was given: its icon, its name, and a way to take it out. */
function AttachTile({
  name,
  hint,
  removeTitle,
  onRemove,
  picture,
  children,
}: {
  name: string;
  hint: string;
  removeTitle: string;
  onRemove: () => void;
  /** A picture fills the whole tile and shows no name. */
  picture?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      title={hint}
      className={`group relative flex h-[84px] w-[84px] shrink-0 flex-col items-center justify-between rounded-2xl border border-[#E9EBEF] bg-[#F8FAFC] transition hover:border-[#D5D9E0] hover:bg-white ${
        picture ? "" : "px-1.5 pt-2.5 pb-1.5"
      }`}
    >
      <button
        type="button"
        onClick={onRemove}
        title={removeTitle}
        className="absolute -top-1.5 -right-1.5 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-[#E3E5EA] bg-white text-[#52565E] opacity-0 shadow-[0_2px_6px_-2px_rgba(17,17,19,0.25)] transition group-hover:opacity-100 hover:bg-[#111113] hover:text-white focus-visible:opacity-100"
      >
        <X className="h-3 w-3" />
      </button>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture} alt={name} className="h-full w-full rounded-[15px] object-cover" />
      ) : (
        <>
          <span className="flex h-[42px] items-center justify-center">{children}</span>
          <span className="w-full truncate text-center text-[10.5px] font-medium text-[#111113]">{name}</span>
        </>
      )}
    </div>
  );
}

export function ChatComposer({
  value,
  onChange,
  onSend,
  onUploadFiles,
  onAddUrl,
  stagedSources,
  mountedFolders,
  attachedSources,
  onDetachSource,
  onAttachFromFolders,
  onRemoveSource,
  onUnmountFolder,
  designSystems,
  themeId,
  onChangeTheme,
  modelId,
  onChangeModel,
  sending,
  uploading,
}: {
  value: string;
  onChange: (val: string) => void;
  onSend: () => void;
  onUploadFiles: (files: File[]) => void;
  onAddUrl: (url: string) => Promise<void>;
  stagedSources: SourceItem[];
  mountedFolders: FolderItem[];
  /** Files of folders this chat was given one by one. */
  attachedSources: SourceItem[];
  onDetachSource: (id: string) => void;
  onAttachFromFolders: () => void;
  onRemoveSource: (id: string) => void;
  onUnmountFolder: (folderId: string) => void;
  designSystems: DesignSystem[];
  themeId: ThemeId;
  onChangeTheme: (id: ThemeId) => void;
  modelId: ModelId;
  onChangeModel: (id: ModelId) => void;
  sending: boolean;
  uploading: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusOpenDown, setPlusOpenDown] = useState(true);
  const [urlMode, setUrlMode] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [urlLoading, setUrlLoading] = useState(false);

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelOpenDown, setModelOpenDown] = useState(true);

  const activeModel = MODELS.find((m) => m.id === modelId) || MODELS[0];

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
        setUrlMode(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleTogglePlus = () => {
    if (!plusMenuOpen && plusMenuRef.current) {
      const rect = plusMenuRef.current.getBoundingClientRect();
      setPlusOpenDown(window.innerHeight - rect.bottom >= 180);
    }
    setPlusMenuOpen((o) => !o);
    setUrlMode(false);
  };

  const handleToggleModel = () => {
    if (!modelMenuOpen && modelMenuRef.current) {
      const rect = modelMenuRef.current.getBoundingClientRect();
      setModelOpenDown(window.innerHeight - rect.bottom >= 180);
    }
    setModelMenuOpen((o) => !o);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!sending && value.trim()) {
        onSend();
      }
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) return;
    setUrlLoading(true);
    try {
      await onAddUrl(cleaned);
      setUrlInput("");
      setUrlMode(false);
      setPlusMenuOpen(false);
    } finally {
      setUrlLoading(false);
    }
  };

  const hasAttachments = stagedSources.length > 0 || mountedFolders.length > 0 || attachedSources.length > 0;

  return (
    <div className="relative w-full">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".csv,.tsv,.pdf,.docx,.pptx,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length > 0) onUploadFiles(files);
        }}
      />

      {/* Comfortable Sleek Composer Card */}
      <div className="rounded-[22px] border border-[#E4E7EC] bg-white px-4 py-3 shadow-[0_8px_28px_-12px_rgba(17,17,19,0.1)] transition focus-within:border-[#C5CCD6]">
        {/* What the chat was given: one row of square tiles that scrolls sideways */}
        {hasAttachments && (
          <div className="attach-row -mx-1 mb-2 flex items-stretch gap-2 overflow-x-auto pt-2 pr-2 pb-1.5 pl-1">
            {mountedFolders.map((folder) => (
              <AttachTile
                key={`folder-${folder.id}`}
                name={folder.name}
                hint={`${folder.name}\nWhole folder`}
                removeTitle="Remove folder from this chat"
                onRemove={() => onUnmountFolder(folder.id)}
              >
                <FolderGlyph size={40} />
              </AttachTile>
            ))}
            {attachedSources.map((src) => (
              <AttachTile
                key={`attached-${src.id}`}
                name={src.name}
                hint={src.folder_name ? `${src.name}\nFrom the folder ${src.folder_name}` : src.name}
                removeTitle="Remove from this chat (the file stays in its folder)"
                onRemove={() => onDetachSource(src.id)}
                picture={src.kind === "image" ? pictureUrl(src.id) : undefined}
              >
                <FileTypeIcon type={fileTypeOf(src.name, src.kind)} size={38} />
              </AttachTile>
            ))}
            {stagedSources.map((src) => (
              <AttachTile
                key={src.id}
                name={src.name}
                hint={src.name}
                removeTitle="Remove from this chat"
                onRemove={() => onRemoveSource(src.id)}
                picture={src.kind === "image" ? pictureUrl(src.id) : undefined}
              >
                <FileTypeIcon type={fileTypeOf(src.name, src.kind)} size={38} />
              </AttachTile>
            ))}
          </div>
        )}

        {/* Slightly Larger 2-Row Input */}
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            // A screenshot or a copied picture pasted into the box is attached like an uploaded file.
            const pasted = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith("image/"));
            if (pasted.length === 0) return;
            e.preventDefault();
            onUploadFiles(
              pasted.map((f, i) => {
                const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
                const named = f.name && f.name !== "image.png" ? f.name : `Pasted picture ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}${pasted.length > 1 ? ` ${i + 1}` : ""}.${ext}`;
                return new File([f], named, { type: f.type });
              })
            );
          }}
          placeholder="Ask anything, paste a link or attach a photo…"
          className="max-h-36 min-h-[43px] w-full resize-none bg-transparent px-0.5 py-0.5 text-[14.5px] leading-[21px] text-[#111113] outline-none placeholder:text-[#9CA3AF]"
        />

        {/* Bottom Toolbar: [ + ] [ ThemePicker ] [ ModelPicker ] ------- [ ↑ ] */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Single "+" Trigger Popover */}
            <div ref={plusMenuRef} className="relative">
              <button
                type="button"
                onClick={handleTogglePlus}
                disabled={uploading}
                title="Attach files or import web page"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E6E8EC] bg-[#F9FAFB] text-[#374151] transition hover:border-[#D0D5DD] hover:bg-[#F3F4F6] disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </button>

              {plusMenuOpen && (
                <div
                  className={`absolute left-0 z-50 w-[236px] rounded-2xl border border-[#E6E8EC] bg-white p-1.5 shadow-[0_18px_40px_-12px_rgba(17,17,19,0.18)] ${
                    plusOpenDown ? "top-full mt-2" : "bottom-full mb-2"
                  }`}
                >
                  {!urlMode ? (
                    <div className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
                      >
                        <Paperclip className="h-4 w-4 text-[#4B5563]" />
                        <span>Attach file</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          onAttachFromFolders();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
                      >
                        <Folder className="h-4 w-4 text-[#D98A0B]" />
                        <span>Attach from folders</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setUrlMode(true)}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
                      >
                        <Globe className="h-4 w-4 text-[#2563EB]" />
                        <span>Import from web</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleUrlSubmit} className="space-y-2 p-1.5">
                      <input
                        type="url"
                        required
                        autoFocus
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="https://en.wikipedia.org/wiki/..."
                        className="w-full rounded-lg border border-[#D0D5DD] px-2.5 py-1.5 text-[12px] text-[#111113] outline-none focus:border-[#111113]"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setUrlMode(false)}
                          className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#6B7280] hover:bg-[#F3F4F6]"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={urlLoading}
                          className="cursor-pointer rounded-lg bg-[#111113] px-3 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                        >
                          {urlLoading ? "Fetching..." : "Import"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Design System Selector (Auto-flips top/bottom) */}
            {designSystems.length > 0 && <ThemePicker
              designSystems={designSystems}
              value={themeId}
              onChange={onChangeTheme}
            />}

            {/* Model Selector (Official Claude & Gemini icons, auto-flips top/bottom) */}
            <div ref={modelMenuRef} className="relative">
              <button
                type="button"
                onClick={handleToggleModel}
                title={activeModel.name}
                aria-label={`Model: ${activeModel.name}`}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E6E8EC] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111113] shadow-[0_1px_2px_rgba(17,17,19,0.03)] transition hover:border-[#D0D5DD] hover:bg-[#F9FAFB]"
              >
                {activeModel.provider === "claude" ? (
                  <ClaudeIcon className="h-3.5 w-3.5" />
                ) : (
                  <GeminiIcon className="h-3.5 w-3.5" />
                )}
                {/* On a phone the icon names the model; the full name is in the menu. */}
                <span className="hidden sm:inline">{activeModel.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
              </button>

              {modelMenuOpen && (
                <div
                  className={`absolute left-0 z-50 w-[240px] rounded-2xl border border-[#E6E8EC] bg-white p-1.5 shadow-[0_18px_40px_-12px_rgba(17,17,19,0.18)] ${
                    modelOpenDown ? "top-full mt-2" : "bottom-full mb-2"
                  }`}
                >
                  <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#8A8F98]">
                    Models
                  </div>
                  <div className="space-y-0.5">
                    {MODELS.map((m) => {
                      const selected = m.id === modelId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onChangeModel(m.id);
                            setModelMenuOpen(false);
                          }}
                          className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium transition ${
                            selected
                              ? "bg-[#EFF6FF] text-[#111113]"
                              : "text-[#1F2937] hover:bg-[#F7F8FA]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            {m.provider === "claude" ? (
                              <ClaudeIcon className="h-4 w-4 shrink-0" />
                            ) : (
                              <GeminiIcon className="h-4 w-4 shrink-0" />
                            )}
                            <span>{m.name}</span>
                          </span>
                          {selected && (
                            <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Send Button */}
          <button
            type="button"
            onClick={onSend}
            disabled={sending || !value.trim()}
            title="Send message"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#111113] text-white transition hover:bg-[#232429] disabled:cursor-not-allowed disabled:opacity-35"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Footer AI Disclaimer */}
      <p className="mt-2 text-center text-[11px] text-[#9CA3AF]">
        AI can make mistakes. Check important information.
      </p>
    </div>
  );
}
