/**
 * How smoothly a match ran (1.19.1.0, Kelbo, 2 January 2027), as one plain word for the anonymous
 * play counts: "smooth", "okay" or "slow". The 2D pitch loop (`livePitchLoop`, app.ts), which also
 * drives the 3D match, calls `frameSeen` on frames it was drawing anyway: no loop and no timer of
 * its own, so a paused or resting match adds nothing and is never woken.
 *
 * Each whole second of play gives one sample: the frames drawn, as a share of what the game was
 * trying to draw (a screen's usual 60 a second). The word is the middle (median) sample, and there
 * is no word under five seconds of play. Only the word is ever sent: no frame count, nothing about
 * the device. Kept free of imports so the first load stays small.
 */
const TARGET_FPS = 60;
/** A longer wait than this between two frames is a phone put away or a stopped match, not a slow frame. */
const GAP_MS = 500;
const MIN_SAMPLES = 5;
/** Two hours of match frames: plenty for a visit, and the list can't grow for ever. */
const MAX_SAMPLES = 7200;

const samples: number[] = [];
/** Where the stretch since the last finished week starts in `samples`. */
let stretchFrom = 0;
let windowFrom = 0;
let lastFrame = 0;
let frames = 0;

/** One frame of a match in play was drawn, at `now` (ms). `target` is the rate the game was after. */
export function frameSeen(now: number, target = TARGET_FPS): void {
  if (!windowFrom || now - lastFrame > GAP_MS) {
    windowFrom = now;
    frames = 0;
  } else {
    frames += 1;
    if (now - windowFrom >= 1000) {
      if (samples.length < MAX_SAMPLES) samples.push((frames * 1000) / (now - windowFrom) / target);
      windowFrom = now;
      frames = 0;
    }
  }
  lastFrame = now;
}

/** Play stopped or starts again: the part-second in hand is dropped, so a pause never counts as slow. */
export function framesRest(): void {
  windowFrom = 0;
}

/** The word for a list of samples (each a share of the target rate), or nothing under five seconds. */
export function smoothWord(list: readonly number[]): 'smooth' | 'okay' | 'slow' | undefined {
  if (list.length < MIN_SAMPLES) return undefined;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return median >= 0.85 ? 'smooth' : median >= 0.55 ? 'okay' : 'slow';
}

/** The fact for a note: `{ fps: word }`, or `{}` when there was too little play to say. */
function fact(list: readonly number[]): { fps?: string } {
  const fps = smoothWord(list);
  return fps ? { fps } : {};
}

/** For the note that ends a week: the matches watched since the last one. */
export function stretchSmooth(): { fps?: string } {
  const out = fact(samples.slice(stretchFrom));
  stretchFrom = samples.length;
  return out;
}

/** For the note sent as the page is put away: the whole visit. */
export function visitSmooth(): { fps?: string } {
  return fact(samples);
}

/** For tests: forget every sample. */
export function resetSmooth(): void {
  samples.length = 0;
  stretchFrom = 0;
  windowFrom = 0;
}
