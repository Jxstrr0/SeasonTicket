/** The bugs put right in 1.18.6.0, one test each. */
import { describe, expect, it } from 'vitest';
import './helpers/quickCareer';
import {
  C,
  advanceCareer,
  answerEvent,
  createCareer,
  ensureUserSelection,
  eventView,
  setFormation,
  setStarter,
  setTactics,
  setTicketPrice,
  squadOf,
  startStoryEvent,
  startUserMatch,
  userFixture,
  weeklyStory,
  type Career,
} from '../src/sim/career';
import { fairPrice, priceAdjustedShare } from '../src/sim/career/books';
import { bidForListed, bidForPlayer, offerToClubs, sellAtFee, signFreeAgent, userAskingPrice } from '../src/sim/career/market';
import { careerRng } from '../src/sim/career';
import { createBracket, scheduleQuarterFinals } from '../src/sim/playoffs';
import type { MatchResult } from '../src/sim/types';
import { playToEnd, stepLive } from '../src/game/matchday';
import { renderNextMatch } from '../src/ui/views/career/home';
import { renderEventCard } from '../src/ui/views/career/story';
import { renderLive } from '../src/ui/views/career/live';
import { initialUi } from '../src/ui/career/state';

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

describe('a player signed in a window', () => {
  it("can't be sold in it, and can in the next one", () => {
    const career = start(73);
    const { league } = career.season;
    const books = career.books[club];
    books.cash = 20_000_000;
    const best = league.freeAgentIds.map((id) => league.players[id]).sort((a, b) => b.overall - a.overall)[0];
    expect(signFreeAgent(career, best.id, 3).ok).toBe(true);
    const richest = league.teams.filter((t) => t.id !== club).sort((a, b) => career.books[b.id].cash - career.books[a.id].cash)[0];
    // A bid that costs what the club asks always signs him.
    const target = league.players[richest.playerIds.map((id) => league.players[id]).filter((p) => p.position !== 'GK').sort((a, b) => a.value - b.value)[0].id];
    expect(bidForPlayer(career, target.id, userAskingPrice(career, target), 1).ok).toBe(true);
    for (const id of [best.id, target.id]) {
      const cash = books.cash;
      expect(offerToClubs(career, id).message).toContain('joined you in this window');
      expect(sellAtFee(career, id, richest.id, 100_000).ok).toBe(false);
      expect(bidForListed(career, league.players[id], 1, careerRng(career, 'test'))).toBe(false);
      expect(books.cash).toBe(cash);
    }
    // Everyone else is for sale as before, and so is he once the window's name changes.
    const old = league.teams.find((t) => t.id === club)!.playerIds.map((id) => league.players[id]).find((p) => p.position === 'CM' && p.id !== best.id && p.id !== target.id)!;
    expect(offerToClubs(career, old.id).ok).toBe(true);
    career.phase = 'season';
    career.season.week = C.calendar.midSeasonWindow[0];
    expect(offerToClubs(career, target.id).ok).toBe(true);
    // A save from before has no note: he counts as an old hand.
    delete career.signedIn;
    career.phase = 'preseason';
    expect(offerToClubs(career, best.id).ok).toBe(true);
  });
});

describe('the eleven and a new signing', () => {
  /** Signs a free agent far better than anyone at the club, and says whether he starts. */
  function starSigned(career: Career): boolean {
    const { league } = career.season;
    const star = league.freeAgentIds.map((id) => league.players[id]).find((p) => p.position === 'ST')!;
    star.overall = 95;
    for (const k of Object.keys(star.attributes) as (keyof typeof star.attributes)[]) star.attributes[k] = 95;
    career.books[club].cash = 50_000_000;
    expect(signFreeAgent(career, star.id, 3).ok).toBe(true);
    const { starters, bench } = ensureUserSelection(career).lineup;
    expect(new Set([...starters, ...bench]).size).toBe(starters.length + bench.length);
    expect(starters).not.toContain('');
    return starters.includes(star.id);
  }

  it('lets the coach pick again until the owner has moved a player', () => {
    const looked = start(74);
    ensureUserSelection(looked);
    expect(starSigned(looked)).toBe(true);

    // A dial or a new shape is not a pick: both stay, and the star still gets in.
    const tuned = start(74);
    setFormation(tuned, '3-5-2');
    setTactics(tuned, { mentality: 5 });
    expect(starSigned(tuned)).toBe(true);
    expect(tuned.userSelection!.tactics.mentality).toBe(5);
    expect(tuned.userSelection!.tactics.formationId).toBe('3-5-2');

    const picked = start(74);
    const { starters, bench } = ensureUserSelection(picked).lineup;
    setStarter(picked, starters.length - 1, bench[bench.length - 1]);
    const mine = starters.slice();
    expect(starSigned(picked)).toBe(false);
    expect(picked.userSelection!.lineup.starters).toEqual(mine);
  });
});

describe('visitors', () => {
  it('says "this week" only in the last week the owner has', () => {
    const career = inSeason(75);
    const ev = startStoryEvent(career, 'friendly-offer')!;
    let last = '';
    for (let i = 0; i < 10 && ev.answer === null; i++) {
      last = renderEventCard(career, ev);
      expect(last.includes('Decide this week')).toBe(ev.deadlineWeek <= career.weekIndex);
      advanceCareer(career);
    }
    expect(ev.answer).not.toBeNull();
    expect(last).toContain('Decide this week, or the staff will.');
  });

  it('are never about a player on loan when they end in a sale or a new deal', () => {
    const career = inSeason(76);
    const best = squadOf(career, club).sort((a, b) => b.overall - a.overall);
    for (const p of best.slice(0, 5)) career.loansIn.push({ playerId: p.id, fromTeamId: career.season.league.teams.find((t) => t.id !== club)!.id, wageShare: 1 });
    career.story.timers.push({ id: 'st-test', week: career.weekIndex, kind: 'next', next: 'lender-star-sale', eventId: 'lender-visit', choiceId: 'x', playerId: null, amount: 0, baseline: 0, target: 0 });
    weeklyStory(career);
    const ev = career.story.events.find((e) => e.eventId === 'lender-star-sale');
    expect(ev?.playerId).toBeTruthy();
    expect(career.loansIn.map((l) => l.playerId)).not.toContain(ev!.playerId);
  });

  it('answered while a match is paused, count from the match after it', () => {
    const career = inSeason(77);
    while (userFixture(career)?.homeId !== club) advanceCareer(career);
    startUserMatch(career);
    const id = career.liveMatch!.home.onPitch[10];
    const p = career.season.league.players[id];
    answerEvent(career, startStoryEvent(career, 'dressing-room-row', id)!.id, 'discipline');
    const gate = startStoryEvent(career, 'floodlight-failure')!;
    const { week } = career.season;
    answerEvent(career, gate.id, eventView(career, gate)!.choices.find((c) => /afternoon/i.test(c.label))!.id);
    expect(career.story.gate!.week).toBeGreaterThan(week);
    expect(userFixture(career)!.week).toBe(week);
    playToEnd(career);
    advanceCareer(career);
    // Full time counted one off: he sits out the next one.
    expect(p.suspensionMatches).toBe(1);
    advanceCareer(career);
    expect(p.suspensionMatches).toBe(0);
  }, 60_000);
});

describe('the first-match guide', () => {
  it('says to kick off only before the match has', () => {
    const career = inSeason(75);
    startUserMatch(career);
    const ui = initialUi();
    ui.live = { ...ui.live, guide: 'play' };
    expect(renderLive(career, ui)).toContain('kick off');
    for (let i = 0; i < 3; i++) stepLive(career);
    expect(renderLive(career, ui)).toContain('carry on');
  });
});
