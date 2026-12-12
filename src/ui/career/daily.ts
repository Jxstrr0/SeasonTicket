/**
 * Rescue the match on this phone (1.15.0.0): the day log, the streak, the week as squares and
 * the share text. The match itself is src/game/daily.ts.
 *
 * The log is the per-device key `seasonticket.daily`, never part of the save, a save code, a
 * backup file or the cloud copy. Every read goes through tidyDaily, so a hand-edited key can
 * only ever give a log of plain days, numbers and the three results.
 *
 * First try counts: starting the day's match notes the day (`st`); the first full time after
 * that keeps the result. A day started and never finished keeps no result (and breaks the
 * streak); every later try that day is practice.
 */
import { MAX_TRIES, dailyNumber, shiftKey, type DailyResult } from '../../game/daily';

export const DAILY_KEY = 'seasonticket.daily';
/** Days kept in the log. */
const KEEP_DAYS = 120;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface DailyDay {
  /** The daily's number. */
  n: number;
  /** Started (the first try was opened). */
  st: true;
  /** Which of the day's fixtures held the match (src/game/daily.ts rescueTry), so a replay skips the search. */
  t?: number;
  /** The first try's result, once it reached full time. */
  r?: DailyResult;
  /** The score at full time and at the hour, the owner's side first. */
  s?: [number, number];
  f?: [number, number];
}

export interface DailyLog {
  v: 1;
  days: Record<string, DailyDay>;
}

const goals = (x: unknown): [number, number] | undefined =>
  Array.isArray(x) && x.length === 2 && x.every((g) => Number.isInteger(g) && g >= 0 && g < 100) ? [x[0] as number, x[1] as number] : undefined;

/** Rebuilds a log from anything: unknown fields, bad keys and bad values are dropped. */
export function tidyDaily(raw: unknown): DailyLog {
  const out: DailyLog = { v: 1, days: Object.create(null) as Record<string, DailyDay> };
  const days = raw && typeof raw === 'object' ? (raw as { days?: unknown }).days : null;
  if (!days || typeof days !== 'object') return out;
  for (const key of Object.keys(days)) {
    if (!KEY_RE.test(key) || dailyNumber(key) < 1) continue;
    const d = (days as Record<string, unknown>)[key];
    if (!d || typeof d !== 'object') continue;
    const day: DailyDay = { n: dailyNumber(key), st: true };
    const t = (d as { t?: unknown }).t;
    if (Number.isInteger(t) && (t as number) >= 0 && (t as number) < MAX_TRIES) day.t = t as number;
    const r = (d as { r?: unknown }).r;
    if (r === 'w' || r === 'd' || r === 'l') {
      day.r = r;
      const s = goals((d as { s?: unknown }).s);
      const f = goals((d as { f?: unknown }).f);
      if (s) day.s = s;
      if (f) day.f = f;
    }
    out.days[key] = day;
  }
  return out;
}

export function loadDaily(): DailyLog {
  try {
    return tidyDaily(JSON.parse(localStorage.getItem(DAILY_KEY) || 'null'));
  } catch {
    return tidyDaily(null);
  }
}

function storeDaily(log: DailyLog, today: string): void {
  const oldest = shiftKey(today, -KEEP_DAYS);
  const days: Record<string, DailyDay> = {};
  for (const k of Object.keys(log.days).sort()) if (k >= oldest) days[k] = log.days[k];
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify({ v: 1, days }));
  } catch {
    // Storage full or blocked: the day still plays, it just isn't kept.
  }
}

/** Notes the day's first try. True when this try counts (the day had not been started). */
export function startDay(key: string, tryNo?: number): boolean {
  const log = loadDaily();
  const day = log.days[key];
  if (day) {
    if (day.t === undefined && tryNo !== undefined) {
      day.t = tryNo;
      storeDaily(log, key);
    }
    return false;
  }
  log.days[key] = { n: dailyNumber(key), st: true, ...(tryNo !== undefined ? { t: tryNo } : {}) };
  storeDaily(log, key);
  return true;
}

/** Keeps the first try's result. */
export function finishDay(key: string, score: [number, number], from: [number, number], result: DailyResult): void {
  const log = loadDaily();
  const day = log.days[key] ?? { n: dailyNumber(key), st: true };
  if (day.r) return;
  day.r = result;
  day.s = [score[0], score[1]];
  day.f = [from[0], from[1]];
  log.days[key] = day;
  storeDaily(log, key);
}

/** Days in a row with a kept result, ending today (or yesterday, while today is not done yet). */
export function dailyStreak(log: DailyLog, today: string): number {
  let k = log.days[today]?.r ? today : shiftKey(today, -1);
  let n = 0;
  while (log.days[k]?.r) {
    n++;
    k = shiftKey(k, -1);
  }
  return n;
}

/** The last seven days, oldest first: 'w', 'd', 'l' or '' (not played or not finished). */
export function dailyWeek(log: DailyLog, today: string): string[] {
  const out: string[] = [];
  for (let i = 6; i >= 0; i--) out.push(log.days[shiftKey(today, -i)]?.r ?? '');
  return out;
}

const WORD: Record<DailyResult, string> = { w: 'Rescued it', d: 'Saved a point', l: 'Could not turn it round' };
export const resultWord = (r: DailyResult): string => WORD[r];

/** The share text: the day, the score at the hour and at full time, the week and the streak; nothing about the player. */
export function shareText(log: DailyLog, today: string): string {
  const d = log.days[today];
  if (!d?.r || !d.s || !d.f) return '';
  const sq = dailyWeek(log, today).map((x) => (x === 'w' ? '🟩' : x === 'd' ? '🟨' : x === 'l' ? '🟥' : '⬜')).join('');
  return `Season Ticket · Rescue the match #${d.n}\n${d.f[0]}-${d.f[1]} at 60' → ${d.s[0]}-${d.s[1]} at full time · ${WORD[d.r]}\n${sq} streak ${dailyStreak(log, today)}\nseasonticket.longlight.games`;
}
