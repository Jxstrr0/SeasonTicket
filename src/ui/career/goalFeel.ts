/**
 * How a goal in your own match feels: what the banner says, a short jolt of the pitch, a wash of
 * the scoring side's colour and a buzz of the phone. Live matches only, at the moment the goal
 * reaches the screen (Atmosphere.onGoal). Numbers are in atmosphere.json (`goalFeel`).
 */
import tuning from '../../data/tuning/atmosphere.json';

const T = tuning.goalFeel;

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The banner's first line, from your side's view, with the score after the goal. */
export function goalHeadline(ours: boolean, forUs: number, against: number): string {
  if (!ours) return forUs === against ? 'They level it' : 'They score';
  if (forUs === against) return 'Level!';
  return forUs === against + 1 ? 'In front!' : 'GOAL!';
}

/** Phones that can buzz do (an iPhone's browser can't): long for yours, one short knock for theirs. */
export function goalBuzz(ours: boolean): void {
  if (reducedMotion()) return;
  try {
    navigator.vibrate?.(ours ? T.buzzOurs : T.buzzTheirs);
  } catch {
    // Blocked: the goal is still on screen.
  }
}

/** Jolts the pitch and washes it in `colour`. Nothing moves with reduced motion. */
export function goalJolt(pitch: HTMLElement, wash: HTMLElement, colour: string, ours: boolean): void {
  if (reducedMotion() || typeof pitch.animate !== 'function') return;
  const px = ours ? T.shakePx : T.shakePxTheirs;
  const steps = T.shakeSteps;
  const frames = Array.from({ length: steps + 1 }, (_, i) => {
    const left = 1 - i / steps;
    const x = i === 0 ? 0 : (i % 2 ? px : -px) * left;
    return { transform: `translate(${x.toFixed(1)}px, ${(-x * 0.6).toFixed(1)}px)` };
  });
  pitch.animate(frames, { duration: T.shakeMs, easing: 'linear' });
  if (!ours) return;
  wash.style.background = colour;
  wash.animate([{ opacity: T.wash }, { opacity: 0 }], { duration: T.washMs, easing: 'ease-out' });
}
