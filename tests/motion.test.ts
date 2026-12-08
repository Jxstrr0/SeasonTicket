import { describe, expect, it } from 'vitest';
import { setupWithBench } from './helpers/spatialFixtures';
import { hermite, hermiteSlope, slopeAt, slopeFromSpeeds } from '../src/ui/motionCurve';
import { createSpatial, stepSpatial } from '../src/sim/spatial/engine';
import { MatchTape } from '../src/ui/career/match3dTape';
import type { MatchFrame3D } from '../src/render/match/types';

function emptyFrame(): MatchFrame3D {
  return {
    px: new Float32Array(22), py: new Float32Array(22), vx: new Float32Array(22), vy: new Float32Array(22),
    on: new Uint8Array(22), who: new Int16Array(22), ballX: 0, ballY: 0, ballZ: 0, ballState: 0, owner: -1,
    inHands: false, overhead: false, matchMs: 0, cues: [],
  };
}

describe('smooth paths between engine steps', () => {
  it('passes through both ends and leaves and arrives at the given speeds', () => {
    expect(hermite(2, 5, 1, -3, 0.1, 0)).toBeCloseTo(2, 12);
    expect(hermite(2, 5, 1, -3, 0.1, 1)).toBeCloseTo(5, 12);
    expect(hermiteSlope(2, 5, 1, -3, 0.1, 0)).toBeCloseTo(1, 9);
    expect(hermiteSlope(2, 5, 1, -3, 0.1, 1)).toBeCloseTo(-3, 9);
  });

  it('draws a thrown ball exactly when it is given the true speeds', () => {
    // z = 3t - 4.9t^2 over 0.1 s steps.
    const z = (t: number): number => 3 * t - 4.9 * t * t;
    const v = (t: number): number => 3 - 9.8 * t;
    for (let u = 0; u <= 1; u += 0.125) {
      const t = 0.3 + 0.1 * u;
      expect(hermite(z(0.3), z(0.4), v(0.3), v(0.4), 0.1, u)).toBeCloseTo(z(t), 9);
    }
  });

  it('takes the slope at a step from the steps either side, or the one there is', () => {
    expect(slopeAt(0, 1, 3, 0.1, 0.1)).toBeCloseTo(15, 9);
    expect(slopeAt(Number.NaN, 1, 3, 0.1, 0.1)).toBeCloseTo(20, 9);
    expect(slopeAt(0, 1, Number.NaN, 0.1, 0.1)).toBeCloseTo(10, 9);
    expect(slopeAt(Number.NaN, 1, Number.NaN, 0, 0)).toBe(0);
    // Steady speeding up: the engine's stored speeds lag half a step, the slope does not.
    expect(slopeFromSpeeds(4, 5)).toBeCloseTo(5.5, 9);
  });

  // A stretch of a real match, drawn at 60 frames a second as the 3D view draws it.
  const m = createSpatial(setupWithBench(), 'motion1', 'fine');
  const tape = new MatchTape();
  const f = emptyFrame();
  const frames: { ms: number; px: number[]; py: number[]; vx: number[]; vy: number[]; on: number[] }[] = [];
  const steps = new Map<number, { px: number[]; py: number[] }>();
  let exact = 0;
  let checked = 0;
  let drawn = -1;
  while (m.clockMs < 180_000) {
    stepSpatial(m);
    tape.capture(m);
    steps.set(m.clockMs, { px: Array.from(m.px), py: Array.from(m.py) });
    const shown = MatchTape.shown(m.clockMs);
    if (m.clockMs < 60_000) continue;
    if (drawn < 0) drawn = shown;
    // The step the view has just reached: drawn exactly where the engine had everyone.
    const at = steps.get(shown);
    if (at) {
      tape.frameAt(shown, f);
      checked++;
      let ok = true;
      for (let i = 0; i < 22; i++) if (Math.abs(f.px[i] - at.px[i]) > 1e-4 || Math.abs(f.py[i] - at.py[i]) > 1e-4) ok = false;
      if (ok) exact++;
    }
    while (drawn + 1000 / 60 <= shown) {
      drawn += 1000 / 60;
      tape.frameAt(drawn, f);
      frames.push({ ms: drawn, px: Array.from(f.px), py: Array.from(f.py), vx: Array.from(f.vx), vy: Array.from(f.vy), on: Array.from(f.on) });
    }
  }

  it('puts every player exactly where the engine has him at each step', () => {
    expect(checked).toBeGreaterThan(1000);
    expect(exact).toBe(checked);
  });

  it('changes speed smoothly instead of in a jump at every step', () => {
    // Speed changes between frames 1/60 s apart, ignoring restarts (players put back in place).
    const jumps: number[] = [];
    for (let k = 1; k < frames.length; k++) {
      const a = frames[k - 1];
      const b = frames[k];
      for (let i = 0; i < 22; i++) {
        if (!a.on[i] || !b.on[i]) continue;
        if (Math.hypot(b.px[i] - a.px[i], b.py[i] - a.py[i]) > 0.5) continue;
        jumps.push(Math.hypot(b.vx[i] - a.vx[i], b.vy[i] - a.vy[i]));
      }
    }
    jumps.sort((x, y) => x - y);
    // A sprinter speeds up at about 4-7 m/s/s: about 0.1 m/s a frame. Before 1.10 the speed
    // the view used stood still for six frames, then jumped by up to 0.7 m/s.
    expect(jumps[Math.floor(jumps.length * 0.99)]).toBeLessThan(0.25);
  });

  it('never sends a player off faster than anyone can run between two steps', () => {
    let fastest = 0;
    for (const fr of frames) for (let i = 0; i < 22; i++) if (fr.on[i]) fastest = Math.max(fastest, Math.hypot(fr.vx[i], fr.vy[i]));
    expect(fastest).toBeLessThan(15);
  });
});
