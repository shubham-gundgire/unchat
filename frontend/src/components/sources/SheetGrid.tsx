"use client";

/**
 * The spreadsheet surface of the source editor: Glide Data Grid (MIT), drawn
 * on a canvas so a table of 100,000 rows scrolls as smoothly as one of ten.
 * It knows nothing about saving: it shows the sheet it is given and reports
 * every edit, paste, fill, append and header menu click to its parent.
 */
import "@glideapps/glide-data-grid/dist/index.css";
import React, { useCallback, useMemo, useRef } from "react";
import {
  DataEditor,
  GridCellKind,
  GridColumnIcon,
  type EditListItem,
  type GridCell,
  type GridColumn,
  type GridSelection,
  type Item,
  type Rectangle,
  type Theme,
} from "@glideapps/glide-data-grid";

export type SheetColumn = { key: string; title: string; kind: "number" | "date" | "text"; width: number; added: boolean };
export type CellMark = "edited" | "new" | null;

export type SheetGridProps = {
  columns: SheetColumn[];
  rowCount: number;
  /** Bumped by the parent whenever the data changes, so the grid redraws. */
  version: number;
  cell: (col: number, row: number) => string;
  mark: (col: number, row: number) => CellMark;
  selection: GridSelection;
  onSelectionChange: (s: GridSelection) => void;
  onEdit: (changes: { col: number; row: number; value: string }[]) => void;
  /** A paste that runs past the last row: the parent adds the rows it needs. */
  onPaste: (col: number, row: number, values: readonly (readonly string[])[]) => void;
  onAppendRow: () => void;
  onHeaderMenu: (col: number, at: Rectangle) => void;
  onColumnResize: (col: number, width: number) => void;
  showSearch: boolean;
  onSearchClose: () => void;
};

const THEME: Partial<Theme> = {
  accentColor: "#1D9E57",
  accentFg: "#FFFFFF",
  accentLight: "rgba(29, 158, 87, 0.12)",
  textDark: "#111113",
  textMedium: "#52565E",
  textLight: "#9CA3AF",
  textHeader: "#3A3E45",
  textHeaderSelected: "#FFFFFF",
  bgIconHeader: "#8A8F98",
  fgIconHeader: "#FFFFFF",
  bgCell: "#FFFFFF",
  bgCellMedium: "#FAFAFB",
  bgHeader: "#F6F7F9",
  bgHeaderHasFocus: "#ECEEF2",
  bgHeaderHovered: "#EEF0F3",
  bgSearchResult: "#FFF3BF",
  borderColor: "#E8EAEE",
  horizontalBorderColor: "#EEF0F3",
  headerBottomBorderColor: "#DADDE3",
  drilldownBorder: "#D5D9E0",
  linkColor: "#2563EB",
  cellHorizontalPadding: 10,
  cellVerticalPadding: 4,
  headerFontStyle: "600 12px",
  baseFontStyle: "13px",
  markerFontStyle: "11px",
  fontFamily: 'var(--font-inter), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  editorFontSize: "13px",
  roundingRadius: 6,
};

const EDITED: Partial<Theme> = { bgCell: "#FFF6DB" };
const ADDED: Partial<Theme> = { bgCell: "#EAF7EF" };
const ICON = { number: GridColumnIcon.HeaderNumber, date: GridColumnIcon.HeaderDate, text: GridColumnIcon.HeaderString };

export default function SheetGrid(props: SheetGridProps) {
  const { columns, rowCount, version, cell, mark, onEdit, onPaste, onAppendRow, onHeaderMenu, onColumnResize } = props;
  const portal = useRef<HTMLDivElement>(null);

  // Typing on a selected cell opens its editor with the first key. Keys typed
  // before that editor has focus are dropped by the grid (measured: "777.5"
  // typed quickly became "7.5"), and a second key can even reopen it with only
  // that key. So the keys after the first are held here and added to the editor
  // the moment it has focus.
  const typed = useRef<{ opening: boolean; rest: string; since: number }>({ opening: false, rest: "", since: 0 });
  const onKeyDownCapture = useCallback((e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest?.("textarea, input, [contenteditable=true]")) return;
    const printable = e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey;
    const t = typed.current;
    if (t.opening && Date.now() - t.since > 1500) t.opening = false;
    if (!printable) return;
    if (!t.opening) {
      // This key opens the editor; the grid puts it in. Hold what follows, and
      // add it the instant the editor takes focus, before any later key reaches it.
      typed.current = { opening: true, rest: "", since: Date.now() };
      const done = () => {
        document.removeEventListener("focusin", onFocus, true);
        clearTimeout(timer);
        typed.current = { opening: false, rest: "", since: 0 };
      };
      const onFocus = (ev: FocusEvent) => {
        const area = ev.target as HTMLElement;
        if (!(area instanceof HTMLTextAreaElement) || !area.classList.contains("gdg-input")) return;
        const rest = typed.current.rest;
        done();
        if (!rest) return;
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        setValue?.call(area, area.value + rest);
        area.dispatchEvent(new Event("input", { bubbles: true }));
        area.setSelectionRange(area.value.length, area.value.length);
      };
      const timer = setTimeout(done, 1500);
      document.addEventListener("focusin", onFocus, true);
      return;
    }
    t.rest += e.key;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const gridColumns = useMemo<GridColumn[]>(
    () =>
      columns.map((c) => ({
        id: c.key,
        title: c.title || "(no name)",
        width: c.width,
        icon: ICON[c.kind],
        hasMenu: true,
        themeOverride: c.added ? { bgHeader: "#E3F4EA" } : undefined,
      })),
    [columns]
  );

  const getCellContent = useCallback(
    ([col, row]: Item): GridCell => {
      const value = cell(col, row);
      const m = mark(col, row);
      return {
        kind: GridCellKind.Text,
        data: value,
        displayData: value,
        allowOverlay: true,
        readonly: false,
        contentAlign: columns[col]?.kind === "number" ? "right" : "left",
        themeOverride: m === "edited" ? EDITED : m === "new" ? ADDED : undefined,
      };
    },
    // `version` makes a new function when the data changes, so the grid redraws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cell, mark, columns, version]
  );

  const onCellsEdited = useCallback(
    (list: readonly EditListItem[]) => {
      onEdit(
        list
          .filter((x) => x.value.kind === GridCellKind.Text)
          .map((x) => ({ col: x.location[0], row: x.location[1], value: String((x.value as { data?: unknown }).data ?? "") }))
      );
      return true;
    },
    [onEdit]
  );

  return (
    <div className="relative h-full w-full" onKeyDownCapture={onKeyDownCapture}>
      <DataEditor
        columns={gridColumns}
        rows={rowCount}
        getCellContent={getCellContent}
        onCellsEdited={onCellsEdited}
        onPaste={(target, values) => {
          onPaste(target[0], target[1], values);
          return false;
        }}
        getCellsForSelection={true}
        fillHandle={true}
        rowMarkers={{ kind: "clickable-number", width: 52 }}
        gridSelection={props.selection}
        onGridSelectionChange={props.onSelectionChange}
        trailingRowOptions={{ hint: "New row", sticky: true, tint: true }}
        onRowAppended={() => {
          onAppendRow();
        }}
        onHeaderMenuClick={onHeaderMenu}
        onHeaderContextMenu={(col, e) => {
          e.preventDefault();
          onHeaderMenu(col, e.bounds);
        }}
        onColumnResize={(_, width, col) => onColumnResize(col, width)}
        showSearch={props.showSearch}
        onSearchClose={props.onSearchClose}
        keybindings={{ search: true, downFill: true, rightFill: true }}
        smoothScrollX
        smoothScrollY
        rowHeight={32}
        headerHeight={36}
        theme={THEME}
        width="100%"
        height="100%"
        portalElementRef={portal as React.RefObject<HTMLElement>}
      />
      <div ref={portal} className="fixed top-0 left-0 z-[80]" />
    </div>
  );
}
