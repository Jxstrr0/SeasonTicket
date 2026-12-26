/** Game over, and the Saves screen: the backup code (copy, backup file) and cloud backup. */
import type { Career } from '../../../sim/career';
import { ON_ITCH } from '../../onItch';
import { esc } from '../../html';
import type { UiState } from '../../career/state';
import { SUPPORT_URL } from '../../career/report';
import { renderHistory } from './review';

export function renderGameOver(career: Career | null): string {
  const reason = career?.gameOverReason ?? 'The career is over.';
  return `<main class="shell">
    <section class="card notice game-over">
      <h1>Game over</h1>
      <p>${esc(reason)}</p>
      <div class="row-actions">
        <button type="button" data-action="new-career">Start a new career</button>
        <button type="button" class="btn-secondary" data-action="to-title">Title screen</button>
      </div>
    </section>
    ${career ? renderHistory(career.history) : ''}
    ${ON_ITCH ? '' : `<a class="support-link" href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener">Support Longlight</a>`}
  </main>`;
}

/** What the save-code screen says about keeping the career safe on this device. */
export interface SaveSafetyView {
  /** "Storage: ..." line, or '' to hide it when the browser has no storage API. */
  storage: string;
  /** "3 November 2026", or null if this career has no backup on this device yet. */
  lastBackup: string | null;
}

/** What the Saves screen shows about cloud backup (game state lives in ../../career/cloud). */
export interface CloudView {
  on: boolean;
  /** "Off", "Backed up 3 min ago" */
  status: string;
  info: string;
  /** "K7QF-2MXP-9WCD-HT4R", or null before the first copy goes up. */
  code: string | null;
  /** The itch.io copy: no switch, no code, no Back up now (see ../../career/cloud). */
  restoreOnly?: boolean;
  /** Another phone's career is in the cloud: what each one is, in words, for the player to pick from. */
  pick?: { there: string; here: string };
}

/** The two careers side by side in words, with a button for each. */
function renderPick(pick: { there: string; here: string }): string {
  return `<p class="small">In the cloud: <strong>${esc(pick.there)}</strong>.</p>
      <p class="small">On this phone: <strong>${esc(pick.here)}</strong>.</p>
      <div class="row-actions">
        <button type="button" data-action="cloud-get">Get that career</button>
        <button type="button" class="btn-secondary" data-action="cloud-keep">Keep this one</button>
      </div>
      <p class="muted small">Getting that career puts this one aside as a backup. Keeping this one replaces the copy in the cloud.</p>`;
}

/** The cloud part of the Saves screen; redrawn in place when a copy goes up. */
export function renderCloud(cloud: CloudView): string {
  if (cloud.restoreOnly)
    return `<div class="card-title cloud-head">Cloud backup <span class="muted small">${esc(cloud.status)}</span></div>
      <p class="muted small">${esc(cloud.info)}</p>
      <p class="muted small">To bring a career here from seasonticket.longlight.games, open the title screen, then Saves, and use Load from the cloud with its cloud code. The code is used once and not kept.</p>`;
  return `<div class="card-title cloud-head">Cloud backup <span class="muted small">${esc(cloud.status)}</span></div>
      <div class="setting-row cloud-switch">
        <p class="muted small">${esc(cloud.info)}</p>
        <div class="row-actions">
          <button type="button" class="${cloud.on ? '' : 'btn-secondary'}" data-action="cloud-on" aria-pressed="${cloud.on}">On</button>
          <button type="button" class="${cloud.on ? 'btn-secondary' : ''}" data-action="cloud-off" aria-pressed="${!cloud.on}">Off</button>
        </div>
      </div>
      ${
        cloud.code
          ? `<div class="cloud-code"><span class="muted small">Your cloud code</span><b>${esc(cloud.code)}</b><button type="button" class="btn-secondary" data-action="cloud-copy">Copy</button></div>`
          : ''
      }
      ${cloud.pick ? renderPick(cloud.pick) : cloud.on ? '<div class="row-actions"><button type="button" class="btn-secondary" data-action="cloud-now">Back up now</button></div>' : ''}
      <p class="muted small">On a new phone, open the title screen and use Load from the cloud with this code.</p>`;
}

export function renderSaveCode(ui: UiState, safety: SaveSafetyView, cloud: CloudView, back = 'Back'): string {
  return `<main class="shell">
    <section class="card">
      <div class="card-title">Backup code</div>
      <p class="muted small">This code is the whole career. Keep it somewhere safe, then paste it on the title screen of any browser to carry on. It is long; copy all of it.</p>
      <textarea id="save-code" class="field code-field" rows="5" readonly spellcheck="false">${esc(ui.saveCode)}</textarea>
      <p class="muted small">${ui.saveCode.length.toLocaleString('en-US')} characters.</p>
      <div class="row-actions">
        <button type="button" data-action="copy-code">Copy</button>
        <button type="button" class="btn-secondary" data-action="download-code">Save backup file</button>
      </div>
      <p class="muted small">A backup file holds the same code. On a phone, choose Save to Files. Load it from the title screen with Load backup file.</p>
      <p class="muted small" data-last-backup>${safety.lastBackup ? `Last backup on this device: ${esc(safety.lastBackup)}.` : 'No backup of this career on this device yet.'}</p>
      <p class="muted small" data-storage-line${safety.storage ? '' : ' hidden'}>${esc(safety.storage)}</p>
      ${ON_ITCH ? '<p class="muted small">This is the itch.io copy, so its career is kept apart from the one at seasonticket.longlight.games. To move a career across, copy this code on one and load it on the other.</p>' : ''}
    </section>
    <section class="card" data-cloud>${renderCloud(cloud)}</section>
    <p class="center"><button type="button" class="btn-secondary" data-action="back">${esc(back)}</button></p>
  </main>`;
}
