/** Home: the next match, things that need the owner, the last result and the latest mail. */
import {
  C,
  LADDER_NAMES,
  deadlinePassed,
  inBreach,
  frontPage,
  paperName,
  money,
  playerPayroll,
  playerName,
  squadOf,
  userBooks,
  userFixture,
  userTeam,
  fixtureBadge,
  type Career,
} from '../../../sim/career';
import { SEASON_TUNING, WORLD } from '../../../sim/data';
import type { MatchReplay, ScheduledMatch } from '../../../sim/types';
import { clubLabel, kit, stageLabel, team } from '../../format';
import { each, esc, num } from '../../html';
import { findMatch } from '../../model';
import type { HubTab, UiState } from '../../career/state';
import { renderMatchFeed } from '../matchFeed';
import { resultNotes } from '../results';
import { renderWaiting } from './story';
import { renderOngoing, rivalPill } from './parts';
import { renderDeadlineCard } from './deadline';
import { whyHtml, winLineFor } from '../../career/whySupport';

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${num(n)}${s}`;
}

function tablePlace(career: Career, teamId: string): string {
  const i = career.season.standings.findIndex((r) => r.teamId === teamId);
  return i >= 0 && career.season.standings[i].played > 0 ? ordinal(i + 1) : '';
}

/** The league rounds are still going (once the playoffs start, the table is settled). */
function inLeague(career: Career): boolean {
  return career.season.phase !== 'playoffs' && career.season.phase !== 'complete';
}

/** Where the owner's club stands ("3rd of 16"), or '' before its first match and after the last round. */
export function standingText(career: Career): string {
  const place = inLeague(career) ? tablePlace(career, career.userTeamId) : '';
  return place ? `${place} of ${num(career.season.standings.length)}` : '';
}

/** What the season is for, and how it is going: the one line that says whether a result was a good one. */
function renderGoal(career: Career): string {
  const spots = SEASON_TUNING.playoffs.teams;
  const goal = `The top ${num(spots)} reach the playoffs for the ${esc(WORLD.league.playoffTrophy)}.`;
  if (!inLeague(career)) return '';
  const standing = standingText(career);
  if (!standing) return `<p class="small season-goal">${goal}</p>`;
  const points = career.season.standings.find((r) => r.teamId === career.userTeamId)?.points ?? 0;
  return `<p class="small season-goal">You are <strong>${standing}</strong> with ${num(points)} point${points === 1 ? '' : 's'}. ${goal}</p>`;
}

function needsSponsor(career: Career): boolean {
  return !userBooks(career).sponsor && career.sponsorOffers.length > 0;
}

/** A bye: in the playoffs, not beaten, and no match this week (the top seeds skip the quarter-finals). */
function hasBye(career: Career): boolean {
  const { bracket } = career.season;
  if (!bracket || bracket.championId || !bracket.seeds.includes(career.userTeamId)) return false;
  return !bracket.quarterFinals.concat(bracket.semiFinals).some((m) => m.result && m.result.winnerId !== career.userTeamId && (m.homeId === career.userTeamId || m.awayId === career.userTeamId));
}

export function renderNextMatch(career: Career): string {
  const league = career.season.league;
  if (career.phase === 'preseason') {
    const left = C.calendar.preseasonWeeks - career.preseasonWeek + 1;
    const shut = deadlinePassed(career);
    // The jobs worth doing before round 1, each a tap from its screen; the sponsor drops off once signed.
    const jobs: [HubTab, string][] = [['market', shut ? 'Free agents' : 'Sign players'], ['club', needsSponsor(career) ? 'Pick a sponsor' : 'Ticket prices'], ['lineup', 'Lineup and tactics']];
    return `<section class="card">
      <div class="card-title">Pre-season</div>
      <p>${left} week${left === 1 ? '' : 's'} until round 1. ${shut ? 'The transfer window has shut; free agents can still sign.' : 'The transfer window is open.'}</p>
      <div class="row-actions">${each(jobs, ([tab, label]) => `<button type="button" class="btn-secondary" data-action="tab" data-tab="${tab}">${esc(label)}</button>`)}</div>
      ${renderGoal(career)}
    </section>`;
  }
  if (career.phase !== 'season') return '';
  const fixture = userFixture(career);
  if (!fixture) {
    const out = hasBye(career) ? 'You have a bye. Your semi-final is next week.' : career.season.phase === 'playoffs' ? 'Your season is over. Watch the playoffs play out.' : 'No match for you this week.';
    return `<section class="card"><div class="card-title">This week</div><p>${esc(out)}</p></section>`;
  }
  const home = fixture.homeId === career.userTeamId;
  const opp = team(league, home ? fixture.awayId : fixture.homeId);
  const place = tablePlace(career, opp.id);
  const live = career.liveMatch?.setup.matchId === fixture.id;
  const stage = fixture.stage === 'league' ? `Round ${num(fixture.round)}` : stageLabel(fixture.stage);
  return `<section class="card next-match">
    <div class="card-title">${esc(stage)} · ${home ? 'Home' : 'Away'} ${rivalPill(fixtureBadge(career, fixture))}</div>
    <div class="next-opp">${kit(opp)}<strong>${esc(opp.name)}</strong>${place ? `<span class="muted small">${esc(place)} in the table</span>` : ''}</div>
    <div class="row-actions">
      <button type="button" data-action="match-day">${live ? 'Back to match' : 'Go to match day'}</button>
      <button type="button" class="btn-secondary" data-action="tab" data-tab="lineup">Lineup and tactics</button>
    </div>
    ${renderGoal(career)}
  </section>`;
}

function alerts(career: Career): string[] {
  const out: string[] = [];
  const league = career.season.league;
  const books = userBooks(career);
  const starters = career.delegation.autoLineup ? [] : (career.userSelection?.lineup.starters ?? []);
  const unavailable = starters
    .map((id) => league.players[id])
    .filter((p) => p && p.teamId === career.userTeamId && (p.injuryWeeks > 0 || p.suspensionMatches > 0));
  if (unavailable.length) out.push(`Out of your eleven: ${unavailable.map((p) => playerName(p)).join(', ')}. The coach will fill in unless you change the lineup.`);
  if (books.cash < 0) out.push(`The club is overdrawn (${money(books.cash)}). The overdraft costs ${Math.round(C.lenders.overdraftRate * 100)}% a year and upsets the lenders.`);
  if (career.ladder.level > 0) {
    const deadline = career.ladder.deadlineWeek;
    const left = deadline === null ? null : Math.max(0, deadline - career.weekIndex);
    const clear = Math.max(0, C.ladder.clearWeeks - career.ladder.goodWeeks);
    const clock = left === null ? '' : inBreach(career) ? ` ${left} week${left === 1 ? '' : 's'} to get back in good standing.` : ` Stay out of the red ${clear} more week${clear === 1 ? '' : 's'} to lift the deadline.`;
    out.push(`Lenders: ${LADDER_NAMES[career.ladder.level]}.${clock}`);
  }
  const payroll = playerPayroll(career, career.userTeamId);
  if (payroll > C.wageCap.cap) out.push(`Wages are ${money(payroll - C.wageCap.cap)} over the cap. You pay luxury tax on the season average.`);
  const expiring = squadOf(career, career.userTeamId).filter((p) => p.contract.years <= 1 && !career.loansIn.some((l) => l.playerId === p.id));
  if (expiring.length) out.push(`${expiring.length} contract${expiring.length === 1 ? '' : 's'} end this season. Renew from the Squad tab.`);
  if (career.incomingBids.length) out.push(`${career.incomingBids.length} bid${career.incomingBids.length === 1 ? '' : 's'} for your players. See Market → Bids.`);
  return out;
}

function renderAlerts(career: Career): string {
  const list = alerts(career);
  if (!list.length) return '';
  return `<section class="card alerts">
    <div class="card-title">Needs you</div>
    <ul class="alert-list">${each(list, (a) => `<li>${esc(a)}</li>`)}</ul>
  </section>`;
}

/** The stored replay of a match, if it has one (the club's this season, others' latest round). */
export function replayOf(career: Career, matchId: string): MatchReplay | null {
  return career.replays.club[matchId] ?? career.replays.round[matchId] ?? null;
}

export function lastMatchFixture(career: Career): ScheduledMatch | null {
  const r = career.lastUserMatch;
  if (!r) return null;
  const found = findMatch(career.season, r.matchId);
  const base: ScheduledMatch = found ?? { id: r.matchId, week: 0, round: 0, homeId: r.homeId, awayId: r.awayId, stage: 'league' };
  return { ...base, result: r };
}

function renderLastMatch(career: Career, ui: UiState): string {
  const match = lastMatchFixture(career);
  if (!match || !match.result) return '';
  const league = career.season.league;
  const watch = !!replayOf(career, match.id);
  if (ui.reportOpen) return renderMatchFeed(league, match, ui.showAllEvents, watch);
  const r = match.result;
  const home = team(league, r.homeId);
  const away = team(league, r.awayId);
  const notes = resultNotes(r);
  const mine = r.homeId === career.userTeamId ? 'home' : 'away';
  const us = mine === 'home' ? r.homeScore : r.awayScore;
  const them = mine === 'home' ? r.awayScore : r.homeScore;
  const won = r.winnerId ? r.winnerId === career.userTeamId : us > them;
  const lost = r.winnerId ? r.winnerId !== career.userTeamId : us < them;
  const verdict = won ? 'Win' : lost ? 'Defeat' : 'Draw';
  return `<section class="card last-match">
    <div class="card-title">Last match · ${verdict}</div>
    <p class="last-score">${clubLabel(home)} <strong>${num(r.homeScore)}-${num(r.awayScore)}</strong> ${clubLabel(away)}</p>
    ${notes.length ? `<p class="muted small">${esc(notes.join(' · '))}</p>` : ''}
    <div class="button-row">
      <button type="button" class="btn-secondary" data-action="open-report">Match report</button>
      ${watch ? `<button type="button" class="btn-secondary" data-action="watch-2d" data-id="${esc(match.id)}">Watch in 2D</button>` : ''}
    </div>
    ${winLineFor(match.id, won) ? whyHtml('win') : ''}
  </section>`;
}

function renderLatestMail(career: Career): string {
  const latest = career.inbox.slice(0, 3);
  if (!latest.length) return '';
  return `<section class="card">
    <div class="card-title">Latest mail</div>
    <ul class="mail-mini">${each(latest, (m) => `<li class="${m.read ? '' : 'unread'}"><button type="button" class="link-btn" data-action="open-mail" data-id="${esc(m.id)}">${esc(m.title)}</button></li>`)}</ul>
  </section>`;
}

/** The latest front page, a tap from the paper. */
function renderHeadline(career: Career): string {
  const page = frontPage(career);
  if (!page) return '';
  const lead = page.items[0];
  return `<section class="card paper-card">
    <div class="card-title">${esc(paperName())} · ${esc(page.label)}</div>
    <p><strong>${esc(lead.headline)}</strong></p>
    <div class="row-actions"><button type="button" class="btn-secondary" data-action="tab" data-tab="news">Read the paper</button></div>
  </section>`;
}

function renderOwner(career: Career): string {
  const t = userTeam(career);
  const books = userBooks(career);
  return `<section class="card owner-card">
    <div class="card-title">Owner</div>
    <dl class="facts">
      <div><dt>Club cash</dt><dd>${esc(money(books.cash))}</dd></div>
      <div><dt>Your fortune</dt><dd>${esc(money(career.owner.fortune))}</dd></div>
      <div><dt>Put in so far</dt><dd>${esc(money(career.owner.injected))}</dd></div>
      <div><dt>Fan mood</dt><dd>${Math.round(t.fanMood * 100)}%</dd></div>
    </dl>
  </section>`;
}

export function renderHome(career: Career, ui: UiState): string {
  if (ui.reportOpen) return renderLastMatch(career, ui);
  return `<div class="home-grid">
    ${renderDeadlineCard(career)}
    ${renderWaiting(career)}
    ${renderNextMatch(career)}
    ${renderAlerts(career)}
    ${renderOngoing(career, true)}
    ${renderLastMatch(career, ui)}
    ${renderHeadline(career)}
    ${renderLatestMail(career)}
    ${renderOwner(career)}
  </div>`;
}
