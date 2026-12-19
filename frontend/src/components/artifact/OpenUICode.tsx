"use client";

import React, { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Artifact } from "@/lib/api";

/**
 * The board's program as the model wrote it, in OpenUI Lang, with the values the
 * board has saved. Read-only: it shows that what is on screen is this text and
 * nothing else.
 */
export function OpenUICode({ artifact, live }: { artifact: Artifact; live?: Record<string, string> }) {
  const sections = (artifact.sections || []).map((s) => ({
    id: s.id,
    heading: s.heading,
    code: (live?.[s.id] ?? s.code ?? "").replace(/^<openui>\s*|\s*<\/openui>\s*$/g, "").trim(),
  }));
  const all = sections.map((s) => s.code).join("\n\n");
  const lines = all ? all.split("\n").length : 0;
  const components = useMemo(() => {
    const found = new Set<string>();
    // Components only: a name called with ( that is not a @function.
    for (const m of all.matchAll(/(?<![@\w])([A-Z][A-Za-z]+)\(/g)) if (!["Action", "Stack"].includes(m[1])) found.add(m[1]);
    return [...found].sort();
  }, [all]);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(all);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // The clipboard may be blocked; the text can still be selected by hand.
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6B707A]">
        <span className="font-medium text-[#111113]">OpenUI Lang</span>
        <span>
          {lines.toLocaleString()} lines · {all.length.toLocaleString()} characters · {components.length} components
        </span>
        <button
          type="button"
          onClick={copy}
          disabled={!all}
          className="ml-auto inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E3E5EA] bg-white px-2.5 text-[12px] font-medium text-[#3A3E45] transition hover:bg-[#F3F4F6] disabled:opacity-40"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      {components.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {components.map((c) => (
            <span key={c} className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#3A3E45] ring-1 ring-[#E3E5EA]">
              {c}
            </span>
          ))}
        </div>
      )}
      {sections.map((s) => (
        <div key={s.id} className="mb-4">
          {sections.length > 1 && <div className="mb-1.5 text-[12px] font-medium text-[#52565E]">{s.heading}</div>}
          <Code text={s.code || "(not written yet)"} />
          <SavedState values={artifact.state?.[s.id]} />
        </div>
      ))}
    </div>
  );
}

/** The values the board keeps between visits: what makes an app remember. */
function SavedState({ values }: { values?: Record<string, unknown> }) {
  const entries = Object.entries(values || {}).filter(([k]) => k.startsWith("$"));
  if (entries.length === 0) return null;
  const text = entries.map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join("\n");
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-[12px] text-[#6B707A]">
        <span className="font-medium text-[#111113]">Saved state</span> · what this board remembers, kept in the database
      </div>
      <Code text={text} />
    </div>
  );
}

// A small highlighter for OpenUI Lang: strings, $state, @functions, components, numbers, comments.
const TOKEN = /("(?:[^"\\]|\\.)*")|(\/\/[^\n]*)|(\$[A-Za-z_]\w*)|(@[A-Za-z_]\w*)|(\b[A-Z][A-Za-z]*(?=\())|(\b\d+(?:\.\d+)?\b)|(\b(?:true|false|null)\b)/g;
const COLOURS = ["#A5D6A7", "#7C8590", "#D4A5FF", "#7CC4FF", "#FFD27A", "#FFAB91", "#FFAB91"];

function Code({ text }: { text: string }) {
  const rows = useMemo(() => {
    return text.split("\n").map((line) => {
      const out: React.ReactNode[] = [];
      let last = 0;
      for (const m of line.matchAll(TOKEN)) {
        const at = m.index ?? 0;
        if (at > last) out.push(line.slice(last, at));
        const kind = m.slice(1).findIndex((g) => g !== undefined);
        out.push(
          <span key={at} style={{ color: COLOURS[kind] }}>
            {m[0]}
          </span>
        );
        last = at + m[0].length;
      }
      if (last < line.length) out.push(line.slice(last));
      return out;
    });
  }, [text]);
  return (
    <div className="overflow-x-auto rounded-xl bg-[#0F1115] py-3 font-mono text-[12px] leading-[1.65] text-[#E6E8EB] ring-1 ring-[#1E2128]">
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: 48 }} />
          <col />
        </colgroup>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="select-none pr-4 pl-3 text-right align-top text-[#4B515C]">{i + 1}</td>
              <td className="pr-4 break-all whitespace-pre-wrap">{r.length ? r : " "}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
