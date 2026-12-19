"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Plus,
  Search,
  PanelLeftClose,
  Folder,
  MoreHorizontal,
  Trash2,
  Pin,
  LogOut,
  Files,
  LayoutGrid,
} from "lucide-react";
import { FormaLogoBadge } from "@/components/FormaLogo";
import type { AuthUser } from "@/lib/auth";
import type { FolderItem, SessionSummary } from "@/lib/api";
import { APP_NAME } from "@/lib/brand";

function groupSessionsByDate(sessions: SessionSummary[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDay = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - oneDay;
  const startOf7Days = startOfToday - 7 * oneDay;

  const groups: { label: string; items: SessionSummary[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "7 days", items: [] },
    { label: "Older", items: [] },
  ];

  for (const s of sessions) {
    const ts = new Date(s.updated_at || s.created_at).getTime();
    if (ts >= startOfToday) {
      groups[0].items.push(s);
    } else if (ts >= startOfYesterday) {
      groups[1].items.push(s);
    } else if (ts >= startOf7Days) {
      groups[2].items.push(s);
    } else {
      groups[3].items.push(s);
    }
  }

  return groups.filter((g) => g.items.length > 0);
}

export function Sidebar({
  user,
  sessions,
  activeSessionId,
  folders,
  fileCount,
  appCount = 0,
  view,
  onOpenView,
  collapsed,
  onToggleCollapse,
  onNewChat,
  onSelectSession,
  onTogglePinSession,
  onDeleteSession,
  onLogout,
  overlay = false,
}: {
  user: AuthUser;
  sessions: SessionSummary[];
  activeSessionId: string | null;
  folders: FolderItem[];
  /** Uploaded files plus live boards, for the count beside Files. */
  fileCount: number;
  /** How many apps the person has, once known (0 hides the count). */
  appCount?: number;
  /** What the main area shows now. */
  view: "chat" | "files" | "folders" | "apps";
  onOpenView: (view: "files" | "folders" | "apps") => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onTogglePinSession: (id: string, pinned: boolean) => void;
  onDeleteSession: (id: string) => void;
  onLogout: () => void;
  /** On a phone the sidebar slides in over the chat instead of pushing it aside. */
  overlay?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [openMenuSessionId, setOpenMenuSessionId] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
      const target = e.target as HTMLElement;
      if (!target.closest("[data-session-menu]")) {
        setOpenMenuSessionId(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const q = query.trim().toLowerCase();
  const filteredSessions = sessions.filter((s) =>
    !q ? true : s.title.toLowerCase().includes(q)
  );
  const dateGroups = groupSessionsByDate(filteredSessions);

  return (
    // The width animates; the content keeps its own width so it does not reflow while sliding.
    <aside
      data-sidebar
      aria-hidden={collapsed}
      className={`h-full shrink-0 overflow-hidden bg-[#F8F8FA] text-[#111113] transition-[width,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        collapsed ? "w-0 border-r border-transparent" : "w-[264px] border-r border-[#ECEEF2]"
      } ${overlay ? "fixed inset-y-0 left-0 z-50" : ""} ${overlay && !collapsed ? "shadow-[8px_0_32px_rgba(17,17,19,0.16)]" : ""}`}
    >
      <div
        className={`flex h-full w-[264px] flex-col transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          collapsed ? "pointer-events-none -translate-x-6 opacity-0" : "translate-x-0 opacity-100"
        }`}
      >
      {/* Brand Header (Static gradient border logo + generous spacing before New chat) */}
      <div className="flex items-center justify-between px-4 pt-4 pb-6">
        <div className="flex items-center gap-2.5">
          <FormaLogoBadge size="sm" animated={false} />
          <span className="text-[16px] font-semibold tracking-[-0.02em] text-[#111113]">
            {APP_NAME}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse sidebar"
          className="cursor-pointer rounded-lg p-1.5 text-[#6B7280] transition hover:bg-[#EAECEF] hover:text-[#111113]"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* Black "+ New chat" Button + Clean Search (No command icon) */}
      <div className="space-y-2.5 px-3.5 pb-3.5">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full cursor-pointer items-center justify-start gap-2.5 rounded-xl bg-[#111113] px-3.5 py-2.5 text-[13.5px] font-medium text-white shadow-[0_4px_12px_-4px_rgba(17,17,19,0.35)] transition hover:bg-[#222328]"
        >
          <Plus className="h-4 w-4 stroke-[2]" />
          <span>New chat</span>
        </button>

        <div className="flex items-center gap-2 rounded-xl border border-[#ECEEF2] bg-white px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-full bg-transparent text-[13px] text-[#111113] outline-none placeholder:text-[#9CA3AF]"
          />
        </div>
      </div>

      {/* Primary nav: Apps, Folders and Files each open their own page */}
      <div className="space-y-0.5 px-3 pb-3">
        {(
          [
            { id: "apps", label: "Apps", Icon: LayoutGrid, count: appCount },
            { id: "folders", label: "Folders", Icon: Folder, count: folders.length },
            { id: "files", label: "Files", Icon: Files, count: fileCount },
          ] as const
        ).map(({ id, label, Icon, count }) => (
          <button
            key={id}
            type="button"
            onClick={() => onOpenView(id)}
            className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] font-medium text-[#111113] transition ${
              view === id ? "bg-[#ECEEF2]" : "hover:bg-[#EFEFF3]"
            }`}
          >
            <Icon className="h-4 w-4 text-[#374151]" />
            <span className="flex-1">{label}</span>
            {count > 0 && (
              <span className="rounded-full bg-[#ECEEF2] px-1.5 py-0.5 text-[10.5px] font-medium text-[#52565E]">{count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Horizontal Divider Line (Cortex reference) */}
      <div className="mx-3.5 border-t border-[#E8E9EE]" />

      {/* Date-Grouped Chat History: Today, Yesterday, 7 days, Older */}
      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-3.5">
        {dateGroups.length === 0 ? (
          <p className="px-2 text-[12px] text-[#9CA3AF]">No conversations yet.</p>
        ) : (
          dateGroups.map((group) => (
            <div key={group.label}>
              <div className="mb-1.5 px-2 text-[11px] font-medium text-[#9CA3AF]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((sess) => {
                  const active = sess.id === activeSessionId;
                  const menuOpen = openMenuSessionId === sess.id;

                  return (
                    <div
                      key={sess.id}
                      data-session-menu
                      className={`group relative flex items-center justify-between rounded-xl px-2.5 py-1.5 transition ${
                        active && view === "chat"
                          ? "bg-[#ECEEF2] text-[#111113]"
                          : "text-[#2E3138] hover:bg-[#EFEFF3]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSession(sess.id)}
                        className="min-w-0 flex-1 cursor-pointer truncate text-left text-[13px] font-normal"
                      >
                        {sess.title}
                      </button>

                      {/* Hover 3-dots trigger */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuSessionId(menuOpen ? null : sess.id);
                        }}
                        aria-label="Chat actions"
                        className={`ml-1 shrink-0 cursor-pointer rounded-md p-1 text-[#6B7280] transition hover:bg-[#E2E4E9] hover:text-[#111113] ${
                          menuOpen
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100"
                        }`}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>

                      {/* 3-dots Popover Menu */}
                      {menuOpen && (
                        <div className="absolute top-full right-1 z-50 mt-1 w-32 rounded-xl border border-[#E6E8EC] bg-white p-1 shadow-[0_12px_28px_-8px_rgba(17,17,19,0.18)]">
                          <button
                            type="button"
                            onClick={() => {
                              onTogglePinSession(sess.id, !sess.pinned);
                              setOpenMenuSessionId(null);
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] text-[#374151] hover:bg-[#F5F6F8]"
                          >
                            <Pin className="h-3.5 w-3.5" />
                            <span>{sess.pinned ? "Unpin" : "Pin"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSession(sess.id);
                              setOpenMenuSessionId(null);
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Bottom Profile (No white card box, no horizontal border above it; click opens Logout popover) */}
      <div ref={profileRef} className="relative px-3.5 py-3">
        {profileMenuOpen && (
          <div className="absolute right-3.5 bottom-full left-3.5 z-50 mb-1.5 rounded-xl border border-[#E6E8EC] bg-white p-1.5 shadow-[0_14px_32px_-10px_rgba(17,17,19,0.18)]">
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                onLogout();
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-red-600 transition hover:bg-red-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Log out</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfileMenuOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-[#EFEFF3]"
        >
          {user.avatar_url ? (
            <img
              src={user.avatar_url}
              alt={user.name || user.email}
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111113] text-xs font-semibold text-white">
              {(user.name || user.email)[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium leading-tight text-[#111113]">
              {user.name || "User"}
            </p>
            <p className="truncate text-[11px] text-[#7A7F89]">{user.email}</p>
          </div>
        </button>
      </div>
      </div>
    </aside>
  );
}
