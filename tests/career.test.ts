import { describe, expect, it } from 'vitest';
import './helpers/quickCareer';
import {
  C,
  advanceCareer,
  advanceToReview,
  continueToNextSeason,
  createCareer,
  injectCash,
  liveAction,
  ledgerTotals,
  renewContract,
  renewalTerms,
  startUserMatch,
  stepLiveMinute,
  squadOf,
  tierOfClub,
  userFixture,
  userBooks,
  userTeam,
  estimatedGate,
  fairPrice,
  money,
  weeklyMarket,
  type Career,
  type TierId,
} from '../src/sim/career';

const TIERS = C.tiers.order as TierId[];

function newCareer(tier: TierId, seed = 11): Career {
  const club = (C.tiers[tier].clubs as string[])[0];
  return createCareer({ seed, teamId: club, tier, homegrownRule: false });
}

/** A sensible but hands-off owner: keeps the best players signed and covers losses. */
function caretakerOffseason(career: Career): void {
  const squad = squadOf(career, career.userTeamId).sort((a, b) => b.overall - a.overall);
  for (const p of squad.slice(0, 22)) if (renewalTerms(career, p).open) renewContract(career, p.id, 2);
}

function caretakerWeek(career: Career): void {
  const books = userBooks(career);
  if (books.cash < 250_000 && career.owner.fortune >= C.owner.minInjection) {
    injectCash(career, Math.min(career.owner.fortune, 1_000_000));
  }
}

function playSeason(career: Career, caretaker: boolean): void {
  for (let i = 0; i < 60 && (career.phase === 'preseason' || career.phase === 'season'); i++) {
    if (caretaker) caretakerWeek(career);
    advanceCareer(career);
  }
}

describe('career', () => {
  it('maps every club to exactly one difficulty', () => {
    const all = TIERS.flatMap((t) => C.tiers[t].clubs as string[]);
    expect(new Set(all).size).toBe(16);
    for (const id of all) expect(tierOfClub(id)).not.toBeNull();
  });

  it('plays a full season to the review with sane books', () => {
    const career = newCareer('normal');
    advanceToReview(career);
    expect(career.phase).toBe('review');
    expect(career.season.phase).toBe('complete');
    expect(career.season.championId).not.toBeNull();
    const played = career.season.schedule.matches.filter((m) => m.result);
    expect(played.length).toBe(career.season.schedule.matches.length);
    const totals = ledgerTotals(userBooks(career).ledger);
    expect(totals.income).toBeGreaterThan(0);
    expect(totals.spending).toBeGreaterThan(0);
    expect(Number.isFinite(userBooks(career).cash)).toBe(true);
    expect(career.lastUserMatch).not.toBeNull();
    const apps = Object.values(career.playerSeason).reduce((s, l) => s + l.apps, 0);
    expect(apps).toBeGreaterThanOrEqual(30 * 11);
  });

  it('is deterministic for the same seed', () => {
    const a = newCareer('hard', 5);
    const b = newCareer('hard', 5);
    for (let i = 0; i < 12; i++) {
      advanceCareer(a);
      advanceCareer(b);
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('survives three seasons on every difficulty with a caretaker owner', () => {
    for (const tier of TIERS) {
      const career = newCareer(tier, 21);
      for (let s = 0; s < 3; s++) {
        playSeason(career, true);
        expect(career.phase, `${tier} season ${s + 1}`).toBe('review');
        continueToNextSeason(career);
        caretakerOffseason(career);
        const team = userTeam(career);
        expect(team.playerIds.length).toBeGreaterThanOrEqual(18);
        for (const t of career.season.league.teams) {
          expect(t.playerIds.length, t.id).toBeGreaterThanOrEqual(18);
          expect(t.playerIds.every((id) => career.season.league.players[id]?.teamId === t.id)).toBe(true);
        }
      }
      expect(career.history.length).toBe(3);
      expect(career.season.league.season).toBe(4);
      expect(career.phase).toBe('preseason');
    }
  }, 120_000);

  it('starts a new owner two weeks before round 1, then gives full pre-seasons', () => {
    const career = createCareer({ seed: 5, teamId: (C.tiers.normal.clubs as string[])[0], tier: 'normal', homegrownRule: false, preseasonWeeks: C.calendar.firstPreseasonWeeks });
    expect(career.inbox.some((m) => m.body.includes('2 pre-season weeks'))).toBe(true);
    expect(career.deadline).toBeNull();
    advanceCareer(career);
    // The second week is deadline week, and the paper has printed its season preview.
    expect(career.phase).toBe('preseason');
    expect(career.deadline?.key).toBe('1-pre');
    expect(career.news.items.length).toBeGreaterThan(0);
    advanceCareer(career);
    expect(career.phase).toBe('season');
    expect(userFixture(career)).not.toBeNull();
    advanceToReview(career);
    continueToNextSeason(career);
    expect(career.preseasonWeek).toBe(1);
  }, 60_000);

  it('can lose the club on the hardest tier if the owner never acts', () => {
    const career = newCareer('veryHard', 21);
    for (let s = 0; s < 4 && career.phase !== 'gameOver'; s++) {
      playSeason(career, false);
      if (career.phase === 'review') continueToNextSeason(career);
    }
    // Either outcome is allowed, but a game over must say why.
    if (career.phase === 'gameOver') expect(career.gameOverReason).toBeTruthy();
  }, 60_000);

  it('runs a live user match and finishes it when the week advances', () => {
    const career = newCareer('easy', 3);
    while (career.phase === 'preseason') advanceCareer(career);
    const live = startUserMatch(career);
    expect(live).not.toBeNull();
    const side = live!.home.teamId === career.userTeamId ? 'home' : 'away';
    expect(live![side].aiControlled).toBe(false);
    for (let i = 0; i < 30; i++) stepLiveMinute(career);
    const tactics = { ...live![side].tactics, mentality: 4 as const };
    liveAction(career, { type: 'setTactics', side, tactics });
    const sub = live![side].bench[0];
    const off = live![side].onPitch.find((id) => id !== '');
    if (sub && off) liveAction(career, { type: 'substitute', side, outId: off, inId: sub });
    const results = advanceCareer(career);
    expect(career.liveMatch).toBeNull();
    const mine = results.find((r) => r.homeId === career.userTeamId || r.awayId === career.userTeamId);
    expect(mine).toBeDefined();
    expect(career.lastUserMatch?.matchId).toBe(mine!.matchId);
    expect(results.length).toBe(8);
  });

  it('keeps a season-end save small', () => {
    const career = newCareer('normal', 9);
    advanceToReview(career);
    expect(JSON.stringify(career).length).toBeLessThan(1_500_000);
  });
});

describe('emergency signings', () => {
  it('a club with too few fit players to name a side gets signings before the next match', () => {
    const career = newCareer('normal');
    const league = career.season.league;
    const ai = league.teams.find((t) => t.id !== career.userTeamId)!;
    for (const id of [career.userTeamId, ai.id]) {
      // Injure everyone but nine outfielders: no fit keeper and no full side.
      const squad = squadOf(career, id).sort((a, b) => (a.position === 'GK' ? -1 : 0) - (b.position === 'GK' ? -1 : 0));
      squad.forEach((p, i) => (p.injuryWeeks = i < squad.length - 9 ? 4 : 0));
    }
    weeklyMarket(career);
    for (const id of [career.userTeamId, ai.id]) {
      const fit = squadOf(career, id).filter((p) => p.injuryWeeks <= 0 && p.suspensionMatches <= 0);
      expect(fit.length).toBeGreaterThanOrEqual(C.transfers.emergencyFitMin);
      expect(fit.some((p) => p.position === 'GK')).toBe(true);
    }
    expect(() => advanceCareer(career)).not.toThrow();
  });
});

describe('the Tickets card', async () => {
  const { renderClub } = await import('../src/ui/views/career/club');

  it('quotes one home game, close to what clubs of every size really take', () => {
    const career = newCareer(TIERS[1]);
    const teams = career.season.league.teams;
    // The card's figure for each club, worked out before the season moves fan mood and prices.
    const quoted = new Map(teams.map((t) => [t.id, estimatedGate(t) / 15]));
    expect(renderClub(career, { pendingConfirm: null } as never)).toContain(
      `one home game makes about ${money(quoted.get(career.userTeamId)!)} after`,
    );

    playSeason(career, false);
    for (const t of teams) {
      const crowds = career.season.schedule.matches
        .filter((m) => m.homeId === t.id && m.stage === 'league')
        .map((m) => m.result?.crowd ?? NaN);
      expect(crowds).toHaveLength(15);
      const tickets = (crowds.reduce((a, b) => a + b, 0) / crowds.length) * fairPrice(t);
      const ratio = quoted.get(t.id)! / tickets;
      expect(ratio, t.id).toBeGreaterThan(0.6);
      expect(ratio, t.id).toBeLessThan(1.4);
    }
  });
});
