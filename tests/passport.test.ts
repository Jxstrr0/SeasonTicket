// The Longlight Passport stamp (1.3.0.0): numbers from the career, never a name, and a stamp the
// Passport's own rules accept (the kit's makeStamp returns null for one that breaks them).
import { describe, expect, it } from 'vitest';
import { C, createCareer, type TierId } from '../src/sim/career';
import { careerStamp } from '../src/ui/career/passport';

const fresh = () => {
  const tier = (C.tiers.order as TierId[])[0];
  return createCareer({ seed: 7, teamId: (C.tiers[tier].clubs as string[])[0], tier, homegrownRule: false });
};

describe('Longlight Passport stamp', () => {
  it('a new career makes a valid stamp with no names in it', () => {
    const c = fresh();
    const s = careerStamp(c);
    expect(s).not.toBeNull();
    expect(s!.game).toBe('seasonticket');
    expect(s!.stats.length).toBeGreaterThan(0);
    expect(s!.flags ?? []).not.toContain('career_complete');
    const text = JSON.stringify(s);
    expect(text.includes(c.userTeamId)).toBe(false);
  });

  it('counts finished seasons and marks a championship as a finished career', () => {
    const c = fresh();
    c.history = [
      { season: 1, position: 3, points: 50, championName: null, shieldName: null, playoff: 'champion', profit: 0, cashAtEnd: 0, topScorer: null },
      { season: 2, position: 1, points: 60, championName: null, shieldName: null, playoff: 'semiFinal', profit: 0, cashAtEnd: 0, topScorer: null },
    ];
    const s = careerStamp(c)!;
    const v = Object.fromEntries(s.stats.map((x) => [x.id, x.value]));
    expect(v.seasons).toBe(2);
    expect(v.championships).toBe(1);
    expect(v.shields).toBe(1);
    expect(v.best_finish).toBe(1);
    expect(s.flags).toContain('career_complete');
    expect(s.headline).toBe('Season 3');
  });

  it('no career, no stamp', () => {
    expect(careerStamp(null)).toBeNull();
  });
});
