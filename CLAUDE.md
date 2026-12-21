# CLAUDE.md: Season Ticket build brief

**Season Ticket** is a soccer club owner/GM sim with a live, changeable-tactics match engine, by Longlight Interactive. It launched as **version 1.0.0 on 2026-10-19** (1.0.0.0 in today's four-number scheme) and is live at https://seasonticket.longlight.games/ (the old jxstrr0.github.io/SeasonTicket/ address forwards there). The design is in `docs/DESIGN.md`; read it (and its decisions log, section 15) before changing how the game plays.

## How Kelbo works

- Kelbo is a beginner-plus coder who tests mostly on a phone, in landscape.
- Explain what changed in plain language at the end of every task, and say how to test it on a phone (the live link and what to tap).
- Work on a branch and open a pull request into `main`. Never push straight to `main`.
- Once `npm test` and `npm run build` pass locally and the PR check is green, merge the PR yourself. Kelbo has given standing permission to merge.
- Keep pull requests small enough to review on a phone.
- When something is a real design decision, ask Kelbo instead of guessing, and record the answer in the decisions log in `docs/DESIGN.md`.

## Tech stack

- **Vite 8.3.4 + TypeScript 7.0.2**, no UI framework. Menus and overlays are plain DOM built from HTML strings (`src/ui`).
- **three.js 0.186.1** from npm (`@types/three` 0.186.0), bundled by Vite. It is loaded only by dynamic import when a 3D scene opens, so the plain menus never download it. Models are glTF with **Meshopt** geometry (`meshopt_decoder` from three's examples) and **KTX2** textures (`KTX2Loader`). No Draco.
- **Fonts:** Oswald (headings) and Figtree (text), variable, from `@fontsource-variable/*` 5.3.1, imported in `src/main.ts` and bundled by Vite (the page policy's `font-src 'self'` covers them). Credited in `credits.json`.
- **fflate 0.8.3** compresses save codes. **meshoptimizer 1.1.1** (its simplifier) makes the light far-away player bodies in the 3D match.
- **Vitest 5.0.5** for tests. CI uses Node 22.
- The sim runs on **Web Workers** for background matches (`src/game/matchRunner.ts`, `matchWorker.ts`), with a main-thread fallback.
- Installable as an app: `public/manifest.webmanifest` plus a service worker written at build time by `vite.config.ts` from `src/pwa/serviceWorker.ts`.

## Commands

```
npm ci                    # install (npm install also works)
npm run dev               # local dev server
npm test                  # unit tests: 48 files, about 2 to 3 minutes
npm run test:perf         # the engine's time budgets (tests/perf), a few seconds
npm run test:slow         # whole seasons and ten-season careers (tests/slow), many minutes
npm run build             # tsc --noEmit, then vite build to dist/
npm run check:first-load  # after a build: the script before the title screen must stay under 200 KB
npm run typecheck         # tsc only
npm run golden            # after an engine or tuning change: raise engineRev, then store the new golden outcomes
npm run credits           # after editing src/data/meta/credits.json: rewrite CREDITS.md
npm run engine-demo       # bundle the live engine demo for longlight.games (see Where things live)
npm run preview           # serve dist/ locally
```

## Deploy

- `.github/workflows/deploy.yml` runs on every push to `main`: `npm ci`, `npm test`, `npm run test:perf`, `npm run build`, `npm run check:first-load`, then publishes `dist/` to GitHub Pages. A second job, `believability`, runs `npm run test:slow` beside the build; a miss shows red there but does not hold back the deploy.
- `.github/workflows/publish-release.yml` publishes a GitHub Release (`v<version>`) whenever the version in `src/data/meta/version.json` changes on `main`; the studio site reads that release for this game's version number and "what's new" line. Free, no keys, and it doesn't touch the deploy.
- Pull requests run `.github/workflows/pr-check.yml`: the same fast checks (tests, perf, build, first-load), no deploy and no slow seasons. Its green check is the one to wait for before merging.
- `base` in `vite.config.ts` is `./` (relative), so the same build works at the root of its own domain (`seasonticket.longlight.games`, set as the custom domain in Settings → Pages) and under any sub-path. Anything in `public/` is referenced through `import.meta.env.BASE_URL` (`./` at runtime; `assetUrl` in `src/render/assets.ts`), never a hard-coded `/SeasonTicket/`. The service worker's file list and scope are relative to where it is served (`src/pwa/serviceWorker.ts`).
- `__BUILD_ID__` (the first 7 characters of the commit) is shown in problem reports.
- Hash routes: `#sandbox` is the Stage 1 season simulator, `#engine-lab` (or `#engine-lab/<seed>`) the 2D engine viewer. Both are linked from Credits (1.16.0.0).

## Code rules (the code follows these; keep it that way)

1. **Sim stays separate from rendering.** `src/sim` has no three.js or DOM imports and runs headless in Node and in tests. `src/render` never imports the sim; `src/ui` turns sim state into plain snapshots for the scenes (`match3d.ts`, `stadiumSnapshot.ts`).
2. **Deterministic sim.** All randomness goes through the seeded RNG in `src/sim/rng.ts`. The spatial engine (`src/sim/spatial`) and the files it shares use only `det.ts` maths: no `Math.sin`, `Math.pow`, `**` and so on. A test in `tests/spatial.test.ts` scans those files and fails on banned maths (there is no ESLint). Saves keep a match as a recipe (seed, line-ups, every change), so a change that makes an old seed play a different match must raise `engineRev` in `src/data/tuning/spatial.json` and run `npm run golden`.
3. **Data-driven.** Every tuning number lives in `src/data/tuning/*.json`. Content lives in `src/data` as JSON: clubs, names, formations, commentary, events, news, press questions, help, tips, credits, the version and What's new. No magic numbers in logic.
4. **Saves.** One career in `localStorage["seasonticket.career"]`, the previous one in `seasonticket.career.backup`. A save is the career as JSON, zlib-compressed, base64, behind the prefix `ST1:`; the same string is the copy-and-paste save code. `CAREER_VERSION` (now 11, in `src/sim/career/create.ts`) and the migrations in `src/game/save.ts` bring old saves forward. Never break an old save without a migration. `src/game/saveCheck.ts` refuses damaged codes; a pasted code may not inflate past 60 MB. After a crash, saving is frozen so the last good save survives. Every tab shares the one saved career, so a tab never writes over a save newer than its own copy (1.2.5.0): `save()` in `src/ui/career/app.ts` checks `behind()` (the stored save's `savedMark` against the one this tab last read or wrote) and, when behind, takes up the newer save and steps back to the title (`catchUp`). A new place that writes the saved career on purpose (as a new career or a loaded code does) must go through `backupCurrent()` first. A save can come from anyone, so the title screen never trusts one (1.2.6.0): `careerProblem` (`src/game/saveCheck.ts`) also checks the crest, the player's ground and the parts the screens loop over, the title note's crest goes through `crestProblem` (`src/game/crestCheck.ts`, kept free of sim imports so the first load stays small), and a crash on the title sets a one-time flag (`seasonticket.safeTitle` in sessionStorage, `src/ui/career/crash.ts`) so the next reload opens the title without the saved career, which stays stored. A new part of the career that the title or the first screen reads needs a line in `careerProblem`. Nothing from a save may reach the page as markup (1.3.0.1): text goes through `esc()`, numbers through `num()`, class names through `cls()` and colours through `safeColor()` (`src/ui/html.ts`), and the built page's policy (`scripts/page-policy.mjs`) refuses any inline handler as a second line of defence.
5. **Per-device settings** are their own `seasonticket.*` keys (quality, tips, audio, radio, live pitch, 3D match, highlights, camera, shape overlay, fps, splash, title summary, last backup time, the Longlight Passport stamp `seasonticket.passport`, the cloud backup switch and cloud code `seasonticket.cloud`, the saved Longlight Supporter answer `seasonticket.supporter`, the Play counts switch `seasonticket.analytics`, and Rescue the match's day log and streak `seasonticket.daily`), never part of the save. They are changed on the Settings screen (title screen, `renderSettings`) and under Settings in the in-career menu; both draw the Sound and Display folds from `src/ui/views/career/settings.ts`. Wrap every `localStorage` access in try/catch.
6. **Phone-first.** Landscape, touch targets of at least 44 px, no hover-only interactions, nothing wider than a 640 by 360 screen. Test every UI change at a phone viewport.
7. **Quality tiers** Low, Medium, High and Off (plain menus) in `src/data/tuning/office.json` (`quality`). Default Medium on phones, High on desktop. Tiers set pixel ratio, antialiasing, shadows, bloom, prop detail and crowd density.
8. **Asset budget.** No Git LFS. Compress models (Meshopt) and textures (KTX2) with the tools in `scripts/assets/` and commit the output. The game's own models are made by Blender scripts there (`bpy`, the Blender Python module; `players-kit.py` and `scenery-kit.py` are the patterns), never by hand in a file nobody can rebuild. Each scene lazy-loads its own assets. Sound files are mono MP3 from `scripts/assets/build-audio.py`.
9. **Credits.** Every third-party asset is an entry in `src/data/meta/credits.json`; `CREDITS.md` is written from it (`npm run credits`), and a test fails if they disagree or a file under `public/assets` is not covered.
10. **No real league, club, player, place or brand names.** Everything is fictional, including the country (Valmere) and every nationality. A test checks the name lists.
11. **Small, working commits.** The game builds and runs after every task. Keep the deploy green.

## Where things live

```
index.html                 the page; link-preview tags; loads src/main.ts
vite.config.ts             base path, build id, the service-worker plugin, the vitest projects (unit, perf, slow)
src/main.ts                picks the career, #sandbox or #engine-lab
src/sim/                   pure game logic. career/ (money, market, staff, stadium, story, news, press, rivalry,
                           deadline, rollover, live match), spatial/ (the match engine), match/ (events, ratings,
                           commentary, lineups), season, schedule, standings, playoffs, players, coach, rng
src/game/                  save/load and migrations, the save check, the week runner, the match runner and worker
src/render/                three.js scenes: office/, stadium/, match/ (players, rig, cameras, actions, weather),
                           audio/ (crowd, weather, announcer, office, synthesised menu sounds), quality tiers, asset loading
src/ui/                    DOM screens. career/ (the app, state, boot, crash screen, 3D hosts, tips, title scene),
                           views/career/ (one file per tab or screen), pitch2d (the 2D pitch), lab/ (Engine Lab)
src/pwa/                   service worker source and its registration (update banner)
src/demo/                  the engine demo for Season Ticket's page on longlight.games ("Under the hood"): the real engine
                           and 2D pitch in one module; the game never imports it. `npm run engine-demo` writes
                           dist-demo/season-ticket-engine.js; copy it to Kelbo.Website assets/demos/ after an engine change
src/data/                  clubs, names, formations, world, commentary, deadline calls, events/, news/, press/,
                           help/, meta/ (credits, version), tuning/ (one JSON per system)
public/assets/             compressed models, textures and sounds (office/, match/ with the dressed players, stadium/ with the town and the ground's furniture, audio/)
public/                    manifest, icons, og.jpg (link preview)
scripts/assets/            offline tools that make the compressed assets (never run by the build)
scripts/check-first-load.mjs  the first-load budget check
tests/                     vitest: unit tests at the top, perf/, slow/, golden/ (stored outcomes), bench/, helpers/
.github/workflows/         deploy.yml, pr-check.yml, publish-release.yml (a GitHub Release per version, for the studio site)
```

### Docs

- **Living:** `CLAUDE.md` (this file), `docs/DESIGN.md` (the game as built, plus the decisions log), `README.md` (the short editing guide), `CREDITS.md` (generated).
- **History, leave as they are:** `docs/STAGE_4_5_SPATIAL_ENGINE.md`, `docs/STAGE_5_MATCH_DAY.md`, `docs/STAGE_6_EVENTS.md`, `docs/STAGE_7_POLISH.md`, `docs/LAUNCH_CHECKLIST.md`, `docs/history/`. They record how each stage was planned and built; the Stage 7 doc holds the launch audit and the balance numbers.

## Build stages

All seven stages are built and merged. In order: Stage 1 (league, match engine, season, playoffs), Stage 2 (the owner/GM loop in plain menus), Stage 3 (the 3D HQ office), Stage 4 (the stadium builder), Stage 4.5 (the spatial match engine, 2D viewer, replays, workers), Stage 5 (the 3D match: players, actions, cameras, weather, crowd, audio), Stage 6 (events, crises, rivalries, press conferences, newspaper and fan feed, deadline day), Stage 7 (tips and Help, audio pass, balance pass, performance pass, crash screen, install as an app, credits, launch audit, save safety). The plans and build notes are in the stage docs above.

The match engine's rules, outputs and believability targets are in `docs/DESIGN.md` sections 5 and 17. The Stage 1 per-minute engine is gone from the game; it survives only as a test-only stand-in in `tests/helpers/stage1/`.

## Current status

- **Launched:** 1.0.0 on 2026-10-19. Now 1.18.0.1 (dark words on the lit Shape button); 1.18.0.0 was (floodlit night matches and club shirts, 2026-12-21, Kelbo: at night `match3d.json` `lights` dims sky, key and grass and adds `towers`, a shadowless light from the camera's side, so players are never dark shapes; `.kit` in `base.css` draws a club's shirt from its two colours; Home is two tight columns from 720 px; the link preview is a real match frame, `public/og.jpg`); 1.17.0.0 was (how it plays, 2026-12-21, Kelbo: the first-match guide, `src/ui/career/liveGuide.ts`, walks a new owner through play, watch, change, play on; it is the tip `live`, words and timings in `guide` in `tips.json`, so it shows once per device, and `syncGuide` in `app.ts` moves it on. A goal's banner, pitch shake, colour wash and phone buzz are in `src/ui/career/goalFeel.ts`, tuned by `goalFeel` in `atmosphere.json`, off with reduced motion, no buzz when muted. On the live screen Subs, Tactics and the open panel come right after Play and speed; keep new view or sound buttons below them); 1.16.0.0 was (the start screen as a floodlit night match, 2026-12-21, Kelbo: up to the standard of the other games' recent upgrades; the title's ground is lit in `stadium.json` `view.ambient.light` with a `halo` on every lamp, a wide screen puts the menu in a left column and everything fits 640 by 360, the foot is one studio line with one support link, Report a problem is on Help, the league sandbox and engine lab links are on Credits, and the app icon is the game's own ticket, `public/icons/icon.svg`); 1.15.0.0 was Rescue the match, the daily challenge (2026-12-12, see Rescue the match below); 1.14.0.0 was anonymous play counts (2026-12-11, see Play counts below); 1.13.0.0 was (a matchday look of its own, 2026-12-09, Kelbo: each game its own look and words, as On the Record and PEW got; the menus left navy, gold and teal for floodlit night green `#0c130f`, chalk `#f3f0e6`, programme cream `#ede0bc` main buttons and floodlight blue `#8cc7ff`, with Oswald headings and Figtree text from Fontsource; the title's big button is a cream ticket, the extras turnstile plates, Saves, Settings and Help scoreboard cells, and its sky and default ground a floodlit night instead of the studio's purple and copper; clay and purple only on the splash, the Credits studio block and the Supporter badge; tokens and the reasons at the top of `src/ui/base.css`; write new player text plainly, without em-dashes or tidy lists of three); 1.12.0.0 was (sharper office visitors, 2026-12-08, Kelbo: the visitors are a MakeHuman man in a suit, shirt and tie and a MakeHuman woman in a blouse and skirt (CC0), on the same Quaternius skeleton, so the walk and idle clips and the hair are unchanged; `scripts/assets/visitors-body.py` and `build-visitors.mjs` replace the bodies in `public/assets/office/people.glb` (run after `build-office.mjs`); each vertex carries its part and fold shade, coloured by role in `src/render/office/visitors.ts` (`visitors` in `office.json`, a null tie paints the tie the shirt's colour)); 1.11.0.0 was (sharper players, 2026-12-08, Kelbo: the 3D match players are a MakeHuman body and face (CC0) with eyes and eyebrows, hung on the same Quaternius skeleton, so every clip, action and hair piece is unchanged. `scripts/assets/players-body.py` (with `people_lib.py`, `people-setup.py`, `mh-assets.json`, adapted from Prairie Engine Works) builds it between `build-players.mjs extract` and `players-kit.py`; the eyes and brows are kit parts 8 to 10 (`KIT_PAINT` in `src/render/match/players.ts`, colours in `match3d.json` `kit`; brows take the hair colour), and the office beard is let out by `kit.beardOut` to sit on the fuller jaw); 1.10.0.0 was (smoother movement, 2026-12-08, Kelbo: a top-to-bottom movement and animation upgrade that changes no match. `src/ui/motionCurve.ts` draws a smooth curve through the engine's 0.1 s steps: the 3D tape (`frameAt` in `match3dTape.ts`) uses the steps either side, the 2D pitch the engine's speeds, and both draw a straight line where the engine jumped (a restart, a substitution, a strike); the ball at a player's feet rides with him. The 3D players' motion layer (`Player.update` in `src/render/match/players.ts`, `players.motion` and `players.dribble` in `match3d.json`) turns them on a spring, leans and banks them, turns chest and head to the ball (`Pose.look` is the neck's turn), backpedals them facing the play, and knocks a dribbled ball ahead once a stride (`Squads.dribble`, eased back to the engine's spot round every kick or touch cue, so the action cues and the sound keep their timing). `PitchView.rawSteps` draws the bare steps, for the studio demo's switch; tests in `tests/motion.test.ts`); 1.9.0.0 was (the sound pass and the stadium announcer, 2026-12-08, Kelbo: 49 ElevenLabs PA lines in `public/assets/audio/pa/`, script and voice in `docs/ANNOUNCER.md`, built by `scripts/assets/build-pa.py`; `src/ui/career/announcer.ts` times them to the play one at a time and dips the crowd under them, `src/render/audio/announcer.ts` plays them through a made speaker system on the new `voice` bus (Announcer slider); rain and wind made in code under the crowd, the home crowd's full-time reaction (`fullTimeFor`), and made-in-code sounds for the stadium builder, the season review and game over; tuning in `atmosphere.json` (`announcer`, `sound.weather`, `sound.fullTime`) and `audio.json`; never spend ElevenLabs credits on a changed line without a quote and Kelbo's yes); 1.8.0.0 was (why-support lines, 2026-12-08, Kelbo: three quiet lines, each one link to the studio's tip page and never shown to a Longlight Supporter, in `src/ui/career/whySupport.ts`: the title screen's foot, the foot of the menu and Settings in place of the bare Support Longlight link (a Supporter still sees that link), and the Home tab's Last match card after a win, once a visit, nothing stored; keep them short and never pushy); 1.7.0.0 was (one start screen layout in every Longlight game, 2026-12-08, Kelbo: the title opens on one big Continue or Start a career, then this game's extras (New career, What's new, Credits, Report a problem), then Saves, Settings and Help in the shared order; the title's Saves page (`ui.title.saves`) holds Load a save code, Load backup file, Load from the cloud and the career put aside; a dot on Saves uses the Settings Saves card's count; `renderCareerTitle` in `src/ui/views/career/title.ts`; keep new title buttons in the extras row); 1.6.0.0 was (one settings layout in every Longlight game, 2026-12-08, Kelbo: Settings on the title and the in-career menu open on a Saves card (On this phone, Backup code, Cloud backup, with a "Safe in N places" or "Only on this phone" badge; a row opens the Saves screen, whose Back returns to the menu or Settings), then folds Sound, Display, Game, Help and about, one open at a time (`ui.fold`, the `fold` action), each closed fold saying what is set; `renderSavesCard`, `renderFold` in `src/ui/views/career/settings.ts`, `savesView()` in `app.ts`; keep new settings in one of those folds); 1.5.0.0 was (Longlight Supporter perks, 2026-12-08: `src/ui/career/supporter.ts` asks `https://account.longlight.games/api/me` for a yes or no and keeps a yes under the per-device key `seasonticket.supporter`, never in the save; Supporters get the stand scarf, the office poster, the Sun crest and Longlight colours (`LONGLIGHT_COLOURS` in `crest.ts`), looks only; the page policy allows that one address); 1.4.0.0 was (Saves and cloud backup, 2026-12-08: Menu → Saves holds the backup code and a Cloud backup switch, off until the owner turns it on; then the stored ST1: code goes to Longlight's shared cloud saves Worker at `https://saves.longlight.games/v1/seasonticket/` (Kelbo.Website `.github/worker/saves.js`) once the game goes quiet, and the title's Load from the cloud brings it back through `decodeSave` and the Replace step; `src/ui/career/cloud.ts`, key `seasonticket.cloud`, never in the save; the page policy allows that one address); 1.3.1.0 was (a Support Longlight link at the foot of the season review, game over and the in-career menu, 2026-12-08: `SUPPORT_URL` in `src/ui/career/report.ts` opens the studio's tip page in a new tab); 1.3.0.1 was save safety (2026-12-02: a save's numbers print through `num()` and its class names through `cls()` (`src/ui/html.ts`), `careerProblem` checks the league table, every played score and the inbox kinds, and the build writes a Content-Security-Policy into `dist/index.html` (`scripts/page-policy.mjs`, run by `npm run build`; it allows `'unsafe-eval'` only because three.js's KTX2 texture decoder needs it, and refuses inline handlers, inline scripts and outside scripts, so a new outside address or inline script must be added there); `deploy.yml`'s deploy job runs only from `main`); 1.3.0.0 was the Longlight Passport stamp, 2026-12-01: `src/ui/career/passport.ts` keeps it under the per-device key `seasonticket.passport` on every save, the button is on Credits, its words in `src/data/meta/passport.json`; `passportStamp.ts` and `public/passport-stamp.html` are the studio kit, changed only in the page's key); 1.2.6.0 was a damaged save no longer locking the title screen (2026-11-25); 1.2.5.0 was two tabs no longer undoing each other's progress (2026-11-20); 1.2.4.0 was Cloudflare Web Analytics (cookieless visit counts, 2026-11-12); 1.2.3.0 was the Blender pass, part 4 (dugouts, the tunnel, corner flags, gates, flagpoles and coaches at the ground, 2026-11-11); 1.2.2.0 was part 3 (fields, a far skyline, hills and clouds), 1.2.1.0 part 2 (a town round the ground) and 1.2.0.0 part 1 (match players in a modelled kit); 1.1.2.2 was the new longlight.games addresses (link preview and the feedback link, 2026-11-08); 1.1.2.1 was a relative build base so the game works at any address; 1.1.2.0 was the Settings screen on the title (2026-11-06; the loading screen was 1.1.1.0 and save safety 1.1.0.0). Versions use four numbers, `x.x.x.x` = Major.Minor.Patch.Build (Major = overhaul, Minor = feature batch, Patch = tweak or fix, Build = republish), the same scheme as every Longlight game; 1.1.0 was rolled over to 1.1.0.0 on 2026-11-06. The version and What's new list are in `src/data/meta/version.json`; bump the version when a release changes what players see. `package.json` keeps a three-number `version` because npm requires semver there; it is not the player-facing version.
- **itch.io copy** (`docs/ITCH.md`, `ON_ITCH` in `src/ui/onItch.ts`; 1.13.1.0, and 1.13.1.1 from the red-team round of 2026-12-09): every itch game shares one storage area, so the itch copy keeps no cloud code. There `Cloud` runs with `restoreOnly` (`src/ui/career/cloud.ts`): the key `seasonticket.cloud` is never read or written, nothing is sent, the Saves screen has no switch, and the title's Load from the cloud uses the typed code once. A stored Supporter answer is ignored there too, and there is no Add to Longlight Passport button (1.13.1.3). Tests in `tests/cloud.test.ts`.
- **Rescue the match** (1.15.0.0, Kelbo, 12 December 2026: the daily challenge he picked). `src/game/daily.ts` builds the day's match from the phone's calendar day alone (same for everyone): a throwaway career, its first fixture played to the 60th minute on the coarse engine with both coaches in charge (up to ten fixtures until one is one or two goals apart), the owner given the side behind, then the live screen picks up from that state (restart-resume). `CareerApp` (`dailyStart`, `dailyCheck`, `dailyLeave`) swaps that career in, `save()` does nothing while `ui.daily` is set, and leaving reads the saved career back from storage. The live screen shows a banner, "Since you took over" stats, Leave and a full-time card (`renderDailyHead`, `renderDailyEnd` in `src/ui/views/career/live.ts`). First try counts; leaving early lets the coach see it out. The day log is `seasonticket.daily` (`src/ui/career/daily.ts`, always through `tidyDaily`). Changing the seed text, the club pick, `RESCUE_MINUTE`, `MAX_TRIES` or the engine changes the day's match for everyone, so do it only on purpose. Tests in `tests/daily.test.ts`.
- **Visit counts:** Cloudflare Web Analytics (cookieless beacon at the end of `index.html`, 1.2.4.0); Credits says what it counts.
- **Play counts** (1.14.0.0, Kelbo, 11 December 2026: see how people really play, as Prairie Engine Works does). `src/ui/career/analytics.ts` sends short notes to PostHog in its cookieless mode (nothing stored on the phone, no id, IP thrown away; no SDK, the file builds each POST itself to `https://us.i.posthog.com/i/v0/e/`): `$pageview`, `game_ready {load_s}` (`bootCareer`, `src/ui/career/boot.ts`), `game_started {how, first}` (Continue in `handleAction`, a new career in `startCareer`), `week_played {phase, to_end}` (`playWeek`, `src/ui/career/app.ts`), `support_tapped {from}` and `$pageleave`, each with the version, the kind of device and seconds played. `cleanProps` lets through numbers, true or false and short plain words only: never send a save, a save or cloud code, a club, player or owner name or anything typed, and never add an id. Sent only from seasonticket.longlight.games; off on itch (`ON_ITCH`), off on any other address, and off when Settings, Help and about, Play counts is Off (the per-device key `seasonticket.analytics`, "off" only while off, never in the save). No screen recordings in the game. The page policy allows `https://us.i.posthog.com` in `connect-src` only; the service worker leaves cross-origin POSTs alone. A new note or a new fact on one needs the studio's privacy page (`privacy.html` in `Jxstrr0/Kelbo.Website`) and Credits (`SENDS_NOTHING` in `credits.ts`) kept true. The numbers live in PostHog, never in this repo. Tests in `tests/analytics.test.ts`.
- **Shipped:** a club career over any number of seasons (squad, market, loans in, youth, staff, money, lenders, stadium builder and branding), live matches in text, 2D and 3D with changeable tactics, three match-day modes (full control, game plan and big calls, coach), replays, the story layer (76 events in `src/data/events/`, press conferences, rivalries, the Valmere Courier and fan feed, deadline day), the 3D office with visitors and radio, first-time tips and Help, a Settings screen on the title (1.1.2.0), sound with three volume sliders, save codes with a backup, backup files and a backup reminder (1.1.0.0, `src/ui/career/saveSafety.ts`), a loading screen from the first frame (1.1.1.0, inline in `index.html`, driven by `src/ui/bootScreen.ts`), a crash screen, offline play and the update banner, Credits.
- **Known gaps:** Frame-rate numbers from a real phone are still wanted for a later performance pass. The league's average age drifts down over ten seasons (26.5 to about 24.6) and is flagged, not fixed. Some world generation uses `Math.log`, `Math.cos` and `Math.pow`, which could differ in the last digit between phone engines; changing it would change every existing world, so it is left. The other "found and left alone" items are at the end of `docs/STAGE_7_POLISH.md`.
- **Not built, named in the design:** a kit designer, loaning your own players out, pre-season friendlies, end-of-season awards, a win-probability readout, a city view, the fan zone, owner's box guests, lower divisions and cups. Launch extras Kelbo passed on (a second save slot, a richer owner "new game plus", a share-your-season card) stay ideas.
- **What is next:** nothing is scheduled. The Blender pass (players, town, horizon, stadium furniture) is finished; frame-rate numbers from a real phone with the new scenery are wanted. Kelbo's calls are in the decisions log. The launch checklist (`docs/LAUNCH_CHECKLIST.md`) is Kelbo's quick phone check after any update.

## How to report back after each task

1. What changed, in plain language.
2. How to test it on a phone (the live link and what to tap).
3. Anything Kelbo needs to decide.

## Longlight brand (studio pieces only)

This game keeps its own look. Its fonts, colours and art style stay as they
are, and game screens are never restyled to match the studio. The Longlight
brand applies only to studio pieces: the studio logo or splash, the
"Longlight Interactive" credit line, the studio block on a credits or about
screen, and any link back to the studio site.

- **Logo:** the horizon lockup, a half-set clay sun on a long horizon line
  with LONGLIGHT above INTERACTIVE. Use the official files from the studio
  site's press kit (https://longlight.games/press.html; the
  files are `assets/press/longlight-logo-dark` and `longlight-logo-light`,
  SVG plus 2x PNG, in `Jxstrr0/Kelbo.Website`). Copy them into this repo;
  never hotlink, redraw or recolour them, or swap the letters for live text.
- **Colours, inside studio pieces only:** Clay `#D97757`, Purple `#7B3FC4`,
  Slate `#141413`, Ivory `#FAF9F5`, Lilac `#B48CE8`. Nothing else in the
  logo or the studio block.
- **Font, inside studio pieces only:** Space Grotesk 500/700. If a studio
  piece uses it, self-host it; don't add a new font host or outside request.
- **Name:** always "Longlight Interactive" in full. Credit line:
  "© year Kelbo / Longlight Interactive" (the studio isn't a registered
  business yet). Never Kelbo's real name or initials.
- **Studio site:** https://longlight.games/

## Studio catalogue

`LONGLIGHT-STUDIO.md` (repo root) covers every Longlight game: looks, names
already taken, storage and cache prefixes (kept from the shared-origin days), a reuse map and
improvement ideas. Read it before pitching new ideas, names or looks, and
before building a system another Longlight game may already have. This file
wins where the two disagree. Don't edit the copy here: the master is
`.github/LONGLIGHT-STUDIO.md` in Jxstrr0/Kelbo.Website; it gets recopied.

## Reuse first, keep it lean

A preference, not a hard rule (Kelbo, 20 December 2026: fewer tokens spent and less code to look after).

- Before writing something new, look for what the repo already has: an existing helper, table or module, the language's standard library, or a built-in browser or platform feature.
- Add no new dependency, package, CDN script or outside service without a reason written in the PR.
- Make the smallest change that does the job. Don't refactor or tidy beyond the task.
- For bigger changes (a new feature, or edits across several files, not a one-liner), run `/simplify` on the diff before opening the PR.
