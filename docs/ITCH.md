# Season Ticket on itch.io

Added 9 December 2026 (Kelbo is listing the games on itch.io).

## What is different in the itch copy

itch plays an uploaded web game from `https://html-classic.itch.zone`, inside a frame on the game's itch page. The game spots that address (`ON_ITCH`) and:

- skips the Longlight Supporter check, the sign-in link and the why-support and Support Longlight links (no sign-in cookie reaches a frame on another site, and itch has its own Support button), and ignores a Supporter answer already in storage (1.13.1.1: the check never runs there, so only something else could have put it there);
- never registers the service worker (itch replaces the files on every upload);
- says on the Saves page that its saves are kept apart from seasonticket.longlight.games, and a backup code moves one across;
- keeps no cloud code (1.13.1.1, below).

## Shared storage, and why the itch copy keeps no cloud code

itch.io is not on the browsers' list of sites whose sub-addresses belong to different owners, and every uploaded game runs from the one address above. So every itch game shares one storage area: another developer's itch game can read, change or wipe what this one keeps there. A save holds nothing personal and the title screen never trusts a stored save (`careerProblem`), but a cloud code is a key. Another itch game could read it and fetch or overwrite the cloud copy, or plant a code of its own so this game sent the save to a copy it could read.

So in the itch copy (`restoreOnly` in `src/ui/career/cloud.ts`, set from `ON_ITCH`; red-team round of 9 December 2026):

- the cloud key (`seasonticket.cloud`) is never read and never written, and no copy is ever sent: the Saves screen has no switch, no Back up now and no stored code;
- **Load from the cloud** on the title's Saves page stays: type the cloud code from seasonticket.longlight.games, the copy is fetched (the saves Worker accepts itch's address, Kelbo.Website #517) and goes through the same checks and Replace step as a pasted code, and the code is then forgotten;
- to take a career from itch to seasonticket.longlight.games, use the backup code or a backup file.

`tests/cloud.test.ts` covers it.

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
