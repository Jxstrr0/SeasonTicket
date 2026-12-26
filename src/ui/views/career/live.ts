/**
 * The live match: score and clock, the 2D pitch (src/ui/career/liveHost.ts
 * fills its slot), play/pause and speed, the pause banner for big moments,
 * and the subs and tactics panels, or all of it laid over a full-screen pitch.
 * Everything here reads
 * career.liveMatch; the owner's changes go through src/game/matchday.ts.
 */
import { fixtureBadge, type Career } from '../../../sim/career';
import { MATCH_TUNING } from '../../../sim/data';
import type { MatchState, SideState } from '../../../sim/match/state';
import type { Player, Team } from '../../../sim/types';
import { coachInCharge, injuredOnPitch, userSide } from '../../../game/matchday';
import { clubLabel, kit, team, weatherLabel } from '../../format';
import { cls, each, esc, num } from '../../html';
import { guideText } from '../../career/liveGuide';
import { findMatch } from '../../model';
import { LIVE_SPEEDS, PITCH_SPEEDS, type UiState } from '../../career/state';
import { matchKits } from '../../pitch2d';
import { renderEvent, renderStat, statRows, visibleEvents } from '../matchFeed';
import { renderFlash } from './hub';
import { renderFormationPicker, renderTacticsPanel } from './lineup';
import { confirmButton, rivalPill } from './parts';

const PERIOD_TEXT: Record<MatchState['period'], string> = {
  firstHalf: 'First half',
  secondHalf: 'Second half',
  etFirstHalf: 'Extra time',
  etSecondHalf: 'Extra time',
  shootout: 'Penalties',
  finished: 'Full time',
};

function clock(state: MatchState): string {
  if (state.finished) return 'FT';
  if (state.period === 'shootout') return 'Pens';
  if (state.minute === 0) return "0'";
  return state.added > 0 ? `${state.minute}+${state.added}'` : `${state.minute}'`;
}

function players(career: Career, ids: readonly string[]): Player[] {
  const all = career.season.league.players;
  return ids.filter((id) => id !== '').map((id) => all[id]).filter((p): p is Player => !!p);
}

function energy(S: SideState, id: string): string {
  const e = Math.round((S.fatigue[id] ?? 1) * 100);
  const band = e >= 75 ? 'good' : e >= 55 ? 'ok' : 'low';
  return `<span class="${cls('energy', `energy-${band}`)}" title="Energy">${e}%</span>`;
}

/** The score to show: a goal just seen on the pitch counts at once, before the match minute is up. */
function scoreText(ui: UiState, state: MatchState): string {
  const seen = ui.live.score;
  const [home, away] = seen && seen[0] + seen[1] > state.homeScore + state.awayScore ? seen : [state.homeScore, state.awayScore];
  return `${num(home)}-${num(away)}`;
}

/** The shirts as worn today: away changes on a colour clash, and these are the key to who is who on the pitch. */
function shirts(home: Team, away: Team): [string, string] {
  const [h, a] = matchKits({ home, away });
  return [kit({ colors: { primary: h.fill, secondary: h.edge } }), kit({ colors: { primary: a.fill, secondary: a.edge } })];
}

function renderScoreboard(career: Career, ui: UiState, state: MatchState): string {
  const league = career.season.league;
  const home = team(league, state.setup.homeId);
  const away = team(league, state.setup.awayId);
  const pens = state.shootout ? `<div class="small">Penalties ${num(state.shootout.home)}-${num(state.shootout.away)}</div>` : '';
  const [homeShirt, awayShirt] = shirts(home, away);
  return `<section class="card scoreboard">
    <div class="sb-side home">${homeShirt}<span class="sb-name">${clubLabel(home)}</span></div>
    <div class="sb-mid">
      <div class="sb-score">${scoreText(ui, state)}</div>
      <div class="sb-clock">${esc(clock(state))}</div>
      ${pens}
    </div>
    <div class="sb-side away"><span class="sb-name">${clubLabel(away)}</span>${awayShirt}</div>
    <div class="sb-meta muted small">${esc(PERIOD_TEXT[state.period])} · ${esc(weatherLabel(state.setup.weather))} ${rivalPill(fixtureBadge(career, state.setup))}</div>
  </section>`;
}

/** Sound on or off during the match (the volumes are set in the menu). */
function soundButton(ui: UiState): string {
  const on = !ui.mix.muted;
  return `<button type="button" class="${cls('btn-secondary', on && 'on')}" data-action="live-sound" aria-pressed="${on}" aria-label="Match sound">${on ? 'Sound on' : 'Sound off'}</button>`;
}

/**
 * Rescue the match (src/game/daily.ts): what the day asks on top of the live screen, and its
 * full-time card in place of "Continue" (no report or office: the daily's career is never kept).
 */
function renderDailyHead(ui: UiState): string {
  const d = ui.daily;
  if (!d) return '';
  const ask = d.behind > 0 ? `You took over at the hour, ${d.from[0]}-${d.from[1]} down. Turn it round.` : `You took over at the hour, level at ${d.from[0]}-${d.from[1]}. Win it.`;
  return `<section class="card daily-head" aria-label="Rescue the match">
    <div class="daily-kicker">Rescue the match #${esc(d.n)}${d.counts ? '' : ' · practice'}</div>
    <p>${esc(ask)}${d.counts ? ' Your first try today counts.' : ' Today\'s first try already counted.'}</p>
  </section>`;
}

export function renderDailyEnd(ui: UiState, extra = ''): string {
  const d = ui.daily;
  if (!d || !d.done) return '';
  const head = d.done.r === 'w' ? 'Rescued it.' : d.done.r === 'd' ? 'Saved a point.' : 'Could not turn it round.';
  return `<section class="card notice daily-end" role="status">
      <p><strong>${esc(head)}</strong> ${d.from[0]}-${d.from[1]} at the hour, ${d.done.s[0]}-${d.done.s[1]} at full time.</p>
      <p class="muted small">${d.counts ? `Counted for today${d.line ? ` · ${esc(d.line)}` : ''}.` : 'Practice: today\'s first try already counted.'} A new match tomorrow.</p>
      ${ui.flash ? `<p class="${cls('small', ui.flash.kind === 'error' ? 'error' : 'muted')}" role="status">${esc(ui.flash.text)}</p>` : ''}
      <div class="button-row">
        ${d.counts ? '<button type="button" data-action="daily-share">Share</button>' : ''}
        <button type="button" class="btn-secondary" data-action="daily-again">Try it again</button>
        <button type="button" class="btn-secondary" data-action="daily-leave">Back to the title</button>
        ${extra}
      </div>
    </section>`;
}

/** The first-match guide's line, with Play beside it once the change is made (the button may be scrolled away). */
function renderGuide(ui: UiState, state: MatchState): string {
  const { guide, panel, running } = ui.live;
  if (!guide) return '';
  return `<section class="live-guide" role="status" aria-label="First match">
    <p>${esc(guideText(guide, panel, !!ui.daily, running, state.minute > 1))}</p>
    ${guide === 'again' ? '<button type="button" class="guide-play" data-action="live-play">Play</button>' : ''}
    <button type="button" class="btn-secondary" data-action="guide-skip" aria-label="Close the first-match guide">${guide === 'look' ? 'Got it' : 'Skip'}</button>
  </section>`;
}

/** Lets base.css light up the button the guide is waiting for. */
function guideMark(ui: UiState): string {
  return ui.live.guide ? ` data-guide="${ui.live.guide}"` : '';
}

/** A message for this screen (the match stopped, a save that failed); a refused change is already in the pause banner. */
function liveFlash(ui: UiState): string {
  return ui.flash && ui.flash.text !== ui.live.pause ? renderFlash(ui) : '';
}

/** What the owner's result means, in the first words after the whistle. */
function fullTimeText(career: Career, state: MatchState): string {
  const mine = userSide(career, state);
  const theirs = mine === 'home' ? 'away' : 'home';
  const score = { home: state.homeScore, away: state.awayScore };
  const pens = state.shootout;
  const gap = score[mine] - score[theirs] || (pens ? pens[mine] - pens[theirs] : 0);
  const how = pens ? `on penalties, ${num(pens[mine])}-${num(pens[theirs])}` : `${num(score[mine])}-${num(score[theirs])}`;
  const head = gap > 0 ? `You won ${how}!` : gap < 0 ? `You lost ${how}.` : `A ${how} draw.`;
  const league = findMatch(career.season, state.setup.matchId)?.stage === 'league';
  const points = !league ? '' : gap > 0 ? 'Three points. ' : gap < 0 ? 'No points this time. ' : 'One point. ';
  return `<p><strong>${head}</strong> ${points}The match report is on Home.</p>`;
}

/**
 * The match buttons. Play, then Subs and Tactics with the open panel under them (`changes`), so
 * the thing you are here to do is on a phone's first screen; how the match is shown comes after.
 */
function renderControls(career: Career, ui: UiState, state: MatchState, changes: string): string {
  if (state.finished && ui.daily) return renderDailyEnd(ui);
  if (state.finished) {
    return `<section class="card notice">
      ${fullTimeText(career, state)}
      <button type="button" data-action="live-continue">Continue</button>
    </section>`;
  }
  const live = ui.live;
  const full = career.delegation.matchMode === 'full';
  const coach = coachInCharge(career);
  const coachToggle = full
    ? `<button type="button" class="${cls('btn-secondary', coach && 'on')}" data-action="live-coach" aria-pressed="${coach}">${coach ? 'Coach in charge' : 'Hand to coach'}</button>`
    : '<span class="muted small">The coach handles the rest; you make the big calls.</span>';
  const pause = live.pause
    ? `<div class="pause-banner" role="status"><strong>${esc(live.pause)}</strong><span class="muted small">Make a change or play on.</span></div>`
    : '';
  const speeds = live.pitch
    ? each(PITCH_SPEEDS, (s) => `<button type="button" class="${cls('seg', s.x === live.pitchSpeed && 'on')}" data-action="live-pitch-speed" data-x="${s.x}" aria-pressed="${s.x === live.pitchSpeed}">${esc(s.label)}</button>`)
    : each(LIVE_SPEEDS, (s) => `<button type="button" class="${cls('seg', s.ms === live.speed && 'on')}" data-action="live-speed" data-ms="${s.ms}" aria-pressed="${s.ms === live.speed}">${esc(s.label)}</button>`);
  return `${renderGuide(ui, state)}${liveFlash(ui)}${pause}
  <div class="live-controls">
    <button type="button" class="play-btn" data-action="${live.running ? 'live-pause' : 'live-play'}">${live.running ? 'Pause' : 'Play'}</button>
    <div class="segmented" role="group" aria-label="Speed">${speeds}</div>
  </div>
  ${changes}
  <div class="live-controls">
    <button type="button" class="${cls('btn-secondary', live.pitch && 'on')}" data-action="live-pitch" aria-pressed="${live.pitch}">Pitch</button>
    ${live.pitch && ui.quality !== 'off' && !ui.match3dFailed ? `<button type="button" class="${cls('btn-secondary', ui.match3d && 'on')}" data-action="match-3d" aria-pressed="${ui.match3d}">3D</button>` : ''}
    ${live.pitch && ui.quality !== 'off' && !ui.match3dFailed && ui.match3d ? `<button type="button" class="${cls('btn-secondary', ui.highlights && 'on')}" data-action="match-highlights" aria-pressed="${ui.highlights}" aria-label="Highlights: 3D for the big moments only">Highlights</button>` : ''}
    ${live.pitch ? `<button type="button" class="btn-secondary" data-action="live-full" aria-label="Full screen: the match fills the screen">Full screen</button>` : ''}
    ${soundButton(ui)}
    ${coachToggle}
    ${confirmButton(ui, 'live-skip', 'end', 'Skip to the end')}
    ${ui.daily ? confirmButton(ui, 'daily-leave', 'go', 'Leave') : '<button type="button" class="btn-secondary" data-action="live-leave">Office</button>'}
  </div>`;
}

function renderPanelTabs(ui: UiState, state: MatchState, S: SideState): string {
  const p = ui.live.panel;
  const left = MATCH_TUNING.squad.maxSubs - S.subsUsed;
  const locked = state.finished || state.period === 'shootout';
  return `<div class="segmented" role="group" aria-label="Changes">
    <button type="button" class="${cls('seg', p === 'subs' && 'on')}" data-action="live-panel" data-panel="${p === 'subs' ? 'none' : 'subs'}" aria-pressed="${p === 'subs'}"${locked ? ' disabled' : ''}>Subs · ${left} left</button>
    <button type="button" class="${cls('seg', p === 'tactics' && 'on')}" data-action="live-panel" data-panel="${p === 'tactics' ? 'none' : 'tactics'}" aria-pressed="${p === 'tactics'}"${locked ? ' disabled' : ''}>Tactics</button>
  </div>`;
}

function renderSubs(career: Career, ui: UiState, S: SideState): string {
  const hurt = new Set(injuredOnPitch(career));
  const outId = ui.live.subOut;
  const left = MATCH_TUNING.squad.maxSubs - S.subsUsed;
  if (left <= 0) return '<section class="card"><p class="muted">All substitutions used.</p></section>';
  const onPitch = players(career, S.onPitch);
  const used = new Set(Object.keys(S.playerStats).filter((id) => !S.onPitch.includes(id)));
  const bench = players(career, S.bench).filter((p) => !used.has(p.id) && !S.sentOff.includes(p.id));
  return `<section class="card">
    <div class="card-title">${outId ? 'Who comes on?' : 'Who comes off?'}</div>
    <div class="sub-grid">
      <ul class="pick-list">${each(onPitch, (p) => `<li><button type="button" class="${cls('pick', p.id === outId && 'on')}" data-action="live-sub-out" data-id="${p.id === outId ? '' : esc(p.id)}">
        <span class="pick-name">${esc(p.lastName)}${hurt.has(p.id) ? ' <span class="flag flag-injury">Hurt</span>' : ''}${(S.yellows[p.id] ?? 0) > 0 ? ' <span class="flag flag-yellow">Y</span>' : ''}</span>
        <span class="muted small">${esc(p.position)} ${p.overall}</span>
        ${energy(S, p.id)}
      </button></li>`)}</ul>
      <ul class="pick-list">${bench.length ? each(bench, (p) => `<li><button type="button" class="pick" data-action="live-sub-in" data-id="${esc(p.id)}"${outId ? '' : ' disabled'}>
        <span class="pick-name">${esc(p.lastName)}</span>
        <span class="muted small">${esc(p.position)} ${p.overall}</span>
      </button></li>`) : '<li class="muted small">Nobody left on the bench.</li>'}</ul>
    </div>
    <p class="muted small">${outId ? 'Now tap a bench player.' : 'Tap a player on the pitch, then the one coming on.'}</p>
  </section>`;
}

function renderLiveTactics(career: Career, ui: UiState, state: MatchState, S: SideState): string {
  const opp = userSide(career, state) === 'home' ? state.away : state.home;
  return `<section class="card">
    <div class="card-title">Formation</div>
    ${renderFormationPicker(S.tactics.formationId, false)}
    ${renderTacticsPanel(S.tactics, { disabled: false, takers: players(career, S.onPitch), opponents: players(career, opp.onPitch) })}
    <p class="muted small">${ui.live.pitch ? 'Changes take effect as soon as play restarts: watch the shape move on the pitch.' : 'Changes take effect from the next minute.'}</p>
  </section>`;
}

function renderStats(state: MatchState, daily = false): string {
  if (state.minute === 0) return '';
  if (!daily) return `<section class="card"><div class="stats-strip">${each(statRows(state.home.stats, state.away.stats), renderStat)}</div></section>`;
  // Rescue the match: the engine counts from the hour, when the owner took over. Possession is a share of that time.
  const h = state.home.stats, a = state.away.stats, t = h.possession + a.possession;
  const home = t > 0 ? { ...h, possession: h.possession / t } : h;
  const away = t > 0 ? { ...a, possession: a.possession / t } : a;
  return `<section class="card"><h2 class="feed-title">Since you took over</h2><div class="stats-strip">${each(statRows(home, away), renderStat)}</div></section>`;
}

function renderEvents(career: Career, ui: UiState, state: MatchState): string {
  const events = visibleEvents(state.events, ui.live.showAll).slice().reverse();
  return `<section class="card">
    <div class="feed-controls">
      <h2 class="feed-title">${ui.live.showAll ? 'Every event' : 'Key moments'}</h2>
      <button type="button" class="btn-secondary" data-action="live-toggle-events" aria-pressed="${ui.live.showAll}">${ui.live.showAll ? 'Key moments only' : 'Show all'}</button>
    </div>
    ${events.length ? `<ol class="events">${each(events, (e) => renderEvent(career.season.league, e))}</ol>` : '<p class="muted small">Kick-off is waiting on you. Tap Play.</p>'}
  </section>`;
}

/** The score as a small pill over the full-screen pitch. */
function renderScorePill(career: Career, ui: UiState, state: MatchState): string {
  const league = career.season.league;
  const home = team(league, state.setup.homeId);
  const away = team(league, state.setup.awayId);
  const pens = state.shootout ? ` <span class="small">(${num(state.shootout.home)}-${num(state.shootout.away)} pens)</span>` : '';
  const [homeShirt, awayShirt] = shirts(home, away);
  return `<div class="lf-score" role="status" aria-label="Score">
    ${homeShirt}<span class="lf-short">${esc(home.shortName)}</span>
    <strong class="lf-goals">${scoreText(ui, state)}</strong>${pens}
    <span class="lf-short">${esc(away.shortName)}</span>${awayShirt}
  </div>`;
}

/**
 * Full screen (Stage 5.4): the pitch (2D or 3D) fills the screen. The match buttons stand
 * down the right edge, and the subs and tactics open in a drawer over the pitch.
 */
function renderFull(career: Career, ui: UiState, state: MatchState, S: SideState): string {
  const live = ui.live;
  const panel = state.finished ? 'none' : live.panel;
  const left = MATCH_TUNING.squad.maxSubs - S.subsUsed;
  const locked = state.finished || state.period === 'shootout';
  const i = PITCH_SPEEDS.findIndex((s) => s.x === live.pitchSpeed);
  const next = PITCH_SPEEDS[(i + 1) % PITCH_SPEEDS.length];
  const now = PITCH_SPEEDS[Math.max(0, i)];
  const pause = live.pause && !state.finished
    ? `<div class="pause-banner lf-pause" role="status"><strong>${esc(live.pause)}</strong><span class="muted small">Make a change or play on.</span></div>`
    : '';
  const buttons = state.finished && ui.daily
    ? `<div class="lf-ft">${renderDailyEnd(ui, '<button type="button" class="btn-secondary" data-action="live-full">Exit full screen</button>')}</div>`
    : state.finished
    ? `<section class="card notice lf-ft">${fullTimeText(career, state)}
        <div class="button-row"><button type="button" data-action="live-continue">Continue</button>
        <button type="button" class="btn-secondary" data-action="live-full">Exit full screen</button></div></section>`
    : `<nav class="lf-buttons" aria-label="Match">
        <button type="button" class="play-btn" data-action="${live.running ? 'live-pause' : 'live-play'}">${live.running ? 'Pause' : 'Play'}</button>
        <button type="button" class="btn-secondary" data-action="live-pitch-speed" data-x="${next.x}" aria-label="Speed ${esc(now.label)}: tap for ${esc(next.label)}">${esc(now.label)}</button>
        <button type="button" class="btn-secondary" data-action="live-panel" data-panel="subs"${locked ? ' disabled' : ''}>Subs · ${left}</button>
        <button type="button" class="btn-secondary" data-action="live-panel" data-panel="tactics"${locked ? ' disabled' : ''}>Tactics</button>
        ${soundButton(ui)}
        <button type="button" class="btn-secondary" data-action="live-full" aria-label="Exit full screen">Exit</button>
      </nav>`;
  const drawer = panel === 'none'
    ? ''
    : `<aside class="lf-drawer" aria-label="${panel === 'subs' ? 'Substitutions' : 'Tactics'}">
        <div class="lf-drawer-head">${renderPanelTabs(ui, state, S)}
          <button type="button" class="btn-secondary lf-close" data-action="live-panel" data-panel="none" aria-label="Close and go back to the match">✕</button></div>
        ${panel === 'subs' ? renderSubs(career, ui, S) : renderLiveTactics(career, ui, state, S)}
      </aside>`;
  return `<main class="shell live has-pitch is-full${panel === 'none' ? '' : ' drawer-open'}"${guideMark(ui)}>
    <div class="lf-stage"><div data-slot="live-2d"></div></div>
    <div class="lf-top">${renderScorePill(career, ui, state)}${state.finished ? '' : renderGuide(ui, state) + liveFlash(ui)}${pause}</div>
    ${buttons}
    ${drawer}
  </main>`;
}

export function renderLive(career: Career, ui: UiState): string {
  const state = career.liveMatch;
  if (!state) {
    return `<main class="shell"><section class="card"><p class="muted">No match is on.</p><button type="button" data-action="live-continue">Back to the office</button></section></main>`;
  }
  const S = userSide(career, state) === 'home' ? state.home : state.away;
  if (ui.live.pitch && ui.live.full) return renderFull(career, ui, state, S);
  const panel = state.finished ? 'none' : ui.live.panel;
  const changes = `${renderPanelTabs(ui, state, S)}
    ${panel === 'subs' ? renderSubs(career, ui, S) : ''}
    ${panel === 'tactics' ? renderLiveTactics(career, ui, state, S) : ''}`;
  const rest = `${renderControls(career, ui, state, changes)}
    <div class="live-grid">
      <div>${renderStats(state, !!ui.daily)}</div>
      <div>${renderEvents(career, ui, state)}</div>
    </div>`;
  if (!ui.live.pitch) {
    return `<main class="shell live"${guideMark(ui)}>
    ${renderDailyHead(ui)}
    ${renderScoreboard(career, ui, state)}
    ${rest}
  </main>`;
  }
  // Landscape: the pitch fills the left, everything else scrolls on the right.
  return `<main class="shell live has-pitch"${guideMark(ui)}>
    <div class="lp-col">
      ${renderDailyHead(ui)}
      ${renderScoreboard(career, ui, state)}
      <div data-slot="live-2d"></div>
    </div>
    <div class="lp-rest">${rest}</div>
  </main>`;
}
