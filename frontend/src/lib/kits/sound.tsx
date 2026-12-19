"use client";

/**
 * Sound for generated interfaces: one action step that plays, one display
 * that draws. Neither knows what an instrument is. A drum machine, a piano, a
 * metronome, a game's effects and a timer's alarm are all written by the
 * model from these and the ordinary boxes, state and time.
 */
import React, { useMemo } from "react";
import { z } from "zod/v4";
import { defineAction, defineComponent } from "@openuidev/react-lang";
import { playSound, soundList, soundPeaks, soundSamples, SOUND_RATE, type SoundSpec } from "../sound";

const SOUND_FIELDS =
  'A sound is a record: {wave: "sine" | "triangle" | "square" | "saw" | "noise", freq: 110} (or note: "A2"), with to (the pitch it glides to, in Hz) and glide (seconds to get there), attack, hold and decay in seconds (decay is how long it takes to fade out), filter: "low" | "high" | "band" with cutoff in Hz and q. A richer sound is {layers: [record, record, ...]}: the layers sound together, and a layer takes any of those fields it does not set from the record that holds it. Any record, layered or not, also takes gain (0 to 1, loudness), tune (semitones up or down), length (stretches every attack, hold and decay; 1 is as written), tone (0 dark to 1 open), drive (0 to 1, grit), pan (-1 left to 1 right) and at (seconds to wait before it starts). The same record always makes the same sound.';

export const Play = defineAction({
  name: "Play",
  description:
    `An action step that plays sound at once, in the browser: @Play(sound) or @Play([sound, sound, ...]) for several together. ${SOUND_FIELDS} Keep each sound as a record in a list (a kit, a scale) and read it from there, so a Wave can draw it and a control can change it. Inside an Every the sounds land exactly on its beat, so a rhythm is an Every that advances a position and plays what that position holds; give a sound at to place it between beats (swing, a roll, a melody of several notes in one step). Its argument is read when the screen is drawn, before the other steps of the same Action run: in a step that also moves a position, play what the new position will hold.`,
  params: z.object({ sound: z.any() }),
});

/** What the renderer does with a @Play step. Anything else is not ours. */
export function runSoundAction(event: { type: string; params?: Record<string, unknown> }): boolean {
  if (event.type !== "Play") return false;
  playSound(event.params?.sound);
  return true;
}

const COLUMNS = 220;

export const Wave = defineComponent({
  name: "Wave",
  description:
    "The picture of a sound: its real waveform, drawn from the same record @Play plays, so it changes as the sound is changed. sound is one sound record (or several, drawn mixed together). label names it; the length in seconds is printed beside it. cursor (0 to 1) draws a marker at that share of its length. It is a display: it does not play.",
  props: z.object({ sound: z.any(), label: z.string().optional(), cursor: z.number().optional(), cls: z.string().optional() }),
  component: function WaveView({ props }) {
    const key = JSON.stringify(props.sound ?? null);
    const drawn = useMemo(() => {
      const sounds = soundList(JSON.parse(key));
      if (sounds.length === 0) return null;
      const spec: SoundSpec = sounds.length === 1 ? sounds[0] : { layers: sounds };
      const data = soundSamples(spec);
      const { lo, hi } = soundPeaks(data, COLUMNS);
      const top = Math.max(1e-4, ...hi, ...lo.map((v) => -v));
      const scale = 44 / Math.max(top, 0.25);
      const up = hi.map((v, i) => `${i ? "L" : "M"}${(i * 480) / (COLUMNS - 1)} ${50 - Math.max(0.6, v * scale)}`).join("");
      const down = lo.map((v, i) => `L${(i * 480) / (COLUMNS - 1)} ${50 + Math.max(0.6, -v * scale)}`).reverse().join("");
      return { path: up + down + "Z", seconds: data.length / SOUND_RATE, peak: top };
    }, [key]);
    if (!drawn) return <div className="hw-glass">No sound</div>;
    const cursor = Number.isFinite(props.cursor) ? Math.max(0, Math.min(1, props.cursor as number)) : null;
    const length = drawn.seconds < 1 ? `${Math.round(drawn.seconds * 1000)} ms` : `${drawn.seconds.toFixed(2)} s`;
    return (
      <figure className={`hw-meter hw-wave ${props.cls || ""}`} aria-label={`${props.label || "Sound"} waveform, ${length}`}>
        <svg viewBox="0 0 480 100" preserveAspectRatio="none" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${i * 60} 0V100`} stroke="#8193b1" opacity=".16" vectorEffect="non-scaling-stroke" />)}
          <path d="M0 50H480" stroke="#8193b1" opacity=".3" vectorEffect="non-scaling-stroke" />
          <path d={drawn.path} fill="var(--lamp)" stroke="var(--lamp)" strokeWidth=".6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {cursor === null ? null : <path d={`M${cursor * 480} 0V100`} stroke="#fff" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />}
        </svg>
        <figcaption><span>{props.label || "Sound"}</span><b>{length}</b></figcaption>
      </figure>
    );
  },
});

export const SOUND_ACTIONS = [Play];
