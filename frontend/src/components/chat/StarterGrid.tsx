"use client";

import { ArrowUpRight, CornerDownLeft, Headphones, Popcorn, Footprints, MapPinned, Landmark, Compass } from "lucide-react";
import type { Starter } from "@/lib/starters";

const discovery = [
  {
    id: "shoes", Icon: Footprints, tint: "#e8efff", ink: "#3053a7",
    title: "Find these shoes", hint: "Add a photo and your size",
    prompt: "Identify the shoes in my photo and compare listings in India. Separate similar styles from exact matches. My UK size is ",
    mode: "fill",
  },
  {
    id: "offers", Icon: Headphones, tint: "#fbecdc", ink: "#9b4c19",
    title: "Compare prices", hint: "Sony headphones in India",
    prompt: "Compare current offers for Sony WH-1000XM5 headphones in India. Make a live shortlist with seller links where available. Flag any variants and missing delivery costs.",
    mode: "send",
  },
  {
    id: "movies", Icon: Popcorn, tint: "#fce8ee", ink: "#9e3454",
    title: "Plan a movie night", hint: "Cinema listings, trailers and dinner",
    prompt: "Plan a movie night for two after 7 pm. Check local cinema listings, show trailers and find dinner nearby. Flag unconfirmed times. My neighbourhood is ",
    mode: "fill",
  },
  {
    id: "food", Icon: MapPinned, tint: "#e1f4eb", ink: "#25664d",
    title: "Find dinner", hint: "Explore cafés in Bengaluru",
    prompt: "Find me cafés for dinner in Indiranagar, Bengaluru. Build a live shortlist with photos, a neighbourhood map and links to check opening hours.",
    mode: "send",
  },
  {
    id: "jaipur", Icon: Landmark, tint: "#fff0e7", ink: "#964627",
    title: "Weekend in Jaipur", hint: "Palaces, local food and museums",
    prompt: "Plan a two-day trip in Jaipur, India. Each day start at a palace, find a nearby Rajasthani lunch, then a museum. Give me an editable route with photos, hours and alternatives.",
    mode: "send",
  },
  {
    id: "day-out", Icon: Compass, tint: "#efeaff", ink: "#57429f",
    title: "Design a day out", hint: "Choose your city and interests",
    prompt: "Plan a day out with a map and places I can swap. Show hours and distances where available. My city and interests are ",
    mode: "fill",
  },
] as const;

/**
 * Tappable starters under the message box of an empty chat, each with its own
 * icon. A "send" starter starts the chat at once; a "fill" starter puts its
 * text in the message box for the person to finish.
 */
export function StarterGrid({
  onPick,
  disabled,
}: {
  onPick: (starter: Starter) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Prompt suggestions">
      {discovery.map(({ Icon, tint, ink, ...s }) => (
        <button key={s.id} type="button" disabled={disabled} title={s.prompt}
          onClick={() => onPick(s)}
          className="starter-card group relative flex min-h-[146px] cursor-pointer flex-col items-start rounded-2xl border border-[#e7e8eb] bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-[#babcc3] hover:shadow-sm disabled:opacity-60">
          <span className="mb-4 grid size-10 place-items-center rounded-xl" style={{ backgroundColor: tint, color: ink }}><Icon size={21} strokeWidth={1.8} /></span>
          <span className="text-sm font-medium tracking-tight text-[#111113]">{s.title}</span>
          <span className="mt-1 text-xs leading-relaxed text-[#6b707a]">{s.hint}</span>
          <span className="absolute top-4 right-3.5 text-[#a2a5ad] group-hover:text-[#111113]">
            {s.mode === "fill" ? <CornerDownLeft size={15} /> : <ArrowUpRight size={15} />}
          </span>
        </button>
      ))}
    </div>
  );
}
