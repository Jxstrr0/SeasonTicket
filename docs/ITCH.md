# Season Ticket on itch.io

Added 9 December 2026 (Kelbo is listing the games on itch.io).

## What is different in the itch copy

itch plays an uploaded web game from `https://html-classic.itch.zone`, inside a frame on the game's itch page. The game spots that address (`ON_ITCH`) and:

- skips the Longlight Supporter check, the sign-in link and the why-support and Support Longlight links (no sign-in cookie reaches a frame on another site, and itch has its own Support button);
- never registers the service worker (itch replaces the files on every upload);
- says on the Saves page that its saves are kept apart from seasonticket.longlight.games, and a backup code (or cloud backup) moves one across.

Cloud backup works there: the saves Worker accepts itch's address (Kelbo.Website #517).

## Making the zip

```
npm run build
node scripts/itch-zip.mjs
```

It lands in `itch/` (ignored by git). itch's limits: 1,000 files, 500 MB unpacked, 200 MB a file. The script stops if the game passes one.

## Upload settings (the game's itch edit page)

- Kind of project: **HTML**. Upload the zip and tick **This file will be played in the browser**.
- Embed options: **Click to launch in fullscreen** off on desktop, viewport **960 × 640**; tick **Mobile friendly** (orientation: Default), **Automatically start on page load** off, **Fullscreen button** on.
- Uploading a new zip replaces the old one. Saves stay, because itch keeps the same address for the page.
