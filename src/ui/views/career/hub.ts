/** The career hub frame: top bar with the next action, the tab strip, the menu and the flash message. */
import { C, LADDER_NAMES, type StoryPace, matchLock, money, transferWindowOpen, userBooks, userFixture, userTeam, type Career } from '../../../sim/career';
import { cls, each, esc } from '../../html';
import { weekLabel } from '../../model';
import { HUB_TABS, type HubTab, type UiState } from '../../career/state';
import { type SavesView, displaySummary, renderDisplay, renderFold, renderMenuFoot, renderPlayCounts, renderSavesCard, renderSound, renderTips, soundSummary } from './settings';
import { MATCH_MODES } from './newCareer';
import { renderCrest } from './crest';
import { renderHome } from './home';
import { renderSquad } from './squad';
import { renderLineup } from './lineup';
import { renderMarket } from './market';
import { renderMoney } from './money';
import { renderClub } from './club';
import { renderStadium } from './stadium';
import { renderInbox } from './inbox';
import { renderLeague } from './league';
import { renderNews } from './news';
import { renderEventCard } from './story';

/** The office scene: the visitor's event over the 3D room. */
function renderScene(career: Career, ui: UiState): string {
  const ev = ui.sceneId ? career.story.events.find((e) => e.id === ui.sceneId && e.answer === null) : undefined;
  return ev ? renderEventCard(career, ev, true) : '';
}

const PACE_OPTIONS: { id: StoryPace; label: string }[] = [
  { id: 'calm', label: 'Calm' },
  { id: 'normal', label: 'Normal' },
  { id: 'busy', label: 'Busy' },
];

export function careerWeekLabel(career: Career): string {
  if (career.phase === 'preseason') {
    const left = C.calendar.preseasonWeeks - career.preseasonWeek + 1;
    return `Pre-season · ${left} week${left === 1 ? '' : 's'} to go`;
  }
  const season = career.season;
  if (career.phase !== 'season') return `Season ${season.league.season} · over`;
  const base = weekLabel(season, season.week);
  return season.phase === 'break' ? `${base} · Break` : base;
}

export function unreadCount(career: Career): number {
  return career.inbox.filter((m) => !m.read).length;
}

/** The big button in the top bar: what the owner does next. */
function primaryActions(career: Career, ui: UiState): string {
  const busy = ui.simming;
  switch (career.phase) {
    case 'preseason':
      return `<button type="button" data-action="next-week"${busy ? ' disabled' : ''}>Next week</button>`;
    case 'review':
      return `<button type="button" data-action="review">Season review</button>`;
    case 'gameOver':
      return `<button type="button" data-action="game-over">What happened</button>`;
    case 'season': {
      if (busy) return `<button type="button" class="btn-secondary" data-action="stop-sim">Stop</button>`;
      const fixture = userFixture(career);
      if (fixture) {
        const oppId = fixture.homeId === career.userTeamId ? fixture.awayId : fixture.homeId;
        const opp = career.season.league.teams.find((t) => t.id === oppId);
        const live = career.liveMatch?.setup.matchId === fixture.id;
        return `<button type="button" data-action="match-day">${live ? 'Back to match' : `Match day vs ${esc(opp?.abbr ?? '')}`}</button>
          <button type="button" class="btn-secondary" data-action="next-week">Quick sim</button>`;
      }
      const sim = career.season.phase === 'playoffs' ? `<button type="button" class="btn-secondary" data-action="sim-end">Sim to end</button>` : '';
      return `<button type="button" data-action="next-week">Next week</button>${sim}`;
    }
  }
}

function renderTopBar(career: Career, ui: UiState): string {
  const team = userTeam(career);
  const books = userBooks(career);
  const level = career.ladder.level;
  const ladder = level > 0 ? `<span class="pill pill-warn">${esc(LADDER_NAMES[level])}</span>` : '';
  const window = transferWindowOpen(career) ? '<span class="pill pill-ok">Window open</span>' : '';
  return `<header class="topbar career-topbar">
    <button type="button" class="topbar-club" data-action="menu" aria-expanded="${ui.menuOpen}" aria-label="Menu">
      ${renderCrest(career.crest, 30)}
      <span class="topbar-title">${esc(team.shortName)}</span>
      <span class="menu-glyph" aria-hidden="true">☰</span>
    </button>
    <div class="topbar-status">
      <span>${esc(careerWeekLabel(career))}</span>
      <span class="${cls('cash', books.cash < 0 && 'negative')}">${esc(money(books.cash))}</span>
      ${window}${ladder}
    </div>
    <div class="topbar-actions">${primaryActions(career, ui)}</div>
  </header>`;
}

/** What the Saves card says when the app hasn't said otherwise (tests, first draw). */
export const PLAIN_SAVES: SavesView = { phone: 'Saves after every action', code: 'Not made yet', codeOk: false, cloud: 'Off · keeps a free copy online', cloudOk: false, places: 1 };

/**
 * The in-career menu, in the shared Longlight layout (1.6.0.0): Close and Quit at the top, the
 * Saves card, then the folds Sound, Display, Game, Help and about, one open at a time.
 */
function renderMenu(career: Career, ui: UiState, saves: SavesView): string {
  if (!ui.menuOpen) return '';
  const mode = career.delegation.matchMode;
  const modeLabel = MATCH_MODES.find((m) => m.id === mode)?.label ?? '';
  const paceLabel = PACE_OPTIONS.find((o) => o.id === career.story.pace)?.label ?? '';
  const game = `<div class="card-title">Match-day mode</div>
    <div class="segmented stack" role="group">
      ${each(MATCH_MODES, (m) => `<button type="button" class="${cls('seg', m.id === mode && 'on')}" data-action="set-mode" data-mode="${esc(m.id)}" aria-pressed="${m.id === mode}"><strong>${esc(m.label)}</strong><span class="small">${esc(m.hint)}</span></button>`)}
    </div>
    <div class="card-title">Story pace</div>
    <div class="segmented" role="group">
      ${each(PACE_OPTIONS, (o) => `<button type="button" class="${cls('seg', o.id === career.story.pace && 'on')}" data-action="set-pace" data-pace="${o.id}" aria-pressed="${o.id === career.story.pace}">${esc(o.label)}</button>`)}
    </div>
    <p class="muted small">How often people bring you decisions. Normal is one or two a week, more in transfer windows.</p>
    <label class="check"><input type="checkbox" data-change="auto-lineup"${career.delegation.autoLineup ? ' checked' : ''}> Head coach picks the lineup each week</label>
    ${renderTips(ui)}`;
  const help = `<div class="menu-row">
      <button type="button" class="btn-secondary" data-action="help">Help</button>
      <button type="button" class="btn-secondary" data-action="contact">Report a problem</button>
      <button type="button" class="btn-secondary" data-action="whats-new">What's new</button>
      <button type="button" class="btn-secondary" data-action="credits">Credits</button>
    </div>
    <p class="muted small">Sound, display and tips belong to this device, not the career, and are also on the title screen's Settings.</p>
    ${renderPlayCounts()}`;
  return `<div class="menu-sheet card" role="dialog" aria-label="Menu">
    <div class="menu-row menu-top">
      <button type="button" data-action="menu">Close</button>
      <button type="button" class="btn-secondary" data-action="to-title">Quit to title</button>
    </div>
    ${renderSavesCard(saves)}
    ${renderFold(ui, 'sound', 'Sound', soundSummary(ui), renderSound(ui))}
    ${renderFold(ui, 'display', 'Display', displaySummary(ui), renderDisplay(ui))}
    ${renderFold(ui, 'game', 'Game', `${modeLabel} · ${paceLabel} pace`, game)}
    ${renderFold(ui, 'help', 'Help and about', "help, report a problem, what's new", help)}
    ${renderMenuFoot()}
  </div>`;
}

export function renderFlash(ui: UiState): string {
  if (!ui.flash) return '';
  return `<div class="${cls('flash', ui.flash.kind === 'error' && 'flash-error')}" role="status">
    <span>${esc(ui.flash.text)}</span>
    <button type="button" class="btn-icon" data-action="dismiss-flash" aria-label="Dismiss">✕</button>
  </div>`;
}

/** The quiet reminder to keep a backup (at most once per visit, dismissible). On the tabs only: in the 3D office it would float over the room. */
function renderBackupNudge(ui: UiState): string {
  if (!ui.backupNudge) return '';
  return `<div class="nudge" role="status">
    <span class="small">No recent backup of this career. Save a backup file in case this browser clears its storage.</span>
    <button type="button" class="btn-secondary" data-action="save-code">Back up</button>
    <button type="button" class="btn-icon" data-action="dismiss-nudge" aria-label="Not now">✕</button>
  </div>`;
}

function tabLabel(career: Career, id: HubTab, label: string): string {
  if (id !== 'inbox') return esc(label);
  const n = unreadCount(career);
  return n > 0 ? `${esc(label)} <span class="badge">${n}</span>` : esc(label);
}

function renderTabs(career: Career, ui: UiState): string {
  const office =
    ui.quality === 'off'
      ? ''
      : `<button type="button" class="${cls('tab', ui.inOffice && 'active')}" data-action="office" aria-current="${ui.inOffice ? 'page' : 'false'}">Office</button>`;
  const on = (id: HubTab): boolean => !ui.inOffice && id === ui.tab;
  return `<nav class="tabs career-tabs" aria-label="Sections">
    ${office}${each(HUB_TABS, (t) => `<button type="button" class="${cls('tab', on(t.id) && 'active')}" data-action="tab" data-tab="${t.id}" aria-current="${on(t.id) ? 'page' : 'false'}">${tabLabel(career, t.id, t.label)}</button>`)}
  </nav>`;
}

/** While the match is paused the squad is on the pitch: no signings, sales or releases until full time. */
function matchNote(career: Career): string {
  return matchLock(career)
    ? `<section class="card notice"><p><strong>Your match is under way.</strong> Signings, sales and releases wait until full time.</p><button type="button" data-action="match-day">Back to the match</button></section>`
    : '';
}

function renderTab(career: Career, ui: UiState): string {
  switch (ui.tab) {
    case 'home':
      return renderHome(career, ui);
    case 'squad':
      return matchNote(career) + renderSquad(career, ui);
    case 'lineup':
      return renderLineup(career, ui);
    case 'market':
      return matchNote(career) + renderMarket(career, ui);
    case 'money':
      return renderMoney(career, ui);
    case 'club':
      return renderClub(career, ui);
    case 'stadium':
      return renderStadium(career, ui);
    case 'inbox':
      return renderInbox(career, ui);
    case 'news':
      return renderNews(career, ui);
    case 'league':
      return renderLeague(career, ui);
  }
}

export function renderHub(career: Career, ui: UiState, saves: SavesView = PLAIN_SAVES): string {
  // In the office the 3D room fills the screen behind the frame; the desk objects are the menu.
  if (ui.inOffice) {
    return `${renderTopBar(career, ui)}
  ${renderMenu(career, ui, saves)}
  ${renderTabs(career, ui)}
  <div class="office-hud">${renderFlash(ui)}${renderScene(career, ui)}</div>`;
  }
  return `${renderTopBar(career, ui)}
  ${renderMenu(career, ui, saves)}
  ${renderTabs(career, ui)}
  <main class="shell hub">${renderFlash(ui)}${renderBackupNudge(ui)}${renderTab(career, ui)}</main>`;
}
