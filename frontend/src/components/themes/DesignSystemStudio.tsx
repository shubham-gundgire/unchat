"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Save,
  Trash2,
  Upload,
  Download,
  Palette,
  Type,
  Layers,
  Sparkles,
  Image as ImageIcon,
  FileJson,
  Check,
  X,
  Eye,
} from "lucide-react";
import {
  fetchDesignSystems,
  createDesignSystem,
  updateDesignSystem,
  deleteDesignSystem,
  uploadDesignAsset,
} from "@/lib/api";
import {
  type DesignSystem,
  FALLBACK_DESIGN_SYSTEM,
  resolveDesignSystem,
  parseColorToHex,
  hexToRgbTriplet,
  loadDesignSystemFonts,
} from "@/lib/design-system";
import { ThemedOpenUIRenderer } from "@/lib/openui-library";

type EditorTab = "vibe" | "colors" | "typography" | "shape" | "gradients" | "assets";

// Shown when a design system has no reference composition of its own: only
// the token names every design system is expected to carry.
const PREVIEW_OPENUI_CODE = `root = Stack([card])
card = Box([Txt("Live preview", "block text-h3 font-medium text-base-black"), Txt("Your tokens, applied to a card.", "block text-body-4 text-surface-content-muted"), tiles, Box([Txt("Primary action", "text-sub-5 font-medium text-base-white leading-none")], "inline-flex items-center justify-center h-10 px-5 rounded-pill bg-base-black")], "w-full max-w-card rounded-xl bg-surface-subtle p-4 flex flex-col gap-3 font-sans")
tiles = Box([Box([Txt("Revenue", "text-sub-6 text-surface-content-muted"), Txt("$32.4M", "text-h3 font-medium text-base-black")], "bg-base-white rounded-lg p-3 flex flex-col gap-1"), Box([Txt("Growth", "text-sub-6 text-surface-content-muted"), Txt("+12%", "text-h3 font-medium text-status-success")], "bg-base-white rounded-lg p-3 flex flex-col gap-1")], "grid grid-cols-2 gap-3")`;

function createBlankDesignSystem(): Omit<DesignSystem, "id" | "slug"> {
  return {
    name: "Untitled Design System",
    version: "1.0.0",
    description: "Custom theme for OpenUI generation.",
    notes:
      "Describe the vibe, dark/light canvas polarity, typography voice, elevation rules, and brand accent guidelines here.",
    fontLinks: [
      {
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;900&display=swap",
        family: "Inter",
      },
    ],
    tokens: {
      fonts: {
        sans: "Inter, sans-serif",
        display: "Inter, sans-serif",
        body: "Inter, sans-serif",
      },
      colors: {
        "surface-base": "255 255 255",
        "surface-elevated": "248 250 252",
        "surface-overlay": "241 245 249",
        "surface-high": "226 232 240",
        "surface-content": "17 17 19",
        "base-white-focus": "55 65 81",
        "base-neutral": "109 109 109",
        "base-neutral-content-2": "100 116 139",
        "brand-primary": "37 99 235",
        "brand-secondary": "124 58 237",
        "status-success": "22 163 74",
        "status-error": "220 38 38",
        "status-warning": "217 119 6",
        "status-info": "37 99 235",
        "border-default": "226 232 240",
        "border-subtle": "241 245 249",
        "border-strong": "203 213 225",
      },
      radius: {
        sm: "4px",
        md: "8px",
        lg: "12px",
        xl: "16px",
        "2xl": "24px",
        pill: "999px",
      },
      shadows: {
        sm: "0 1px 3px 0 rgb(0 0 0 / 0.08)",
        md: "0 4px 12px -2px rgb(0 0 0 / 0.1)",
        primary: "0 8px 20px -6px rgb(37 99 235 / 0.25)",
      },
      spacing: {
        "1": "4px",
        "2": "8px",
        "3": "12px",
        "4": "16px",
        "6": "24px",
      },
      fontSize: {
        h1: "32px",
        h2: "24px",
        h3: "20px",
        h4: "18px",
        h5: "16px",
        "body-5": "14px",
        "body-6": "12px",
      },
      fontWeight: {
        regular: "400",
        semibold: "600",
        bold: "700",
        black: "900",
      },
      borderWeight: {
        sm: "1px",
        md: "2px",
        lg: "3px",
      },
      gradients: {
        "gradient-horiz":
          "linear-gradient(90deg, rgb(37 99 235) 0%, rgb(124 58 237) 100%)",
        "gradient-horiz-1":
          "linear-gradient(90deg, rgb(37 99 235) 0%, rgb(124 58 237) 100%)",
      },
      backgroundImages: {},
      icons: {},
    },
    teamColors: {},
    competitions: {},
  };
}

export function DesignSystemStudio() {
  const router = useRouter();
  const [systems, setSystems] = useState<DesignSystem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DesignSystem | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("vibe");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState("");
  const [showPreview, setShowPreview] = useState(true);
  const [toast, setToast] = useState<{ text: string; type: "ok" | "err" } | null>(null);

  const [newTokenKey, setNewTokenKey] = useState("");
  const [newTokenVal, setNewTokenVal] = useState("");
  const [newAssetKey, setNewAssetKey] = useState("");
  const [newAssetUrl, setNewAssetUrl] = useState("");
  const [newAssetBucket, setNewAssetBucket] = useState<"backgroundImages" | "icons">("backgroundImages");
  const assetFileInputRef = useRef<HTMLInputElement>(null);

  const notify = (text: string, type: "ok" | "err" = "ok") => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    let active = true;
    fetchDesignSystems()
      .then((list) => {
        if (!active) return;
        const resolvedList = list.length > 0 ? list : [FALLBACK_DESIGN_SYSTEM];
        setSystems(resolvedList);
        setSelectedId(resolvedList[0].id);
        setDraft(structuredClone(resolvedList[0]));
      })
      .catch((err) => {
        notify(err.message || "Failed to load design systems", "err");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (draft?.fontLinks) {
      loadDesignSystemFonts(draft.fontLinks);
    }
  }, [draft?.fontLinks]);

  const selectSystem = (ds: DesignSystem) => {
    setSelectedId(ds.id);
    setDraft(structuredClone(ds));
    setNewTokenKey("");
    setNewTokenVal("");
  };

  const handleCreateNew = async () => {
    try {
      const created = await createDesignSystem(createBlankDesignSystem());
      setSystems((prev) => [...prev, created]);
      selectSystem(created);
      setActiveTab("vibe");
      notify(`Created "${created.name}"`);
    } catch (err: any) {
      notify(err.message || "Failed to create design system", "err");
    }
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const updated = await updateDesignSystem(draft.id, draft);
      setSystems((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setDraft(structuredClone(updated));
      notify(`Saved "${updated.name}"`);
    } catch (err: any) {
      notify(err.message || "Failed to save", "err");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft) return;
    if (!confirm(`Delete "${draft.name}"? Past chat messages using it will stay intact via snapshots.`)) {
      return;
    }
    try {
      await deleteDesignSystem(draft.id);
      const remaining = systems.filter((s) => s.id !== draft.id);
      setSystems(remaining);
      if (remaining[0]) {
        selectSystem(remaining[0]);
      } else {
        setDraft(null);
      }
      notify("Design system deleted");
    } catch (err: any) {
      notify(err.message || "Could not delete design system", "err");
    }
  };

  const handleImportJson = async () => {
    try {
      const parsed = JSON.parse(importJsonText);
      if (!parsed || typeof parsed !== "object" || !parsed.name) {
        throw new Error('JSON must include a "name" field');
      }
      const created = await createDesignSystem(parsed);
      setSystems((prev) => [...prev, created]);
      selectSystem(created);
      setShowImportModal(false);
      setImportJsonText("");
      notify(`Imported "${created.name}"`);
    } catch (err: any) {
      notify(err.message || "Invalid JSON", "err");
    }
  };

  const handleExportJson = () => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draft.slug || "design-system"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateTokenEntry = (
    bucket: keyof DesignSystem["tokens"],
    key: string,
    value: string
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tokens: {
          ...prev.tokens,
          [bucket]: {
            ...(prev.tokens[bucket] || {}),
            [key]: value,
          },
        },
      };
    });
  };

  const deleteTokenEntry = (bucket: keyof DesignSystem["tokens"], key: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const copy: Record<string, unknown> = { ...(prev.tokens[bucket] || {}) };
      delete copy[key];
      return {
        ...prev,
        tokens: {
          ...prev.tokens,
          [bucket]: copy,
        },
      };
    });
  };

  const handleAssetFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !draft) return;
    setUploadingAsset(true);
    try {
      const res = await uploadDesignAsset(file);
      const key =
        newAssetKey.trim() ||
        file.name
          .replace(/\.[^.]+$/, "")
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-");
      updateTokenEntry(newAssetBucket, key, res.url);
      setNewAssetKey("");
      setNewAssetUrl("");
      notify(`Uploaded asset "${key}"`);
    } catch (err: any) {
      notify(err.message || "Asset upload failed", "err");
    } finally {
      setUploadingAsset(false);
    }
  };

  const resolvedPreview = useMemo(
    () => (draft ? resolveDesignSystem(draft) : null),
    [draft]
  );

  const TABS: { id: EditorTab; label: string; icon: React.ReactNode }[] = [
    { id: "vibe", label: "Overview & Vibe", icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: "colors", label: "Colors", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "typography", label: "Typography", icon: <Type className="h-3.5 w-3.5" /> },
    { id: "shape", label: "Radius, Shadows & Spacing", icon: <Layers className="h-3.5 w-3.5" /> },
    { id: "gradients", label: "Gradients", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "assets", label: "Assets & Icons", icon: <ImageIcon className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#FAFAFB] text-[#111113]">
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 rounded-full px-4 py-2 text-[12.5px] font-medium shadow-lg ${
            toast.type === "err" ? "bg-red-600 text-white" : "bg-[#111113] text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#ECEEF2] bg-white px-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push("/chat")}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Chat</span>
          </button>
          <div className="h-4 w-px bg-[#E5E7EB]" />
          <h1 className="text-[15px] font-semibold tracking-[-0.015em]">
            Design System Studio
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition ${
              showPreview
                ? "border-[#111113] bg-[#111113] text-white"
                : "border-[#E5E7EB] bg-white text-[#52565E] hover:bg-[#F5F6F8]"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Live Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
          >
            <FileJson className="h-3.5 w-3.5" />
            <span>Import JSON</span>
          </button>
          {draft && (
            <>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111113] transition hover:bg-[#F5F6F8]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-[#27272A] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? "Saving..." : "Save Changes"}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left List of Design Systems */}
        <aside className="flex w-[250px] shrink-0 flex-col border-r border-[#ECEEF2] bg-white p-3.5">
          <button
            type="button"
            onClick={handleCreateNew}
            className="mb-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#111113] px-3 py-2.5 text-[13px] font-medium text-white transition hover:bg-[#27272A]"
          >
            <Plus className="h-4 w-4" />
            <span>New Design System</span>
          </button>

          <div className="flex-1 space-y-1.5 overflow-y-auto">
            {loading ? (
              <div className="px-2 py-4 text-[12.5px] text-[#8A8F98]">Loading...</div>
            ) : (
              systems.map((sys) => {
                const res = resolveDesignSystem(sys);
                const active = sys.id === selectedId;
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => selectSystem(sys)}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? "bg-[#F3F4F6] ring-1 ring-[#D1D5DB]"
                        : "hover:bg-[#F8F9FA]"
                    }`}
                  >
                    <span className="flex shrink-0 -space-x-1">
                      {res.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-3.5 w-3.5 rounded-full border border-white shadow-2xs"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-[#111113]">
                        {sys.name}
                      </div>
                      <div className="text-[11px] text-[#8A8F98]">
                        {res.isDark ? "Dark-first" : "Light-first"} · v{sys.version || "1.0"}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Token Editor */}
        {draft ? (
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Tabs Bar */}
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#ECEEF2] bg-white px-5 py-2.5">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition ${
                    activeTab === tab.id
                      ? "bg-[#111113] text-white"
                      : "text-[#52565E] hover:bg-[#F3F4F6] hover:text-[#111113]"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Editor Body */}
            <div className="flex-1 overflow-y-auto p-6">
              {activeTab === "vibe" && (
                <div className="max-w-2xl space-y-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <label className="block space-y-1.5 sm:col-span-2">
                      <span className="text-[12px] font-medium text-[#52565E]">
                        Design System Name
                      </span>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-[13.5px] outline-none focus:border-[#111113]"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-[12px] font-medium text-[#52565E]">
                        Version
                      </span>
                      <input
                        type="text"
                        value={draft.version}
                        onChange={(e) => setDraft({ ...draft, version: e.target.value })}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-[13.5px] outline-none focus:border-[#111113]"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-[12px] font-medium text-[#52565E]">
                      Short Description
                    </span>
                    <textarea
                      rows={2}
                      value={draft.description}
                      onChange={(e) =>
                        setDraft({ ...draft, description: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-[13px] outline-none focus:border-[#111113]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[12px] font-medium text-[#52565E]">
                      Vibe, Hierarchy & Enforcement Guidelines (Read by AI Agent)
                    </span>
                    <p className="text-[11.5px] text-[#8A8F98]">
                      Explain how tokens combine (e.g. dark-first elevation ladder, display italic voice, never-mix tier rules, shadow restraint). The agent compiles this into strict layout rules.
                    </p>
                    <textarea
                      rows={8}
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-[13px] leading-relaxed outline-none focus:border-[#111113]"
                    />
                  </label>

                  {systems.length > 1 && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-[12.5px] font-medium text-red-600 transition hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Design System</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "colors" && (
                <div className="max-w-3xl space-y-4">
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-3">
                    <input
                      type="text"
                      value={newTokenKey}
                      onChange={(e) => setNewTokenKey(e.target.value)}
                      placeholder="Token name (e.g. brand-accent)"
                      className="min-w-[180px] flex-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-[12.5px] outline-none focus:border-[#111113]"
                    />
                    <input
                      type="text"
                      value={newTokenVal}
                      onChange={(e) => setNewTokenVal(e.target.value)}
                      placeholder="RGB or Hex (e.g. 239 83 39 or #EF5327)"
                      className="min-w-[180px] flex-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-[12.5px] outline-none focus:border-[#111113]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newTokenKey.trim() || !newTokenVal.trim()) return;
                        updateTokenEntry("colors", newTokenKey.trim(), newTokenVal.trim());
                        setNewTokenKey("");
                        setNewTokenVal("");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#111113] px-3 py-1.5 text-[12.5px] font-medium text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Color
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {Object.entries(draft.tokens.colors || {}).map(([key, val]) => {
                      const hex = parseColorToHex(val, "#000000");
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-2.5 rounded-xl border border-[#ECEEF2] bg-white px-3 py-2"
                        >
                          <input
                            type="color"
                            value={hex}
                            onChange={(e) =>
                              updateTokenEntry("colors", key, hexToRgbTriplet(e.target.value))
                            }
                            className="h-7 w-7 shrink-0 cursor-pointer rounded-md border border-[#E5E7EB] bg-transparent p-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono text-[11.5px] font-medium text-[#111113]">
                              {key}
                            </div>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => updateTokenEntry("colors", key, e.target.value)}
                              className="mt-0.5 w-full bg-transparent font-mono text-[11px] text-[#6B7280] outline-none focus:text-[#111113]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteTokenEntry("colors", key)}
                            className="cursor-pointer rounded p-1 text-[#9CA3AF] hover:bg-red-50 hover:text-red-500"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === "typography" && (
                <div className="max-w-3xl space-y-6">
                  {/* Font Links */}
                  <div className="space-y-2.5 rounded-2xl border border-[#ECEEF2] bg-white p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[13px] font-semibold">Font Stylesheet Links</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            fontLinks: [...(draft.fontLinks || []), { family: "", href: "" }],
                          })
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11.5px] font-medium text-[#111113]"
                      >
                        <Plus className="h-3 w-3" /> Add Font Link
                      </button>
                    </div>
                    {(draft.fontLinks || []).map((fl, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={fl.family}
                          placeholder="Family (e.g. Archivo)"
                          onChange={(e) => {
                            const next = [...draft.fontLinks];
                            next[idx] = { ...next[idx], family: e.target.value };
                            setDraft({ ...draft, fontLinks: next });
                          }}
                          className="w-36 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[12px] outline-none"
                        />
                        <input
                          type="url"
                          value={fl.href}
                          placeholder="https://fonts.googleapis.com/css2?..."
                          onChange={(e) => {
                            const next = [...draft.fontLinks];
                            next[idx] = { ...next[idx], href: e.target.value };
                            setDraft({ ...draft, fontLinks: next });
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[12px] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              fontLinks: draft.fontLinks.filter((_, i) => i !== idx),
                            })
                          }
                          className="cursor-pointer rounded p-1 text-[#9CA3AF] hover:text-red-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Fonts, Font Sizes, Font Weights */}
                  <TokenKeyValueSection
                    title="Font Families"
                    entries={draft.tokens.fonts || {}}
                    onChange={(k, v) => updateTokenEntry("fonts", k, v)}
                    onDelete={(k) => deleteTokenEntry("fonts", k)}
                  />
                  <TokenKeyValueSection
                    title="Font Sizes"
                    entries={draft.tokens.fontSize || {}}
                    onChange={(k, v) => updateTokenEntry("fontSize", k, v)}
                    onDelete={(k) => deleteTokenEntry("fontSize", k)}
                  />
                  <TokenKeyValueSection
                    title="Font Weights"
                    entries={draft.tokens.fontWeight || {}}
                    onChange={(k, v) => updateTokenEntry("fontWeight", k, v)}
                    onDelete={(k) => deleteTokenEntry("fontWeight", k)}
                  />
                </div>
              )}

              {activeTab === "shape" && (
                <div className="max-w-3xl space-y-6">
                  <TokenKeyValueSection
                    title="Border Radius"
                    entries={draft.tokens.radius || {}}
                    onChange={(k, v) => updateTokenEntry("radius", k, v)}
                    onDelete={(k) => deleteTokenEntry("radius", k)}
                  />
                  <TokenKeyValueSection
                    title="Border Weight"
                    entries={draft.tokens.borderWeight || {}}
                    onChange={(k, v) => updateTokenEntry("borderWeight", k, v)}
                    onDelete={(k) => deleteTokenEntry("borderWeight", k)}
                  />
                  <TokenKeyValueSection
                    title="Shadows"
                    entries={draft.tokens.shadows || {}}
                    onChange={(k, v) => updateTokenEntry("shadows", k, v)}
                    onDelete={(k) => deleteTokenEntry("shadows", k)}
                  />
                  <TokenKeyValueSection
                    title="Spacing"
                    entries={draft.tokens.spacing || {}}
                    onChange={(k, v) => updateTokenEntry("spacing", k, v)}
                    onDelete={(k) => deleteTokenEntry("spacing", k)}
                  />
                </div>
              )}

              {activeTab === "gradients" && (
                <div className="max-w-3xl space-y-4">
                  <TokenKeyValueSection
                    title="Gradients"
                    entries={draft.tokens.gradients || {}}
                    onChange={(k, v) => updateTokenEntry("gradients", k, v)}
                    onDelete={(k) => deleteTokenEntry("gradients", k)}
                    renderPreview={(v) => (
                      <span
                        className="h-6 w-12 shrink-0 rounded-md border border-[#E5E7EB]"
                        style={{ background: v }}
                      />
                    )}
                  />
                </div>
              )}

              {activeTab === "assets" && (
                <div className="max-w-3xl space-y-5">
                  <div className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={newAssetBucket}
                        onChange={(e) =>
                          setNewAssetBucket(
                            e.target.value as "backgroundImages" | "icons"
                          )
                        }
                        className="rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[12.5px] outline-none"
                      >
                        <option value="backgroundImages">Background / Logo</option>
                        <option value="icons">Custom Icon</option>
                      </select>
                      <input
                        type="text"
                        value={newAssetKey}
                        onChange={(e) => setNewAssetKey(e.target.value)}
                        placeholder="Asset key (e.g. swirl-grey or brand-icon)"
                        className="min-w-[160px] flex-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-[12.5px] outline-none"
                      />
                      <input
                        type="url"
                        value={newAssetUrl}
                        onChange={(e) => setNewAssetUrl(e.target.value)}
                        placeholder="https://... or upload file"
                        className="min-w-[180px] flex-1 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-[12.5px] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newAssetKey.trim() || !newAssetUrl.trim()) return;
                          updateTokenEntry(
                            newAssetBucket,
                            newAssetKey.trim(),
                            newAssetUrl.trim()
                          );
                          setNewAssetKey("");
                          setNewAssetUrl("");
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#111113] px-3 py-1.5 text-[12.5px] font-medium text-white"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add URL
                      </button>
                      <button
                        type="button"
                        onClick={() => assetFileInputRef.current?.click()}
                        disabled={uploadingAsset}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-1.5 text-[12.5px] font-medium text-[#111113] hover:bg-[#EFEFF2]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingAsset ? "Uploading..." : "Upload SVG/PNG"}
                      </button>
                      <input
                        ref={assetFileInputRef}
                        type="file"
                        accept=".svg,.png,.jpg,.jpeg,.webp,.gif"
                        className="hidden"
                        onChange={handleAssetFileUpload}
                      />
                    </div>
                  </div>

                  {/* Background Images & Logos */}
                  <div className="space-y-2">
                    <h3 className="text-[12.5px] font-semibold text-[#52565E]">
                      Background Images & Logos (
                      {Object.keys(draft.tokens.backgroundImages || {}).length})
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {Object.entries(draft.tokens.backgroundImages || {}).map(
                        ([key, url]) => (
                          <div
                            key={key}
                            className="flex items-center gap-3 rounded-xl border border-[#ECEEF2] bg-white p-2.5"
                          >
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#18181B] p-1">
                              <img
                                src={url}
                                alt={key}
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-mono text-[11.5px] font-medium text-[#111113]">
                                {key}
                              </div>
                              <div className="truncate text-[10.5px] text-[#8A8F98]">
                                {url}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteTokenEntry("backgroundImages", key)}
                              className="cursor-pointer rounded p-1 text-[#9CA3AF] hover:text-red-500"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  {/* Uploaded Icons */}
                  {Object.keys(draft.tokens.icons || {}).length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[12.5px] font-semibold text-[#52565E]">
                        Custom Icons ({Object.keys(draft.tokens.icons || {}).length})
                      </h3>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {Object.entries(draft.tokens.icons || {}).map(([key, url]) => (
                          <div
                            key={key}
                            className="flex items-center gap-3 rounded-xl border border-[#ECEEF2] bg-white p-2.5"
                          >
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#18181B] p-1.5">
                              <img
                                src={url}
                                alt={key}
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                            <div className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-medium text-[#111113]">
                              {key}
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteTokenEntry("icons", key)}
                              className="cursor-pointer rounded p-1 text-[#9CA3AF] hover:text-red-500"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </main>
        ) : (
          <div className="flex flex-1 items-center justify-center text-[13px] text-[#8A8F98]">
            Select or create a Design System
          </div>
        )}

        {/* Right Live OpenUI Preview */}
        {showPreview && draft && resolvedPreview && (
          <aside className="hidden w-[460px] shrink-0 flex-col border-l border-[#ECEEF2] bg-[#F4F5F7] xl:flex">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-4 py-2.5">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#111113]">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span>Live OpenUI Token Preview</span>
              </div>
              <span className="text-[11px] text-[#8A8F98]">
                {resolvedPreview.isDark ? "Dark-first" : "Light-first"}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <ThemedOpenUIRenderer code={draft.recipes?.[0]?.code || PREVIEW_OPENUI_CODE} designSystem={draft} />
            </div>
          </aside>
        )}
      </div>

      {/* Import JSON Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">Import Design System JSON</h2>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="cursor-pointer rounded-lg p-1 text-[#8A8F98] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[#6B7280]">
              Paste a full design system JSON (name, notes, fontLinks, tokens, teamColors).
            </p>
            <textarea
              rows={12}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='{"name": "My Design System", "tokens": { ... }}'
              className="mt-3 w-full rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] p-3 font-mono text-[12px] outline-none focus:border-[#111113]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="cursor-pointer rounded-full border border-[#E5E7EB] px-4 py-1.5 text-[12.5px] font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportJson}
                className="cursor-pointer rounded-full bg-[#111113] px-4 py-1.5 text-[12.5px] font-medium text-white"
              >
                Import & Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TokenKeyValueSection({
  title,
  entries,
  onChange,
  onDelete,
  renderPreview,
}: {
  title: string;
  entries: Record<string, string>;
  onChange: (key: string, val: string) => void;
  onDelete: (key: string) => void;
  renderPreview?: (val: string) => React.ReactNode;
}) {
  const [k, setK] = useState("");
  const [v, setV] = useState("");

  return (
    <div className="space-y-2.5 rounded-2xl border border-[#ECEEF2] bg-white p-4">
      <h3 className="text-[13px] font-semibold text-[#111113]">{title}</h3>
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={k}
          onChange={(e) => setK(e.target.value)}
          placeholder="Key"
          className="w-36 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[12px] outline-none"
        />
        <input
          type="text"
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="Value"
          className="min-w-0 flex-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[12px] outline-none"
        />
        <button
          type="button"
          onClick={() => {
            if (!k.trim() || !v.trim()) return;
            onChange(k.trim(), v.trim());
            setK("");
            setV("");
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#111113] px-3 py-1.5 text-[12px] font-medium text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
      <div className="space-y-1.5 pt-1">
        {Object.entries(entries).map(([key, val]) => (
          <div
            key={key}
            className="flex items-center gap-2.5 rounded-lg border border-[#F1F3F5] bg-[#FAFAFB] px-2.5 py-1.5"
          >
            {renderPreview && renderPreview(val)}
            <span className="w-36 shrink-0 truncate font-mono text-[11.5px] font-medium text-[#111113]">
              {key}
            </span>
            <input
              type="text"
              value={val}
              onChange={(e) => onChange(key, e.target.value)}
              className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] text-[#4B5563] outline-none focus:text-[#111113]"
            />
            <button
              type="button"
              onClick={() => onDelete(key)}
              className="cursor-pointer rounded p-1 text-[#9CA3AF] hover:text-red-500"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
