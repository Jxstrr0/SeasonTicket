/** The bugs put right in 1.18.6.0, one test each. */
import { describe, expect, it } from 'vitest';
import './helpers/quickCareer';
import { C, advanceCareer, createCareer, setTicketPrice, startUserMatch, userFixture, type Career } from '../src/sim/career';
import { fairPrice, priceAdjustedShare } from '../src/sim/career/books';
import { createBracket, scheduleQuarterFinals } from '../src/sim/playoffs';
import type { MatchResult } from '../src/sim/types';
import { renderNextMatch } from '../src/ui/views/career/home';

const club = (C.tiers.normal.clubs as string[])[0];
const start = (seed: number): Career => createCareer({ seed, teamId: club, tier: 'normal', homegrownRule: false });

function inSeason(seed: number): Career {
  const career = start(seed);
  while (career.phase === 'preseason') advanceCareer(career);
  return career;
}

describe('Home in the playoffs', () => {
  /** The quarter-final week, with the owner's club seeded `place` (1 to 6). */
  function quarterFinals(place: number): Career {
    const career = inSeason(70);
    const others = career.season.league.teams.map((t) => t.id).filter((id) => id !== club);
    const seeds = [...others.slice(0, place - 1), club, ...others.slice(place - 1)].slice(0, 6);
    const { season } = career;
    season.week = 33;
    season.phase = 'playoffs';
    season.bracket = createBracket(seeds);
    season.schedule.matches = scheduleQuarterFinals(season.bracket, season.league.season, 33);
    return career;
  }

  it('says a top seed has a bye, and only a beaten club that its season is over', () => {
    const top = quarterFinals(2);
    expect(userFixture(top)).toBeNull();
    expect(renderNextMatch(top)).toContain('You have a bye. Your semi-final is next week.');

    const out = quarterFinals(4);
    const tie = userFixture(out);
    tie!.result = { winnerId: tie!.homeId === club ? tie!.awayId : tie!.homeId } as MatchResult;
    out.season.week = 34;
    expect(renderNextMatch(out)).toContain('Your season is over.');
    expect(renderNextMatch(quarterFinals(7))).toContain('Your season is over.');
  });
});

describe('ticket prices', () => {
  it('never pay more the further they go over the fair price', () => {
    for (const team of start(71).season.league.teams) {
      const fair = fairPrice(team);
      for (const base of [C.tickets.minShare, 0.5, 0.9]) {
        const gate = (price: number): number => price * priceAdjustedShare(base, price, fair);
        expect(gate(20)).toBeLessThanOrEqual(gate(fair) + 1e-9);
        expect(gate(60)).toBeLessThanOrEqual(gate(20) + 1e-9);
        expect(gate(C.tickets.maxPrice)).toBeLessThanOrEqual(gate(60) + 1e-9);
        // The fair price and anything under it fill the ground as they always did.
        expect(priceAdjustedShare(base, fair, fair)).toBe(base);
      }
    }
  });

  it('stay put while a home match is under way', () => {
    const career = inSeason(72);
    while (userFixture(career)?.homeId === club) advanceCareer(career);
    startUserMatch(career);
    expect(setTicketPrice(career, 30).ok).toBe(true);
    career.liveMatch = null;
    while (userFixture(career)?.homeId !== club) advanceCareer(career);
    expect(setTicketPrice(career, 31).ok).toBe(true);
    startUserMatch(career);
    expect(setTicketPrice(career, 120).ok).toBe(false);
    expect(career.books[club].ticketPrice).toBe(31);
  });
});
