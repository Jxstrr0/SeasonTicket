/**
 * The "why support" lines (Kelbo, 8 December 2026): three short, quiet lines that say why someone
 * might back Longlight, each one link to the studio's tip page. A studio piece, never pushy:
 *   title  the title screen's foot
 *   menu   the foot of the menu and of Settings, in place of the bare Support Longlight link
 *   win    the Home tab's Last match card after a win, for one win a visit
 * A Longlight Supporter never sees them (./supporter.ts): the title line is left out, and the menu
 * line goes back to the plain Support Longlight link. The app draws the screen again when the
 * answer changes. Fixed strings only; nothing is stored.
 */
import { esc } from '../html';
import { ON_ITCH } from '../onItch';
import { SUPPORT_URL } from './report';
import { isSupporter } from './supporter';

export type WhyWhere = 'title' | 'menu' | 'win';

/** Each line in three parts: before, the underlined words, after. */
const LINES: Record<WhyWhere, [string, string, string]> = {
  title: ['One person makes these out on the prairies. ', 'Supporters keep the floodlights on', ' and get the games still in development.'],
  menu: ['', 'Supporters pay for the next update', ' and get a few extras in every game.'],
  win: ['Good win. If the match made your break, you can ', 'chip in for the next one', '.'],
};

/** A why-support line as one link; `plain` is what a Supporter sees instead ('' for nothing). */
export function whyHtml(where: WhyWhere, plain = ''): string {
  if (ON_ITCH) return '';
  if (isSupporter()) return plain ? `<a class="support-link" href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener">${esc(plain)}</a>` : '';
  const [before, mid, after] = LINES[where];
  return `<a class="support-link why-line" href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener"><span>${esc(before)}<u>${esc(mid)}</u>${esc(after)}</span></a>`;
}

// The win line belongs to one match: the first win the Last match card shows this visit, and it
// stays on that card while it is the last match.
let winId: string | null = null;

/** True when this last match, a win, is the one that carries the win line. */
export function winLineFor(matchId: string, won: boolean): boolean {
  if (winId === null && won && !isSupporter()) winId = matchId;
  return winId === matchId && !isSupporter();
}
