# The stadium announcer (1.9.0.0)

The home club's PA voice on match day. Kelbo approved the script and the spend on 8 December 2026.

- **Voice:** "Tyler – Arena Announcer & Event Host" from the ElevenLabs voice library (Canadian accent).
- **Model:** eleven_v4, one take per line. All 49 were generated on 8 December 2026 for 3,193 credits. Audio tags in square brackets set the delivery and are not spoken.
- **Files:** `public/assets/audio/pa/<line id>.mp3`, mono MP3, trimmed and levelled by `scripts/assets/build-pa.py` (measured, then one fixed gain to -16 LUFS and a limiter at -2 dB, so short and long lines sit within about 1.5 dB of each other).
- **Code:** `src/ui/career/announcer.ts` picks the line and the moment; `src/render/audio/announcer.ts` plays it through the made speaker system. Timing and loudness are in `src/data/tuning/atmosphere.json` (`announcer`).
- He never says a player's name, so every line fits every career. Regenerate a changed line on its own, never the whole set, and quote the credits first.

| # | Line id | Words | When it plays |
|---|---|---|---|
| 1 | `welcome-crowncaster-city` | Ladies and gentlemen, welcome to Crown Park, home of Crowncaster City! | Match start, when this club is at home |
| 2 | `welcome-port-alder-athletic` | Ladies and gentlemen, welcome to Harbourside Park, home of Port Alder Athletic! | Match start, when this club is at home |
| 3 | `welcome-cape-fenwick-united` | Ladies and gentlemen, welcome to Lighthouse Road, home of Cape Fenwick United! | Match start, when this club is at home |
| 4 | `welcome-saltwater-cove` | Ladies and gentlemen, welcome to The Cove, home of Saltwater Cove! | Match start, when this club is at home |
| 5 | `welcome-olympique-sainte-riviere` | Ladies and gentlemen, mesdames et messieurs, welcome to Stade de la Rivière, home of Olympique Sainte-Rivière! | Match start, when this club is at home |
| 6 | `welcome-racing-val-delacroix` | Ladies and gentlemen, mesdames et messieurs, welcome to Stade des Tilleuls, home of Racing Val-Delacroix! | Match start, when this club is at home |
| 7 | `welcome-lakehaven-united` | Ladies and gentlemen, welcome to Loon Lake Ground, home of Lakehaven United! | Match start, when this club is at home |
| 8 | `welcome-wrenmoor-wanderers` | Ladies and gentlemen, welcome to Wrenmoor Common, home of Wrenmoor Wanderers! | Match start, when this club is at home |
| 9 | `welcome-inkwater-rovers` | Ladies and gentlemen, welcome to Mill Lane, home of Inkwater Rovers! | Match start, when this club is at home |
| 10 | `welcome-cindervale-ironworks` | Ladies and gentlemen, welcome to The Foundry, home of Cindervale Ironworks! | Match start, when this club is at home |
| 11 | `welcome-fort-sterling` | Ladies and gentlemen, welcome to Garrison Park, home of Fort Sterling! | Match start, when this club is at home |
| 12 | `welcome-silverpeak-alpine` | Ladies and gentlemen, welcome to The Summit, home of Silverpeak Alpine! | Match start, when this club is at home |
| 13 | `welcome-frostbeck-town` | Ladies and gentlemen, welcome to Beckside, home of Frostbeck Town! | Match start, when this club is at home |
| 14 | `welcome-lumenfell` | Ladies and gentlemen, welcome to Aurora Field, home of Lumenfell! | Match start, when this club is at home |
| 15 | `welcome-prairie-junction` | Ladies and gentlemen, welcome to Harvest Park, home of Prairie Junction! | Match start, when this club is at home |
| 16 | `welcome-sunreach-sc` | Ladies and gentlemen, welcome to Sunreach Bowl, home of Sunreach! | Match start, when this club is at home |
| 17 | `goal-crowncaster-city` | Goal for Crowncaster City! | Home goal, when this club is at home (excited) |
| 18 | `goal-port-alder-athletic` | Goal for Port Alder Athletic! | Home goal, when this club is at home (excited) |
| 19 | `goal-cape-fenwick-united` | Goal for Cape Fenwick United! | Home goal, when this club is at home (excited) |
| 20 | `goal-saltwater-cove` | Goal for Saltwater Cove! | Home goal, when this club is at home (excited) |
| 21 | `goal-olympique-sainte-riviere` | Goal for Olympique Sainte-Rivière! | Home goal, when this club is at home (excited) |
| 22 | `goal-racing-val-delacroix` | Goal for Racing Val-Delacroix! | Home goal, when this club is at home (excited) |
| 23 | `goal-lakehaven-united` | Goal for Lakehaven United! | Home goal, when this club is at home (excited) |
| 24 | `goal-wrenmoor-wanderers` | Goal for Wrenmoor Wanderers! | Home goal, when this club is at home (excited) |
| 25 | `goal-inkwater-rovers` | Goal for Inkwater Rovers! | Home goal, when this club is at home (excited) |
| 26 | `goal-cindervale-ironworks` | Goal for Cindervale Ironworks! | Home goal, when this club is at home (excited) |
| 27 | `goal-fort-sterling` | Goal for Fort Sterling! | Home goal, when this club is at home (excited) |
| 28 | `goal-silverpeak-alpine` | Goal for Silverpeak Alpine! | Home goal, when this club is at home (excited) |
| 29 | `goal-frostbeck-town` | Goal for Frostbeck Town! | Home goal, when this club is at home (excited) |
| 30 | `goal-lumenfell` | Goal for Lumenfell! | Home goal, when this club is at home (excited) |
| 31 | `goal-prairie-junction` | Goal for Prairie Junction! | Home goal, when this club is at home (excited) |
| 32 | `goal-sunreach-sc` | Goal for Sunreach! | Home goal, when this club is at home (excited) |
| 33 | `goal-away` | Goal for the visitors. | Away goal (flat, polite) |
| 34 | `derby` | It is derby day! | After the welcome, at a derby |
| 35 | `playoff` | Welcome to playoff football! | After the welcome, at a playoff |
| 36 | `final` | Welcome to the final! | After the welcome, at the playoff final |
| 37 | `rain` | With the rain coming down, please take care on the stairs. | After the welcome, on a rain day |
| 38 | `added-1` | There will be a minimum of one minute of added time. | When the board goes up (1 to 6 minutes) |
| 39 | `added-2` | There will be a minimum of two minutes of added time. | When the board goes up (1 to 6 minutes) |
| 40 | `added-3` | There will be a minimum of three minutes of added time. | When the board goes up (1 to 6 minutes) |
| 41 | `added-4` | There will be a minimum of four minutes of added time. | When the board goes up (1 to 6 minutes) |
| 42 | `added-5` | There will be a minimum of five minutes of added time. | When the board goes up (1 to 6 minutes) |
| 43 | `added-6` | There will be a minimum of six minutes of added time. | When the board goes up (1 to 6 minutes) |
| 44 | `half` | That is half-time. Refreshments are now available on the concourse. | Half-time whistle |
| 45 | `extra` | We are level after ninety minutes. We go to extra time. | Before extra time |
| 46 | `pens` | And it will be decided by penalties. | Before a shootout |
| 47 | `full` | That is full time. Thank you for your support, and please travel home safely. | Final whistle |
| 48 | `sub-home` | A substitution for the home side. | Home substitution |
| 49 | `sub-away` | A substitution for the visitors. | Away substitution |
