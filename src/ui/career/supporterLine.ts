/**
 * The Longlight Supporter line, a studio piece (December 2026). On the title screen a Supporter
 * sees a small "Longlight Supporter" badge; in Credits, a Supporter sees the badge and a thank-you,
 * everyone else a quiet sign-in link, and everyone "Thanks to everyone who supports Longlight."
 * One small piece of markup with nothing around it, so it can move to another screen as it is.
 * The app draws the screen again when the answer changes (./supporter.ts).
 */
import { esc } from '../html';
import { ON_ITCH } from '../onItch';
import { isSupporter, SIGN_IN_URL } from './supporter';

const BADGE = '<span class="ll-supporter"><span class="ll-supporter__sun" aria-hidden="true"></span>Longlight Supporter</span>';

export function supporterHtml(where: 'title' | 'credits'): string {
  const yes = isSupporter();
  if (where === 'title')
    return yes
      ? `<p class="center">${BADGE}</p>`
      : ON_ITCH
        ? ''
        : `<p class="center small"><a class="link" href="${esc(SIGN_IN_URL)}" target="_blank" rel="noopener">Longlight Supporter? Sign in</a></p>`;
  return `<div class="ll-supporter-line">
      ${yes ? `${BADGE}<p class="muted small">Thank you for supporting Longlight.</p>` : ON_ITCH ? '' : `<a class="link small" href="${esc(SIGN_IN_URL)}" target="_blank" rel="noopener">Longlight Supporter? Sign in</a>`}
      <p class="muted small">Thanks to everyone who supports Longlight.</p>
    </div>`;
}
