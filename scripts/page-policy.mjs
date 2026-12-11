// Writes the page's Content-Security-Policy into dist/index.html after a build (1.3.0.1).
// The policy is a list the browser enforces: which files the page may run and where it may
// send anything. A script slipped in from anywhere else (a tampered package, markup from a
// hand-edited save code) is refused, and so is sending a save to an outside address.
//
// The page's own small inline script (the loading screen's Reload offer) and its inline
// handlers (the stylesheet's onload from deferStyles in vite.config.ts, the loading screen's
// Reload button) are allowed by fingerprint: this script hashes each one as built, so editing them needs no change here.
// `npm run dev` has no policy; only builds do. Adapted from Hull-Down scripts/page-policy.mjs (2026-12-02).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Cloudflare Web Analytics, the one outside address the game uses (CLAUDE.md, Current status). */
const COUNTER_SCRIPT = 'https://static.cloudflareinsights.com';
const COUNTER_REPORT = 'https://cloudflareinsights.com';
/** Cloud backup (src/ui/career/cloud.ts), off until the owner switches it on: Longlight's shared cloud
 *  saves Worker, which keeps a copy of the save code (Kelbo.Website .github/worker/saves.js). */
const CLOUD = 'https://saves.longlight.games/v1/seasonticket/';
/** The Longlight Supporter check (src/ui/career/supporter.ts): a yes or a no, never an email. */
const SUPPORTER = 'https://account.longlight.games/api/me';
/** Play counts (src/ui/career/analytics.ts): anonymous PostHog notes, cookieless, only from seasonticket.longlight.games. */
const PLAY_COUNTS = 'https://us.i.posthog.com';

function sha256(text) {
  return `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
}

/** The fingerprint of each inline script in the page, in the form the policy wants. */
export function inlineScriptHashes(html) {
  const hashes = [];
  for (const match of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const attrs = match[1] ?? '';
    if (/\ssrc\s*=/.test(attrs)) continue;
    hashes.push(sha256(match[2]));
  }
  return hashes;
}

/** The fingerprint of each inline event handler (onload="..."), as the browser reads it. */
export function inlineHandlerHashes(html) {
  const hashes = new Set();
  for (const match of html.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const code = (match[1] ?? match[2]).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    hashes.add(sha256(code));
  }
  return [...hashes];
}

/** The policy for a built page. Everything is the game's own files unless a line says otherwise. */
export function pagePolicy(html) {
  const handlers = inlineHandlerHashes(html);
  return [
    "default-src 'self'",
    // The game's own scripts, its inline script and handlers by fingerprint, and the visit counter.
    // 'unsafe-eval' is there for three.js's texture decoder (KTX2Loader's Basis transcoder): it
    // builds functions from text inside its worker, and its WebAssembly needs the same switch.
    // Without it the 3D office and ground never finish loading (tried 2026-12-02). Markup can still
    // never run: inline handlers, inline scripts and outside scripts stay refused.
    ['script-src', "'self'", "'unsafe-eval'", ...inlineScriptHashes(html), ...(handlers.length ? ["'unsafe-hashes'", ...handlers] : []), COUNTER_SCRIPT].join(' '),
    // Screens set sizes and colours with style attributes, and the loading screen has an inline style block.
    "style-src 'self' 'unsafe-inline'",
    // Crests, canvas textures and models' pictures are made in the browser (data: and blob:).
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    // The game fetches only its own files, cloud backup its copy from the saves Worker, and the Supporter check a yes or a no
    // from the account Worker, and play counts their anonymous notes to PostHog; blob: and data: are the 3D loaders reading their own pieces.
    `connect-src 'self' blob: data: ${COUNTER_REPORT} ${CLOUD} ${SUPPORTER} ${PLAY_COUNTS}`,
    // The match workers and the service worker are the game's own files; the texture decoder starts its workers from blob:.
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    // Every form in the game is handled by its own code and never sent anywhere.
    "form-action 'none'",
  ].join('; ');
}

/** The page with the policy as the first thing after the charset line, before any script. */
export function withPolicy(html) {
  if (html.includes('http-equiv="Content-Security-Policy"')) throw new Error('The page already has a policy.');
  const charset = /<meta charset="[^"]*"\s*\/?>/i;
  if (!charset.test(html)) throw new Error('No charset line to put the policy after.');
  const policy = pagePolicy(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return html.replace(charset, (line) => `${line}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
}

function main() {
  const page = fileURLToPath(new URL('../dist/index.html', import.meta.url));
  const html = readFileSync(page, 'utf8');
  writeFileSync(page, withPolicy(html));
  console.log(`Page policy: written, ${inlineScriptHashes(html).length} inline script(s) and ${inlineHandlerHashes(html).length} inline handler(s) allowed by fingerprint.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
