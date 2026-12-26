/** Career title screen: continue, start a new career, or paste a save code. */
import { esc } from '../../html';
import type { UiState } from '../../career/state';

export type TitleState = UiState['title'];
import { renderCrest } from './crest';
import { GAME_VERSION } from '../../career/report';
import { supporterHtml } from '../../career/supporterLine';
import { whyHtml } from '../../career/whySupport';

const ICON = {
  saves: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16v11H4z M5 8l2-3h10l2 3 M10 12h4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
  help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .8-1 1.5v.3"/><circle cx="12" cy="16.8" r=".6" fill="currentColor"/></svg>',
};

/** Made in Canada (Kelbo, 17 Dec 2026): the same maple leaf as longlight.games, drawn in the line's own colour. */
const LEAF = '<svg class="ll-leaf" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m11.46 24 0.27-5.14a0.57 0.57 0 0 0-0.66-0.58l-5.12 0.9 0.69-1.91a0.39 0.39 0 0 0-0.12-0.43l-5.6-4.54 1.26-0.59a0.39 0.39 0 0 0 0.2-0.47l-1.11-3.41 3.23 0.68a0.39 0.39 0 0 0 0.43-0.23l0.63-1.47 2.52 2.7a0.39 0.39 0 0 0 0.66-0.34l-1.21-6.27 1.95 1.13a0.39 0.39 0 0 0 0.54-0.16l1.98-3.88 1.98 3.88a0.39 0.39 0 0 0 0.54 0.16l1.95-1.13-1.21 6.27a0.39 0.39 0 0 0 0.66 0.34l2.52-2.7 0.63 1.47a0.39 0.39 0 0 0 0.43 0.23l3.23-0.68-1.11 3.41a0.39 0.39 0 0 0 0.2 0.47l1.26 0.59-5.6 4.54a0.39 0.39 0 0 0-0.12 0.43l0.69 1.91-5.12-0.9a0.57 0.57 0 0 0-0.66 0.58l0.27 5.14z"/></svg>';

/**
 * The title in the start screen layout every Longlight game shares (1.7.0.0, Kelbo, 8 December 2026; each game keeps
 * its own look): one big button (Continue, or Start a career), this game's own extras, then Saves, Settings and Help
 * in that order, then the studio foot. The foot is one line (1.16): reporting a problem is on Help, and the sign-in link,
 * the league sandbox and the engine lab are on Credits. Saves opens the title's own saves page (load a code, a file or the cloud copy,
 * bring back the career put aside). `places` is the Settings Saves card's count, for the dot on Saves; the first
 * paint before the game loads (boot.ts) has none.
 */
/** Rescue the match on the title: the day's number and a line (src/ui/career/app.ts dailyTitle). */
export interface DailyButton {
  n: number;
  line: string;
  busy: boolean;
}

export function renderCareerTitle(title: TitleState, places?: number, daily?: DailyButton): string {
  const { saved, error, importText, backup, confirm, cloudText } = title;
  const kept = !!backup || !!title.hasBackup;
  const savesOpen = !!title.saves || !!confirm;
  const head = `<header class="masthead">
      <h1>Season Ticket</h1>
      <p class="tagline">Run the club from the boardroom to the touchline.</p>
    </header>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}`;
  if (savesOpen) {
    return `<main class="shell title-screen">
    ${head}
    <section class="title-saves" aria-labelledby="title-saves-h">
      <div class="title-saves-head"><button type="button" class="btn-secondary" data-action="title-saves-close">‹ Back</button><h2 id="title-saves-h">Saves</h2></div>
      ${confirm && saved ? renderConfirm(confirm, saved) : renderImport(importText, !!saved) + renderCloudImport(cloudText)}
      ${kept ? renderBackup(backup) : ''}
      <p class="muted small">Backup codes, backup files and cloud backup for the career in play are in Settings, under Saves.</p>
    </section>
  </main>`;
  }
  const main = saved
    ? `<button type="button" class="title-main continue-card" data-action="continue">
        ${renderCrest(saved.crest, 52)}
        <span class="continue-info"><b>Continue</b><span class="small">${esc(saved.club)} · Season ${esc(saved.season)}</span></span>
      </button>`
    : `<button type="button" class="title-main" data-action="new-career">
        <span class="continue-info"><b>Start a career</b><span class="small">Pick a club and keep it out of the red</span></span>
      </button>`;
  const safe = places === undefined ? '' : places > 1 ? `safe in ${places} places` : 'only on this phone';
  const dot = saved && places !== undefined ? `<i class="sdot${places > 1 ? '' : ' warn'}" aria-hidden="true"></i>` : '';
  return `<main class="shell title-screen">
    ${head}
    ${main}
    <div class="title-extras">
      ${daily ? `<button type="button" class="btn-secondary daily-btn" data-action="daily-start"${daily.busy ? ' disabled aria-busy="true"' : ''}>Rescue the match #${esc(daily.n)}<span class="small">${esc(daily.line)}</span></button>` : ''}
      ${saved ? '<button type="button" class="btn-secondary" data-action="new-career">New career</button>' : ''}
      <button type="button" class="btn-secondary" data-action="whats-new">What's new</button>
      <button type="button" class="btn-secondary" data-action="credits">Credits</button>
    </div>
    <nav class="title-shared" aria-label="Saves, settings and help">
      <button type="button" data-action="title-saves"${saved && safe ? ` aria-label="Saves, ${safe}"` : ''}>${ICON.saves}Saves${dot}</button>
      <button type="button" data-action="settings">${ICON.settings}Settings</button>
      <button type="button" data-action="help">${ICON.help}Help</button>
    </nav>
    ${kept ? `<p class="center muted small">${esc(backup?.club ?? 'Your earlier career')} is kept as a backup: bring it back from Saves.</p>` : ''}
    <footer class="title-foot">
      <p class="small">A Longlight Interactive game, made in Canada${LEAF} ·&nbsp;v${esc(GAME_VERSION)}</p>
      ${whyHtml('title') || supporterHtml('title')}
    </footer>
  </main>`;
}

function renderImport(importText: string, saved: boolean): string {
  return `<form class="card" data-form="import">
      <label class="card-title" for="import-code">Load a save code</label>
      <textarea id="import-code" name="code" class="field code-field" rows="3" placeholder="ST1:..." spellcheck="false" autocomplete="off">${esc(importText)}</textarea>
      <div class="row-actions">
        <button type="submit" class="btn-secondary">Load code</button>
        <button type="button" class="btn-secondary" data-action="load-file">Load backup file</button>
      </div>
      <input type="file" id="backup-file" hidden accept=".txt,text/plain" data-change="backup-file" tabindex="-1" aria-hidden="true">
      ${saved ? '<p class="muted small">Loading a code or file replaces the saved career. The saved one is put aside as a backup first.</p>' : ''}
    </form>`;
}

/** Load from the cloud: the cloud code from another phone brings its copy back through Load code's checks. */
function renderCloudImport(cloudText: string): string {
  return `<form class="card" data-form="cloud-import">
      <label class="card-title" for="cloud-code">Load from the cloud</label>
      <p class="muted small">Backed up to the cloud on another phone? Type its cloud code.</p>
      <input id="cloud-code" name="cloud" class="field cloud-field" placeholder="XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off" autocapitalize="characters" value="${esc(cloudText)}">
      <div class="row-actions"><button type="submit" class="btn-secondary">Load from the cloud</button></div>
    </form>`;
}

/** Load code over a saved career: say what goes where before anything changes (Stage 7.8). */
function renderConfirm(incoming: NonNullable<TitleState['confirm']>, saved: TitleState['saved'] & object): string {
  // The week and the time it was sent tell an older copy of the same career from a newer one (1.18.6.0).
  return `<section class="card notice" role="alert">
      <div class="card-title">Replace your career?</div>
      <p>The code holds <strong>${esc(incoming.club)}</strong>, season ${esc(incoming.season)}${incoming.week ? `, ${esc(incoming.week)}` : ''}${incoming.sent ? ` (sent ${esc(incoming.sent)})` : ''}. It replaces <strong>${esc(saved.club)}</strong>, season ${esc(saved.season)}${incoming.savedWeek ? `, ${esc(incoming.savedWeek)}` : ''}.</p>
      <p class="muted small">${esc(saved.club)} is kept as a backup: you can bring it back from this screen.</p>
      <div class="row-actions">
        <button type="button" data-action="import-confirm">Replace and load</button>
        <button type="button" class="btn-secondary" data-action="import-cancel">Cancel</button>
      </div>
    </section>`;
}

/** The career put aside. There is no summary of one that was not opened before it was replaced (1.18.6.0). */
function renderBackup(backup: TitleState['backup']): string {
  return `<div class="card continue-card backup-card">
      ${backup ? renderCrest(backup.crest, 40) : ''}
      <div class="continue-info">
        <div class="card-title">Backup: ${esc(backup?.club ?? 'Your earlier career')}</div>
        <div class="muted small">${backup ? `Season ${esc(backup.season)}. ` : ''}Put aside by the last code or new career. Bringing it back puts the current career aside instead.</div>
      </div>
      <button type="button" class="btn-secondary" data-action="restore-backup">Bring it back</button>
    </div>`;
}
