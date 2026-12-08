/**
 * Smooth paths between engine steps (1.10.0.0). The engine moves everyone ten times a match
 * second; drawing straight lines between those steps makes each player's speed jump at
 * every step, which shows as a small stutter on a 60 Hz screen, worst on the 3D players.
 * These curves pass through every engine position (so nothing the engine decided moves)
 * but bend smoothly from one step to the next, and give a speed that changes smoothly too,
 * so the running animation and the facing follow the same path the eye sees.
 *
 * Display only: nothing here is read by the sim, so saves, replays and match results are
 * untouched.
 */

/** Hermite basis values at u (0 to 1 across the step). */
function basis(u: number): [number, number, number, number] {
  const u2 = u * u;
  const u3 = u2 * u;
  return [2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, -2 * u3 + 3 * u2, u3 - u2];
}

/**
 * Position at u (0 to 1) on the cubic from p0 to p1 over h seconds, leaving p0 at speed m0
 * and arriving at p1 at speed m1 (both per second).
 */
export function hermite(p0: number, p1: number, m0: number, m1: number, h: number, u: number): number {
  const [a, b, c, d] = basis(u);
  return a * p0 + b * h * m0 + c * p1 + d * h * m1;
}

/** Speed (per second) at u on the same cubic. */
export function hermiteSlope(p0: number, p1: number, m0: number, m1: number, h: number, u: number): number {
  const u2 = u * u;
  return ((6 * u2 - 6 * u) * (p0 - p1)) / h + (3 * u2 - 4 * u + 1) * m0 + (3 * u2 - 2 * u) * m1;
}

/**
 * The slope at a step from the positions either side of it (Catmull-Rom): the average of
 * the two steps' speeds. `prev` or `next` may be NaN when there is no step there, and the
 * slope is then the one step's speed.
 */
export function slopeAt(prev: number, at: number, next: number, hPrev: number, hNext: number): number {
  const okPrev = Number.isFinite(prev) && hPrev > 0;
  const okNext = Number.isFinite(next) && hNext > 0;
  if (okPrev && okNext) return ((at - prev) / hPrev + (next - at) / hNext) / 2;
  if (okNext) return (next - at) / hNext;
  if (okPrev) return (at - prev) / hPrev;
  return 0;
}

/**
 * The slope at a step from the engine's own speeds, for a drawing that only has the steps
 * up to now (the 2D pitch). The engine moves a player by his new speed, so the speed it
 * stores is really the speed half a step back; this carries it on to the step itself.
 */
export function slopeFromSpeeds(vBefore: number, vAt: number): number {
  return 1.5 * vAt - 0.5 * vBefore;
}
