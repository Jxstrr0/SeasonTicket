// Longlight Supporter check (studio kit, December 2026).
//
// Asks Longlight's account service whether this player is a Longlight
// Supporter, so the game can show its small thank-you perks (a scarf on the
// main stand, a poster in the office, a sun emblem and Longlight colours for
// a new club's crest, and a badge on the title screen). The service answers
// yes or no and nothing else: the game never sees an email address or
// anything about the player. A player signs in once on longlight.games.
//
// The answer is kept on this phone under 'seasonticket.supporter', so the
// perks still show offline. A yes is kept for 60 days while the player is signed
// out, because Safari may end the sign-in after about a week; a "no" from a
// signed-in check (a cancelled monthly Supporter, say) clears it at once.
// A per-device key: never in the save, a save code or the cloud copy.
//
// Perks are looks only, never a mode or content that is free today, so a
// player who edits the saved answer only gives themselves a cosmetic.

const ME_URL = 'https://account.longlight.games/api/me';
import { ON_ITCH } from '../onItch';

export const SIGN_IN_URL = 'https://longlight.games/account.html';
const KEY = 'seasonticket.supporter';
const KEEP_MS = 60 * 24 * 3600 * 1000; // how long a yes lasts while signed out
const WAIT_MS = 6000; // give up on a slow check after this
const AGAIN_MS = 30 * 1000; // re-check at most this often (on returning to the tab)

type Listener = (yes: boolean) => void;

function read(): boolean {
  // The check never runs on itch, so a yes found in storage there was put in by something else.
  if (ON_ITCH) return false;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { yes?: unknown; at?: unknown } | null;
    const now = Date.now();
    return !!v && v.yes === true && typeof v.at === 'number' && now - v.at < KEEP_MS && v.at <= now + 60_000;
  } catch {
    return false;
  }
}

const subs = new Set<Listener>();
let yes = read();
let last = 0;

function set(now: boolean): void {
  try {
    if (now) localStorage.setItem(KEY, JSON.stringify({ yes: true, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or blocked: the answer lasts this visit only */
  }
  if (now === yes) return;
  yes = now;
  for (const fn of subs) {
    try {
      fn(yes);
    } catch {
      /* one listener's error never stops the others */
    }
  }
}

/** Ask the account service again. Offline or down: keep what this phone already knows. */
export async function checkSupporter(): Promise<void> {
  // On itch the sign-in cookie never reaches the check.
  if (typeof fetch !== 'function' || ON_ITCH) return;
  last = Date.now();
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), WAIT_MS) : undefined;
  try {
    const r = await fetch(ME_URL, { credentials: 'include', cache: 'no-store', signal: ctl?.signal });
    if (!r.ok) return;
    const d = (await r.json()) as { signedIn?: unknown; supporter?: unknown }
    if (d && d.signedIn === true) set(d.supporter === true);
    // Signed out: keep a recent yes (see the note at the top).
  } catch {
    /* offline or the service is down */
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when this phone knows the player is a Longlight Supporter. */
export const isSupporter = (): boolean => yes;

/** Calls fn(yes) whenever the answer changes. Returns a function that stops it. */
export function onSupporter(fn: Listener): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

// Coming back from the sign-in page (another tab) checks again.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > AGAIN_MS) void checkSupporter();
  });
}
