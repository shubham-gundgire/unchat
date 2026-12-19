import React from "react";

/**
 * A document-shaped icon with the file type on a coloured band, in the
 * colours people know each type by (green sheet, red PDF, blue document).
 */
const TYPES: Record<string, { label: string; color: string; tint: string }> = {
  csv: { label: "CSV", color: "#1D9E57", tint: "#E9F7EF" },
  tsv: { label: "TSV", color: "#1D9E57", tint: "#E9F7EF" },
  xlsx: { label: "XLS", color: "#1D9E57", tint: "#E9F7EF" },
  pdf: { label: "PDF", color: "#E5352B", tint: "#FDECEA" },
  doc: { label: "DOC", color: "#2B6FE0", tint: "#EAF1FD" },
  docx: { label: "DOC", color: "#2B6FE0", tint: "#EAF1FD" },
  pptx: { label: "PPT", color: "#D9541E", tint: "#FCEEE7" },
  txt: { label: "TXT", color: "#6B7280", tint: "#F1F2F4" },
  md: { label: "MD", color: "#374151", tint: "#F1F2F4" },
  json: { label: "JSON", color: "#D98A0B", tint: "#FDF4E3" },
  image: { label: "IMG", color: "#8B46E0", tint: "#F2EAFD" },
  url: { label: "WEB", color: "#0E8FB8", tint: "#E6F5FA" },
  board: { label: "LIVE", color: "#111113", tint: "#EFEFF2" },
  dashboard: { label: "DASH", color: "#6D4AE8", tint: "#EFEBFD" },
  presentation: { label: "DECK", color: "#D9541E", tint: "#FCEEE7" },
};

export function fileTypeOf(name: string, kind?: string): string {
  if (kind === "url") return "url";
  if (kind === "image") return "image";
  if (kind === "board" || kind === "dashboard" || kind === "presentation") return kind;
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (TYPES[ext]) return ext;
  return kind === "csv" ? "csv" : "txt";
}

export function fileTypeLabel(type: string): string {
  return (
    {
      csv: "CSV table",
      tsv: "TSV table",
      pptx: "Slides",
      presentation: "Presentation",
      xlsx: "Spreadsheet",
      pdf: "PDF",
      doc: "Document",
      docx: "Document",
      txt: "Text",
      md: "Markdown",
      json: "JSON",
      url: "Web page",
      image: "Picture",
      board: "Live board",
      dashboard: "Dashboard",
    } as Record<string, string>
  )[type] || "File";
}

export function FileTypeIcon({ type, size = 36 }: { type: string; size?: number }) {
  const t = TYPES[type] || TYPES.txt;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M9 4.5A2.5 2.5 0 0 1 11.5 2H24l8 8v25.5a2.5 2.5 0 0 1-2.5 2.5h-18A2.5 2.5 0 0 1 9 35.5v-31Z" fill={t.tint} stroke={t.color} strokeOpacity="0.28" />
      <path d="M24 2l8 8h-5.5A2.5 2.5 0 0 1 24 7.5V2Z" fill={t.color} fillOpacity="0.32" />
      <rect x="3" y="19" width="27" height="12" rx="3" fill={t.color} />
      <text x="16.5" y="27.9" textAnchor="middle" fontSize={t.label.length > 3 ? 7 : 8} fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif" letterSpacing="0.3">
        {t.label}
      </text>
    </svg>
  );
}

export function FolderGlyph({ size = 56, open = false }: { size?: number; open?: boolean }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 64 52" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M4 9a5 5 0 0 1 5-5h14.2a5 5 0 0 1 3.7 1.6L30.5 9H55a5 5 0 0 1 5 5v6H4V9Z" fill="#5AA7F5" />
      <path d={open ? "M2 22a4 4 0 0 1 4-4h52a4 4 0 0 1 4 4l-2.4 22a5 5 0 0 1-5 4.5H9.4a5 5 0 0 1-5-4.5L2 22Z" : "M4 17a4 4 0 0 1 4-4h48a4 4 0 0 1 4 4v26a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V17Z"} fill="url(#fg)" />
      <defs>
        <linearGradient id="fg" x1="32" y1="13" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8CC6FF" />
          <stop offset="1" stopColor="#62AEF8" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function formatBytes(n?: number | string | null): string {
  const v = Number(n || 0);
  if (!v) return "";
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }) +
    ", " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
