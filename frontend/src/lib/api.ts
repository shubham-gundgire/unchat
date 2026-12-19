import { API_URL } from "./auth";
import type { DesignSystem } from "./design-system";
import { APP_NAME } from "./brand";

export type ThemeId = string;

export interface SessionSummary {
  id: string;
  title: string;
  theme_id: ThemeId;
  pinned: boolean;
  file_count?: number;
  folder_count?: number;
  created_at: string;
  updated_at: string;
}

/** Where an uploaded picture is shown from. Its id is random and only its owner is given it. */
export function pictureUrl(sourceId: string): string {
  return `${API_URL}/api/media/picture/${sourceId}`;
}

export interface SourceItem {
  id: string;
  folder_id?: string | null;
  /** The folder a file attached from a folder lives in. */
  folder_name?: string | null;
  name: string;
  kind: "csv" | "document" | "url" | "image";
  table_name?: string | null;
  row_count?: number;
  chunk_count?: number;
  /** Pages, slides or sections a document was read into, and what they are called. */
  page_count?: number;
  unit?: string | null;
  /** Pictures kept from a document. */
  image_count?: number;
  /** Lines of a table file that could not be read. */
  rejected_rows?: number;
  source_url?: string | null;
  size_bytes?: number;
  created_at: string;
}

/** A file that could not be taken in, and why. */
export interface UploadFailure {
  name: string;
  error: string;
}

export interface FolderItem {
  id: string;
  name: string;
  color: string;
  file_count?: number;
  files?: SourceItem[];
  created_at?: string;
}

export interface ToolCallTrace {
  tool: string;
  label: string;
  status: "ok" | "error";
  durationMs: number;
  detail?: string;
}

/** A step the agent has started and not yet finished. */
export interface ToolActivity {
  tool: string;
  detail?: string;
}

/** A file the person added, with where it lives. */
export interface FileItem extends SourceItem {
  mime_type?: string | null;
  session_id?: string | null;
  session_title?: string | null;
  folder_name?: string | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  openui_code?: string | null;
  tool_calls?: ToolCallTrace[];
  theme_id?: ThemeId | null;
  design_system_snapshot?: DesignSystem | null;
  created_at: string;
  /** Rows the interface is bound to (its Query statements), keyed by SQL text. */
  query_results?: Record<string, unknown> | null;
  /** The pictures that came with a message of the person's. */
  attachments?: { id: string; name: string; url: string }[] | null;
  /** True while the answer is still arriving from the model. */
  streaming?: boolean;
  /** The step running right now, while the answer is still arriving. */
  activity?: ToolActivity | null;
  researchPreview?: ResearchPreview;
  /** The page (document or dashboard) this answer opened beside the chat. */
  artifact_id?: string | null;
  artifact?: ArtifactRef | null;
}

/** A page as the chat thread refers to it. */
export interface ArtifactRef {
  id: string;
  kind: "document" | "dashboard" | "presentation";
  title: string;
  subtitle?: string;
  sectionCount?: number;
}

/** One part of a page. Each section is its own OpenUI program. */
export type ResearchLink = { title: string; source: string; url: string };
export type ResearchPreview = {
  type: "offers" | "pages" | "places";
  query: string;
  via: string;
  items: { title: string; source: string; url?: string; image?: string; price?: string }[];
};

export interface ResearchSnapshot {
  nextBatch?: { start?: number; amazonPage?: number; compact?: boolean } | null;
  outing?: { stops: string[]; days: number; listings?: string; videos?: string };
  clips?: (ResearchLink & { image?: string })[];
  unavailable?: string[];
  sharedPlan?: string;
  pictureId?: string;
  pages?: ResearchLink[];
  pagesVia?: string;
  priceUnavailable?: boolean;
  readOnly?: boolean;
  searchId: string;
  kind: string;
  query: string;
  country: string;
  via: string;
  checkedAt: string;
  items: {
    id: string; title: string; detail: string; source: string; price: string;
    amount?: number; rating?: number; image?: string; url?: string; searchUrl?: string;
    group?: string; type?: string; ratingCount?: number; lat?: number; lng?: number;
    hours?: Record<string, string>; openNow?: boolean; website?: string;
    visual?: { match: "similar" | "different" | "unclear"; reason: string };
  }[];
}

export interface ArtifactSection {
  research?: Record<string, ResearchSnapshot>;
  id: string;
  heading: string;
  code: string;
  /** "interrupted": writing stopped before this section was written (a failed turn or a restart). */
  status: "pending" | "ready" | "error" | "interrupted";
  error?: string;
  /** The section draws its own card: no page backdrop behind it. */
  card?: boolean;
}

/** A document or dashboard shown beside the chat, or on its shared link. */
export interface Artifact {
  id: string;
  kind: "document" | "dashboard" | "presentation";
  title: string;
  subtitle?: string;
  /** Whether the person may change the board themselves; the agent decides. */
  editable?: boolean;
  sections: ArtifactSection[];
  design_system_snapshot?: DesignSystem | null;
  query_results?: Record<string, unknown> | null;
  shared?: boolean;
  share_url?: string | null;
  session_id?: string | null;
  updated_at?: string;
  /** The web lookups the board was made from. A board that has some can be refreshed. */
  live_sources?: { tool: string; input: { query: string; limit?: number } }[] | null;
  /** When the board's facts were last looked up. */
  refreshed_at?: string | null;
  /** Whether opening the board refreshes it by itself when it is stale. */
  auto_refresh?: boolean;
  /** What the person has done on the board, per section: {sectionId: {"$name": value}}. */
  state?: Record<string, Record<string, unknown>> | null;
  /** Browser only: the values the assistant set most recently, to apply to the open board. */
  statePush?: { seq: number; state: Record<string, Record<string, unknown>> };
}

// ---------------------------------------------------------------------------
// Board state: what the person has done on a live board
// ---------------------------------------------------------------------------

type BoardState = Record<string, Record<string, unknown>>;
const boardStates = new Map<string, BoardState>();
const boardStateTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** A renderer's state reduced to its named values ($variables), without the renderer's wrappers. */
function plainState(snapshot: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, held] of Object.entries(snapshot || {})) {
    if (!key.startsWith("$")) continue;
    const v = held && typeof held === "object" && !Array.isArray(held) && "value" in (held as object) ? (held as { value: unknown }).value : held;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[key] = v;
    // Lists and records (a board, a hand, a set of picks) are state too.
    else if (v && typeof v === "object") out[key] = v;
  }
  return out;
}

function pushBoardState(artifactId: string) {
  const state = boardStates.get(artifactId);
  if (!state) return;
  fetch(`${API_URL}/api/artifacts/${artifactId}/state`, {
    method: "PUT",
    credentials: "include",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state }),
  }).catch(() => {
    // Saved again on the next change, and sent with the next message in any case.
  });
}

/**
 * Records a section's state as the person changes it and saves it shortly
 * after they stop. The next chat message carries the latest state whether or
 * not the save has happened yet.
 */
export function noteBoardState(artifactId: string, sectionId: string, snapshot: Record<string, unknown>) {
  const next = plainState(snapshot);
  const all = boardStates.get(artifactId) || {};
  const prev = all[sectionId];
  if (prev && JSON.stringify(prev) === JSON.stringify(next)) return;
  boardStates.set(artifactId, { ...all, [sectionId]: next });
  const pending = boardStateTimers.get(artifactId);
  if (pending) clearTimeout(pending);
  boardStateTimers.set(
    artifactId,
    setTimeout(() => {
      boardStateTimers.delete(artifactId);
      pushBoardState(artifactId);
    }, 700)
  );
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    cache: "no-store",
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchSessions(): Promise<SessionSummary[]> {
  const data = await apiFetch<{ sessions: SessionSummary[] }>("/api/sessions");
  return data.sessions;
}

export async function createSession(
  themeId: ThemeId = "",
  title = "New Chat"
): Promise<SessionSummary> {
  const data = await apiFetch<{ session: SessionSummary }>("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ theme_id: themeId, title }),
  });
  return data.session;
}

export async function fetchSessionDetail(sessionId: string): Promise<{
  session: SessionSummary;
  messages: ChatMessage[];
  sources: SourceItem[];
  mountedFolders: FolderItem[];
  /** Files of folders this chat was given one by one. */
  attachedSources: SourceItem[];
}> {
  return apiFetch(`/api/sessions/${sessionId}`);
}

export async function updateSession(
  sessionId: string,
  patch: Partial<{ title: string; theme_id: ThemeId; pinned: boolean }>
): Promise<SessionSummary> {
  const data = await apiFetch<{ session: SessionSummary }>(
    `/api/sessions/${sessionId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }
  );
  return data.session;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await apiFetch(`/api/sessions/${sessionId}`, { method: "DELETE" });
}

/**
 * Give a chat single files from folders (`add`) and take others away
 * (`remove`), in one step. Answers with every such file the chat now has.
 */
export async function setSessionFolderFiles(
  sessionId: string,
  change: { add: string[]; remove: string[] }
): Promise<SourceItem[]> {
  const data = await apiFetch<{ attachedSources: SourceItem[] }>(`/api/sessions/${sessionId}/sources`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  return data.attachedSources;
}

export async function mountFolder(
  sessionId: string,
  folderId: string
): Promise<void> {
  await apiFetch(`/api/sessions/${sessionId}/folders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folderId }),
  });
}

export async function unmountFolder(
  sessionId: string,
  folderId: string
): Promise<void> {
  await apiFetch(`/api/sessions/${sessionId}/folders/${folderId}`, {
    method: "DELETE",
  });
}

export async function fetchFolders(): Promise<FolderItem[]> {
  const data = await apiFetch<{ folders: FolderItem[] }>("/api/folders");
  return data.folders;
}

export async function createFolder(
  name: string,
  color = "sky"
): Promise<FolderItem> {
  const data = await apiFetch<{ folder: FolderItem }>("/api/folders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, color }),
  });
  return data.folder;
}

export async function deleteFolder(folderId: string): Promise<void> {
  await apiFetch(`/api/folders/${folderId}`, { method: "DELETE" });
}

export async function uploadFiles(
  files: File[],
  target: { sessionId?: string; folderId?: string },
  /** Called when some of the files were taken in and others were not. */
  onFailed?: (failed: UploadFailure[]) => void
): Promise<SourceItem[]> {
  const fd = new FormData();
  if (target.sessionId) fd.append("sessionId", target.sessionId);
  if (target.folderId) fd.append("folderId", target.folderId);
  for (const file of files) {
    fd.append("files", file);
  }
  const data = await apiFetch<{ sources: SourceItem[]; failed?: UploadFailure[] }>("/api/files/upload", {
    method: "POST",
    body: fd,
  });
  if (data.failed && data.failed.length > 0) onFailed?.(data.failed);
  return data.sources;
}

export async function ingestUrl(
  url: string,
  target: { sessionId?: string; folderId?: string }
): Promise<SourceItem> {
  const data = await apiFetch<{ source: SourceItem }>("/api/files/url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, ...target }),
  });
  return data.source;
}

export async function fetchFiles(): Promise<FileItem[]> {
  const data = await apiFetch<{ files: FileItem[] }>("/api/files");
  return data.files;
}

export async function deleteSource(sourceId: string): Promise<void> {
  await apiFetch(`/api/files/${sourceId}`, { method: "DELETE" });
}

export type ModelId = "claude-sonnet" | "claude-haiku" | "gemini-flash-lite";

export async function sendChatMessage(
  sessionId: string,
  message: string,
  themeId: ThemeId,
  modelId: ModelId = "claude-sonnet"
): Promise<{
  sessionTitle: string;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
}> {
  return apiFetch(`/api/chat/${sessionId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, themeId, modelId }),
  });
}

export interface ChatTurnResult {
  sessionTitle: string;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  artifact?: Artifact;
}

/** What arrives while a page is being written or changed. */
export interface ArtifactStreamHandlers {
  /** The page exists: its title and headings are known, its sections are still empty. */
  onArtifactStart?: (artifact: Artifact) => void;
  /** More of one section's text (raw model text, see splitPartialAnswer). */
  onArtifactDelta?: (sectionId: string, text: string) => void;
  /** One section is finished. */
  onArtifactSection?: (section: ArtifactSection) => void;
  /** The list of sections changed (one was added, or the outline was corrected). */
  onArtifactSections?: (sections: ArtifactSection[], keep: boolean) => void;
  /** The assistant changed state values on a board: {sectionId: {"$name": value}}. */
  onArtifactState?: (state: Record<string, Record<string, unknown>>) => void;
  /** Rows for one of the page's Query statements are ready. */
  onArtifactData?: (key: string, result: unknown) => void;
}

export interface ChatStreamHandlers {
  /** Continue reading the saved outcome, but stop painting an inactive chat. */
  isCurrent?: () => boolean;
  /** The question was saved; the answer is about to start. */
  onStart?: (e: { userMessage: ChatMessage; sessionTitle: string }) => void;
  /** The chat was given its name (a new chat is named from its first message). */
  onTitle?: (sessionTitle: string) => void;
  /** The answer so far: summary text and the OpenUI program, both possibly partial. */
  onPartial?: (partial: { summary: string; openuiCode: string }) => void;
  onTool?: (trace: ToolCallTrace) => void;
  onResearchPreview?: (preview: ResearchPreview) => void;
  /** A step has started; `onTool` follows when it is done. */
  onToolStart?: (activity: ToolActivity) => void;
  /** Rows for one of the interface's Query statements are ready. */
  onData?: (key: string, result: unknown) => void;
  /** The answer is a page beside the chat. */
  artifact?: ArtifactStreamHandlers;
}

function handleArtifactEvent(h: ArtifactStreamHandlers | undefined, event: string, data: any): boolean {
  if (!event.startsWith("artifact_")) return false;
  if (event === "artifact_start") h?.onArtifactStart?.(data.artifact);
  else if (event === "artifact_delta") h?.onArtifactDelta?.(data.sectionId, data.text || "");
  else if (event === "artifact_section") h?.onArtifactSection?.(data.section);
  else if (event === "artifact_sections") h?.onArtifactSections?.(data.sections, Boolean(data.keep));
  else if (event === "artifact_state") h?.onArtifactState?.(data.state || {});
  else if (event === "artifact_data") h?.onArtifactData?.(data.key, data.result);
  return true;
}

/** Reads a server-sent event stream from a fetch response, one event at a time. */
async function readEventStream(res: Response, handle: (event: string, data: any) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = "message";
      let payload = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) payload += line.slice(5).trim();
      }
      if (!payload) continue;
      let data: any;
      try {
        data = JSON.parse(payload);
      } catch {
        // A frame that is not JSON is ignored; the final "done" frame is what counts.
        continue;
      }
      handle(event, data);
    }
  }
}

/**
 * Splits the raw model text received so far into the summary and the OpenUI
 * program. Both may be unfinished. Only whole lines of the program are passed
 * on, so the renderer never sees half a statement.
 */
export function splitPartialAnswer(raw: string): { summary: string; openuiCode: string } {
  let summary = "";
  const sStart = raw.indexOf("<summary>");
  if (sStart >= 0) {
    const from = sStart + "<summary>".length;
    const sEnd = raw.indexOf("</summary>", from);
    summary = (sEnd >= 0 ? raw.slice(from, sEnd) : raw.slice(from)).replace(/<\/?[a-z]*$/i, "").trim();
  }
  let openuiCode = "";
  const oStart = raw.indexOf("<openui>");
  if (oStart >= 0) {
    const from = oStart + "<openui>".length;
    const oEnd = raw.indexOf("</openui>", from);
    if (oEnd >= 0) {
      openuiCode = raw.slice(from, oEnd).trim();
    } else {
      const body = raw.slice(from);
      const lastBreak = body.lastIndexOf("\n");
      openuiCode = lastBreak >= 0 ? body.slice(0, lastBreak).trim() : "";
    }
  }
  return { summary, openuiCode };
}

/**
 * Sends a chat message and reads the answer as it is written (server-sent
 * events over fetch, so the session cookie is sent). Resolves with the saved
 * turn; the saved message replaces whatever was streamed.
 */
export async function streamChatMessage(
  sessionId: string,
  message: string,
  themeId: ThemeId,
  modelId: ModelId,
  handlers: ChatStreamHandlers,
  boardId?: string | null,
  /** What the chat shows as the person's message, when it is not the text sent. */
  display?: string,
  /** Refresh the open board: the server writes the instruction from the board's saved lookups. */
  refreshBoard?: boolean
): Promise<ChatTurnResult> {
  const res = await fetch(`${API_URL}/api/chat/${sessionId}/messages`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    // The open board's state goes with the message: the assistant reads the board as it is at this moment.
    body: JSON.stringify({ message, display: display && display !== message ? display : undefined, themeId, modelId, boardId: boardId || undefined, refreshBoard: refreshBoard && boardId ? true : undefined, boardState: boardId ? boardStates.get(boardId) : undefined }),
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  let raw = "";
  let result: ChatTurnResult | null = null;
  let failure: string | null = null;

  await readEventStream(res, (event, data) => {
    if (event !== "done" && event !== "error" && handlers.isCurrent && !handlers.isCurrent()) return;
    if (handleArtifactEvent(handlers.artifact, event, data)) return;
    if (event === "start") handlers.onStart?.(data);
    else if (event === "title") handlers.onTitle?.(String(data.sessionTitle || ""));
    else if (event === "delta") {
      raw += data.text || "";
      handlers.onPartial?.(splitPartialAnswer(raw));
    } else if (event === "reset") {
      raw = "";
      handlers.onPartial?.({ summary: "", openuiCode: "" });
    } else if (event === "tool") handlers.onTool?.(data.trace);
    else if (event === "research_preview") handlers.onResearchPreview?.(data.preview);
    else if (event === "tool_start") handlers.onToolStart?.({ tool: data.tool, detail: data.detail });
    else if (event === "data") handlers.onData?.(data.key, data.result);
    else if (event === "done") result = data;
    else if (event === "error") failure = data.error || "Failed to generate AI response";
  });

  if (failure) throw new Error(failure);
  if (!result) throw new Error("The connection closed before the answer finished.");
  return result;
}

// ============================================================================
// Pages beside the chat (documents and dashboards)
// ============================================================================

/** One row of the Files list: a generated document or dashboard, without its sections. */
export interface ArtifactSummary {
  id: string;
  kind: "document" | "dashboard" | "presentation";
  title: string;
  subtitle: string;
  session_id: string | null;
  shared: boolean;
  sectionCount: number;
  created_at: string;
  updated_at: string;
}

export async function fetchArtifacts(): Promise<ArtifactSummary[]> {
  const data = await apiFetch<{ artifacts: ArtifactSummary[] }>("/api/artifacts");
  return data.artifacts;
}

/** One of the person's apps (a board with behaviour), with what is needed to draw its preview. */
export interface AppSummary extends Artifact {
  session_title: string;
  created_at: string;
  updated_at: string;
}

export async function fetchApps(): Promise<AppSummary[]> {
  const data = await apiFetch<{ apps: AppSummary[] }>("/api/artifacts/apps");
  return data.apps;
}

/** A finished app every person can open: drawn on the Apps page as it opens. */
export interface StarterApp {
  id: string;
  name: string;
  blurb: string;
  theme: string;
  preview: Artifact;
}

export async function fetchStarters(): Promise<StarterApp[]> {
  const data = await apiFetch<{ starters: StarterApp[] }>("/api/starters");
  return data.starters;
}

/** Opens the person's own copy of a starter app in a new chat. */
export async function openStarter(id: string): Promise<{ sessionId: string; artifactId: string }> {
  return apiFetch<{ sessionId: string; artifactId: string }>(`/api/starters/${encodeURIComponent(id)}/open`, { method: "POST" });
}

export async function fetchArtifact(id: string): Promise<Artifact> {
  const data = await apiFetch<{ artifact: Artifact }>(`/api/artifacts/${id}`);
  return data.artifact;
}

/**
 * Changes one section of a page (sectionId) or adds one after another
 * (afterId), from a plain instruction. The new section streams in through the
 * handlers; resolves with the saved page.
 */
export async function reviseArtifact(
  id: string,
  body: { instruction: string; sectionId?: string; afterId?: string | null; pointed?: string; modelId?: ModelId },
  handlers: ArtifactStreamHandlers
): Promise<Artifact> {
  const res = await fetch(`${API_URL}/api/artifacts/${id}/revise`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  let saved: Artifact | null = null;
  let failure: string | null = null;
  await readEventStream(res, (event, data) => {
    if (handleArtifactEvent(handlers, event, data)) return;
    if (event === "done") saved = data.artifact;
    else if (event === "error") failure = data.error || "The change could not be made";
  });
  if (failure) throw new Error(failure);
  if (!saved) throw new Error("The connection closed before the change finished.");
  return saved;
}

/** Writes every section of a page that has no content yet. Resolves with the saved page. */
export async function resumeArtifact(id: string, modelId: ModelId, handlers: ArtifactStreamHandlers): Promise<Artifact> {
  const res = await fetch(`${API_URL}/api/artifacts/${id}/resume`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ modelId }),
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  let saved: Artifact | null = null;
  let failure: string | null = null;
  await readEventStream(res, (event, data) => {
    if (handleArtifactEvent(handlers, event, data)) return;
    if (event === "done") saved = data.artifact;
    else if (event === "error") failure = data.error || "The page could not be finished";
  });
  if (failure) throw new Error(failure);
  if (!saved) throw new Error("The connection closed before the page was finished.");
  return saved;
}

export async function deleteArtifactSection(id: string, sectionId: string): Promise<Artifact> {
  const data = await apiFetch<{ artifact: Artifact }>(`/api/artifacts/${id}/sections/${sectionId}`, {
    method: "DELETE",
  });
  return data.artifact;
}

export async function moveArtifactSection(id: string, sectionId: string, direction: "up" | "down"): Promise<Artifact> {
  const data = await apiFetch<{ artifact: Artifact }>(`/api/artifacts/${id}/sections/${sectionId}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ direction }),
  });
  return data.artifact;
}

/** Turns the public link on (true) or off (false). */
export async function setArtifactShared(id: string, shared: boolean): Promise<Artifact> {
  const data = await apiFetch<{ artifact: Artifact }>(`/api/artifacts/${id}/share`, {
    method: shared ? "POST" : "DELETE",
  });
  return data.artifact;
}

/** Runs the page's queries again against the current files. */
/** Whether opening this board refreshes it by itself when its facts are stale. */
export async function setBoardAutoRefresh(id: string, on: boolean): Promise<Artifact> {
  const data = await apiFetch<{ artifact: Artifact }>(`/api/artifacts/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ auto_refresh: on }),
  });
  return data.artifact;
}

export async function refreshArtifact(id: string): Promise<Record<string, unknown>> {
  const data = await apiFetch<{ query_results: Record<string, unknown> }>(`/api/artifacts/${id}/refresh`, {
    method: "POST",
  });
  return data.query_results;
}

/** A page opened by its public link. No sign-in is sent or needed. */
export async function fetchSharedArtifact(token: string): Promise<Artifact> {
  const res = await fetch(`${API_URL}/api/share/${encodeURIComponent(token)}`, { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `This page could not be loaded (${res.status})`);
  return { id: token, ...data.artifact };
}

export async function refreshSharedArtifact(token: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_URL}/api/share/${encodeURIComponent(token)}/refresh`, {
    method: "POST",
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The data could not be refreshed (${res.status})`);
  return data.query_results || {};
}

// ============================================================================
// Design Systems API
// ============================================================================

export async function fetchDesignSystems(): Promise<DesignSystem[]> {
  const data = await apiFetch<{ designSystems: DesignSystem[] }>(
    "/api/design-systems"
  );
  return data.designSystems;
}

export async function createDesignSystem(
  payload: Partial<DesignSystem> & { name: string }
): Promise<DesignSystem> {
  const data = await apiFetch<{ designSystem: DesignSystem }>(
    "/api/design-systems",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return data.designSystem;
}

export async function updateDesignSystem(
  id: string,
  payload: Partial<DesignSystem>
): Promise<DesignSystem> {
  const data = await apiFetch<{ designSystem: DesignSystem }>(
    `/api/design-systems/${id}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  return data.designSystem;
}

export async function deleteDesignSystem(id: string): Promise<void> {
  await apiFetch(`/api/design-systems/${id}`, { method: "DELETE" });
}

export async function uploadDesignAsset(
  file: File
): Promise<{ url: string; filename: string; originalName: string }> {
  const fd = new FormData();
  fd.append("file", file);
  return apiFetch("/api/design-systems/upload-asset", {
    method: "POST",
    body: fd,
  });
}

/**
 * What an app on the board can call by itself through OpenUI's Mutation
 * (`m = Mutation("ai", {...})`, run by a button with @Run(m)). The names match
 * the server's list in services/appTools.js; a failure becomes m.status "error".
 */
export const APP_TOOL_NAMES = ["ai", "web_search", "videos", "places", "place_reviews", "weather", "products", "product", "research", "get_forecast"] as const;

export async function runAppTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`${API_URL}/api/apps/tools/${encodeURIComponent(name)}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ args: args || {} }),
  });
  const data = await res.json().catch(() => ({}));
  // A shared page opened by a visitor: the app's own requests are spent on the owner's account, so they need a sign-in.
  if (res.status === 401) throw new Error(`Sign in to ${APP_NAME} to use this part of the app.`);
  if (!res.ok) throw new Error(data.error || "That did not work. Try again.");
  return data.result;
}

// ---- Editing the tables behind a dashboard ----

export type PageTable = { id: string; name: string; table: string; row_count: number; columns: number; revision: number; used: boolean };
export type EditableTable = {
  source: { id: string; name: string; revision: number; row_count: number; size_bytes: number; folder_id: string | null; chats: number; rejected_rows: number };
  columns: { name: string; type: string }[];
  rows: string[][];
};
export type BrokenFigure = { page_id: string; page: string; error: string };
export type TableSaveResult = {
  source: { id: string; name: string; revision: number; row_count: number; size_bytes: number; rejected_rows: number };
  pages: { id: string; title: string }[];
  refreshed: number;
  broken: BrokenFigure[];
};

/** A refused save: `code` is "stale" (changed elsewhere) or "breaks" (figures would stop working, listed in `broken`). */
export class TableSaveError extends Error {
  code?: "stale" | "breaks";
  broken: BrokenFigure[];
  constructor(message: string, code?: "stale" | "breaks", broken: BrokenFigure[] = []) {
    super(message);
    this.code = code;
    this.broken = broken;
  }
}

export async function fetchPageTables(artifactId: string): Promise<PageTable[]> {
  const data = await apiFetch<{ tables: PageTable[] }>(`/api/artifacts/${artifactId}/tables`);
  return data.tables;
}

export async function fetchEditableTable(sourceId: string): Promise<EditableTable> {
  return apiFetch<EditableTable>(`/api/files/${sourceId}/table`);
}

async function tableWrite(path: string, init: RequestInit): Promise<TableSaveResult> {
  const res = await fetch(`${API_URL}${path}`, { credentials: "include", cache: "no-store", ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new TableSaveError(data.error || `Request failed (${res.status})`, data.code, data.broken || []);
  return data as TableSaveResult;
}

/** Saves the whole table as CSV text. `revision` is the one it was opened at. */
export async function saveEditedTable(sourceId: string, csv: string, revision: number, force = false): Promise<TableSaveResult> {
  return tableWrite(`/api/files/${sourceId}/table?revision=${revision}${force ? "&force=1" : ""}`, {
    method: "PUT",
    headers: { "Content-Type": "text/csv" },
    body: csv,
  });
}

/** Replaces the table with a new CSV or TSV file. */
export async function replaceTableFile(sourceId: string, file: File, revision: number, force = false): Promise<TableSaveResult> {
  const form = new FormData();
  form.append("file", file);
  return tableWrite(`/api/files/${sourceId}/replace?revision=${revision}${force ? "&force=1" : ""}`, { method: "POST", body: form });
}
