/**
 * Settings: the per-device choices (graphics, sound, tips). They are kept in their own
 * `seasonticket.*` keys, never in the save, so they work with or without a career.
 * The Sound and Display folds are shared by the Settings screen (opened from the title screen)
 * and the in-career menu, so the two always match.
 */
import { cls, each, esc } from '../../html';
import type { UiState } from '../../career/state';
import { QUALITY_OPTIONS } from '../../../render/quality';
import { GAME_VERSION } from '../../career/report';
import { whyHtml } from '../../career/whySupport';
import { ON_ITCH } from '../../onItch';
import { analyticsPref } from '../../career/analytics';

const SLIDERS = [
  { bus: 'crowd', label: 'Crowd', hint: 'the match crowd, the weather and the office' },
  { bus: 'effects', label: 'Effects', hint: 'whistle, ball, taps, knocks and the phone' },
  { bus: 'music', label: 'Music', hint: 'the office radio' },
  { bus: 'voice', label: 'Announcer', hint: 'the stadium announcer on match day' },
] as const;

/** Mute, the four volume sliders and the office radio (the Sound fold). */
export function renderSound(ui: UiState): string {
  const mix = ui.mix;
  return `<label class="check"><input type="checkbox" data-change="mix-on"${mix.muted ? '' : ' checked'}> Sound on</label>
    ${each(SLIDERS, (s) => {
      const v = Math.round(mix[s.bus] * 100);
      return `<label class="slider${mix.muted ? ' off' : ''}"><span class="slider-name">${esc(s.label)}</span><input type="range" min="0" max="100" step="5" value="${v}" data-change="mix-level" data-bus="${s.bus}" aria-label="${esc(s.label)} volume" aria-valuetext="${v}%"${mix.muted ? ' disabled' : ''}><span class="slider-hint small muted">${esc(s.hint)}</span></label>`;
    })}
    <label class="check"><input type="checkbox" data-change="radio-on"${ui.radio ? ' checked' : ''}> Office radio on</label>
    <p class="muted small">Tap the radio on the office credenza to switch it on or off. On iPhones the ring/silent switch mutes the game.</p>`;
}

/** Graphics and the frame rate (the Display fold). */
export function renderDisplay(ui: UiState): string {
  return `<div class="segmented" role="group" aria-label="Graphics quality">
      ${each(QUALITY_OPTIONS, (q) => `<button type="button" class="${cls('seg', q.id === ui.quality && 'on')}" data-action="set-quality" data-quality="${q.id}" aria-pressed="${q.id === ui.quality}">${esc(q.label)}</button>`)}
    </div>
    <p class="muted small">Low runs best on older phones. Off uses the plain menus with no 3D office.</p>
    <label class="check"><input type="checkbox" data-change="show-fps"${ui.showFps ? ' checked' : ''}> Show the frame rate on the 3D match</label>`;
}

/** First-time tips (in the Game fold). */
export function renderTips(ui: UiState): string {
  return `<div class="card-title">Tips</div>
    <label class="check"><input type="checkbox" data-change="tips-on"${ui.tipsOn ? ' checked' : ''}> Show first-time tips</label>
    <div class="menu-row"><button type="button" class="btn-secondary" data-action="tips-reset">Show tips again</button></div>
    <p class="muted small">A short tip the first time you open each screen. Show tips again brings back the ones you've seen.</p>`;
}

/**
 * Play counts (in Help and about, as in Prairie Engine Works): the anonymous PostHog notes in
 * `src/ui/career/analytics.ts`. On by default; hidden on the itch.io copy, which sends none.
 */
export function renderPlayCounts(): string {
  if (ON_ITCH) return '';
  const on = analyticsPref() !== 'off';
  return `<div class="card-title">Play counts</div>
    <div class="segmented" role="group" aria-label="Play counts">
      <button type="button" class="${cls('seg', on && 'on')}" data-action="set-analytics" data-on="1" aria-pressed="${on}">On</button>
      <button type="button" class="${cls('seg', !on && 'on')}" data-action="set-analytics" data-on="0" aria-pressed="${!on}">Off</button>
    </div>
    <p class="muted small">Counts which parts of the game get played, and whether matches ran smoothly, okay or slowly at your graphics quality, so the next update fixes the right thing. No cookies, nothing that says who you are, and never your save, your codes or anything you type. <a class="link" href="https://longlight.games/privacy.html" target="_blank" rel="noopener">Privacy</a></p>`;
}

/**
 * The shared Longlight menu layout (Kelbo, 8 December 2026: the same layout in every game, each
 * keeping its own look). Settings, on the title screen and in the in-career menu, opens on a Saves
 * card, then folds in the order Sound, Display, Game, Help and about (no Controls: nothing to set).
 * One fold is open at a time (`ui.fold`); a closed fold says in one line what is set.
 */
export interface SavesView {
  /** "Saves after every action", or null with no career on this phone. */
  phone: string | null;
  /** "Made 3 November 2026" or "Not made yet". */
  code: string;
  codeOk: boolean;
  /** "Off · keeps a free copy online", "Backed up 3 min ago". */
  cloud: string;
  cloudOk: boolean;
  /** How many places the career is kept: this phone, a recent backup code, the cloud. */
  places: number;
}

/** The Saves card: each row opens the Saves screen (at its part). */
export function renderSavesCard(s: SavesView): string {
  if (!s.phone)
    return `<section class="card msaves"><div class="mhd"><div class="card-title">Saves</div></div>
      <p class="muted small mnote">No career on this phone yet. Start one, or bring one back with Load from the cloud or a backup code on the title screen.</p></section>`;
  const row = (part: string, name: string, state: string, ok: boolean): string =>
    `<button type="button" class="mrow" data-action="save-code" data-part="${part}"><span><strong>${esc(name)}</strong><span class="${cls('small', ok ? 'muted' : 'mwarn')}">${esc(state)}</span></span></button>`;
  return `<section class="card msaves" aria-label="Saves"><div class="mhd"><div class="card-title">Saves</div><span class="${cls('pill', s.places > 1 ? 'pill-ok' : 'pill-warn')}">${s.places > 1 ? `Safe in ${s.places} places` : 'Only on this phone'}</span></div>
    ${row('phone', 'On this phone', s.phone, true)}${row('code', 'Backup code', s.code, s.codeOk)}${row('cloud', 'Cloud backup', s.cloud, s.cloudOk)}</section>`;
}

/** One fold: a full-width row that opens it, its one-line summary, and the body when open. */
export function renderFold(ui: UiState, id: string, name: string, summary: string, body: string): string {
  const open = ui.fold === id;
  return `<section class="${cls('card mfold', open && 'open')}"><button type="button" class="mfold-head" data-action="fold" data-fold="${esc(id)}" aria-expanded="${open}"><strong>${esc(name)}</strong><span class="small muted">${open ? '' : esc(summary)}</span></button>${open ? `<div class="mfold-body">${body}</div>` : ''}</section>`;
}

export function soundSummary(ui: UiState): string {
  return ui.mix.muted ? `Off · radio ${ui.radio ? 'on' : 'off'}` : `On · crowd ${Math.round(ui.mix.crowd * 100)}% · radio ${ui.radio ? 'on' : 'off'}`;
}

export function displaySummary(ui: UiState): string {
  const q = QUALITY_OPTIONS.find((o) => o.id === ui.quality);
  return `${q ? q.label : 'Medium'}${ui.showFps ? ' · frame rate' : ''}`;
}

/** The foot of both: why support (the plain Support Longlight link for a Supporter) and the version line. */
export function renderMenuFoot(): string {
  return `${whyHtml('menu', 'Support Longlight')}
    <p class="center muted small">Season Ticket ${esc(GAME_VERSION)} · © 2026 Kelbo / Longlight Interactive</p>`;
}

/** The Settings screen, opened from the title screen (no career needed). */
export function renderSettings(ui: UiState, saves: SavesView): string {
  return `<main class="shell settings-screen">
    <header class="help-head">
      <button type="button" class="btn-secondary" data-action="back">Back</button>
      <h1>Settings</h1>
    </header>
    ${ui.flash ? `<p class="${cls('flash', ui.flash.kind === 'error' && 'flash-error')}" role="status">${esc(ui.flash.text)}</p>` : ''}
    <div class="settings-card">
      ${renderSavesCard(saves)}
      ${renderFold(ui, 'sound', 'Sound', soundSummary(ui), renderSound(ui))}
      ${renderFold(ui, 'display', 'Display', displaySummary(ui), renderDisplay(ui))}
      ${renderFold(ui, 'game', 'Game', `tips ${ui.tipsOn ? 'on' : 'off'}`, renderTips(ui) + '<p class="muted small">Match-day mode and story pace are in the menu inside a career.</p>')}
      ${renderFold(ui, 'help', 'Help and about', "what's new, credits", `<div class="menu-row"><button type="button" class="btn-secondary" data-action="whats-new">What's new</button><button type="button" class="btn-secondary" data-action="credits">Credits</button></div><p class="muted small">These settings belong to this device, not to a career, and are kept in this browser.</p>${renderPlayCounts()}`)}
    </div>
    ${renderMenuFoot()}
  </main>`;
}
