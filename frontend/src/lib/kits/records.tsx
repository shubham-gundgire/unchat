"use client";

import React, { useRef, useState } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { useControl } from "../openui-canvas";
import { K } from "./shared";

const field = z.object({
  key: z.string(), label: z.string(),
  kind: z.enum(["text", "date", "number", "select"]).optional(),
  options: z.array(z.string()).optional(),
});
type Row = Record<string, string | number>;
const box = { background: K.surface, color: K.ink, border: "1px solid " + K.line, borderRadius: K.radius };
const inputStyle: React.CSSProperties = { ...box, minWidth: 0, width: "100%", minHeight: 44, padding: "8px 12px" };
const button: React.CSSProperties = { ...box, cursor: "pointer", minHeight: 40, padding: "6px 12px", fontWeight: 600 };
const primary = { ...button, background: K.ink, color: K.onInk };
const asRows = (value: unknown) => Array.isArray(value) && value.every(r => r && typeof r === "object" && !Array.isArray(r)) ? value as Row[] : undefined;

export const Records = defineComponent({
  name: "Records",
  description: 'A live board list with add, edit, delete, undo and search. name "expenses" binds to $expenses = [] or a list of records with id. Give 1–6 required fields with distinct simple keys. Use options for select fields. Each new record gets an id automatically. The third argument is a singular noun like "expense".',
  props: z.object({ name: z.string(), fields: z.array(field), noun: z.string().optional() }),
  component: ({ props }) => {
    const [rows, setRows] = useControl<Row[]>(props.name, [], {
      text: rows => JSON.stringify(rows), typed: rows => rows, read: asRows,
    });
    const [query, setQuery] = useState("");
    const [draft, setDraft] = useState<{ index: number; original?: string; values: Row } | null>(null);
    const [undo, setUndo] = useState<{ before: Row[]; after: string } | null>(null);
    const [message, setMessage] = useState("");
    const launch = useRef<HTMLButtonElement>(null);
    const fields = (props.fields || []).filter(f => f && /^[A-Za-z][A-Za-z0-9_]*$/.test(f.key) &&
      !["id", "constructor", "prototype"].includes(f.key)).slice(0,6);
    if (!fields.length) return null;
    const noun = props.noun || "record";
    const visible = rows.map((row, index) => ({ row, index })).filter(({row}) =>
      fields.some(f => String(row[f.key] ?? "").toLowerCase().includes(query.trim().toLowerCase())));
    function close() {
      setDraft(null);
      launch.current?.focus();
    }
    function update(next: Row[], success: string) {
      // The server persists up to 16,000 characters per board variable.
      const after = JSON.stringify(next);
      if (after.length > 16000) {
        setMessage("This list is full. Shorten a field or remove an entry before saving.");
        return;
      }
      setRows(next);
      setUndo({ before: rows, after });
      setMessage(success);
      setQuery("");
      close();
    }
    function submit(e: React.FormEvent) {
      e.preventDefault();
      if (!draft) return;
      if (draft.index >= 0 && JSON.stringify(rows[draft.index]) !== draft.original) {
        setMessage("This entry changed. Cancel and reopen it to edit the latest version.");
        return;
      }
      const row = { ...draft.values };
      for (const f of fields) {
        const value = String(row[f.key] ?? "").trim();
        if (!value || (f.kind === "number" && !Number.isFinite(Number(value))) ||
            (f.kind === "select" && !f.options?.includes(value))) {
          setMessage("Check " + f.label + " before saving.");
          return;
        }
        row[f.key] = f.kind === "number" ? Number(value) : value;
      }
      if (draft.index < 0) update([{ ...row, id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-") }, ...rows], "Added " + noun + ".");
      else update(rows.map((r,i) => i === draft.index ? row : r), "Saved changes.");
    }
    return (
      <section aria-label={noun + " list"} className="flex min-w-0 flex-col gap-3" style={{...box,padding:14,fontSize:14,lineHeight:1.4}}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" style={primary} ref={launch} aria-expanded={!!draft}
            onClick={()=>{ if (!draft) { setMessage(""); setDraft({index:-1,values:{}}); } }}>Add {noun}</button>
          {undo && !draft && undo.after === JSON.stringify(rows) &&
            <button type="button" style={button} onClick={()=>{setRows(undo.before);setUndo(null);setMessage("Change undone.");}}>Undo</button>}
          <span className="ml-auto" style={{color:K.muted}}>{visible.length} of {rows.length}</span>
        </div>
        {draft && <form onSubmit={submit} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();close();}}}
          className="flex min-w-0 flex-col gap-3">
          {fields.map((f,i)=>{
            const edit = (value:string) => setDraft({...draft,values:{...draft.values,[f.key]:value}});
            return <label key={f.key} className="grid min-w-0 gap-1">{f.label}
              {f.kind === "select" ?
                <select required autoFocus={i===0} value={draft.values[f.key] ?? ""} style={inputStyle} onChange={e=>edit(e.target.value)}>
                  <option value="" disabled>Choose…</option>
                  {(f.options || []).map(option=><option key={option}>{option}</option>)}
                </select> :
                <input required autoFocus={i===0} type={f.kind || "text"} maxLength={240} step={f.kind==="number"?"any":undefined}
                  value={draft.values[f.key] ?? ""} style={inputStyle} onChange={e=>edit(e.target.value)}/>}
            </label>;
          })}
          <div className="flex flex-wrap gap-2">
            <button type="submit" style={primary}>Save</button>
            <button type="button" style={button} onClick={()=>{setMessage(""); close();}}>Cancel</button>
          </div>
        </form>}
        {message && <div role="status">{message}</div>}
        {!draft && rows.length>0 && <input type="search" aria-label="Search records" placeholder="Search records" value={query} onChange={e=>setQuery(e.target.value)} style={inputStyle}/>}
        {!rows.length && !draft && <div style={{color:K.muted}}>Add the first {noun} to get started.</div>}
        {!!rows.length && !visible.length && !draft && <button type="button" style={button} onClick={()=>setQuery("")}>No matches · Clear search</button>}
        {visible.map(({row,index})=><div key={row.id ?? index} className="flex flex-wrap items-center justify-between gap-2" style={{borderTop:"1px solid "+K.line,paddingTop:12}}>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <strong>{String(row[fields[0].key] ?? "—")}</strong>
            {fields.slice(1).map(f=><div key={f.key} style={{color:K.muted}}>{f.label} · {String(row[f.key] ?? "—")}</div>)}
          </div>
          {!draft && <div className="flex gap-2">
            <button type="button" style={button} onClick={()=>{setMessage(""); setDraft({index,original:JSON.stringify(row),values:row});}}>Edit</button>
            <button type="button" style={button} onClick={()=>update(rows.filter((_,i)=>i!==index), "Removed " + noun + ".")}>Remove</button>
          </div>}
        </div>)}
      </section>
    );
  },
});
