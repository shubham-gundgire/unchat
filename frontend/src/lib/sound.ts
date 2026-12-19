/**
 * Sound, as a building block.
 *
 * A sound is data: a record that describes one tone or one burst of noise, or
 * a record whose `layers` are such records. It is worked out here sample by
 * sample, with no audio hardware, so the picture a Wave draws and the sound a
 * @Play makes come from the same numbers, and the server can check a program
 * that uses sound without a browser. The browser only plays the finished
 * samples, at an exact time on the audio clock.
 */

export type SoundSpec = {
  wave?: string;
  freq?: number;
  note?: string | number;
  to?: number;
  glide?: number;
  attack?: number;
  hold?: number;
  decay?: number;
  filter?: string;
  cutoff?: number;
  q?: number;
  layers?: SoundSpec[];
  gain?: number;
  tune?: number;
  length?: number;
  tone?: number;
  drive?: number;
  pan?: number;
  at?: number;
};

export const SOUND_RATE = 44100;
const MAX_SECONDS = 6;

const num = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const NOTE_STEP: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** "A4" is 440, "C#3" and "Eb2" are read the usual way, and a bare number is a MIDI note. */
export function noteHz(note: unknown): number | undefined {
  if (typeof note === "number" && Number.isFinite(note)) return 440 * 2 ** ((note - 69) / 12);
  const m = /^\s*([a-g])([#b]?)(-?\d)\s*$/i.exec(String(note ?? ""));
  if (!m) return undefined;
  const midi = NOTE_STEP[m[1].toLowerCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * 2 ** ((midi - 69) / 12);
}

/** What was asked for, read as sounds: one record, a list of them, or nothing. */
export function soundList(value: unknown): SoundSpec[] {
  const list = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return list.filter((s): s is SoundSpec => Boolean(s) && typeof s === "object" && !Array.isArray(s)).slice(0, 64);
}

const SHAPE_FIELDS = ["wave", "freq", "note", "to", "glide", "attack", "hold", "decay", "filter", "cutoff", "q"] as const;

type Flat = { spec: SoundSpec; at: number; gain: number; tune: number; length: number; drive: number };

/** A sound and everything nested in it, as single tones with what the groups above them add. */
function flatten(spec: SoundSpec, up: Omit<Flat, "spec">, out: Flat[], depth = 0): void {
  const here = {
    at: up.at + Math.max(0, num(spec.at, 0)),
    gain: up.gain * clamp(num(spec.gain, 1), 0, 4),
    tune: up.tune + num(spec.tune, 0),
    length: up.length * clamp(num(spec.length, 1), 0.05, 8),
    drive: Math.max(up.drive, clamp(num(spec.drive, 0), 0, 1)),
  };
  const layers = Array.isArray(spec.layers) ? soundList(spec.layers) : null;
  if (layers) {
    // What a group says about shape (its wave, envelope and filter) is what its layers start from.
    const shared: SoundSpec = {};
    for (const k of SHAPE_FIELDS) if (spec[k] !== undefined && spec[k] !== null) (shared as Record<string, unknown>)[k] = spec[k];
    if (depth < 4) for (const l of layers.slice(0, 16)) flatten({ ...shared, ...l }, here, out, depth + 1);
    return;
  }
  if (out.length < 48) out.push({ spec, ...here });
}

/** A repeatable stream of noise: the same sound is the same samples every time. */
function noiseSource(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Takes the step out of a square or saw edge, so high notes do not buzz. */
function blep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** A standard two-pole filter, run in place. */
function filterInPlace(data: Float32Array, kind: string, cutoff: number, q: number, rate: number): void {
  const w = (2 * Math.PI * clamp(cutoff, 20, rate * 0.45)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * clamp(q, 0.1, 30));
  let b0: number, b1: number, b2: number;
  if (kind === "high") {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = b0;
  } else if (kind === "band") {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  } else {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = b0;
  }
  const a0 = 1 + alpha;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = y;
  }
}

function renderTone(f: Flat, rate: number): Float32Array {
  const s = f.spec;
  const attack = clamp(num(s.attack, 0.002), 0, 2);
  const hold = clamp(num(s.hold, 0), 0, 4) * f.length;
  const decay = clamp(num(s.decay, 0.25), 0.005, 6) * f.length;
  const seconds = Math.min(MAX_SECONDS, attack + hold + decay);
  const n = Math.max(1, Math.round(seconds * rate));
  const out = new Float32Array(n);
  const wave = String(s.wave || "sine").toLowerCase();
  const shift = 2 ** (f.tune / 12);
  const start = clamp((noteHz(s.note) ?? num(s.freq, 220)) * shift, 10, rate * 0.45);
  const end = s.to === undefined || s.to === null ? start : clamp(num(s.to, start) * shift, 10, rate * 0.45);
  // The pitch reaches its end after `glide` seconds (within about one percent).
  const glide = Math.max(0.001, clamp(num(s.glide, 0.05), 0, 4) * f.length) / 4.6;
  const noise = noiseSource(0x9e3779b9 ^ Math.round(start * 131));
  const level = clamp(num(s.gain, 1), 0, 4);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = t < attack ? t / attack : t < attack + hold ? 1 : Math.exp((-6.9 * (t - attack - hold)) / decay);
    let v: number;
    if (wave === "noise") v = noise();
    else {
      const hz = end + (start - end) * Math.exp(-t / glide);
      const dt = hz / rate;
      phase += dt;
      if (phase >= 1) phase -= 1;
      if (wave === "square") v = (phase < 0.5 ? 1 : -1) + blep(phase, dt) - blep((phase + 0.5) % 1, dt);
      else if (wave === "saw" || wave === "sawtooth") v = 2 * phase - 1 - blep(phase, dt);
      else if (wave === "triangle") v = 1 - 4 * Math.abs(phase - 0.5);
      else v = Math.sin(2 * Math.PI * phase);
    }
    out[i] = v * env * level;
  }
  const kind = String(s.filter || "").toLowerCase();
  if (kind === "low" || kind === "high" || kind === "band") filterInPlace(out, kind, num(s.cutoff, 2000) * (wave === "noise" ? 1 : shift), num(s.q, 0.7), rate);
  return out;
}

/**
 * The samples of one sound, from -1 to 1. Its own gain, pan and at are left
 * to whoever plays it; everything inside it is mixed in.
 */
export function renderSound(spec: SoundSpec, rate = SOUND_RATE): Float32Array {
  const flat: Flat[] = [];
  const top: SoundSpec = { ...spec, gain: 1, at: 0 };
  flatten(top, { at: 0, gain: 1, tune: 0, length: 1, drive: 0 }, flat);
  const parts = flat.map((f) => ({ f, data: renderTone(f, rate), offset: Math.round(Math.min(f.at, MAX_SECONDS) * rate) }));
  const n = Math.min(Math.round(MAX_SECONDS * rate), parts.reduce((m, p) => Math.max(m, p.offset + p.data.length), 1));
  const out = new Float32Array(n);
  for (const p of parts) {
    // A leaf's own gain is already in its samples; what the groups above it add is applied here.
    const own = clamp(num(p.f.spec.gain, 1), 0, 4);
    const groupGain = own > 0 ? p.f.gain / own : 0;
    const end = Math.min(n, p.offset + p.data.length);
    for (let i = p.offset; i < end; i++) out[i] += p.data[i - p.offset] * groupGain;
  }
  const tone = spec.tone === undefined || spec.tone === null ? 1 : clamp(num(spec.tone, 1), 0, 1);
  if (tone < 0.999) filterInPlace(out, "low", 150 * 2 ** (tone * 7), 0.7, rate);
  const drive = flat.reduce((m, f) => Math.max(m, f.drive), 0);
  if (drive > 0) {
    const k = 1 + drive * 9;
    const norm = Math.tanh(k);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * k) / norm;
  }
  // Never end on a step: the last few milliseconds fade to silence.
  const fade = Math.min(n, Math.round(rate * 0.004));
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return out;
}

const cache = new Map<string, Float32Array>();

/** The same description always gives the same samples, so they are kept. */
export function soundSamples(spec: SoundSpec): Float32Array {
  const { gain: _gain, pan: _pan, at: _at, ...rest } = spec;
  void _gain; void _pan; void _at;
  const key = JSON.stringify(rest);
  const held = cache.get(key);
  if (held) {
    cache.delete(key);
    cache.set(key, held);
    return held;
  }
  const data = renderSound(rest);
  cache.set(key, data);
  if (cache.size > 240) cache.delete(cache.keys().next().value as string);
  return data;
}

/** The highest and lowest sample in each of `columns` equal slices: what a waveform picture is drawn from. */
export function soundPeaks(data: Float32Array, columns: number): { lo: number[]; hi: number[] } {
  const lo: number[] = [], hi: number[] = [];
  const per = data.length / columns;
  for (let c = 0; c < columns; c++) {
    let a = 0, b = 0;
    const end = Math.min(data.length, Math.max(Math.floor(c * per) + 1, Math.floor((c + 1) * per)));
    for (let i = Math.floor(c * per); i < end; i++) {
      const v = data[i];
      if (v < a) a = v;
      if (v > b) b = v;
    }
    lo.push(a);
    hi.push(b);
  }
  return { lo, hi };
}

// ---------------------------------------------------------------------------
// Playing (browser only)
// ---------------------------------------------------------------------------

type Engine = { ctx: AudioContext; out: AudioNode; buffers: WeakMap<Float32Array, AudioBuffer> };
let engine: Engine | null = null;
/** The audio-clock time the sounds of the Action now running belong to (set by a clock such as Every). */
let due: number | null = null;

function getEngine(): Engine | null {
  if (engine) return engine;
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx({ latencyHint: "interactive" });
  // Many sounds at once stay clean: the sum is held under full scale instead of clipping.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 9;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(limiter).connect(ctx.destination);
  engine = { ctx, out: master, buffers: new WeakMap() };
  return engine;
}

/** True once sound has been played here: a clock then runs a little ahead, so sounds land on the beat. */
export function soundRunning(): boolean {
  return engine !== null && engine.ctx.state === "running";
}

/**
 * A steady beat on the audio clock. Each call to run() is one beat: every
 * sound `work` plays starts at the same exact moment, `ahead` milliseconds
 * from now on the first beat and exactly `gap` seconds after the previous beat
 * from then on, however unevenly the timer that calls it wakes up.
 */
export function createBeat() {
  let last: number | null = null;
  return {
    run<T>(ahead: number, gap: number, work: () => T): T {
      const e = engine;
      if (!e || e.ctx.state !== "running") {
        last = null;
        return work();
      }
      const ideal = e.ctx.currentTime + Math.max(0, ahead) / 1000;
      let t = last === null ? ideal : last + gap;
      // A stall (a hidden tab, a long task) or a slow drift between the two clocks: start again from now.
      if (Math.abs(t - ideal) > 0.06) t = ideal;
      last = t;
      due = Math.max(t, e.ctx.currentTime);
      try {
        return work();
      } finally {
        due = null;
      }
    },
  };
}

/** Plays one sound or several together. Returns how many were started. */
export function playSound(value: unknown): number {
  const sounds = soundList(value);
  if (sounds.length === 0) return 0;
  const e = getEngine();
  if (!e) return 0;
  if (e.ctx.state === "suspended") void e.ctx.resume();
  const base = due ?? e.ctx.currentTime + 0.004;
  let started = 0;
  for (const s of sounds) {
    const gain = clamp(num(s.gain, 1), 0, 4);
    if (gain <= 0) continue;
    const data = soundSamples(s);
    let buffer = e.buffers.get(data);
    if (!buffer) {
      buffer = e.ctx.createBuffer(1, data.length, SOUND_RATE);
      buffer.getChannelData(0).set(data);
      e.buffers.set(data, buffer);
    }
    const src = e.ctx.createBufferSource();
    src.buffer = buffer;
    const level = e.ctx.createGain();
    level.gain.value = gain;
    let tail: AudioNode = src.connect(level);
    const pan = clamp(num(s.pan, 0), -1, 1);
    if (pan !== 0 && typeof e.ctx.createStereoPanner === "function") {
      const p = e.ctx.createStereoPanner();
      p.pan.value = pan;
      tail = tail.connect(p);
    }
    tail.connect(e.out);
    src.start(base + clamp(num(s.at, 0), 0, 30));
    started++;
  }
  return started;
}
