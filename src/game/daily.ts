/**
 * Rescue the match: the daily challenge (1.15.0.0, Kelbo, 12 December 2026). Each day one
 * match, the same for everyone: you take over the side that is behind at the 60th minute and
 * have the last half hour, your subs and your tactics to turn it round.
 *
 * Everything here comes from the day's key ('YYYY-MM-DD'), so every phone builds the same
 * match. A throwaway career (a league from the day's seed, never saved) holds it, because the
 * live match screen reads a career. The first hour is played on the spatial engine's coarse
 * mode with both head coaches in charge (quick, as the background season is); the live match
 * then picks up from that state in fine mode (restart-resume, src/sim/career/live.ts).
 *
 * A day's search: up to MAX_TRIES fixtures in turn until one stands 1 or 2 goals apart at the
 * hour. Each try is one call, so the screen can draw between them (rescueTry).
 */
import { C, createCareer, defaultCrest, tierOfClub, userFixture, userTeam, careerHooks, type Career, type TierId } from '../sim/career';
import { CLUBS } from '../sim/data';
import { seedNumber } from '../sim/league';
import { buildMatchSetup, matchContext } from '../sim/season';
import { createSpatialLive, stepSpatialMinute } from '../sim/spatial/bridge';
import { Rng } from '../sim/rng';
import type { MatchState } from '../sim/match/state';

/** Daily #1 is 12 December 2026. */
export const DAILY_EPOCH = '2026-12-12';
/** The minute the owner takes over. */
export const RESCUE_MINUTE = 60;
/** Fixtures tried before settling for what the last one gave. */
export const MAX_TRIES = 10;
/** The deficits a rescue starts from. */
const DEFICITS = [1, 2];
/** A hard stop on the first hour, in engine minutes (added time included). */
const MAX_STEPS = 120;

const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The phone's calendar day as a key. */
export function dailyKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayNumber(key: string): number | null {
  const m = KEY_RE.exec(key);
  if (!m) return null;
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5);
}

/** The daily's number (#1 on the epoch), or 0 before it or for a key that isn't a date. */
export function dailyNumber(key: string): number {
  const a = dayNumber(key);
  const b = dayNumber(DAILY_EPOCH) as number;
  return a === null || a < b ? 0 : a - b + 1;
}

/** The key `days` days from `key`. */
export function shiftKey(key: string, days: number): string {
  const n = dayNumber(key);
  if (n === null) return key;
  const d = new Date((n + days) * 864e5);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

export interface Rescue {
  key: string;
  n: number;
  /** The throwaway career holding the match, its live match at the hour and the owner's side in charge. */
  career: Career;
  /** Goals behind at the hour (0 only when no try gave a deficit). */
  behind: number;
  /** The score at the hour, owner's side first. */
  from: [number, number];
  /** Which try it was (0 based), for the tests. */
  tryNo: number;
}

/** The score with the owner's side first. */
export function scoreFor(state: MatchState, userTeamId: string): [number, number] {
  return state.setup.homeId === userTeamId ? [state.homeScore, state.awayScore] : [state.awayScore, state.homeScore];
}

function tierFor(teamId: string): TierId {
  const order = C.tiers.order as TierId[];
  return tierOfClub(teamId) ?? order[Math.min(1, order.length - 1)];
}

/**
 * One try at the day's match: a league from the day's seed and the try, a club from it, its
 * first fixture played to the hour. Returns the rescue when the score stands 1 or 2 apart
 * (the owner takes the side behind), or, on the last try, whatever it gave.
 */
export function rescueTry(key: string, tryNo: number): Rescue | null {
  const seed = seedNumber(`season-ticket-daily:${key}:${tryNo}`);
  const rng = new Rng(seed);
  const club = CLUBS[rng.int(0, CLUBS.length - 1)];
  const career = createCareer({ seed, teamId: club.id, tier: tierFor(club.id), homegrownRule: true, matchMode: 'full' });
  career.phase = 'season';
  const fixture = userFixture(career);
  if (!fixture) return null;
  const setup = buildMatchSetup(career.season, fixture, careerHooks(career, true));
  setup.aiControlled = { home: true, away: true };
  const live = createSpatialLive(setup, matchContext(career.season.league), { mode: 'coarse' });
  for (let i = 0; i < MAX_STEPS && !live.state.finished && !(live.state.period === 'secondHalf' && live.state.minute >= RESCUE_MINUTE); i++) {
    stepSpatialMinute(live);
  }
  const state = live.state;
  if (state.finished || state.period !== 'secondHalf') return null;
  const gap = state.homeScore - state.awayScore;
  const last = tryNo >= MAX_TRIES - 1;
  if (!DEFICITS.includes(Math.abs(gap)) && !last) return null;
  // The owner takes the side behind (the home side on a level score).
  const userId = gap > 0 ? setup.awayId : setup.homeId;
  if (userId !== career.userTeamId) {
    career.userTeamId = userId;
    const team = userTeam(career);
    career.crest = defaultCrest(team.colors, team.abbr);
  }
  const mine = state.setup.homeId === userId ? state.home : state.away;
  const theirs = state.setup.homeId === userId ? state.away : state.home;
  mine.aiControlled = false;
  theirs.aiControlled = true;
  career.liveMatch = JSON.parse(JSON.stringify(state)) as MatchState;
  career.liveRecord = null;
  const from = scoreFor(state, userId);
  return { key, n: dailyNumber(key), career, behind: Math.max(0, from[1] - from[0]), from, tryNo };
}

/** The day's rescue, all at once (the tests; the game calls rescueTry a try at a time). */
export function buildRescue(key: string): Rescue {
  for (let i = 0; i < MAX_TRIES; i++) {
    const r = rescueTry(key, i);
    if (r) return r;
  }
  throw new Error(`No match for ${key}`);
}

export type DailyResult = 'w' | 'd' | 'l';

/** How the match ended for the owner's side. */
export function resultOf(score: readonly [number, number]): DailyResult {
  return score[0] > score[1] ? 'w' : score[0] === score[1] ? 'd' : 'l';
}
