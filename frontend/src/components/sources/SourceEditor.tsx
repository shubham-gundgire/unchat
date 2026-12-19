"use client";

/**
 * The source editor: the tables behind a dashboard (or one table opened from
 * Files), shown as sheets you can edit like a spreadsheet, or replace with a
 * new file.
 *
 * Every table is edited in memory and saved as a whole. The server tries the
 * dashboards' queries on the new version first: a change that would break
 * figures (a renamed or removed column) is listed and saved only if the person
 * says so. A table changed elsewhere after it was opened is never overwritten.
 */
import dynamic from "next/dynamic";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  Download,
  Loader2,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { CompactSelection, type GridSelection, type Rectangle } from "@glideapps/glide-data-grid";
import {
  fetchEditableTable,
  replaceTableFile,
  saveEditedTable,
  TableSaveError,
  type BrokenFigure,
  type EditableTable,
  type TableSaveResult,
} from "@/lib/api";
import { FileTypeIcon } from "@/components/files/FileTypeIcon";
import type { CellMark, SheetColumn } from "./SheetGrid";

const SheetGrid = dynamic(() => import("./SheetGrid"), {
  ssr: false,
  loading: () => <Centered><Loader2 className="h-5 w-5 animate-spin text-[#9CA3AF]" /></Centered>,
});

export type EditorTable = { id: string; name: string };

type Col = { id: number; orig: number | null; name: string; type: string; width: number };
type Row = { id: number; orig: number | null; cells: string[] };
type Op =
  | { t: "cells"; list: { row: number; col: number; before: string; after: string }[] }
  | { t: "rowsAdd"; at: number; rows: Row[] }
  | { t: "rowsDel"; items: { index: number; row: Row }[] }
  | { t: "colAdd"; at: number; col: Col }
  | { t: "colDel"; at: number; col: Col; values: string[] }
  | { t: "rename"; col: number; before: string; after: string }
  | { t: "batch"; ops: Op[] };

type Sheet = {
  source: EditableTable["source"];
  original: string[][];
  originalNames: string[];
  cols: Col[];
  rows: Row[];
  undo: Op[];
  redo: Op[];
  nextId: number;
};

type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string; tooLarge?: boolean }
  | { kind: "ready"; sheet: Sheet };

const EMPTY_SELECTION: GridSelection = { columns: CompactSelection.empty(), rows: CompactSelection.empty() };

function kindOf(type: string): SheetColumn["kind"] {
  const t = type.toUpperCase();
  if (/INT|DECIMAL|DOUBLE|FLOAT|REAL|NUMERIC/.test(t)) return "number";
  if (/DATE|TIME/.test(t)) return "date";
  return "text";
}

function widthFor(name: string, values: string[]) {
  let longest = name.length + 3;
  for (let i = 0; i < Math.min(values.length, 200); i++) longest = Math.max(longest, values[i].length);
  return Math.max(84, Math.min(320, Math.round(longest * 7.4 + 30)));
}

function makeSheet(data: EditableTable): Sheet {
  const cols: Col[] = data.columns.map((c, i) => ({
    id: i,
    orig: i,
    name: c.name,
    type: c.type,
    width: widthFor(c.name, data.rows.map((r) => r[i] ?? "")),
  }));
  const rows: Row[] = data.rows.map((cells, i) => ({ id: i, orig: i, cells: [...cells] }));
  return {
    source: data.source,
    original: data.rows,
    originalNames: data.columns.map((c) => c.name),
    cols,
    rows,
    undo: [],
    redo: [],
    nextId: Math.max(cols.length, rows.length) + 1,
  };
}

/** CSV as RFC 4180: a field with the separator, a quote, a line break or edge spaces is quoted. */
function toDelimited(sheet: Sheet): string {
  const sep = sheet.source.name.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const field = (v: string) => (v.includes(sep) || /["\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [sheet.cols.map((c) => field(c.name)).join(sep)];
  for (const r of sheet.rows) lines.push(r.cells.map(field).join(sep));
  return lines.join("\n") + "\n";
}

function apply(sheet: Sheet, op: Op, reverse: boolean) {
  const rowIndex = (id: number) => sheet.rows.findIndex((r) => r.id === id);
  const colIndex = (id: number) => sheet.cols.findIndex((c) => c.id === id);
  switch (op.t) {
    case "cells": {
      // Rows are found by id; build the lookup once for big pastes.
      const at = new Map(sheet.rows.map((r, i) => [r.id, i]));
      const colAt = new Map(sheet.cols.map((c, i) => [c.id, i]));
      for (const ch of op.list) {
        const r = at.get(ch.row);
        const c = colAt.get(ch.col);
        if (r === undefined || c === undefined) continue;
        sheet.rows[r].cells[c] = reverse ? ch.before : ch.after;
      }
      break;
    }
    case "rowsAdd":
      if (reverse) sheet.rows.splice(op.at, op.rows.length);
      else sheet.rows.splice(op.at, 0, ...op.rows);
      break;
    case "rowsDel":
      if (reverse) for (const it of op.items) sheet.rows.splice(it.index, 0, it.row);
      else for (let i = op.items.length - 1; i >= 0; i--) sheet.rows.splice(op.items[i].index, 1);
      break;
    case "colAdd":
      if (reverse) {
        sheet.cols.splice(op.at, 1);
        for (const r of sheet.rows) r.cells.splice(op.at, 1);
      } else {
        sheet.cols.splice(op.at, 0, op.col);
        for (const r of sheet.rows) r.cells.splice(op.at, 0, "");
      }
      break;
    case "colDel":
      if (reverse) {
        sheet.cols.splice(op.at, 0, op.col);
        sheet.rows.forEach((r, i) => r.cells.splice(op.at, 0, op.values[i] ?? ""));
      } else {
        sheet.cols.splice(op.at, 1);
        for (const r of sheet.rows) r.cells.splice(op.at, 1);
      }
      break;
    case "rename": {
      const c = colIndex(op.col);
      if (c >= 0) sheet.cols[c].name = reverse ? op.before : op.after;
      break;
    }
    case "batch":
      if (reverse) for (let i = op.ops.length - 1; i >= 0; i--) apply(sheet, op.ops[i], true);
      else for (const o of op.ops) apply(sheet, o, false);
      break;
  }
  void rowIndex;
}

function summarize(sheet: Sheet) {
  let edited = 0;
  let added = 0;
  const colChanged =
    sheet.cols.length !== sheet.originalNames.length ||
    sheet.cols.some((c, i) => c.orig !== i || c.name !== sheet.originalNames[i]);
  let kept = 0;
  for (let ri = 0; ri < sheet.rows.length; ri++) {
    const r = sheet.rows[ri];
    if (r.orig === null) {
      added++;
      continue;
    }
    kept++;
    const o = sheet.original[r.orig];
    for (let ci = 0; ci < sheet.cols.length; ci++) {
      const c = sheet.cols[ci];
      if (c.orig !== null && o[c.orig] !== r.cells[ci]) edited++;
    }
  }
  const removed = sheet.original.length - kept;
  const parts: string[] = [];
  if (edited) parts.push(`${edited.toLocaleString()} ${edited === 1 ? "cell" : "cells"} edited`);
  if (added) parts.push(`${added.toLocaleString()} ${added === 1 ? "row" : "rows"} added`);
  if (removed) parts.push(`${removed.toLocaleString()} ${removed === 1 ? "row" : "rows"} removed`);
  if (colChanged) parts.push("columns changed");
  return { dirty: parts.length > 0, text: parts.join(" · ") };
}

/** Names a save would be refused for, checked before sending. */
function columnProblem(sheet: Sheet): string | null {
  const seen = new Set<string>();
  for (const c of sheet.cols) {
    const n = c.name.trim();
    if (!n) return "Every column needs a name.";
    const k = n.toLowerCase();
    if (seen.has(k)) return `Two columns are called "${n}". Column names must be different.`;
    seen.add(k);
  }
  if (sheet.cols.length === 0) return "The table needs at least one column.";
  if (sheet.rows.length === 0) return "The table needs at least one row.";
  return null;
}

function friendlyError(e: string) {
  return e.replace(/^(Binder|Parser|Conversion|Catalog) Error:\s*/i, "").replace(/Values list "\w+" does not have a column named/i, "No column named");
}

export function SourceEditor({
  title,
  tables,
  initialId,
  onClose,
  onSaved,
  pageId,
}: {
  /** What the tables belong to, shown in the header ("Sales dashboard"). */
  title: string;
  /** The dashboard the editor was opened from, marked in the list of figures a change would break. */
  pageId?: string;
  tables: EditorTable[];
  initialId?: string;
  onClose: () => void;
  /** After a table is saved or replaced: the pages built on it were updated. */
  onSaved: (result: TableSaveResult) => void;
}) {
  const [activeId, setActiveId] = useState(initialId && tables.some((t) => t.id === initialId) ? initialId : tables[0]?.id);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<GridSelection>(EMPTY_SELECTION);
  const [showSearch, setShowSearch] = useState(false);
  const [menu, setMenu] = useState<{ col: number; at: Rectangle } | null>(null);
  const [renaming, setRenaming] = useState<{ col: number; value: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ id: string; broken: BrokenFigure[]; retry: () => void } | null>(null);
  const [stale, setStale] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Saving reads the latest sheets, never the ones a click handler was made with:
  // a table saved a moment ago must not be sent again from an older copy.
  const statusRef = useRef(status);
  statusRef.current = status;
  const bump = () => setVersion((v) => v + 1);

  const load = useCallback(async (id: string) => {
    setStatus((s) => ({ ...s, [id]: { kind: "loading" } }));
    try {
      const data = await fetchEditableTable(id);
      setStatus((s) => ({ ...s, [id]: { kind: "ready", sheet: makeSheet(data) } }));
    } catch (err: any) {
      const message = String(err?.message || "The table could not be opened");
      setStatus((s) => ({ ...s, [id]: { kind: "error", message, tooLarge: /more than the .* the editor opens/.test(message) } }));
    }
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (activeId && !status[activeId]) void load(activeId);
  }, [activeId, status, load]);

  useEffect(() => {
    setSelection(EMPTY_SELECTION);
    setMenu(null);
    setRenaming(null);
    setProblem(null);
  }, [activeId]);

  const current = activeId ? status[activeId] : undefined;
  const sheet = current?.kind === "ready" ? current.sheet : null;

  const summaries = useMemo(() => {
    const out: Record<string, ReturnType<typeof summarize>> = {};
    for (const [id, st] of Object.entries(status)) if (st.kind === "ready") out[id] = summarize(st.sheet);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, version]);
  const dirtyIds = Object.keys(summaries).filter((id) => summaries[id].dirty);

  const run = useCallback(
    (op: Op) => {
      if (!sheet) return;
      apply(sheet, op, false);
      sheet.undo.push(op);
      if (sheet.undo.length > 200) sheet.undo.shift();
      sheet.redo = [];
      setProblem(null);
      bump();
    },
    [sheet]
  );

  const undo = useCallback(() => {
    const op = sheet?.undo.pop();
    if (!sheet || !op) return;
    apply(sheet, op, true);
    sheet.redo.push(op);
    bump();
  }, [sheet]);

  const redo = useCallback(() => {
    const op = sheet?.redo.pop();
    if (!sheet || !op) return;
    apply(sheet, op, false);
    sheet.undo.push(op);
    bump();
  }, [sheet]);

  // ---- Grid callbacks ----

  const columns = useMemo<SheetColumn[]>(
    () =>
      (sheet?.cols || []).map((c) => ({ key: String(c.id), title: c.name, kind: c.orig === null ? "text" : kindOf(c.type), width: c.width, added: c.orig === null })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet, version]
  );

  const cell = useCallback((col: number, row: number) => sheet?.rows[row]?.cells[col] ?? "", [sheet]);
  const mark = useCallback(
    (col: number, row: number): CellMark => {
      if (!sheet) return null;
      const r = sheet.rows[row];
      const c = sheet.cols[col];
      if (!r || !c) return null;
      if (r.orig === null || c.orig === null) return "new";
      return sheet.original[r.orig][c.orig] !== r.cells[col] ? "edited" : null;
    },
    [sheet]
  );

  const onEdit = useCallback(
    (changes: { col: number; row: number; value: string }[]) => {
      if (!sheet) return;
      const list = changes
        .filter((ch) => sheet.rows[ch.row] && sheet.cols[ch.col] && sheet.rows[ch.row].cells[ch.col] !== ch.value)
        .map((ch) => ({ row: sheet.rows[ch.row].id, col: sheet.cols[ch.col].id, before: sheet.rows[ch.row].cells[ch.col], after: ch.value }));
      if (list.length) run({ t: "cells", list });
    },
    [sheet, run]
  );

  const newRow = useCallback((s: Sheet): Row => ({ id: s.nextId++, orig: null, cells: s.cols.map(() => "") }), []);

  const onPaste = useCallback(
    (col: number, row: number, values: readonly (readonly string[])[]) => {
      if (!sheet || values.length === 0) return;
      const ops: Op[] = [];
      const need = row + values.length - sheet.rows.length;
      if (need > 0) {
        const rows = Array.from({ length: need }, () => newRow(sheet));
        ops.push({ t: "rowsAdd", at: sheet.rows.length, rows });
        // Apply now so the cell changes below can find the new rows.
        apply(sheet, ops[0], false);
      }
      const list: { row: number; col: number; before: string; after: string }[] = [];
      values.forEach((line, i) => {
        const r = sheet.rows[row + i];
        line.forEach((v, j) => {
          const c = col + j;
          if (!r || c >= sheet.cols.length || r.cells[c] === v) return;
          list.push({ row: r.id, col: sheet.cols[c].id, before: r.cells[c], after: v });
        });
      });
      if (need > 0) apply(sheet, ops[0], true);
      if (list.length) ops.push({ t: "cells", list });
      if (ops.length) run(ops.length === 1 ? ops[0] : { t: "batch", ops });
    },
    [sheet, run, newRow]
  );

  const addRow = useCallback(() => {
    if (!sheet) return;
    run({ t: "rowsAdd", at: sheet.rows.length, rows: [newRow(sheet)] });
  }, [sheet, run, newRow]);

  const selectedRows = selection.rows.toArray().filter((i) => sheet && i < sheet.rows.length);
  const deleteRows = useCallback(() => {
    if (!sheet || selectedRows.length === 0) return;
    const items = [...selectedRows].sort((a, b) => a - b).map((index) => ({ index, row: sheet.rows[index] }));
    run({ t: "rowsDel", items });
    setSelection(EMPTY_SELECTION);
  }, [sheet, selectedRows, run]);

  const addColumn = useCallback(
    (at: number) => {
      if (!sheet) return;
      const taken = new Set(sheet.cols.map((c) => c.name.toLowerCase()));
      let name = "new_column";
      for (let n = 2; taken.has(name); n++) name = `new_column_${n}`;
      const col: Col = { id: sheet.nextId++, orig: null, name, type: "VARCHAR", width: 140 };
      run({ t: "colAdd", at, col });
      setRenaming({ col: col.id, value: name });
    },
    [sheet, run]
  );

  const deleteColumn = useCallback(
    (at: number) => {
      if (!sheet || sheet.cols.length <= 1) return;
      run({ t: "colDel", at, col: sheet.cols[at], values: sheet.rows.map((r) => r.cells[at]) });
    },
    [sheet, run]
  );

  const commitRename = useCallback(() => {
    if (!sheet || !renaming) return;
    const c = sheet.cols.find((x) => x.id === renaming.col);
    const value = renaming.value.trim();
    setRenaming(null);
    if (!c || !value || value === c.name) return;
    run({ t: "rename", col: c.id, before: c.name, after: value });
  }, [sheet, renaming, run]);

  // ---- Saving ----

  const finishSave = useCallback(
    async (id: string, result: TableSaveResult) => {
      onSaved(result);
      // What was saved is what is open: start clean from it at the new revision.
      setStatus((s) => {
        const st = s[id];
        if (st?.kind !== "ready") return s;
        const fresh = makeSheet({
          source: { ...st.sheet.source, revision: result.source.revision, row_count: result.source.row_count },
          columns: st.sheet.cols.map((c) => ({ name: c.name, type: c.orig === null ? "VARCHAR" : c.type })),
          rows: st.sheet.rows.map((r) => [...r.cells]),
        });
        fresh.cols.forEach((c, i) => (c.width = st.sheet.cols[i]?.width ?? c.width));
        return { ...s, [id]: { kind: "ready", sheet: fresh } };
      });
      bump();
    },
    [onSaved]
  );

  const saveOne = useCallback(
    async (id: string, force: boolean): Promise<"ok" | "stop"> => {
      const st = statusRef.current[id];
      if (st?.kind !== "ready") return "ok";
      const issue = columnProblem(st.sheet);
      if (issue) {
        setActiveId(id);
        setProblem(issue);
        return "stop";
      }
      try {
        const result = await saveEditedTable(id, toDelimited(st.sheet), st.sheet.source.revision, force);
        await finishSave(id, result);
        return "ok";
      } catch (err) {
        if (err instanceof TableSaveError && err.code === "breaks") {
          setActiveId(id);
          setBlocked({
            id,
            broken: err.broken,
            retry: () => {
              setBlocked(null);
              void saveAll(id);
            },
          });
          return "stop";
        }
        if (err instanceof TableSaveError && err.code === "stale") {
          setActiveId(id);
          setStale(err.message);
          return "stop";
        }
        setActiveId(id);
        setProblem((err as Error).message || "The table could not be saved");
        return "stop";
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finishSave]
  );

  const saveAll = useCallback(
    async (forceId?: string) => {
      setSaving(true);
      setProblem(null);
      let saved = 0;
      const pending = Object.entries(statusRef.current)
        .filter(([, st]) => st.kind === "ready" && summarize(st.sheet).dirty)
        .map(([id]) => id);
      try {
        for (const id of pending) {
          const outcome = await saveOne(id, id === forceId);
          if (outcome === "stop") return;
          saved++;
        }
        if (saved) setToast(saved === 1 ? "Saved. The dashboard shows the new data." : `Saved ${saved} tables. The dashboard shows the new data.`);
      } finally {
        setSaving(false);
      }
    },
    [saveOne]
  );

  const replaceWith = useCallback(
    async (file: File, force = false) => {
      if (!sheet || !activeId) return;
      const id = activeId;
      setSaving(true);
      setProblem(null);
      try {
        const result = await replaceTableFile(id, file, sheet.source.revision, force);
        onSaved(result);
        await load(id);
        setToast(`Replaced with ${file.name}. The dashboard shows the new data.`);
      } catch (err) {
        if (err instanceof TableSaveError && err.code === "breaks") {
          setBlocked({ id, broken: err.broken, retry: () => { setBlocked(null); void replaceWith(file, true); } });
        } else if (err instanceof TableSaveError && err.code === "stale") {
          setStale(err.message);
        } else {
          setProblem((err as Error).message || "The file could not be used");
        }
      } finally {
        setSaving(false);
      }
    },
    [sheet, activeId, onSaved, load]
  );

  const download = useCallback(() => {
    if (!sheet) return;
    const blob = new Blob([toDelimited(sheet)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = sheet.source.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, [sheet]);

  const requestClose = useCallback(() => {
    if (dirtyIds.length > 0) setConfirmClose(true);
    else onClose();
  }, [dirtyIds.length, onClose]);

  // Keys: undo and redo outside a cell being typed in, Escape to close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, [contenteditable=true]") !== null);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirtyIds.length && !saving) void saveAll();
      } else if (e.key === "Escape" && !typing && !menu && !showSearch && !blocked) {
        requestClose();
      }
    };
    // Capture: the grid stops Escape and other keys from bubbling.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [undo, redo, dirtyIds.length, saving, saveAll, menu, showSearch, blocked, requestClose]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const summary = activeId ? summaries[activeId] : undefined;
  const busy = saving;

  const body = (
    <div className="fixed inset-0 z-[70] flex items-stretch justify-center bg-[rgb(17_17_19/0.42)] p-4 backdrop-blur-[2px] sm:p-6" role="dialog" aria-modal="true" aria-label="Edit source">
      <div className="flex min-h-0 w-full max-w-[1480px] flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_30px_80px_rgba(17,17,19,0.28)]">
        {/* Header */}
        <header className="flex shrink-0 items-center gap-3 border-b border-[#ECEEF2] px-5 py-3.5">
          <FileTypeIcon type="csv" size={34} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[#111113]">Edit source</div>
            <div className="truncate text-[12px] text-[#7B808A]">
              {title} · {tables.length} {tables.length === 1 ? "table" : "tables"}
              {sheet && sheet.source.chats > 1 ? ` · used in ${sheet.source.chats} chats, changes apply to all` : ""}
            </div>
          </div>
          <button type="button" onClick={download} disabled={!sheet} className={GHOST} title="Download this table as it is now, with unsaved changes">
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={!activeId || busy || current?.kind === "loading"} className={GHOST} title="Replace this table with a new CSV or TSV file">
            <Upload className="h-3.5 w-3.5" />
            Replace file
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (summary?.dirty && !window.confirm("Replacing the file drops your unsaved edits to this table. Continue?")) return;
              void replaceWith(f);
            }}
          />
          <button
            type="button"
            onClick={() => void saveAll()}
            disabled={dirtyIds.length === 0 || busy}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D9E57] px-3 text-[12.5px] font-medium text-white transition hover:bg-[#168449] disabled:cursor-not-allowed disabled:bg-[#C9CDD4]"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {dirtyIds.length > 1 ? `Save ${dirtyIds.length} tables` : "Save changes"}
          </button>
          <button type="button" onClick={requestClose} title="Close" aria-label="Close" className="cursor-pointer rounded-lg p-1.5 text-[#52565E] transition hover:bg-[#F3F4F6] hover:text-[#111113]">
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[#ECEEF2] bg-[#FBFBFC] px-4 py-2">
          <ToolButton onClick={undo} disabled={!sheet?.undo.length} title="Undo (⌘Z)"><Undo2 className="h-3.5 w-3.5" /></ToolButton>
          <ToolButton onClick={redo} disabled={!sheet?.redo.length} title="Redo (⇧⌘Z)"><Redo2 className="h-3.5 w-3.5" /></ToolButton>
          <Divider />
          <ToolButton onClick={addRow} disabled={!sheet} label="Row" title="Add a row at the end"><Plus className="h-3.5 w-3.5" /></ToolButton>
          <ToolButton onClick={() => sheet && addColumn(sheet.cols.length)} disabled={!sheet} label="Column" title="Add a column at the end"><Plus className="h-3.5 w-3.5" /></ToolButton>
          <ToolButton
            onClick={deleteRows}
            disabled={selectedRows.length === 0}
            label={selectedRows.length > 1 ? `Delete ${selectedRows.length} rows` : "Delete row"}
            title="Select rows by their numbers on the left, then delete them"
            danger
          >
            <Trash2 className="h-3.5 w-3.5" />
          </ToolButton>
          <Divider />
          <ToolButton onClick={() => setShowSearch((v) => !v)} disabled={!sheet} label="Find" title="Find in this table (⌘F)"><Search className="h-3.5 w-3.5" /></ToolButton>
          <span className="ml-auto hidden text-[11.5px] text-[#9CA3AF] md:block">
            Double-click a cell to edit · paste from Excel or Sheets · drag the corner to fill
          </span>
        </div>

        {/* Messages */}
        {problem && (
          <Banner tone="error" onClose={() => setProblem(null)}>
            {problem}
          </Banner>
        )}
        {stale && (
          <Banner tone="warn" onClose={() => setStale(null)}>
            {stale}
            <button
              type="button"
              onClick={() => {
                setStale(null);
                if (activeId) void load(activeId);
              }}
              className="ml-2 inline-flex cursor-pointer items-center gap-1 font-medium underline underline-offset-2"
            >
              <RefreshCw className="h-3 w-3" /> Reload, dropping my edits
            </button>
          </Banner>
        )}

        {sheet && sheet.source.rejected_rows > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-b border-[#F5D9A8] bg-[#FFF8EB] px-5 py-2 text-[12.5px] text-[#8A4B08]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {sheet.source.rejected_rows === 1 ? "1 line" : `${sheet.source.rejected_rows.toLocaleString()} lines`} of this file did not fit the table (wrong number of cells) and
            {sheet.source.rejected_rows === 1 ? " is" : " are"} not shown. The dashboard never used {sheet.source.rejected_rows === 1 ? "it" : "them"}; saving leaves {sheet.source.rejected_rows === 1 ? "it" : "them"} out of the file.
          </div>
        )}

        {/* Sheet */}
        <div className="relative min-h-0 flex-1">
          {!current || current.kind === "loading" ? (
            <Centered>
              <span className="inline-flex items-center gap-2 text-[13px] text-[#7B808A]">
                <Loader2 className="h-4 w-4 animate-spin" /> Opening the table
              </span>
            </Centered>
          ) : current.kind === "error" ? (
            <Centered>
              <div className="max-w-[440px] text-center">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FEF3F2] text-[#B42318]">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="text-[14px] font-medium text-[#111113]">{current.tooLarge ? "Too large to edit here" : "This table could not be opened"}</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B707A]">{current.message}</p>
                {current.tooLarge && (
                  <button type="button" onClick={() => fileInput.current?.click()} className={`${GHOST} mt-3`}>
                    <Upload className="h-3.5 w-3.5" /> Replace file
                  </button>
                )}
              </div>
            </Centered>
          ) : (
            <SheetGrid
              columns={columns}
              rowCount={current.sheet.rows.length}
              version={version}
              cell={cell}
              mark={mark}
              selection={selection}
              onSelectionChange={setSelection}
              onEdit={onEdit}
              onPaste={onPaste}
              onAppendRow={addRow}
              onHeaderMenu={(col, at) => setMenu({ col, at })}
              onColumnResize={(col, width) => {
                const c = current.sheet.cols[col];
                if (c) {
                  c.width = width;
                  bump();
                }
              }}
              showSearch={showSearch}
              onSearchClose={() => setShowSearch(false)}
            />
          )}

          {blocked && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 p-6 backdrop-blur-[1px]">
              <div className="w-full max-w-[520px] rounded-2xl border border-[#F5D9A8] bg-white p-5 shadow-[0_18px_50px_rgba(17,17,19,0.18)]">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF4E0] text-[#B45309]">
                    <AlertTriangle className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-[#111113]">
                      {blocked.broken.length} {blocked.broken.length === 1 ? "figure" : "figures"} would stop working
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B707A]">
                      Their queries read something this version no longer has, usually a column you renamed or removed. Saved anyway, those figures keep their last values until you fix them.
                    </p>
                  </div>
                </div>
                <ul className="mt-3 max-h-[180px] space-y-1.5 overflow-y-auto rounded-xl bg-[#F6F7F9] p-3">
                  {blocked.broken
                    .filter((b, i, all) => all.findIndex((x) => x.page_id === b.page_id && x.error === b.error) === i)
                    .map((b, i) => (
                      <li key={i} className="text-[12px] leading-snug text-[#3A3E45]">
                        <span className="font-medium text-[#111113]">{b.page}</span>
                        {pageId && <span className="text-[#8A8F98]">{b.page_id === pageId ? " (this dashboard)" : " (another page)"}</span>}: {friendlyError(b.error)}
                      </li>
                    ))}
                </ul>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setBlocked(null)} className={GHOST}>
                    Go back and fix
                  </button>
                  <button
                    type="button"
                    onClick={blocked.retry}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111113] px-3 text-[12.5px] font-medium text-white transition hover:bg-[#2A2B30]"
                  >
                    Save anyway
                  </button>
                </div>
              </div>
            </div>
          )}

          {confirmClose && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 p-6 backdrop-blur-[1px]">
              <div className="w-full max-w-[400px] rounded-2xl border border-[#E3E5EA] bg-white p-5 shadow-[0_18px_50px_rgba(17,17,19,0.18)]">
                <div className="text-[14px] font-semibold text-[#111113]">Discard unsaved changes?</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B707A]">
                  {dirtyIds.length === 1 ? "One table has" : `${dirtyIds.length} tables have`} changes that are not saved. The dashboard keeps showing the saved data.
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setConfirmClose(false)} className={GHOST}>
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-[#B42318] px-3 text-[12.5px] font-medium text-white transition hover:bg-[#912018]"
                  >
                    Discard
                  </button>
                </div>
              </div>
            </div>
          )}

          {toast && (
            <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#111113] px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_8px_24px_rgba(17,17,19,0.25)]">
                <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                {toast}
              </span>
            </div>
          )}
        </div>

        {/* Sheet tabs and status */}
        <footer className="flex shrink-0 items-center gap-2 border-t border-[#ECEEF2] bg-[#FBFBFC] px-3">
          <div className="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto" role="tablist" aria-label="Tables">
            {tables.map((t) => {
              const active = t.id === activeId;
              const dirty = summaries[t.id]?.dirty;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveId(t.id)}
                  className={`relative -mt-px inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 border-t-2 px-3.5 text-[12.5px] font-medium transition ${
                    active ? "border-[#1D9E57] bg-white text-[#111113]" : "border-transparent text-[#6B707A] hover:bg-white/70 hover:text-[#111113]"
                  }`}
                >
                  <FileTypeIcon type="csv" size={18} />
                  <span className="max-w-[200px] truncate">{t.name}</span>
                  {dirty && <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" title="Unsaved changes" />}
                </button>
              );
            })}
          </div>
          <div className="shrink-0 py-2 text-right text-[11.5px] text-[#8A8F98] tabular-nums">
            {sheet ? (
              <>
                {sheet.rows.length.toLocaleString()} rows · {sheet.cols.length} columns
                {summary?.dirty ? <span className="ml-2 font-medium text-[#B45309]">{summary.text}</span> : <span className="ml-2">Saved</span>}
              </>
            ) : null}
          </div>
        </footer>
      </div>

      {/* Column menu */}
      {menu && sheet && (
        <div className="fixed inset-0 z-[90]" onMouseDown={() => setMenu(null)}>
          <div
            className="absolute w-[210px] rounded-xl border border-[#E3E5EA] bg-white p-1 shadow-[0_12px_32px_rgba(17,17,19,0.16)]"
            style={{ left: Math.min(menu.at.x, window.innerWidth - 220), top: menu.at.y + menu.at.height + 4 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <MenuItem
              onClick={() => {
                const c = sheet.cols[menu.col];
                setMenu(null);
                if (c) setRenaming({ col: c.id, value: c.name });
              }}
            >
              <Pencil className="h-3.5 w-3.5" /> Rename column
            </MenuItem>
            <MenuItem onClick={() => { setMenu(null); addColumn(menu.col); }}>
              <ArrowLeftToLine className="h-3.5 w-3.5" /> Insert column left
            </MenuItem>
            <MenuItem onClick={() => { setMenu(null); addColumn(menu.col + 1); }}>
              <ArrowRightToLine className="h-3.5 w-3.5" /> Insert column right
            </MenuItem>
            <div className="my-1 h-px bg-[#ECEEF2]" />
            <MenuItem danger disabled={sheet.cols.length <= 1} onClick={() => { setMenu(null); deleteColumn(menu.col); }}>
              <Trash2 className="h-3.5 w-3.5" /> Delete column
            </MenuItem>
          </div>
        </div>
      )}

      {/* Rename */}
      {renaming && sheet && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgb(17_17_19/0.2)]" onMouseDown={commitRename}>
          <form
            className="w-[360px] rounded-2xl border border-[#E3E5EA] bg-white p-4 shadow-[0_18px_50px_rgba(17,17,19,0.2)]"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              commitRename();
            }}
          >
            <label className="text-[13px] font-semibold text-[#111113]" htmlFor="col-name">Column name</label>
            <input
              id="col-name"
              autoFocus
              value={renaming.value}
              onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setRenaming(null);
                }
              }}
              className="mt-2 h-9 w-full rounded-lg border border-[#D5D9E0] px-3 text-[13px] text-[#111113] outline-none focus:border-[#1D9E57] focus:ring-2 focus:ring-[#1D9E57]/20"
            />
            <p className="mt-2 text-[11.5px] leading-relaxed text-[#8A8F98]">
              A dashboard that reads this column by its old name stops updating it. You are told before saving.
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setRenaming(null)} className={GHOST}>Cancel</button>
              <button type="submit" className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-[#111113] px-3 text-[12.5px] font-medium text-white hover:bg-[#2A2B30]">
                Rename
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  return createPortal(body, document.body);
}

const GHOST =
  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E3E5EA] bg-white px-2.5 text-[12.5px] font-medium text-[#3A3E45] transition hover:bg-[#F6F7F9] hover:text-[#111113] disabled:cursor-not-allowed disabled:opacity-45";

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full w-full items-center justify-center p-6">{children}</div>;
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-[#E3E5EA]" />;
}

function ToolButton({ children, label, title, onClick, disabled, danger }: { children: React.ReactNode; label?: string; title: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={label || title}
      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? "text-[#B42318] hover:bg-[#FEF3F2]" : "text-[#3A3E45] hover:bg-[#ECEEF2] hover:text-[#111113]"
      }`}
    >
      {children}
      {label}
    </button>
  );
}

function MenuItem({ children, onClick, danger, disabled }: { children: React.ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? "text-[#B42318] hover:bg-[#FEF3F2]" : "text-[#3A3E45] hover:bg-[#F3F4F6] hover:text-[#111113]"
      }`}
    >
      {children}
    </button>
  );
}

function Banner({ tone, children, onClose }: { tone: "error" | "warn"; children: React.ReactNode; onClose: () => void }) {
  return (
    <div
      className={`flex shrink-0 items-center gap-2 border-b px-5 py-2 text-[12.5px] ${
        tone === "error" ? "border-[#FAD7D3] bg-[#FEF3F2] text-[#912018]" : "border-[#F5D9A8] bg-[#FFF8EB] text-[#8A4B08]"
      }`}
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
