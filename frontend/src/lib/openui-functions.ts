/**
 * Functions a generated interface can call, as @Name(...).
 *
 * They are what lets the model give an interface behaviour of its own: the
 * arithmetic of a calculator, a converter or an estimator runs here, in the
 * browser, on every change of state, with no request. They are pure: a value
 * in, a value out, nothing else touched.
 */
import { z } from "zod/v4";
import { defineFunction } from "@openuidev/react-lang";
import { compile, tidy } from "./mathexpr";

const toScope = (vars: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (vars && typeof vars === "object" && !Array.isArray(vars)) {
    for (const [k, v] of Object.entries(vars as Record<string, unknown>)) {
      const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, ""));
      out[k] = Number.isFinite(n) ? n : 0;
    }
  }
  return out;
};

export const Calc = defineFunction({
  name: "Calc",
  description:
    'Works out arithmetic written as text and returns the number: @Calc("2 * (3 + 4)") is 14. The text may come from state, so a keypad can build it up and an equals key can finish it: @Set($e, @Calc($e)). vars gives names used in the text their values: @Calc("p * r / 12 / (1 - (1 + r / 12) ^ -n)", {p: $amount, r: $rate / 100, n: $years * 12}). Knows + - * / ^ %, brackets, sqrt, abs, sin, cos, tan, ln, log, exp, round(x, places), floor, ceil, min, max, pi, e and "15%". Returns the text "Error" when it cannot be worked out (an unfinished expression, or a division by zero), so a message for it says it cannot be worked out, not why.',
  params: z.object({ text: z.any(), vars: z.any().optional() }),
  fn: ({ text, vars }) => {
    if (typeof text === "number") return text;
    // A previous "Error" on the display is cleared by whatever is typed next.
    const src = String(text ?? "").replace(/^Error/, "").trim();
    if (!src) return 0;
    const c = compile(src);
    if (!c) return "Error";
    const v = c.evaluate(toScope(vars));
    return Number.isFinite(v) ? Number(tidy(v, 10)) : "Error";
  },
});

export const Fmt = defineFunction({
  name: "Fmt",
  description:
    'Writes a number for reading and returns text. style: "number" (default; thousands separated), "percent" (0.153 becomes 15.3%), "compact" (1.2M), "time" (seconds as 1:05), or a currency code such as "USD", "EUR", "INR", "GBP" (use one only when the currency is known). places is the most decimals shown (default 2); trailing zeros are dropped, except for a currency, which always shows exactly that many. @Fmt(1234.5) is "1,234.5"; @Fmt(56, "number", 6) is "56"; @Fmt($total, "USD", 0) is "$1,235".',
  params: z.object({ value: z.any(), style: z.string().optional(), places: z.number().optional() }),
  fn: ({ value, style, places }) => {
    const n = typeof value === "number" ? value : parseFloat(String(value ?? "").replace(/,/g, ""));
    if (!Number.isFinite(n)) return String(value ?? "");
    const p = Number.isFinite(places) ? Math.max(0, Math.min(8, Math.round(places as number))) : undefined;
    // A count of places is the most shown: 56 stays "56", not "56.000000". Money keeps
    // its exact decimals ("$12.50"), set below.
    const digits = p === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: 0, maximumFractionDigits: p };
    const money = p === undefined ? {} : { minimumFractionDigits: p, maximumFractionDigits: p };
    const s = String(style || "number");
    try {
      if (s === "percent") return new Intl.NumberFormat("en-US", { style: "percent", ...(p === undefined ? { maximumFractionDigits: 1 } : digits) }).format(n);
      if (s === "compact") return new Intl.NumberFormat("en-US", { notation: "compact", ...(p === undefined ? { maximumFractionDigits: 1 } : digits) }).format(n);
      if (s === "time") {
        const t = Math.max(0, Math.round(n));
        const h = Math.floor(t / 3600);
        const m = Math.floor((t % 3600) / 60);
        const sec = String(t % 60).padStart(2, "0");
        return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
      }
      if (/^[A-Za-z]{3}$/.test(s) && s !== "number") return new Intl.NumberFormat("en-US", { style: "currency", currency: s.toUpperCase(), ...money }).format(n);
    } catch {
      // An unknown currency code falls through to a plain number.
    }
    return new Intl.NumberFormat("en-US", digits).format(n);
  },
});

// ---------------------------------------------------------------------------
// Lists and grids: what lets an interface hold a board, a hand, a set of
// answers or a list of notes in state, and change one part of it on a tap.
// Every function returns a new value and changes nothing.
// ---------------------------------------------------------------------------

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]);
const asIndex = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? Math.trunc(n) : -1;
};
const same = (a: unknown, b: unknown) => a === b || String(a) === String(b);

export const Range = defineFunction({
  name: "Range",
  description: "The whole numbers from 0 up to count - 1, as a list: @Range(3) is [0, 1, 2]. With from, starts there: @Range(3, 1) is [1, 2, 3]. Use it with @Each to draw a thing many times: the cells of a grid, the rows of a board, the steps of a scale.",
  params: z.object({ count: z.any(), from: z.any().optional() }),
  fn: ({ count, from }) => {
    const n = Math.max(0, Math.min(2000, asIndex(count)));
    const start = from === undefined || from === null ? 0 : asIndex(from);
    return Array.from({ length: n }, (_, i) => start + i);
  },
});

export const At = defineFunction({
  name: "At",
  description: 'The item at a position in a list (the first is 0), the character at a position in text, or the value under a key in an object: @At($board, 4), @At("abc", 1) is "b", @At({a: 1}, "a") is 1. Returns "" when there is nothing there.',
  params: z.object({ from: z.any(), index: z.any() }),
  fn: ({ from, index }) => {
    // A position that is not there (below 0, past the end) is nothing, never the first or the last item.
    const at = asIndex(index);
    if (Array.isArray(from)) return at >= 0 && at < from.length ? (from[at] ?? "") : "";
    if (typeof from === "string") return at >= 0 ? (Array.from(from)[at] ?? "") : "";
    if (from && typeof from === "object") return (from as Record<string, unknown>)[String(index)] ?? "";
    return "";
  },
});

export const Put = defineFunction({
  name: "Put",
  description: 'A copy of a list with one position changed: @Put($board, 4, "X"). On an object it sets a key: @Put($form, "city", "Kyoto"); on text it replaces the character at that position, so a board can be kept as text with one character per cell. Chain it to change several at once; a move is @Put(@Put($board, to, @At($board, from)), from, "").',
  params: z.object({ list: z.any(), index: z.any(), value: z.any() }),
  fn: ({ list, index, value }) => {
    if (list && typeof list === "object" && !Array.isArray(list)) return { ...(list as Record<string, unknown>), [String(index)]: value };
    // Text is a row of characters: a board written as one character per cell stays text.
    if (typeof list === "string") {
      const at = asIndex(index);
      if (at < 0 || at > 5000) return list;
      const chars = Array.from(list.padEnd(at, " "));
      chars[at] = String(value ?? "");
      return chars.join("");
    }
    const out = [...asList(list)];
    const i = asIndex(index);
    if (i < 0 || i > 5000) return out;
    while (out.length < i) out.push("");
    out[i] = value;
    return out;
  },
});

export const Add = defineFunction({
  name: "Add",
  description: "A copy of a list with an item added at the end: @Add($notes, $draft). With at, it is inserted at that position.",
  params: z.object({ list: z.any(), item: z.any(), at: z.any().optional() }),
  fn: ({ list, item, at }) => {
    const out = [...asList(list)];
    if (at === undefined || at === null) out.push(item);
    else out.splice(Math.max(0, Math.min(out.length, asIndex(at))), 0, item);
    return out;
  },
});

export const Concat = defineFunction({
  name: "Concat",
  description: "One list made of two, the first followed by the second: @Concat($videos, more.data.items) appends the next page of results. An item that is not a list counts as a list of one.",
  params: z.object({ first: z.any(), second: z.any() }),
  fn: ({ first, second }) => [...asList(first), ...asList(second)],
});

export const Unique = defineFunction({
  name: "Unique",
  description: 'A copy of a list keeping only the first item for each value of a field (or each value, with no field): @Unique(@Concat($videos, more.data.items), "url") appends a page without repeats.',
  params: z.object({ list: z.any(), field: z.string().optional() }),
  fn: ({ list, field }) => {
    const seen = new Set<string>();
    return asList(list).filter((item) => {
      const v = field && item && typeof item === "object" ? (item as Record<string, unknown>)[field] : item;
      const k = typeof v === "object" ? JSON.stringify(v) : String(v);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },
});

export const Drop = defineFunction({
  name: "Drop",
  description: "A copy of a list without the item at a position: @Drop($notes, 2).",
  params: z.object({ list: z.any(), index: z.any() }),
  fn: ({ list, index }) => {
    const i = asIndex(index);
    return asList(list).filter((_, at) => at !== i);
  },
});

export const Flip = defineFunction({
  name: "Flip",
  description: 'A copy of a list with an item added if it was missing and removed if it was there: the state of anything the person picks several of. @Flip($picked, "sushi").',
  params: z.object({ list: z.any(), item: z.any() }),
  fn: ({ list, item }) => {
    const all = asList(list);
    return all.some((x) => same(x, item)) ? all.filter((x) => !same(x, item)) : [...all, item];
  },
});

export const Has = defineFunction({
  name: "Has",
  description: 'Whether a list contains an item, or text contains a piece of text: @Has($picked, "sushi"), @Has($word, "a"). Returns true or false.',
  params: z.object({ list: z.any(), item: z.any() }),
  fn: ({ list, item }) => (typeof list === "string" ? list.includes(String(item ?? "")) : asList(list).some((x) => same(x, item))),
});

export const Find = defineFunction({
  name: "Find",
  description:
    'The position of the first item equal to a value in a list (or of a piece of text in text), or -1 when it is not there. With field, it compares that field of each record: @Find($tasks, $dragged, "id") is the position of the task whose id is $dragged.',
  params: z.object({ list: z.any(), item: z.any(), field: z.string().optional() }),
  fn: ({ list, item, field }) => {
    if (field) return asList(list).findIndex((x) => x !== null && typeof x === "object" && same((x as Record<string, unknown>)[field], item));
    if (typeof list !== "string") return asList(list).findIndex((x) => same(x, item));
    // Nothing is found nowhere: an empty cell must not read as the first item of a lookup.
    const wanted = String(item ?? "");
    if (wanted === "") return -1;
    const at = list.indexOf(wanted);
    return at < 0 ? -1 : Array.from(list.slice(0, at)).length;
  },
});

export const Join = defineFunction({
  name: "Join",
  description: 'The items of a list as one text, with a separator between them (default ", "): what you put in a prompt to send a list. @Join($picked) is "sushi, ramen".',
  params: z.object({ list: z.any(), separator: z.string().optional() }),
  fn: ({ list, separator }) => asList(list).map((x) => (x && typeof x === "object" ? JSON.stringify(x) : String(x ?? ""))).join(separator ?? ", "),
});

export const Split = defineFunction({
  name: "Split",
  description: 'Text cut into a list at a separator: @Split("a,b,c", ",") is ["a", "b", "c"]. With an empty separator, one item per character: a compact way to write a row of a board ("rnbqkbnr").',
  params: z.object({ text: z.any(), separator: z.string().optional() }),
  fn: ({ text, separator }) => (separator === undefined || separator === "" ? Array.from(String(text ?? "")) : String(text ?? "").split(separator)),
});

export const Shuffle = defineFunction({
  name: "Shuffle",
  description: "A copy of a list in a random order. seed (any number, usually a state variable you bump to deal again) fixes the order, so it does not change while the person looks at it.",
  params: z.object({ list: z.any(), seed: z.any().optional() }),
  fn: ({ list, seed }) => {
    const out = [...asList(list)];
    let s = (Math.abs(asIndex(seed ?? 1)) % 2147483646) + 1;
    for (let i = out.length - 1; i > 0; i -= 1) {
      s = (s * 48271) % 2147483647;
      const j = s % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  },
});

export const Len = defineFunction({
  name: "Len",
  description: "How many items a list has, or how many characters a text has: @Len($picked). An empty list is 0, which is how to test for one (@Len($open) == 0).",
  params: z.object({ of: z.any() }),
  fn: ({ of }) => (typeof of === "string" ? Array.from(of).length : asList(of).length),
});

export const Filled = defineFunction({
  name: "Filled",
  description:
    'Given groups of positions, the one value that sits on every position of some group, or "" when no group is filled by a single value. It is how the board itself knows a line is complete: @Filled($b, [[0,1,2],[3,4,5],[0,4,8]], ".") is "X" when X holds a whole group. blank is the value of an empty position (default ""), which never counts.',
  params: z.object({ from: z.any(), groups: z.any(), blank: z.any().optional() }),
  fn: ({ from, groups, blank }) => {
    const cells: unknown[] = typeof from === "string" ? Array.from(from) : asList(from);
    const empty = blank === undefined || blank === null ? "" : blank;
    for (const group of asList(groups)) {
      const at = asList(group).map(asIndex);
      if (at.length === 0 || at.some((i) => i < 0 || i >= cells.length)) continue;
      const first = cells[at[0]];
      if (first === "" || first === undefined || first === null || same(first, empty)) continue;
      if (at.every((i) => same(cells[i], first))) return first;
    }
    return "";
  },
});

export const Random = defineFunction({
  name: "Random",
  description:
    "A random whole number from min to max, both included: @Random(1, 6) is the roll of a die. It is the only source of chance besides @Shuffle. Use it only as the value of a @Set inside an Action, where it is worked out once, when the tap happens, and kept in state: @Set($die, @Random(1, 6)). Never in content, a class or a condition, where it would change every time the screen is drawn.",
  params: z.object({ min: z.any(), max: z.any() }),
  fn: ({ min, max }) => {
    const a = Number(min);
    const b = Number(max);
    const lo = Math.ceil(Math.min(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 0));
    const hi = Math.floor(Math.max(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 0));
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  },
});

// ---------------------------------------------------------------------------
// Records and time: what a list of things the person keeps (tasks, notes,
// expenses, cards on a board) needs. Records are objects in a list, each with
// an id that @Id made, so an item is found again after the list is sorted,
// filtered or reordered.
// ---------------------------------------------------------------------------

export const Patch = defineFunction({
  name: "Patch",
  description:
    'A copy of a list of records with one field of one record changed: @Patch($tasks, i, "done", true). The record is found by position; use @Find with a field to get the position from an id: @Patch($tasks, @Find($tasks, $dragged, "id"), "status", "done"). A position that is not there changes nothing.',
  params: z.object({ list: z.any(), index: z.any(), field: z.string(), value: z.any() }),
  fn: ({ list, index, field, value }) => {
    const out = [...asList(list)];
    const i = asIndex(index);
    if (i < 0 || i >= out.length) return out;
    const item = out[i];
    out[i] = { ...(item && typeof item === "object" && !Array.isArray(item) ? (item as Record<string, unknown>) : { value: item }), [field]: value };
    return out;
  },
});

export const Move = defineFunction({
  name: "Move",
  description:
    "A copy of a list with the item at position from moved to position to, the others closing up around it: how a list is reordered (drag to reorder, move up, move down). @Move($songs, 3, 0) puts the fourth song first. Positions past either end are held to the ends.",
  params: z.object({ list: z.any(), from: z.any(), to: z.any() }),
  fn: ({ list, from, to }) => {
    const out = [...asList(list)];
    const a = asIndex(from);
    if (a < 0 || a >= out.length) return out;
    const b = Math.max(0, Math.min(out.length - 1, asIndex(to) < 0 ? 0 : asIndex(to)));
    const [item] = out.splice(a, 1);
    out.splice(b, 0, item);
    return out;
  },
});

// Great-circle distance in km between two {lat, lng} points.
function kmBetween(a: unknown, b: unknown): number | null {
  const p = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
  const [la1, lo1, la2, lo2] = [p(a).lat, p(a).lng, p(b).lat, p(b).lng].map((v) => (v === "" || v == null ? NaN : Number(v)));
  if (![la1, lo1, la2, lo2].every(Number.isFinite)) return null;
  const r = Math.PI / 180;
  const h = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

export const Km = defineFunction({
  name: "Km",
  description:
    'Distance in km (one decimal) between two points that have lat and lng: @Km(place, $me). Given a list of such records first, it returns a copy of the list with a km field on each (null when a point is missing), ready for @Sort(@Km($places, $me), "km", "asc").',
  params: z.object({ from: z.any(), to: z.any() }),
  fn: ({ from, to }) =>
    Array.isArray(from)
      ? from.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? { ...(x as object), km: kmBetween(x, to) } : x))
      : kmBetween(from, to),
});

export const Clamp = defineFunction({
  name: "Clamp",
  description: "A number held between min and max: @Clamp($x + 1, 0, 9). What keeps a position on a board, a volume or a count inside its range.",
  params: z.object({ value: z.any(), min: z.any(), max: z.any() }),
  fn: ({ value, min, max }) => {
    const n = Number(value);
    const lo = Number(min);
    const hi = Number(max);
    const v = Number.isFinite(n) ? n : Number.isFinite(lo) ? lo : 0;
    return Math.min(Number.isFinite(hi) ? hi : v, Math.max(Number.isFinite(lo) ? lo : v, v));
  },
});

export const Id = defineFunction({
  name: "Id",
  description:
    'A new unique id, as short text: give every record you add one, @Add($tasks, {id: @Id(), text: $draft, done: false}). Like @Random, use it only inside an Action, where it is made once, when the tap happens.',
  params: z.object({}),
  fn: () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7),
});

export const Now = defineFunction({
  name: "Now",
  description:
    "The current time, as milliseconds since 1970. Inside an Action it stamps a record when it is made (@Add($log, {at: @Now(), ...})). On the screen it is the time when the screen was last drawn, so a live clock reads it inside an Every that changes state each second.",
  params: z.object({}),
  fn: () => Date.now(),
});

export const DateText = defineFunction({
  name: "Date",
  description:
    'Writes a time (milliseconds, as @Now gives, or a date text such as "2026-12-24") for reading. style: "date" (Dec 24, 2026; default), "short" (Dec 24), "time" (3:05 PM), "datetime", "weekday" (Thursday), "relative" (5 min ago, in 2 days), "iso" (2026-12-24, for state and comparing). @Date(@Now(), "iso") is today. Returns "" for no time.',
  params: z.object({ value: z.any(), style: z.string().optional() }),
  fn: ({ value, style }) => {
    if (value === null || value === undefined || value === "") return "";
    const d = typeof value === "number" ? new Date(value) : new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T00:00:00` : String(value));
    if (Number.isNaN(d.getTime())) return "";
    const s = String(style || "date");
    if (s === "iso") return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (s === "time") return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (s === "datetime") return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    if (s === "weekday") return d.toLocaleDateString("en-US", { weekday: "long" });
    if (s === "short") return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    if (s === "relative") {
      const diff = (d.getTime() - Date.now()) / 1000;
      const abs = Math.abs(diff);
      const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
      if (abs < 45) return "just now";
      if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
      if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
      return rtf.format(Math.round(diff / 86400), "day");
    }
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  },
});

export const FORMA_FUNCTIONS = [Calc, Fmt, Range, At, Put, Add, Concat, Unique, Drop, Flip, Has, Find, Join, Split, Shuffle, Random, Len, Filled, Patch, Move, Clamp, Km, Id, Now, DateText];
