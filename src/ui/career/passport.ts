/**
 * The Longlight Passport (https://longlight.games/passport), a studio piece.
 *
 * The Passport collects a small "stamp" from every Longlight game: its name, version and a few headline
 * numbers. This builds Season Ticket's stamp from the career and keeps it under its own per-device key,
 * `seasonticket.passport` (like the settings, never part of the save), where the bridge page
 * (public/passport-stamp.html) can read it when the Passport opens that page in a hidden frame. The
 * "Add to Longlight Passport" button on Credits sends the same stamp by link instead.
 *
 * Numbers only: never the club, stadium or player names the player typed or picked. `career_complete`
 * is the first championship (the playoffs won; Kelbo's pick of "a first league title").
 * The words are in src/data/meta/passport.json. passportStamp.ts is the studio kit, copied in unchanged.
 */
import TEXT from '../../data/meta/passport.json';
import type { Career } from '../../sim/career/types';
import { capacityWhenBuilt } from '../../sim/career/stadium';
import { makeStamp, openPassport, passportSupported, saveStamp, type PassportStamp, type PassportStat } from './passportStamp';
import { GAME_VERSION } from './report';
import { ON_ITCH } from '../onItch';

const KEY = 'seasonticket.passport';
let last = '';

type LabelId = keyof typeof TEXT.labels;
const stat = (id: LabelId, value: number): PassportStat => ({ id, label: TEXT.labels[id], value });

/** The stamp for a career, or null when there is none. */
export function careerStamp(career: Career | null): PassportStamp | null {
  if (!career) return null;
  const history = Array.isArray(career.history) ? career.history : [];
  const titles = history.filter((h) => h.playoff === 'champion').length;
  const shields = history.filter((h) => h.position === 1).length;
  const best = history.reduce((b, h) => (h.position > 0 && (b === 0 || h.position < b) ? h.position : b), 0);
  const ground = career.stadiums?.[career.userTeamId];
  const capacity = ground ? Math.round(capacityWhenBuilt(ground)) : 0;
  const stats: PassportStat[] = [stat('seasons', history.length)];
  if (titles) stats.push(stat('championships', titles));
  if (shields) stats.push(stat('shields', shields));
  if (best) stats.push(stat('best_finish', best));
  if (capacity > 0) stats.push(stat('capacity', capacity));
  if (career.weekIndex > 0) stats.push(stat('weeks', career.weekIndex));
  return makeStamp({
    game: 'seasonticket',
    ver: GAME_VERSION,
    headline: TEXT.headline.replace('{season}', String(history.length + 1)),
    stats: stats.slice(0, 6),
    flags: titles ? ['career_complete'] : [],
  });
}

/** Called whenever the career saves: keeps the stamp for the bridge page, writing only when it changed. */
export function syncPassport(career: Career | null): void {
  try {
    const s = careerStamp(career);
    if (!s) return;
    const j = JSON.stringify(s);
    if (j !== last && saveStamp(KEY, s)) last = j;
  } catch {
    /* play on */
  }
}

/** The stamp the last save kept on this device, if it is Season Ticket's. */
function storedStamp(): PassportStamp | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null') as PassportStamp | null;
    return o && o.game === 'seasonticket' && Array.isArray(o.stats) ? o : null;
  } catch {
    return null;
  }
}

/**
 * The Credits button's markup, or nothing on a browser that can't open the Passport or before the
 * first save has kept a stamp (every save keeps one, so a career on this device always has it).
 */
export function passportButtonHtml(): string {
  // Not on itch: the zip has no bridge page, so no stamp could arrive (red-team round, 9 Dec 2026).
  if (ON_ITCH || !passportSupported() || !storedStamp()) return '';
  return `<button type="button" class="btn-secondary" data-action="passport" style="border-color:#D97757">${TEXT.button}</button>
      <p class="muted small">${TEXT.note}</p>`;
}

/**
 * The button: saves the stamp, then opens the Passport straight from the tap (a browser only allows a
 * new tab from one). Returns a message to show when it can't.
 */
export function openCareerPassport(career: Career | null): string | null {
  let s = careerStamp(career);
  // On the title screen the career isn't open yet: send the stamp its last save kept, if there is one.
  if (!s) s = storedStamp();
  if (!s) return TEXT.noCareer;
  syncPassport(career);
  openPassport(s).catch(() => undefined);
  return null;
}

export const PASSPORT_FAILED = TEXT.failed;
