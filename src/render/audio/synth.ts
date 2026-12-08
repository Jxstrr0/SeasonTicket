/**
 * Small sounds made in code (Stage 7.2): the button tap, the visitor's knock, the phone,
 * the newspaper's page, the press cameras, the war-room clock and the office's room tone;
 * and since 1.9.0.0 the stadium builder's hammer, the season's closing chimes (a fanfare for
 * a trophy, a sad fall for losing the club) and the rain and wind of a match day.
 * Each is a plain array of samples, so they cost no download and can be tested without a
 * browser. The noise comes from a fixed-seed generator, so a sound is the same every time.
 */
import tuning from '../../data/tuning/audio.json';

export type SynthKey = keyof typeof tuning.ui.gain;
/** The made sounds that loop: the office's room tone and the match day's weather. */
export type LoopKey = 'room' | 'rain' | 'wind';

/** A tiny fixed-seed noise source (-1 to 1). */
function noise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0x1_0000_0000) * 2 - 1;
  };
}

/** One-pole low-pass, in place. */
function lowpass(x: Float32Array, hz: number, rate: number): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  for (let i = 0; i < x.length; i++) x[i] = y += a * (x[i] - y);
  return x;
}

/** One-pole high-pass, in place. */
function highpass(x: Float32Array, hz: number, rate: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * hz) / rate);
  let px = 0;
  let py = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    py = a * (py + v - px);
    px = v;
    x[i] = py;
  }
  return x;
}

/** A resonant body (two-pole band-pass) ringing at `hz`, decaying over about `q` cycles. */
function resonate(x: Float32Array, hz: number, q: number, rate: number): Float32Array {
  const w = (2 * Math.PI * hz) / rate;
  const r = Math.exp(-w / (2 * q));
  const b1 = 2 * r * Math.cos(w);
  const b2 = -r * r;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = (1 - r) * x[i] + b1 * y1 + b2 * y2;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
  return x;
}

/** Scales so the loudest sample is `peak`. */
function normalise(x: Float32Array, peak: number): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}

/** Adds `src` into `out` from sample `at`. */
function mixIn(out: Float32Array, src: Float32Array, at: number, gain = 1): void {
  for (let i = 0; i < src.length && at + i < out.length; i++) if (at + i >= 0) out[at + i] += src[i] * gain;
}

/** A short burst of noise with an exponential decay of `tau` seconds. */
function burst(seconds: number, tau: number, rate: number, seed: number): Float32Array {
  const n = Math.max(1, Math.round(seconds * rate));
  const r = noise(seed);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * Math.exp(-i / rate / tau);
  return x;
}

/** A soft, dry tick for buttons: a little wooden click. */
function tap(rate: number): Float32Array {
  const x = burst(0.05, 0.006, rate, 7);
  resonate(x, 1900, 6, rate);
  return normalise(highpass(x, 400, rate), 0.9);
}

/** Two knuckle knocks on a wooden door. */
function knock(rate: number): Float32Array {
  const out = new Float32Array(Math.round(0.62 * rate));
  const one = (seed: number, hz: number): Float32Array => {
    const thud = burst(0.16, 0.025, rate, seed);
    resonate(thud, hz, 4, rate);
    const click = burst(0.01, 0.002, rate, seed + 1);
    resonate(click, 2300, 3, rate);
    mixIn(thud, click, 0, 0.2);
    return lowpass(thud, 3000, rate);
  };
  mixIn(out, one(11, 170), 0);
  mixIn(out, one(13, 185), Math.round(0.23 * rate), 0.9);
  return normalise(highpass(out, 70, rate), 0.95);
}

/** A desk phone's double ring, twice. */
function ring(rate: number): Float32Array {
  const seconds = 2.6;
  const out = new Float32Array(Math.round(seconds * rate));
  const bursts = [0, 0.45, 1.6, 2.05];
  for (const at of bursts) {
    const n = Math.round(0.38 * rate);
    const start = Math.round(at * rate);
    for (let i = 0; i < n && start + i < out.length; i++) {
      const t = i / rate;
      // Two tones, warbled at 20 Hz like an old bell ringer, with soft edges.
      const warble = 0.5 + 0.5 * Math.sign(Math.sin(2 * Math.PI * 20 * t));
      const env = Math.min(1, t / 0.01, (0.38 - t) / 0.03);
      const v = Math.sin(2 * Math.PI * 1020 * t) * warble + Math.sin(2 * Math.PI * 1260 * t) * (1 - warble);
      out[start + i] += 0.5 * v * env;
    }
  }
  return normalise(lowpass(out, 4500, rate), 0.6);
}

/** A newspaper page turned: a rising rustle and a soft flap. */
function page(rate: number): Float32Array {
  const n = Math.round(0.5 * rate);
  const r = noise(21);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    // Rustle swells and fades; crackle comes from random sparse spikes.
    const env = Math.sin(Math.PI * Math.min(1, t * 1.25)) ** 2;
    const crackle = r() > 0.94 ? r() * 2 : 0;
    x[i] = (r() * 0.5 + crackle) * env;
  }
  highpass(x, 900, rate);
  lowpass(x, 7000, rate);
  const flap = burst(0.12, 0.03, rate, 23);
  lowpass(flap, 500, rate);
  mixIn(x, flap, Math.round(0.36 * rate), 2.5);
  return normalise(x, 0.7);
}

/** One press camera's shutter: a sharp double click. */
function shutter(rate: number): Float32Array {
  const out = new Float32Array(Math.round(0.14 * rate));
  const click = (seed: number): Float32Array => {
    const c = burst(0.025, 0.003, rate, seed);
    resonate(c, 3200, 3, rate);
    return highpass(c, 1200, rate);
  };
  mixIn(out, click(31), 0);
  mixIn(out, click(33), Math.round(0.07 * rate), 0.7);
  return normalise(out, 0.85);
}

/** A wall clock's tick. */
function tick(rate: number): Float32Array {
  const x = burst(0.04, 0.004, rate, 41);
  resonate(x, 2800, 8, rate);
  return normalise(highpass(x, 1000, rate), 0.7);
}

/** Fades the last `fade` samples of `x` into its start, so the result loops without a seam. */
function seamless(x: Float32Array, fade: number): Float32Array {
  const n = x.length;
  const out = x.slice(0, n - fade);
  for (let i = 0; i < fade; i++) {
    const u = i / fade;
    out[i] = out[i] * Math.sin((u * Math.PI) / 2) + x[n - fade + i] * Math.cos((u * Math.PI) / 2);
  }
  return out;
}

/**
 * The office's room tone: a few seconds of soft, low air (brown noise) that loops without a
 * seam, its end faded into its start.
 */
function room(rate: number): Float32Array {
  const seconds = tuning.office.roomToneS;
  const fade = Math.round(1 * rate);
  const n = Math.round(seconds * rate) + fade;
  const r = noise(51);
  const x = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    b = (b + 0.02 * r()) * 0.998;
    x[i] = b;
  }
  highpass(x, 40, rate);
  lowpass(x, 600, rate);
  return normalise(seamless(x, fade), 0.5);
}

/**
 * Rain on a match day: a steady hiss of rain on the stands' roofs with single drops
 * spattering close by, looping without a seam.
 */
function rain(rate: number): Float32Array {
  const fade = Math.round(1.5 * rate);
  const n = Math.round(tuning.weather.rainS * rate) + fade;
  const r = noise(61);
  const x = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    // Half white, half brown: a full hiss with some body under it.
    b = (b + 0.08 * r()) * 0.99;
    x[i] = 0.5 * r() + b;
  }
  highpass(x, 500, rate);
  lowpass(x, 7500, rate);
  normalise(x, 0.5);
  // Close drops: short, bright ticks at random moments, a few dozen a second.
  const drop = (seed: number, hz: number): Float32Array => {
    const d = burst(0.03, 0.004, rate, seed);
    resonate(d, hz, 5, rate);
    return highpass(d, 1500, rate);
  };
  const shapes = [drop(63, 2600), drop(65, 3400), drop(67, 4300)];
  const pick = noise(69);
  const every = Math.round(rate / tuning.weather.dropsPerS);
  for (let at = 0; at < n; at += Math.round(every * (0.3 + 1.4 * Math.abs(pick())))) {
    mixIn(x, shapes[Math.floor(Math.abs(pick()) * 3) % 3], at, 0.15 + 0.35 * Math.abs(pick()));
  }
  return normalise(seamless(x, fade), 0.6);
}

/**
 * Wind across an open ground: low rushing air that rises and falls in gusts. The gusts
 * repeat a whole number of times in the loop, so it loops without a seam.
 */
function wind(rate: number): Float32Array {
  const seconds = tuning.weather.windS;
  const fade = Math.round(1.5 * rate);
  const n = Math.round(seconds * rate) + fade;
  const r = noise(71);
  const x = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    b = (b + 0.03 * r()) * 0.995;
    x[i] = b;
  }
  highpass(x, 90, rate);
  lowpass(x, 1400, rate);
  // A gust's whistle: a little noise rung high, louder as the gust peaks.
  const hiss = new Float32Array(n);
  for (let i = 0; i < n; i++) hiss[i] = r();
  resonate(hiss, 620, 9, rate);
  normalise(x, 1);
  normalise(hiss, 1);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const g = 0.55 + 0.3 * Math.sin((2 * Math.PI * t) / seconds) + 0.15 * Math.sin((2 * Math.PI * 3 * t) / seconds + 1.3);
    x[i] = x[i] * g + hiss[i] * 0.12 * g * g;
  }
  return normalise(seamless(x, fade), 0.6);
}

/** A struck bell: a few partials that fade, the high ones first. */
function bell(out: Float32Array, at: number, hz: number, seconds: number, gain: number, rate: number): void {
  const partials: readonly [number, number, number][] = [
    // ratio, loudness, decay (s)
    [1, 1, seconds],
    [2, 0.45, seconds * 0.5],
    [3, 0.22, seconds * 0.3],
    [4.2, 0.12, seconds * 0.15],
  ];
  const n = Math.round(seconds * 1.6 * rate);
  for (let i = 0; i < n && at + i < out.length; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.004);
    let v = 0;
    for (const [ratio, amp, tau] of partials) v += amp * Math.exp(-t / tau) * Math.sin(2 * Math.PI * hz * ratio * t);
    out[at + i] += v * attack * gain;
  }
}

/** Notes, in hertz, from semitones above A4. */
const note = (semis: number): number => 440 * 2 ** (semis / 12);

/** The season is over: three soft chimes, rising. */
function chime(rate: number): Float32Array {
  const out = new Float32Array(Math.round(2.2 * rate));
  [3, 7, 10].forEach((s, i) => bell(out, Math.round(i * 0.22 * rate), note(s), 0.9, 0.8 - i * 0.1, rate));
  return normalise(lowpass(out, 6000, rate), 0.8);
}

/** A trophy: a bright run up a major chord, its top note held with the chord under it. */
function fanfare(rate: number): Float32Array {
  const out = new Float32Array(Math.round(2.5 * rate));
  const run = [3, 7, 10, 15, 19];
  run.forEach((s, i) => bell(out, Math.round(i * 0.13 * rate), note(s), i === run.length - 1 ? 1.1 : 0.6, 0.75, rate));
  const end = Math.round(run.length * 0.13 * rate);
  for (const s of [3, 7, 10]) bell(out, end, note(s), 1.1, 0.35, rate);
  return normalise(lowpass(out, 7000, rate), 0.85);
}

/** The club is gone: two low notes falling, slow and soft. */
function sorrow(rate: number): Float32Array {
  const out = new Float32Array(Math.round(2.4 * rate));
  bell(out, 0, note(-2), 1.1, 0.9, rate);
  bell(out, Math.round(0.55 * rate), note(-7), 1.2, 0.9, rate);
  return normalise(lowpass(out, 2500, rate), 0.7);
}

/**
 * A stand ordered at the builder: two hammer blows on steel and the rattle of a ratchet.
 */
function build(rate: number): Float32Array {
  const out = new Float32Array(Math.round(0.9 * rate));
  const clank = (seed: number): Float32Array => {
    const c = burst(0.35, 0.05, rate, seed);
    const ring = c.slice();
    resonate(ring, 1480, 40, rate);
    resonate(c, 3900, 25, rate);
    mixIn(ring, c, 0, 0.5);
    const thud = burst(0.06, 0.01, rate, seed + 1);
    lowpass(thud, 900, rate);
    mixIn(ring, thud, 0, 3);
    return ring;
  };
  mixIn(out, clank(81), 0);
  mixIn(out, clank(83), Math.round(0.26 * rate), 0.8);
  for (let k = 0; k < 6; k++) {
    const t = burst(0.015, 0.002, rate, 85 + k);
    resonate(t, 2600, 4, rate);
    mixIn(out, t, Math.round((0.58 + k * 0.045) * rate), 0.6);
  }
  return normalise(highpass(out, 80, rate), 0.9);
}

const MAKERS: Record<SynthKey | LoopKey, (rate: number) => Float32Array> = {
  tap,
  knock,
  ring,
  page,
  shutter,
  tick,
  build,
  chime,
  fanfare,
  sorrow,
  room,
  rain,
  wind,
};

/** The samples (mono, at `rate`) for a made sound. */
export function synth(key: SynthKey | LoopKey, rate: number): Float32Array {
  return MAKERS[key](rate);
}

export const SYNTH_KEYS = Object.keys(tuning.ui.gain) as SynthKey[];
