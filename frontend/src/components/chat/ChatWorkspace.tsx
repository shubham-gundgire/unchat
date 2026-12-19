"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelLeftOpen, Upload } from "lucide-react";
import type { AuthUser } from "@/lib/auth";
import {
  pictureUrl,
  createFolder,
  createSession,
  deleteFolder,
  deleteSession,
  deleteSource,
  fetchDesignSystems,
  fetchFiles,
  fetchFolders,
  fetchSessionDetail,
  fetchSessions,
  ingestUrl,
  mountFolder,
  streamChatMessage,
  fetchArtifact,
  fetchArtifacts,
  fetchApps,
  fetchStarters,
  openStarter,
  type StarterApp,
  type AppSummary,
  setSessionFolderFiles,
  type ArtifactSummary,
  unmountFolder,
  updateSession,
  uploadFiles,
  type ChatMessage,
  type FileItem,
  type FolderItem,
  type ModelId,
  type SessionSummary,
  type SourceItem,
} from "@/lib/api";
import {
  type DesignSystem,
  type ThemeId,
} from "@/lib/themes";
import { Sidebar } from "./Sidebar";
import { ChatComposer } from "./ChatComposer";
import { MessageFeed } from "./MessageFeed";
import { ArtifactPanel, useArtifactPanel } from "@/components/artifact/ArtifactPanel";
import { FolderFilePicker } from "@/components/chat/FolderFilePicker";
import { FormaLogoBadge } from "@/components/FormaLogo";
import { StarterGrid } from "@/components/chat/StarterGrid";
import { FilesPage } from "@/components/files/FilesPage";
import { AppsPage } from "@/components/files/AppsPage";
import { FoldersPage } from "@/components/files/FoldersPage";
import { SourceEditor, type EditorTable } from "@/components/sources/SourceEditor";
import { useNarrow } from "@/lib/useNarrow";

export function ChatWorkspace({
  user,
  onLogout,
}: {
  user: AuthUser;
  onLogout: () => void;
}) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // On a phone the sidebar starts closed and covers the chat when opened.
  const narrow = useNarrow();
  useEffect(() => {
    if (narrow) setSidebarCollapsed(true);
  }, [narrow]);
  const closeSidebarOnPhone = () => {
    if (narrow) setSidebarCollapsed(true);
  };
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [pages, setPages] = useState<ArtifactSummary[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  // A CSV opened from Files or Folders in the source editor.
  const [tableEditor, setTableEditor] = useState<{ title: string; tables: EditorTable[]; initialId: string } | null>(null);
  // What the main area shows: the chat, or the Apps / Files / Folders page.
  const [view, setView] = useState<"chat" | "files" | "folders" | "apps">("chat");
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [appsLoading, setAppsLoading] = useState(true);
  const [starters, setStarters] = useState<StarterApp[]>([]);
  const [starterError, setStarterError] = useState(false);
  const starterRequest = useRef<Promise<void> | null>(null);
  const [openingStarter, setOpeningStarter] = useState<string | null>(null);
  const [designSystems, setDesignSystems] = useState<DesignSystem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [stagedSources, setStagedSources] = useState<SourceItem[]>([]);
  const [mountedFolders, setMountedFolders] = useState<FolderItem[]>([]);
  // Files of folders this chat was given one by one.
  const [attachedSources, setAttachedSources] = useState<SourceItem[]>([]);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [themeId, setThemeId] = useState<ThemeId>("");
  const [modelId, setModelId] = useState<ModelId>("claude-sonnet");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [toast, setToast] = useState<{ type: "error" | "info"; text: string } | null>(null);

  // The page (document or dashboard) shown beside the chat.
  const panel = useArtifactPanel(
    useCallback((message: string) => setToast({ type: "error", text: message }), [])
  );
  const [writingPage, setWritingPage] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastUserMsgRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((text: string, type: "error" | "info" = "info") => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const refreshPages = useCallback(() => {
    fetchArtifacts().then(setPages).catch(() => {});
  }, []);

  const refreshApps = useCallback(() => {
    fetchApps()
      .then(setApps)
      .catch(() => {})
      .finally(() => setAppsLoading(false));
  }, []);

  // The same gallery is available before a user has created their first app.
  // Coalesce startup and navigation requests, and retry on the next visit.
  const loadStarters = useCallback(() => {
    if (starterRequest.current) return;
    setStarterError(false);
    starterRequest.current = fetchStarters()
      .then((items) => {
        if (!items.length) throw new Error("Empty starter catalog");
        setStarters(items);
      })
      .catch(() => {
        starterRequest.current = null;
        setStarterError(true);
      });
  }, []);

  // The Apps page always shows the apps as they are now (what they remember changes as they are used).
  useEffect(() => {
    if (view === "apps") {
      refreshApps();
      loadStarters();
    }
  }, [view, refreshApps, loadStarters]);
  useEffect(() => {
    refreshApps();
  }, [refreshApps]);
  useEffect(() => {
    loadStarters();
  }, [loadStarters]);

  const refreshFiles = useCallback(() => {
    fetchFiles()
      .then(setFiles)
      .catch(() => {})
      .finally(() => setFilesLoading(false));
  }, []);

  const loadWorkspaceLists = useCallback(async () => {
    const [sessList, folderList, dsList, pageList] = await Promise.all([
      fetchSessions(),
      fetchFolders(),
      fetchDesignSystems(),
      fetchArtifacts(),
    ]);
    setPages(pageList);
    refreshFiles();
    setSessions(sessList);
    setFolders(folderList);
    setDesignSystems(dsList);
    setThemeId((curr) => dsList.some((d) => d.slug === curr || d.id === curr)
      ? curr : dsList[0]?.slug ?? "");
    return sessList;
  }, [refreshFiles]);

  // A previous chat may finish in the background after navigation.
  const conversation = useRef(0);
  const navigation = useRef(0);
  const resetConversation = useCallback(() => {
    conversation.current++;
    navigation.current++;
    setSending(false);
    setWritingPage(false);
    setDraft("");
    panel.clear();
  }, [panel.clear]);

  const loadSession = useCallback(async (id: string) => {
    const ticket = ++navigation.current;
    const detail = await fetchSessionDetail(id);
    if (ticket !== navigation.current) return false;
    resetConversation();
    setView("chat");
    setActiveSessionId(detail.session.id);
    setActiveSession(detail.session);
    setThemeId(detail.session.theme_id || "");
    setMessages(detail.messages);
    setStagedSources(detail.messages.length === 0 ? detail.sources : []);
    setMountedFolders(detail.mountedFolders);
    setAttachedSources(detail.attachedSources || []);
    return true;
  }, [resetConversation]);

  useEffect(() => {
    loadWorkspaceLists().catch((err) => showToast(err.message, "error"));
  }, [loadWorkspaceLists, showToast]);

  // Keep the Files list in step with the open page: a new page, or one just shared.
  // The board on screen travels with each message, so the agent can edit it in place.
  const openBoardRef = useRef<string | null>(null);
  openBoardRef.current = panel.open ? panel.artifact?.id || null : null;
  const openPageKey = `${panel.artifact?.id || ""}:${panel.artifact?.shared ? 1 : 0}:${panel.artifact?.title || ""}`;
  useEffect(() => {
    if (panel.artifact?.id) refreshPages();
  }, [openPageKey, panel.artifact?.id, refreshPages]);

  // A link can open a chat and one of its pages directly: /chat?session=<id>&page=<id>
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (openedFromLink.current) return;
    openedFromLink.current = true;
    const query = new URLSearchParams(window.location.search);
    const sessionFromLink = query.get("session");
    const pageFromLink = query.get("page");
    if (sessionFromLink) {
      loadSession(sessionFromLink).then(loaded => {
        if (loaded && pageFromLink) void panel.show(pageFromLink);
      }).catch(err => showToast(err.message, "error"));
    } else if (pageFromLink) void panel.show(pageFromLink);
  }, [loadSession, showToast, panel]);

  const scrollLatestUserToTenPercent = useCallback(() => {
    window.requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      const userEl = lastUserMsgRef.current;
      if (!container || !userEl) return;
      const targetTop = Math.max(
        0,
        userEl.offsetTop - Math.round(container.clientHeight * 0.1)
      );
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    });
  }, []);

  // Only create a DB session when needed (first file upload or first sent message) — do NOT add blank session to sidebar yet
  const ensureActiveSession = useCallback(async (): Promise<string> => {
    if (activeSessionId) return activeSessionId;
    const ticket = conversation.current;
    const created = await createSession(themeId, "New Chat");
    if (ticket !== conversation.current) throw new Error("Chat changed");
    setActiveSessionId(created.id);
    setActiveSession(created);
    return created.id;
  }, [activeSessionId, themeId]);

  // Clicking "+ New chat" resets to a clean blank chat without adding an empty "New Chat" row to the sidebar
  const handleNewChat = () => {
    setView("chat");
    resetConversation();
    setThemeId(designSystems[0]?.slug ?? "");
    setActiveSessionId(null);
    setActiveSession(null);
    setMessages([]);
    setStagedSources([]);
    setMountedFolders([]);
    setAttachedSources([]);
  };

  const handleChangeTheme = async (nextTheme: ThemeId) => {
    setThemeId(nextTheme);
    if (activeSessionId) {
      try {
        const updated = await updateSession(activeSessionId, {
          theme_id: nextTheme,
        });
        setActiveSession(updated);
        setSessions((prev) =>
          prev.map((s) => (s.id === updated.id ? { ...s, theme_id: nextTheme } : s))
        );
      } catch (err: any) {
        showToast(err.message, "error");
      }
    }
  };

  const handleSendPrompt = useCallback(
    async (textOverride?: string, shownAs?: string, opts?: { refreshBoard?: boolean }) => {
      const prompt = (textOverride ?? draft).trim();
      // A button on a board may send a full instruction while the chat shows one short line.
      const shown = textOverride && shownAs && shownAs.trim() ? shownAs.trim() : prompt;
      if (!prompt || sending || uploading) return;

      const ticket = conversation.current;
      const isCurrent = () => conversation.current === ticket;
      const boardId = openBoardRef.current;
      const reloadBoard = (id: string, clearOnFailure = true) => {
        fetchArtifact(id).then(saved => {
          if (isCurrent() && openBoardRef.current === id) panel.settle(saved);
        }).catch(() => {
          if (clearOnFailure && isCurrent() && openBoardRef.current === id) panel.clear();
        });
      };
      setSending(true);
      if (!textOverride) setDraft("");
      // The pictures just added show above the message at once; the saved message brings the same list.
      const sentPictures = stagedSources
        .filter((s) => s.kind === "image")
        .map((s) => ({ id: s.id, name: s.name, url: pictureUrl(s.id) }));
      setStagedSources([]);

      try {
        const sid = await ensureActiveSession();
        if (!isCurrent()) return;
        const tempId = `temp-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: tempId,
            role: "user",
            content: shown,
            attachments: sentPictures,
            created_at: new Date().toISOString(),
          },
        ]);

        setTimeout(scrollLatestUserToTenPercent, 30);

        // The answer is drawn while the model is still writing it: a
        // placeholder assistant message is updated on every chunk, then
        // replaced by the saved message when the turn is done.
        const liveId = `live-${Date.now()}`;
        const patchLive = (patch: Partial<ChatMessage>) =>
          setMessages((prev) => {
            const has = prev.some((m) => m.id === liveId);
            if (has) return prev.map((m) => (m.id === liveId ? { ...m, ...patch } : m));
            return [
              ...prev,
              {
                id: liveId,
                role: "assistant" as const,
                content: "",
                openui_code: null,
                tool_calls: [],
                theme_id: themeId,
                created_at: new Date().toISOString(),
                streaming: true,
                ...patch,
              },
            ];
          });

        let res;
        // A page this turn opened in the panel, if any.
        let startedPageId: string | null = null;
        try {
          res = await streamChatMessage(sid, prompt, themeId, modelId, {
            isCurrent,
            artifact: {
              ...panel.handlers,
              onArtifactStart: (started) => {
                startedPageId = started.id;
                setWritingPage(true);
                panel.handlers.onArtifactStart?.(started);
                patchLive({
                  content: "",
                  openui_code: null,
                  artifact: { id: started.id, kind: started.kind, title: started.title, subtitle: started.subtitle, sectionCount: started.sections.length },
                });
              },
            },
            onStart: ({ sessionTitle }) =>
              setActiveSession((prev) => (prev && prev.id === sid ? { ...prev, title: sessionTitle } : prev)),
            onTitle: (sessionTitle) => {
              if (!sessionTitle) return;
              setActiveSession((prev) => (prev && prev.id === sid ? { ...prev, title: sessionTitle } : prev));
              setSessions((prev) => prev.map((s) => (s.id === sid ? { ...s, title: sessionTitle } : s)));
            },
            onPartial: ({ summary, openuiCode }) =>
              patchLive({ content: summary, openui_code: openuiCode || null }),
            onData: (key, result) =>
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === liveId
                    ? { ...m, query_results: { ...(m.query_results || {}), [key]: result } }
                    : m
                )
              ),
            onResearchPreview: (researchPreview) => patchLive({ researchPreview }),
            onToolStart: (activity) => patchLive({ activity }),
            onTool: (trace) =>
              setMessages((prev) =>
                prev.some((m) => m.id === liveId)
                  ? prev.map((m) =>
                      m.id === liveId
                        ? { ...m, activity: null, tool_calls: [...(m.tool_calls || []), trace] }
                        : m
                    )
                  : [
                      ...prev,
                      {
                        id: liveId,
                        role: "assistant" as const,
                        content: "",
                        openui_code: null,
                        tool_calls: [trace],
                        theme_id: themeId,
                        created_at: new Date().toISOString(),
                        streaming: true,
                      },
                    ]
              ),
          }, boardId, shown !== prompt ? shown : undefined, opts?.refreshBoard);
        } catch (err) {
          if (!isCurrent()) return;
          setMessages((prev) => prev.filter((m) => m.id !== tempId && m.id !== liveId));
          // The page stays open, showing what was saved and what was not written.
          if (startedPageId) reloadBoard(startedPageId);
          throw err;
        }
        if (!isCurrent()) {
          fetchSessions().then(setSessions).catch(() => {});
          return;
        }
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempId && m.id !== liveId),
          res.userMessage,
          res.assistantMessage,
        ]);
        if (res.artifact) { panel.settle(res.artifact); refreshApps(); }
        // A refresh that changed nothing still moved the board's "updated" time.
        else if (opts?.refreshBoard && boardId) reloadBoard(boardId, false);
        else if (startedPageId) reloadBoard(startedPageId);

        const nowIso = new Date().toISOString();
        setActiveSession((prev) =>
          prev ? { ...prev, title: res.sessionTitle, updated_at: nowIso } : prev
        );

        // Now that the first message is sent, ensure this session appears in Today's sidebar history
        setSessions((prev) => {
          const exists = prev.some((s) => s.id === sid);
          if (exists) {
            return prev.map((s) =>
              s.id === sid
                ? { ...s, title: res.sessionTitle, updated_at: nowIso }
                : s
            );
          }
          return [
            {
              id: sid,
              title: res.sessionTitle,
              theme_id: themeId,
              pinned: false,
              created_at: nowIso,
              updated_at: nowIso,
            },
            ...prev,
          ];
        });
      } catch (err: any) {
        if (!isCurrent()) return;
        if (!textOverride) setDraft(current => current || prompt);
        setStagedSources(current => [...stagedSources, ...current]);
        showToast(err.message || "Failed to send message", "error");
      } finally {
        if (isCurrent()) {
          setSending(false);
          setWritingPage(false);
        } else refreshApps();
        refreshPages();
        refreshFiles();
      }
    },
    [
      refreshApps,
      panel.handlers,
      panel.settle,
      panel.clear,
      draft,
      stagedSources,
      uploading,
      refreshPages,
      refreshFiles,
      sending,
      ensureActiveSession,
      themeId,
      modelId,
      showToast,
      scrollLatestUserToTenPercent,
    ]
  );

  const handleUploadToSession = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const sid = await ensureActiveSession();
      let problem = "";
      const created = await uploadFiles(files, { sessionId: sid }, (failed) => {
        problem = failed.map((f) => f.error).join(" ");
      });
      setStagedSources((prev) => [...prev, ...created]);
      refreshFiles();
      const lost = created.filter((c) => (c.rejected_rows || 0) > 0);
      if (lost.length > 0) {
        problem = `${problem} ${lost.map((c) => `${c.rejected_rows} lines of ${c.name} could not be read and were left out.`).join(" ")}`.trim();
      }
      showToast(
        problem || `Attached ${created.length} file${created.length > 1 ? "s" : ""}`,
        problem ? "error" : "info"
      );
    } catch (err: any) {
      showToast(err.message || "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  };

  const handleAddUrlToSession = async (url: string) => {
    try {
      const sid = await ensureActiveSession();
      const created = await ingestUrl(url, { sessionId: sid });
      setStagedSources((prev) => [...prev, created]);
      showToast(`Imported "${created.name}"`, "info");
    } catch (err: any) {
      showToast(err.message || "Failed to import URL", "error");
      throw err;
    }
  };

  const handleRemoveSource = async (sourceId: string) => {
    try {
      await deleteSource(sourceId);
      setStagedSources((prev) => prev.filter((s) => s.id !== sourceId));
      refreshFiles();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const handleCreateFolder = async (name: string) => {
    try {
      const folder = await createFolder(name);
      setFolders((prev) => [folder, ...prev]);
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    try {
      await deleteFolder(folderId);
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      setMountedFolders((prev) => prev.filter((f) => f.id !== folderId));
      setAttachedSources((prev) => prev.filter((s) => s.folder_id !== folderId));
      refreshFiles();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Deleting from the Files or Folders page: the file leaves every list it is in.
  const handleDeleteFile = async (sourceId: string) => {
    try {
      await deleteSource(sourceId);
      setFiles((prev) => prev.filter((f) => f.id !== sourceId));
      setStagedSources((prev) => prev.filter((s) => s.id !== sourceId));
      setAttachedSources((prev) => prev.filter((s) => s.id !== sourceId));
      setFolders((prev) => prev.map((f) => ({ ...f, files: (f.files || []).filter((x) => x.id !== sourceId) })));
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const handleUploadToFolder = async (folderId: string, files: File[]) => {
    setUploading(true);
    try {
      let problem = "";
      const created = await uploadFiles(files, { folderId }, (failed) => {
        problem = failed.map((f) => f.error).join(" ");
      });
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId
            ? { ...f, files: [...(f.files || []), ...created] }
            : f
        )
      );
      refreshFiles();
      showToast(problem || `Added ${created.length} file${created.length === 1 ? "" : "s"} to the folder`, problem ? "error" : "info");
    } catch (err: any) {
      showToast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const mountedFolderIds = useMemo(
    () => new Set(mountedFolders.map((f) => f.id)),
    [mountedFolders]
  );

  const handleToggleMountFolder = async (folderId: string) => {
    try {
      const sid = await ensureActiveSession();
      if (mountedFolderIds.has(folderId)) {
        await unmountFolder(sid, folderId);
        setMountedFolders((prev) => prev.filter((f) => f.id !== folderId));
      } else {
        await mountFolder(sid, folderId);
        const found = folders.find((f) => f.id === folderId);
        if (found) {
          setMountedFolders((prev) => [...prev, found]);
        }
      }
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const attachedIds = useMemo(() => new Set(attachedSources.map((s) => s.id)), [attachedSources]);

  // The pop-up's button: files are given to the chat and taken away in one step.
  // A failure is shown and passed on, so the pop-up stays open with its ticks.
  const handleSetFolderFiles = async (change: { add: string[]; remove: string[] }) => {
    try {
      const sid = await ensureActiveSession();
      const now = await setSessionFolderFiles(sid, change);
      setAttachedSources(now);
      const added = change.add.length;
      const removed = change.remove.length;
      showToast(
        [added ? `Attached ${added} file${added === 1 ? "" : "s"}` : "", removed ? `${added ? "removed" : "Removed"} ${removed}` : ""]
          .filter(Boolean)
          .join(", "),
        "info"
      );
    } catch (err: any) {
      showToast(err.message || "The files could not be attached", "error");
      throw err;
    }
  };

  const handleDetachFolderFile = (sourceId: string) =>
    handleSetFolderFiles({ add: [], remove: [sourceId] }).catch(() => {});

  // Folders are read again when the pop-up opens, so files added in another tab are there.
  const handleOpenFolderPicker = () => {
    setFolderPickerOpen(true);
    fetchFolders().then(setFolders).catch(() => {});
  };

  const handleTogglePin = async (id: string, pinned: boolean) => {
    try {
      await updateSession(id, { pinned });
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, pinned } : s))
      );
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await deleteSession(id);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      refreshPages();
      if (activeSessionId === id) {
        handleNewChat();
      }
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Opening a file brings up the chat it was written in, then the page beside it.
  // An app opens beside a new, empty chat: use it, or ask for changes, in a clean conversation.
  // It is the same app (same memory), so what is done here is there in its own chat too.
  const handleOpenApp = async (app: AppSummary) => {
    handleNewChat();
    try {
      await panel.show(app.id);
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // A starter opens as the person's own copy, in a new chat of its own.
  const handleOpenStarter = async (starter: StarterApp) => {
    if (openingStarter) return;
    setOpeningStarter(starter.id);
    try {
      const { sessionId, artifactId } = await openStarter(starter.id);
      if (!await loadSession(sessionId)) return;
      fetchSessions().then(setSessions).catch(() => {});
      refreshApps();
      await panel.show(artifactId);
    } catch (err: any) {
      showToast(err.message, "error");
    } finally {
      setOpeningStarter(null);
    }
  };

  const handleOpenPage = async (page: ArtifactSummary) => {
    try {
      if (page.session_id && page.session_id !== activeSessionId && !await loadSession(page.session_id)) return;
      setView("chat");
      await panel.show(page.id);
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const firstName = user.name?.split(" ")[0] || "there";
  const isEmpty = messages.length === 0;

  return (
    <div
      className="relative flex h-screen w-full overflow-hidden bg-white text-[#111113]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const dropped = Array.from(e.dataTransfer.files || []);
        if (dropped.length > 0) handleUploadToSession(dropped);
      }}
    >
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-white/85 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-[#38BDF8] bg-[#F0F9FF] px-12 py-10 text-center">
            <Upload className="h-8 w-8 text-[#0284C7]" />
            <div className="text-[16px] font-semibold text-[#111113]">
              Drop PDFs, CSVs, or text files to attach
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 rounded-full px-4 py-2 text-[12.5px] font-medium shadow-lg ${
            toast.type === "error"
              ? "bg-red-600 text-white"
              : "bg-[#111113] text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Left Sidebar */}
      {narrow && !sidebarCollapsed && (
        <div className="fixed inset-0 z-40 bg-[#111113]/30" onClick={() => setSidebarCollapsed(true)} aria-hidden="true" />
      )}
      <Sidebar
        user={user}
        sessions={sessions}
        activeSessionId={activeSessionId}
        folders={folders}
        fileCount={files.length + pages.length}
        appCount={apps.length}
        view={view}
        onOpenView={(v) => {
          closeSidebarOnPhone();
          setView(v);
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        overlay={narrow}
        onNewChat={() => {
          closeSidebarOnPhone();
          handleNewChat();
        }}
        onSelectSession={(id) => {
          closeSidebarOnPhone();
          loadSession(id).catch((e) => showToast(e.message, "error"));
        }}
        onTogglePinSession={handleTogglePin}
        onDeleteSession={handleDeleteSession}
        onLogout={onLogout}
      />

      {/* Main Canvas Stage — Full-stage soft matte pastel washes on empty state, clean white once chat starts */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {/* Soft matte background: shown only before the first message is sent */}
        {isEmpty && view === "chat" && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          >
            <div
              className="absolute -top-28 -left-24 h-[520px] w-[560px] rounded-full blur-[110px]"
              style={{
                background:
                  "radial-gradient(circle, rgba(165,212,252,0.62) 0%, rgba(255,255,255,0) 72%)",
              }}
            />
            <div
              className="absolute top-[22%] -right-28 h-[440px] w-[520px] rounded-full blur-[110px]"
              style={{
                background:
                  "radial-gradient(circle, rgba(178,238,210,0.58) 0%, rgba(255,255,255,0) 72%)",
              }}
            />
            <div
              className="absolute -bottom-32 left-[30%] h-[380px] w-[620px] rounded-full blur-[120px]"
              style={{
                background:
                  "radial-gradient(circle, rgba(196,222,255,0.52) 0%, rgba(255,255,255,0) 74%)",
              }}
            />
            <div
              className="absolute top-[48%] left-[6%] h-[260px] w-[320px] rounded-full blur-[100px]"
              style={{
                background:
                  "radial-gradient(circle, rgba(250,214,234,0.44) 0%, rgba(255,255,255,0) 72%)",
              }}
            />
            <div className="matte-grain absolute inset-0" />
          </div>
        )}

        {/* Top bar: floats over the content, white at the top and fading out below */}
        {(sidebarCollapsed || (view === "chat" && !isEmpty && activeSession?.title)) && (
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex h-[72px] items-start gap-2 px-4 pt-2.5 sm:px-6 ${
              view === "chat" && isEmpty ? "" : "chat-header-fade"
            }`}
          >
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Open sidebar"
                className="pointer-events-auto cursor-pointer rounded-lg p-1.5 text-[#52565E] transition hover:bg-black/5 hover:text-[#111113]"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            {view === "chat" && !isEmpty && activeSession?.title && (
              <h1 className="truncate pt-1 text-[14px] font-medium tracking-[-0.01em] text-[#111113]">
                {activeSession.title}
              </h1>
            )}
          </div>
        )}

        {view === "apps" ? (
          <AppsPage apps={apps} loading={appsLoading} onOpenApp={handleOpenApp} starters={starters} starterError={starterError} onRetryStarters={loadStarters} openingStarter={openingStarter} onOpenStarter={handleOpenStarter} />
        ) : view === "files" ? (
          <FilesPage
            files={files}
            pages={pages}
            loading={filesLoading}
            onOpenPage={handleOpenPage}
            onOpenChat={(id) => loadSession(id).catch((e) => showToast(e.message, "error"))}
            onDeleteFile={handleDeleteFile}
            onEditTable={(f) => setTableEditor({ title: f.folder_name || f.session_title || "Files", tables: [{ id: f.id, name: f.name }], initialId: f.id })}
          />
        ) : view === "folders" ? (
          <FoldersPage
            folders={folders}
            uploading={uploading}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onUploadToFolder={handleUploadToFolder}
            onDeleteFile={handleDeleteFile}
            onEditTable={(f, all, folderName) => setTableEditor({ title: folderName, tables: all, initialId: f.id })}
          />
        ) : isEmpty ? (
          // Centred when it fits; when it is taller than the screen (a phone) it starts at the
          // top and scrolls, instead of pushing the logo and heading out of reach.
          <div className="relative z-10 flex flex-1 flex-col items-center overflow-y-auto px-4 pt-14 pb-8 sm:py-8">
            <div className="my-auto w-full max-w-[780px] space-y-6">
              <div className="flex flex-col items-center text-center">
                <FormaLogoBadge size="md" animated={false} />
                <h2 className="mt-4 text-[26px] font-medium tracking-[-0.03em] text-[#111113] sm:text-[34px]">
                  What are you looking for, {firstName}?
                </h2>
              </div>

              <ChatComposer
                value={draft}
                onChange={setDraft}
                onSend={() => handleSendPrompt()}
                onUploadFiles={handleUploadToSession}
                onAddUrl={handleAddUrlToSession}
                stagedSources={stagedSources}
                mountedFolders={mountedFolders}
                attachedSources={attachedSources}
                onDetachSource={handleDetachFolderFile}
                onAttachFromFolders={handleOpenFolderPicker}
                onRemoveSource={handleRemoveSource}
                onUnmountFolder={handleToggleMountFolder}
                designSystems={designSystems}
                themeId={themeId}
                onChangeTheme={handleChangeTheme}
                modelId={modelId}
                onChangeModel={setModelId}
                sending={sending}
                uploading={uploading}
              />

              <StarterGrid
                disabled={sending}
                onPick={(starter) => {
                  if (starter.mode === "send") {
                    void handleSendPrompt(starter.prompt);
                    return;
                  }
                  // It needs something of the person's: put it in the box, cursor at the end.
                  setDraft(starter.prompt);
                  window.requestAnimationFrame(() => {
                    const box = document.querySelector<HTMLTextAreaElement>("textarea");
                    if (!box) return;
                    box.focus();
                    box.setSelectionRange(box.value.length, box.value.length);
                  });
                }}
              />
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollContainerRef}
              className="relative z-10 flex-1 overflow-y-auto pt-10"
            >
              <MessageFeed
                messages={messages}
                designSystems={designSystems}
                sending={sending}
                lastUserMsgRef={lastUserMsgRef}
                onFormSubmit={(formPrompt, say) => handleSendPrompt(formPrompt, say)}
                onOpenArtifact={(id) => void panel.show(id)}
                openArtifactId={panel.open ? panel.artifact?.id || null : null}
              />
            </div>

            <div className="relative z-10 shrink-0 bg-transparent px-4 pt-1 pb-3 sm:px-6">
              <div className="mx-auto max-w-[900px]">
                <ChatComposer
                  value={draft}
                  onChange={setDraft}
                  onSend={() => handleSendPrompt()}
                  onUploadFiles={handleUploadToSession}
                  onAddUrl={handleAddUrlToSession}
                  stagedSources={stagedSources}
                  mountedFolders={mountedFolders}
                  attachedSources={attachedSources}
                  onDetachSource={handleDetachFolderFile}
                  onAttachFromFolders={handleOpenFolderPicker}
                  onRemoveSource={handleRemoveSource}
                  onUnmountFolder={handleToggleMountFolder}
                  designSystems={designSystems}
                  themeId={themeId}
                  onChangeTheme={handleChangeTheme}
                  modelId={modelId}
                  onChangeModel={setModelId}
                  sending={sending}
                  uploading={uploading}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {folderPickerOpen && (
        <FolderFilePicker
          folders={folders}
          attachedIds={attachedIds}
          mountedFolderIds={mountedFolderIds}
          onClose={() => setFolderPickerOpen(false)}
          onApply={handleSetFolderFiles}
          onOpenFolders={() => setView("folders")}
        />
      )}

      {/* The page panel belongs to the chat: Files and Folders take the full width. */}
      {panel.open && view === "chat" && (
        <ArtifactPanel
          panel={panel}
          modelId={modelId}
          generating={writingPage}
          onError={(message) => showToast(message, "error")}
          onFollowUp={(formPrompt, say) => handleSendPrompt(formPrompt, say)}
          onRefreshLive={() => handleSendPrompt("Refresh the board", undefined, { refreshBoard: true })}
          chatBusy={sending}
        />
      )}
      {tableEditor && (
        <SourceEditor
          title={tableEditor.title}
          tables={tableEditor.tables}
          initialId={tableEditor.initialId}
          onClose={() => setTableEditor(null)}
          onSaved={() => refreshFiles()}
        />
      )}
    </div>
  );
}
