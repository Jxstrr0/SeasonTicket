/**
 * How far apart two colours look to a player who can't tell red from green (about 1 man in 12).
 * Used to spot two shirts that are easy to tell apart for most people and the same brown for him.
 */

/** Linear RGB as seen without the green or the red cones (Machado and others, 2009, full strength). */
const SIGHT = [
  [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
];

type Rgb = readonly [number, number, number];

/** CIE Lab, where equal distances look about equally different. */
function lab(rgb: Rgb, m: readonly number[]): Rgb {
  const lin = rgb.map((v) => (v <= 10 ? v / 3294 : Math.pow((v / 255 + 0.055) / 1.055, 2.4)));
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * lin[0] + m[i + 1] * lin[1] + m[i + 2] * lin[2])));
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** The smaller of the two differences: under about 10 they are one colour, over 25 they are easy to tell apart. */
export function colourBlindGap(a: Rgb, b: Rgb): number {
  return Math.min(
    ...SIGHT.map((m) => {
      const p = lab(a, m);
      const q = lab(b, m);
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    }),
  );
}
