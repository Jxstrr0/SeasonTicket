import { describe, expect, it } from 'vitest';
import { buildRescue, dailyKey, dailyNumber, resultOf, scoreFor, shiftKey, RESCUE_MINUTE } from '../src/game/daily';
import { liveOf, stepLiveMinute, userTeam } from '../src/sim/career';
import { liveSubstitute, liveTactics, userSideState } from '../src/game/matchday';

describe('Rescue the match: the day', () => {
  it('numbers the days from 12 December 2026', () => {
    expect(dailyNumber('2026-12-12')).toBe(1);
    expect(dailyNumber('2026-12-31')).toBe(20);
    expect(dailyNumber('2027-01-01')).toBe(21);
    expect(dailyNumber('2026-12-11')).toBe(0);
    expect(dailyNumber('not a day')).toBe(0);
    expect(shiftKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftKey('2027-03-01', -1)).toBe('2027-02-28');
    expect(dailyKey(new Date(2026, 11, 5))).toBe('2026-12-05');
    expect(resultOf([2, 1])).toBe('w');
    expect(resultOf([1, 1])).toBe('d');
    expect(resultOf([0, 1])).toBe('l');
  });
});

describe('Rescue the match: the scenario', () => {
  const keys = ['2026-12-12', '2026-12-13', '2026-12-14', '2027-02-02'];
  for (const key of keys) {
    it(`${key}: the owner's side is behind at the hour, in charge, with a live match`, () => {
      const r = buildRescue(key);
      const state = r.career.liveMatch;
      expect(state).toBeTruthy();
      if (!state) return;
      expect(state.period).toBe('secondHalf');
      expect(state.minute).toBeGreaterThanOrEqual(RESCUE_MINUTE);
      expect(state.finished).toBe(false);
      expect(r.behind).toBeGreaterThanOrEqual(1);
      expect(r.behind).toBeLessThanOrEqual(2);
      expect(scoreFor(state, r.career.userTeamId)).toEqual(r.from);
      expect(userSideState(r.career, state).aiControlled).toBe(false);
      expect(r.career.delegation.matchMode).toBe('full');
      // The live match picks up from the hour and plays on.
      expect(liveOf(r.career)).toBeTruthy();
      expect(liveTactics(r.career, { mentality: 5 }).ok).toBe(true);
      const S = userSideState(r.career, r.career.liveMatch!);
      const sub = liveSubstitute(r.career, S.onPitch[S.onPitch.length - 1], S.bench[0]);
      expect(sub.ok).toBe(true);
      for (let i = 0; i < 80 && !r.career.liveMatch!.finished; i++) stepLiveMinute(r.career);
      expect(r.career.liveMatch!.finished).toBe(true);
    }, 60000);
  }

  it('builds the same match on every phone for the same day', () => {
    const a = buildRescue('2026-12-20');
    const b = buildRescue('2026-12-20');
    expect(a.tryNo).toBe(b.tryNo);
    expect(a.from).toEqual(b.from);
    expect(a.career.userTeamId).toBe(b.career.userTeamId);
    expect(userTeam(a.career).name).toBe(userTeam(b.career).name);
    expect(a.career.liveMatch!.events).toEqual(b.career.liveMatch!.events);
    const c = buildRescue('2026-12-21');
    expect(c.career.liveMatch!.setup.matchId + c.career.seed).not.toBe(a.career.liveMatch!.setup.matchId + a.career.seed);
  }, 60000);
});

describe('Rescue the match: this phone', () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  it('counts the first try only, keeps a streak, and shares nothing about the player', async () => {
    (globalThis as { localStorage?: unknown }).localStorage = fake;
    const D = await import('../src/ui/career/daily');
    store.clear();
    expect(D.startDay('2026-12-12')).toBe(true);
    D.finishDay('2026-12-12', [2, 2], [0, 2], 'd');
    expect(D.startDay('2026-12-12')).toBe(false);
    D.finishDay('2026-12-12', [3, 2], [0, 2], 'w');
    expect(D.loadDaily().days['2026-12-12'].r).toBe('d');
    expect(D.startDay('2026-12-13')).toBe(true);
    D.finishDay('2026-12-13', [2, 1], [0, 1], 'w');
    const log = D.loadDaily();
    expect(D.dailyStreak(log, '2026-12-13')).toBe(2);
    expect(D.dailyStreak(log, '2026-12-14')).toBe(2);
    expect(D.dailyStreak(log, '2026-12-15')).toBe(0);
    expect(D.dailyWeek(log, '2026-12-13')).toEqual(['', '', '', '', '', 'd', 'w']);
    const text = D.shareText(log, '2026-12-13');
    expect(text).toContain('Rescue the match #2');
    expect(text).toContain("0-1 at 60' → 2-1");
    expect(text).toContain('🟨🟩');
    // A started day with no result breaks the streak.
    expect(D.startDay('2026-12-14')).toBe(true);
    expect(D.dailyStreak(D.loadDaily(), '2026-12-15')).toBe(0);
  });

  it('reads a hand-edited key as plain days only', async () => {
    const D = await import('../src/ui/career/daily');
    const log = D.tidyDaily({ v: 9, days: { '__proto__': { r: 'w' }, '2026-12-12': { r: '<b>', s: ['x', 1], n: 99, extra: 1 }, '2026-12-13': { r: 'w', s: [1, 0], f: [0, 1e9] }, '1999-01-01': { r: 'w' }, junk: 1 } });
    expect(Object.keys(log.days)).toEqual(['2026-12-12', '2026-12-13']);
    expect(log.days['2026-12-12']).toEqual({ n: 1, st: true });
    expect(D.tidyDaily({ days: { '2026-12-12': { t: 3 }, '2026-12-13': { t: 99 } } }).days).toEqual({ '2026-12-12': { n: 1, st: true, t: 3 }, '2026-12-13': { n: 2, st: true } });
    expect(log.days['2026-12-13']).toEqual({ n: 2, st: true, r: 'w', s: [1, 0] });
    expect(D.tidyDaily('nonsense').days).toEqual({});
  });
});
