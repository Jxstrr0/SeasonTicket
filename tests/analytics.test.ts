import { afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/quickCareer';
import { createCareer } from '../src/sim/career';
import { BACKUP_KEY, STORAGE_KEY, decodeSave, encodeSave } from '../src/game/save';
import { ANALYTICS_HOST, ANALYTICS_KEY, analyticsAllowed, analyticsOn, analyticsPref, cleanProps, cleanUrl, setAnalytics, track, validEvent } from '../src/ui/career/analytics';
import { renderPlayCounts } from '../src/ui/views/career/settings';

// Anonymous play counts (src/ui/career/analytics.ts): only plain facts leave, only from the live
// address, never on itch, never once switched off, and the choice is never part of a save.
function memoryStorage(): Storage & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    get length() {
      return Object.keys(data).length;
    },
    key: (i: number) => Object.keys(data)[i] ?? null,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = String(v)),
    removeItem: (k: string) => void delete data[k],
    clear: () => Object.keys(data).forEach((k) => delete data[k]),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('play counts', () => {
  it('lets through plain numbers, true or false and short words only', () => {
    expect(
      cleanProps({
        load_s: 1.4,
        first: true,
        how: 'continue',
        phase: 'season',
        bad_num: Infinity,
        nan: NaN,
        Upper: 1,
        'with-dash': 1,
        long_word: 'x'.repeat(41),
        markup: '<b>hi</b>',
        code: 'ST1:abc/def==',
        obj: { a: 1 },
        list: [1],
        none: null,
      }),
    ).toEqual({ load_s: 1.4, first: true, how: 'continue', phase: 'season' });
    expect(cleanProps(null)).toEqual({});
    expect(cleanProps('text')).toEqual({});
  });

  it('accepts only plain event names', () => {
    for (const ok of ['$pageview', '$pageleave', 'game_ready', 'game_started', 'week_played', 'support_tapped']) expect(validEvent(ok)).toBe(true);
    for (const bad of ['', 'Game', 'game-ready', 'a'.repeat(33), '$$x', 'week 1']) expect(validEvent(bad)).toBe(false);
  });

  it('is on only at the live address, never on itch, never once switched off', () => {
    expect(analyticsAllowed(ANALYTICS_HOST, false, 'on')).toBe(true);
    expect(analyticsAllowed(ANALYTICS_HOST, true, 'on')).toBe(false);
    expect(analyticsAllowed(ANALYTICS_HOST, false, 'off')).toBe(false);
    for (const host of ['localhost', '127.0.0.1', 'jxstrr0.github.io', 'html-classic.itch.zone', 'preview.seasonticket.longlight.games', 'seasonticket.longlight.games.evil.example'])
      expect(analyticsAllowed(host, false, 'on')).toBe(false);
    // In tests there is no page address: nothing is ever sent.
    expect(analyticsOn()).toBe(false);
  });

  it('remembers Off only, and stores nothing while on', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    expect(analyticsPref()).toBe('on');
    setAnalytics(false);
    expect(store.data).toEqual({ [ANALYTICS_KEY]: 'off' });
    expect(analyticsPref()).toBe('off');
    expect(renderPlayCounts()).toMatch(/data-on="0" aria-pressed="true"/);
    setAnalytics(true);
    expect(store.data).toEqual({});
    expect(renderPlayCounts()).toMatch(/data-on="1" aria-pressed="true"/);
    expect(renderPlayCounts()).toContain('href="https://longlight.games/privacy.html" target="_blank" rel="noopener"');
  });

  it('sends nothing off the live address', () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response('')));
    vi.stubGlobal('fetch', fetchSpy);
    vi.useFakeTimers();
    track('game_ready', { load_s: 1 });
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps its key out of the save and the save code', () => {
    expect(ANALYTICS_KEY).not.toBe(STORAGE_KEY);
    expect(ANALYTICS_KEY).not.toBe(BACKUP_KEY);
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    setAnalytics(false);
    const career = createCareer({ seed: 5, teamId: 'crowncaster-city', tier: 'easy', homegrownRule: false });
    const code = encodeSave(career);
    expect(JSON.stringify(decodeSave(code))).not.toContain('analytics');
  });

  it('cuts queries and hashes off an address', () => {
    expect(cleanUrl('https://example.com/a/b?code=ST1:x#y')).toBe('https://example.com/a/b');
    expect(cleanUrl('')).toBe('');
  });
});
