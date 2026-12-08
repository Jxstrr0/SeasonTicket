/**
 * The stadium announcer (1.9.0.0): the home club's PA voice, recorded with ElevenLabs
 * (docs/ANNOUNCER.md). This turns what happens in a match into his lines and plays them in
 * step with the screen's clock, one at a time:
 *
 * - Before kick-off, on a fresh match: the welcome to the home ground, then a word for a
 *   final, a playoff or a derby, and a rain notice.
 * - A goal: "Goal for <home club>!" for the home side, "Goal for the visitors." for the away
 *   side, once the roar is up.
 * - The added-time board, half-time, extra time, penalties and full time (after the crowd's
 *   reaction), and substitutions.
 *
 * A line plays a set time after its moment reaches the screen and is dropped if it can't
 * start soon enough (a fast-forward, or a busier moment). A goal or the final whistle cuts a
 * lesser line short. While he speaks the crowd's beds dip under him. He never names a player,
 * so every line fits every career. Presentation only: nothing here touches the match.
 */
import tuning from '../../data/tuning/atmosphere.json';
import { PaAudio, type PaLine } from '../../render/audio/announcer';
import type { SpatialMatch } from '../../sim/spatial/state';
import { PERIOD } from '../../sim/spatial/types';
import type { Moment } from './matchMoments';

const A = tuning.announcer;
/** How often (real ms) he checks for a line to say between screen frames. */
const TICK_MS = 100;

export type PaKind = keyof typeof A.afterS;

export interface PaCue {
  /** The match time (engine ms) of the moment it answers. */
  ms: number;
  /** The line's file name, without the folder or .mp3. */
  id: string;
  kind: PaKind;
}

/** What kind of match it is, for the welcome. */
export interface Occasion {
  homeId: string;
  stage: 'league' | 'quarterFinal' | 'semiFinal' | 'final';
  derby: boolean;
  /** A live match gets the welcome; a replay starts without it. */
  intro: boolean;
}

/** Minor lines give way at speed and to anything bigger. */
const MINOR = new Set<PaKind>(['added', 'sub']);

/** The lines before kick-off for this occasion (and a rain day), in order. */
export function introFor(o: Occasion, rain: boolean): string[] {
  const out = [`welcome-${o.homeId}`];
  if (o.stage === 'final') out.push('final');
  else if (o.stage !== 'league') out.push('playoff');
  else if (o.derby) out.push('derby');
  if (rain) out.push('rain');
  return out;
}

/** Every line one match could need, so they can load before they are wanted. */
export function linesFor(o: Occasion, rain: boolean): string[] {
  return [
    ...(o.intro ? introFor(o, rain) : []),
    `goal-${o.homeId}`,
    'goal-away',
    'half',
    'extra',
    'pens',
    'full',
    'sub-home',
    'sub-away',
    ...[1, 2, 3, 4, 5, 6].map((n) => `added-${n}`),
  ];
}

/**
 * The lines for one moment, given how the match stands just after it (`period`) and whose
 * ground it is. Pure, so it is tested without a browser.
 */
export function paFor(mo: Moment, period: number, homeId: string): PaCue[] {
  const ms = mo.ms;
  if (mo.kind === 'goal') return [mo.side === 0 ? { ms, id: `goal-${homeId}`, kind: 'goal' } : { ms, id: 'goal-away', kind: 'goal' }];
  if (mo.kind !== 'event') return [];
  const e = mo.event;
  if (e.kind === 'sub') return [{ ms, id: e.side === 0 ? 'sub-home' : 'sub-away', kind: 'sub' }];
  if (e.kind !== 'whistle') return [];
  if (e.note === 'half') return [{ ms, id: 'half', kind: 'half' }];
  if (e.note === 'full' && period === PERIOD.ET_FIRST) return [{ ms, id: 'extra', kind: 'extra' }];
  if (e.note === 'etFull' && period === PERIOD.SHOOTOUT) return [{ ms, id: 'pens', kind: 'pens' }];
  if (period === PERIOD.DONE && (e.note === 'full' || e.note === 'etFull' || e.note === 'shootout')) return [{ ms, id: 'full', kind: 'full' }];
  return [];
}

/** The added-time line for a board of `minutes`, or null for none. */
export function addedFor(ms: number, minutes: number): PaCue | null {
  if (!(minutes >= 1)) return null;
  return { ms, id: `added-${Math.min(6, Math.round(minutes))}`, kind: 'added' };
}

interface Waiting extends PaCue {
  /** Real time (ms) the screen's clock reached the moment; 0 until it has. */
  dueAt: number;
  /** Order it was queued in, so the welcome's lines keep theirs. */
  order: number;
}

export class Announcer {
  private readonly audio = new PaAudio();
  private occasion: Occasion | null = null;
  private queue: Waiting[] = [];
  private line: (PaLine & { kind: PaKind }) | null = null;
  /** Real time (ms) until which nothing new starts: the line, then a breath. */
  private quietUntil = 0;
  private ducked = false;
  private order = 0;
  private match: SpatialMatch | null = null;
  private added = -1;
  private addedPeriod = -1;
  private lastSub = [-Infinity, -Infinity];
  /** A match that hasn't kicked off: the welcome is still to come. */
  private introPending = false;
  /** The screen's match time and speed, as last shown. */
  private atMs = 0;
  private speed = 1;
  /**
   * His own clock: the screens show the match only while it moves (the text-only screen once a
   * match minute), but the welcome comes before kick-off and full time after the last step.
   */
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Push the crowd down (`level` under 1) or let it back (1). */
  onDuck: ((level: number) => void) | null = null;

  /** Who is at home, and what kind of match it is. */
  setOccasion(o: Occasion | null): void {
    this.occasion = o;
    this.prepare();
  }

  /** A match screen opened: load the lines, and keep time. */
  prepare(): void {
    if (this.occasion) this.audio.load(linesFor(this.occasion, this.rain));
    if (!this.timer && this.match && typeof setInterval === 'function') this.timer = setInterval(() => this.tick(performance.now()), TICK_MS);
  }

  private get rain(): boolean {
    return this.match?.setup.weather === 'rain';
  }

  /**
   * A new match on screen, or a jump within one: forget what was waiting. A match that
   * hasn't kicked off yet gets the welcome.
   */
  reset(m: SpatialMatch): void {
    const fresh = m !== this.match;
    this.match = m;
    this.queue.length = 0;
    this.added = m.added;
    this.addedPeriod = m.period;
    this.lastSub = [-Infinity, -Infinity];
    if (fresh) this.cut();
    this.introPending = fresh && m.clockMs === 0;
    this.atMs = m.clockMs;
    this.prepare();
  }

  /** New moments, seen with the engine just after them. */
  observe(m: SpatialMatch, moments: readonly Moment[]): void {
    if (m !== this.match || !this.occasion || !this.audio.on) return;
    for (const mo of moments) {
      for (const c of paFor(mo, m.period, this.occasion.homeId)) {
        if (c.kind === 'sub') {
          const side = c.id === 'sub-home' ? 0 : 1;
          if (c.ms - this.lastSub[side] < A.subGapS * 1000) continue;
          this.lastSub[side] = c.ms;
        }
        this.push(c);
      }
    }
    // The fourth official's board: the added minutes appear once per period.
    if (m.period !== this.addedPeriod) {
      this.addedPeriod = m.period;
      this.added = m.added;
    } else if (m.added !== this.added) {
      if (this.added < 0) {
        const c = addedFor(m.clockMs, m.added);
        if (c) this.push(c);
      }
      this.added = m.added;
    }
  }

  /**
   * Once per screen frame: `atMs` is the match time on screen, `speed` match seconds per
   * real second, `now` real ms.
   */
  play(atMs: number, speed: number, now: number): void {
    this.atMs = atMs;
    this.speed = speed;
    this.tick(now);
  }

  private tick(now: number): void {
    const { atMs, speed } = this;
    if (!this.audio.on) {
      this.queue.length = 0;
      this.release();
      return;
    }
    // The welcome waits for the occasion, which the screen sets as it draws.
    if (this.introPending && this.occasion) {
      this.introPending = false;
      if (this.occasion.intro) for (const id of introFor(this.occasion, this.rain)) this.push({ ms: 0, id, kind: 'intro' });
    }
    // The line has finished: let the crowd back up.
    if (this.line && this.audio.now >= this.line.endsAt) {
      this.line = null;
      this.release();
    }
    for (const c of this.queue) if (!c.dueAt && c.ms <= atMs) c.dueAt = now;
    // Drop what has waited too long, and the minor lines at speed.
    this.queue = this.queue.filter((c) => {
      if (!c.dueAt) return true;
      if (MINOR.has(c.kind) && speed > A.minorUpToSpeed) return false;
      return now - c.dueAt <= (A.afterS[c.kind] + A.staleS[c.kind]) * 1000;
    });
    const next = this.pick(now);
    if (!next) return;
    if (this.line) {
      // A goal or the whistle cuts a lesser line short; otherwise it waits its turn.
      if (A.prio[next.kind] <= A.prio[this.line.kind] || !MINOR.has(this.line.kind)) return;
      this.line.cut();
      this.line = null;
    } else if (now < this.quietUntil) return;
    if (!this.audio.ready(next.id)) {
      // Not loaded (yet): try again next frame until it goes stale.
      this.audio.load([next.id]);
      return;
    }
    const said = this.audio.say(next.id);
    if (!said) return;
    this.queue.splice(this.queue.indexOf(next), 1);
    this.line = { ...said, kind: next.kind };
    this.quietUntil = now + (said.endsAt - this.audio.now + A.gapS) * 1000;
    if (!this.ducked) {
      this.ducked = true;
      this.onDuck?.(A.duck);
    }
  }

  /** Off match day, or a different screen: silence. */
  stop(): void {
    this.queue.length = 0;
    this.match = null;
    this.introPending = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.cut();
  }

  /** The waiting line to play next: due and past its pause, highest first, oldest first. */
  private pick(now: number): Waiting | null {
    let best: Waiting | null = null;
    for (const c of this.queue) {
      if (!c.dueAt || now - c.dueAt < A.afterS[c.kind] * 1000) continue;
      if (!best || A.prio[c.kind] > A.prio[best.kind] || (A.prio[c.kind] === A.prio[best.kind] && c.order < best.order)) best = c;
    }
    return best;
  }

  private push(c: PaCue): void {
    this.queue.push({ ...c, dueAt: 0, order: this.order++ });
  }

  private cut(): void {
    this.line?.cut();
    this.line = null;
    this.quietUntil = 0;
    this.release();
  }

  private release(): void {
    if (!this.ducked) return;
    this.ducked = false;
    this.onDuck?.(1);
  }
}
