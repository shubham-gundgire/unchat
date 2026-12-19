"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Palette } from "lucide-react";
import {
  type DesignSystem,
  FALLBACK_DESIGN_SYSTEM,
  resolveDesignSystem,
} from "@/lib/design-system";

/**
 * A theme at a glance: one small circle, cut like a pie into an equal slice
 * for each of its colours. Drawn as a vector, so the slices are sharp at any
 * size and nothing can show outside the circle.
 */
function ThemeSwatch({ colors, size }: { colors: string[]; size: number }) {
  const list = colors.length > 0 ? colors : ["#111113"];
  const R = 10;
  const point = (turn: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${(12 + R * Math.cos(angle)).toFixed(3)} ${(12 + R * Math.sin(angle)).toFixed(3)}`;
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="block shrink-0">
      {list.length === 1 ? (
        <circle cx="12" cy="12" r={R} fill={list[0]} />
      ) : (
        list.map((hex, i) => (
          <path
            key={i}
            d={`M12 12 L${point(i / list.length)} A${R} ${R} 0 ${list.length === 2 ? 1 : 0} 1 ${point((i + 1) / list.length)} Z`}
            fill={hex}
          />
        ))
      )}
      <circle cx="12" cy="12" r={R} fill="none" stroke="#111113" strokeOpacity="0.18" strokeWidth="1" />
    </svg>
  );
}

export function ThemePicker({
  designSystems,
  value,
  onChange,
}: {
  designSystems: DesignSystem[];
  value: string;
  onChange: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [openDown, setOpenDown] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const list =
    designSystems.length > 0 ? designSystems : [FALLBACK_DESIGN_SYSTEM];
  const activeDs =
    list.find((d) => d.slug === value || d.id === value) || list[0];
  const activeResolved = resolveDesignSystem(activeDs);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleToggle = () => {
    if (!open && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      setOpenDown(window.innerHeight - rect.bottom >= 260);
    }
    setOpen((o) => !o);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#E6E8EC] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111113] shadow-[0_1px_2px_rgba(17,17,19,0.03)] transition hover:border-[#D0D5DD] hover:bg-[#F9FAFB]"
      >
        <ThemeSwatch colors={activeResolved.swatches} size={18} />
        <span className="max-w-[140px] truncate">{activeDs.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
      </button>

      {open && (
        <div
          className={`absolute left-0 z-50 w-[280px] rounded-2xl border border-[#E6E8EC] bg-white p-1.5 shadow-[0_18px_42px_-12px_rgba(17,17,19,0.18)] ${
            openDown ? "top-full mt-2" : "bottom-full mb-2"
          }`}
        >
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#8A8F98]">
            <Palette className="h-3 w-3" />
            <span>Design System</span>
          </div>

          <div className="max-h-[240px] space-y-0.5 overflow-y-auto">
            {list.map((ds) => {
              const res = resolveDesignSystem(ds);
              const selected = ds.slug === value || ds.id === value;
              return (
                <button
                  key={ds.id}
                  type="button"
                  onClick={() => {
                    onChange(ds.slug);
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                    selected
                      ? "bg-[#EFF6FF] text-[#111113]"
                      : "text-[#111113] hover:bg-[#F7F8FA]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ThemeSwatch colors={res.swatches} size={24} />
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium">
                        {ds.name}
                      </div>
                      <div className="truncate text-[10.5px] text-[#6B7280]">
                        {res.isDark ? "Dark-first" : "Light-first"} · v
                        {ds.version || "1.0"}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <Check className="h-4 w-4 shrink-0 text-[#2563EB]" />
                  )}
                </button>
              );
            })}
          </div>

        </div>
      )}
    </div>
  );
}
