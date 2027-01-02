/**
 * Anonymous play counts (1.14.0.0, Kelbo, 11 December 2026: see how people really play, the way
 * Prairie Engine Works does it). Short notes go to PostHog (the studio's analytics service) in its
 * cookieless mode: nothing is stored on the phone for it, no id is made here, and PostHog throws the
 * IP address away and tells visits apart with a code that changes every day. There is no SDK: each
 * batch of notes is one small POST this file builds itself, so what leaves the phone is exactly what
 * is written here. No screen recordings and no autocapture.
 *
 * What a note may carry: its name, the game version, the kind of device and a few plain facts
 * (since 1.19.1.0 a finished week and the page-away note also say how smoothly the matches ran, as
 * one word from `smooth.ts`, and the graphics quality as one word)
 * (`cleanProps` lets through numbers, true or false and short plain words only). Never a save, a
 * save code, a cloud code, a club or player name, anything typed, or an id.
 *
 * Sent only from seasonticket.longlight.games; off on itch.io (`ON_ITCH`), off on any other address
 * (a local copy, a preview), and off when the player switches Play counts off in Settings, Help and
 * about. That choice is the per-device key `seasonticket.analytics` ("off" only while off, nothing
 * stored while on); like `seasonticket.cloud` it is never part of the save or a save code.
 * The studio's privacy page (https://longlight.games/privacy.html) says all of this in plain words:
 * keep the two in step. Kept free of heavy imports so the first load stays small.
 */
import { loadQuality } from '../../render/quality';
import { ON_ITCH } from '../onItch';
import { GAME_VERSION } from './report';
import { visitSmooth } from './smooth';

/** PostHog's public project token: it can only send notes, never read them. */
const TOKEN = 'phc_pu8YscfDveLzvjrL9YFFZUVsnMKpKj5unJZwBQKvpbAP';
const URL_IN = 'https://us.i.posthog.com/i/v0/e/';
export const ANALYTICS_HOST = 'seasonticket.longlight.games';
export const ANALYTICS_KEY = 'seasonticket.analytics';
/** Notes go out together 1.5 s after the first; at most 400 a visit, so a loop can't flood the free plan. */
const WAIT_MS = 1500;
const MAX_NOTES = 400;

type Value = number | boolean | string;
type Props = Record<string, Value>;

const queue: { event: string; properties: Record<string, unknown>; timestamp: string }[] = [];
let sentCount = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let base: Record<string, unknown> | null = null;
let started = false;

/** Only plain facts leave: a finite number, true or false, or a short word of letters, digits, spaces and . : + - _ */
export function cleanProps(p: unknown): Props {
  const out: Props = {};
  if (!p || typeof p !== 'object') return out;
  for (const k of Object.keys(p)) {
    const v = (p as Record<string, unknown>)[k];
    if (!/^[a-z_]{1,24}$/.test(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else if (typeof v === 'string' && /^[\w .:+-]{1,40}$/.test(v)) out[k] = v;
  }
  return out;
}

export function validEvent(name: string): boolean {
  return /^\$?[a-z_]{1,32}$/.test(name);
}

/** The player's choice on this device: "off" only once switched off. */
export function analyticsPref(): 'on' | 'off' {
  try {
    return localStorage.getItem(ANALYTICS_KEY) === 'off' ? 'off' : 'on';
  } catch {
    return 'on';
  }
}

/** On only at the live address, never on itch, and never once the player said Off. */
export function analyticsAllowed(hostname: string, itch: boolean, pref: 'on' | 'off'): boolean {
  return hostname === ANALYTICS_HOST && !itch && pref !== 'off';
}

export function analyticsOn(): boolean {
  return typeof location !== 'undefined' && analyticsAllowed(location.hostname, ON_ITCH, analyticsPref());
}

/** An address with everything after the path cut off, so nothing in a query or a # can ride along. */
export function cleanUrl(u: string): string {
  try {
    const x = new URL(u);
    return x.origin + x.pathname;
  } catch {
    return '';
  }
}

/** The facts every note shares, worked out once: where the game is, the kind of device, how it was reached. */
function baseFacts(): Record<string, unknown> {
  if (base) return base;
  const ua = navigator.userAgent || '';
  const ref = cleanUrl(document.referrer);
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    /* no time zone */
  }
  let pwa = false;
  try {
    pwa = (typeof window.matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    /* not an installed app */
  }
  base = {
    // Cookieless: PostHog makes the daily code itself.
    distinct_id: '$posthog_cookieless',
    $cookieless_mode: true,
    $process_person_profile: false,
    $lib: 'longlight-lite',
    token: TOKEN,
    $host: location.host,
    $pathname: location.pathname,
    $current_url: location.origin + location.pathname,
    // PostHog needs the browser's own description to make the daily code, then drops it.
    $raw_user_agent: ua,
    $timezone: tz,
    $browser_language: navigator.language || '',
    $device_type: /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop',
    $os: /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chrome OS' : /Mac OS X/.test(ua) ? 'Mac OS X' : /Linux/.test(ua) ? 'Linux' : '',
    $browser: /Edg\//.test(ua) ? 'Microsoft Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '',
    $screen_width: screen.width,
    $screen_height: screen.height,
    $viewport_width: innerWidth,
    $viewport_height: innerHeight,
    $referrer: ref || '$direct',
    $referring_domain: ref ? new URL(ref).hostname : '$direct',
    site: ANALYTICS_HOST,
    version: GAME_VERSION,
    pwa,
  };
  return base;
}

function send(beacon = false): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify({ api_key: TOKEN, batch: queue.splice(0), sent_at: new Date().toISOString() });
  try {
    // The page is going away: a beacon outlives it.
    if (beacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(URL_IN, new Blob([body], { type: 'text/plain' }));
      return;
    }
    // Offline or blocked: the notes are dropped, never kept.
    fetch(URL_IN, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch {
    /* dropped */
  }
}

/** Queue a note (sent a moment later, several at once). Does nothing when play counts are off. */
export function track(name: string, props?: Record<string, unknown>): void {
  try {
    if (!analyticsOn() || sentCount >= MAX_NOTES || !validEvent(name)) return;
    sentCount++;
    const p: Record<string, unknown> = Object.assign(cleanProps(props), baseFacts());
    p.played_s = Math.round((typeof performance !== 'undefined' ? performance.now() : 0) / 1000);
    queue.push({ event: name, properties: p, timestamp: new Date().toISOString() });
    if (!timer) timer = setTimeout(() => send(), WAIT_MS);
  } catch {
    /* a note is never worth a crash */
  }
}

/** The Settings switch: On is the default and stores nothing; Off is remembered on this device and clears what is waiting. */
export function setAnalytics(on: boolean): void {
  if (ON_ITCH) return;
  try {
    if (on) localStorage.removeItem(ANALYTICS_KEY);
    else {
      queue.length = 0;
      localStorage.setItem(ANALYTICS_KEY, 'off');
    }
  } catch {
    /* storage refused: nothing more to do */
  }
}

/** Once, at start-up (boot.ts): the page-away senders, the support-link counter and the page view. */
export function startAnalytics(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  // The Support Longlight and why-support links (whySupport.ts, the menu, the season review).
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="https://longlight.games/support"]');
      if (a) track('support_tapped', { from: a.classList.contains('why-line') ? 'why' : 'link' });
    },
    true,
  );
  // A phone often never says goodbye: send what is waiting whenever the game is put away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send(true);
  });
  window.addEventListener('pagehide', () => {
    // How smoothly the matches ran this visit (one word, or left out) and the graphics quality.
    track('$pageleave', { ...visitSmooth(), tier: loadQuality() });
    send(true);
  });
  track('$pageview', {});
}
