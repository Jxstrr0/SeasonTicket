/**
 * The itch.io copy (1.13.1.0, Kelbo, 2026-12-09). itch plays the uploaded build from its own
 * address (html-classic.itch.zone) inside a frame on the game's itch page. There the studio's
 * Supporter sign-in can't reach (no cookies in another site's frame), the service worker would
 * keep an upload that itch replaces, and the studio's own support links would sit beside itch's
 * Support button, so those step aside. Saves there are kept apart from
 * seasonticket.longlight.games; a backup code moves a career across. Kept free of other imports
 * so the first load stays small.
 */
export const ON_ITCH =
  typeof location !== 'undefined' && /(^|\.)(itch\.zone|itch\.io|hwcdn\.net)$/.test(location.hostname);
