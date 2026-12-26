/**
 * The first-match guide waits for the owner to do each step, and a goal's banner reads from
 * the owner's side.
 */
import { describe, expect, it } from 'vitest';
import tipsData from '../src/data/help/tips.json';
import { goalHeadline } from '../src/ui/career/goalFeel';
import { guideStep, guideText, type GuideStep } from '../src/ui/career/liveGuide';
import { initialUi } from '../src/ui/career/state';
import { tipCandidates } from '../src/ui/career/tips';

const playing = { running: true, open: true };
const stopped = { running: false, open: true };

describe('the first-match guide', () => {
  it('moves on only when the step is done', () => {
    expect(guideStep('play', stopped)).toBe('play');
    expect(guideStep('play', playing)).toBe('watch');
    expect(guideStep('watch', playing)).toBe('watch');
    expect(guideStep('watch', stopped)).toBe('change');
    // Playing on without a change does not count as one.
    expect(guideStep('change', playing)).toBe('change');
    expect(guideStep('change', stopped)).toBe('change');
    expect(guideStep('again', stopped)).toBe('again');
    expect(guideStep('again', playing)).toBe('look');
  });

  it('ends when nothing can be changed any more', () => {
    for (const s of ['play', 'watch', 'change', 'again', 'look'] as GuideStep[]) expect(guideStep(s, { running: false, open: false })).toBeNull();
  });

  it('has a short tap-only line for every step and panel', () => {
    const lines = [guideText('play', 'none', false), guideText('play', 'none', true), guideText('watch', 'none', false), guideText('change', 'none', false), guideText('change', 'subs', false), guideText('change', 'tactics', false), guideText('again', 'tactics', false), guideText('look', 'none', false), guideText('change', 'none', false, true), guideText('play', 'none', false, false, true)];
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(90);
      expect(l).not.toMatch(/\b(click|hover|mouse)\b|—/i);
    }
    expect(tipsData.guide.watchMs).toBeGreaterThan(0);
  });

  it('never says play has stopped, or to kick off, when that is not so (1.18.6.0)', () => {
    expect(guideText('change', 'none', false)).toContain('stopped');
    expect(guideText('change', 'none', false, true)).not.toContain('stopped');
    expect(guideText('play', 'none', false, false, true)).not.toContain('kick off');
  });

  it('keeps the match tips out of the way while it runs, while play runs and for the rest of that match', () => {
    const ui = { ...initialUi(), screen: 'live' as const };
    const on = { event: false, press: false };
    const at = (patch: Partial<typeof ui.live>) => tipCandidates({ ...ui, live: { ...ui.live, pitch: true, ...patch } }, true, on);
    expect(at({ guide: 'change' })).toEqual([]);
    expect(at({ running: true })).toEqual(['live']);
    expect(at({ guided: true })).toEqual(['live']);
  });
});

describe('the goal banner', () => {
  it('reads the score from your side', () => {
    expect(goalHeadline(true, 1, 1)).toBe('Level!');
    expect(goalHeadline(true, 2, 1)).toBe('In front!');
    expect(goalHeadline(true, 3, 1)).toBe('GOAL!');
    expect(goalHeadline(true, 1, 2)).toBe('GOAL!');
    expect(goalHeadline(false, 1, 1)).toBe('They level it');
    expect(goalHeadline(false, 0, 1)).toBe('They score');
  });
});
