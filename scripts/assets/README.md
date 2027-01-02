# Asset tools

Offline tools that turn downloaded CC0 source art into the compressed files in
`public/assets/`. The game build and CI never run them; the compressed output is
committed instead (no Git LFS, every file well under 100 MB).

## HQ Office (`public/assets/office`)

1. Install the tools here: `npm install` (in this folder).
2. Install KTX-Software so `toktx` is on your PATH.
3. Download the Poly Haven art: `python3 fetch-polyhaven.py <source-dir>`, then the
   ambientCG carpet: `python3 fetch-ambientcg.py <source-dir>`.
4. Download and unzip the two Quaternius packs into `<source-dir>`:
   - "Universal Base Characters [Standard]" into `<source-dir>/ubc/`
   - "Universal Animation Library [Standard]" into `<source-dir>/ual/`
5. Build: `node build-office.mjs <source-dir>`.

The output is:

| File | What it holds |
| --- | --- |
| `props.glb` | Every prop as a named root node. Meshopt geometry, KTX2 textures. The last step, `slim-props.mjs`, thins the meshes and halves the textures you never see close up. |
| `people.glb` | Two base bodies and a few hairstyles on one shared rig (the bodies are then replaced by the visitors' MakeHuman people, below). |
| `anims.glb` | Only the animation clips the office plays, with no mesh. |
| `*.ktx2` | Carpet, parquet and wall textures (colour, normal, AO/rough/metal). |

## Office visitors (the bodies in `public/assets/office/people.glb`)

The visitors (1.12.0.0) are a MakeHuman man in a suit, shirt and tie and a MakeHuman woman in
a blouse and skirt (CC0, with shoes), hung on the Quaternius skeleton the office already has,
so the walk and idle clips and the hair pieces fit unchanged. Run this after
`build-office.mjs`, which writes the old bodies; the match players' steps below read the
skeleton from the same file and work with either. Set up the tools as for the players (step 1
there), then:

1. `node build-visitors.mjs extract <work-dir>` writes the two old bodies (skeleton, rest pose
   and weights) as `body_m.json` and `body_f.json`.
2. `.venv/bin/python visitors-body.py <work-dir>` builds each person, poses it onto that
   skeleton (head placed by the old skull, so the hair fits), cuts away the skin under the
   clothes, thins it and writes `visitor_m.json` and `visitor_f.json`. Add `m` or `f` to build
   one.
3. `node build-visitors.mjs pack <work-dir>` puts them in place of the old bodies, on the
   same bones, and writes `people.glb`.

Each vertex's colour says which part it is (skin, jacket, shirt, trousers, shoes, tie, eye,
iris, brow: `PART` in `visitors-body.py`, the shader in `src/render/office/visitors.ts`) and
how light its fold is. The shirt and tie are found by their colour in the suit's texture;
the hems' weights are smoothed so a skirt or a jacket's skirts don't rag or let a thigh
through (`HANG_*`, `HEM_BAND`, `TUCK` at the top of the script). Colours come from
`src/data/tuning/office.json` (`visitors`).

## Match players (`public/assets/match/players.glb`)

The players (1.11.0.0) are a MakeHuman body (CC0) hung on the office's Quaternius skeleton,
wearing a kit modelled in Blender. The skeleton, its bone names and rest pose, and so every
clip and hair piece, are the office's (`public/assets/office/people.glb`).

1. Install the tools here (`npm install`) and Blender as a Python module in a virtual
   environment: `python3 -m venv .venv && .venv/bin/pip install bpy pillow numpy` (Blender
   5.3 wants Python 3.13), then `.venv/bin/python people-setup.py` once: it fetches MPFB 2
   (MakeHuman's Blender add-on, a build tool only) and MakeHuman's CC0 assets, each pinned by
   its SHA-256 (`mh-assets.json`).
2. `node build-players.mjs extract <work-dir>` writes the old body in its rest pose.
3. `.venv/bin/python players-body.py <work-dir>` builds the MakeHuman footballer, poses it
   onto that skeleton (head placed by the skull so the hair fits), thins it to about 8,200
   vertices and writes it over `body.json` (the old one kept as `body-ubc.json`), with the
   eyes and eyebrows as extra parts.
4. `.venv/bin/python players-kit.py <work-dir> --preview` models the outfield and keeper
   kits and renders pictures of each into `<work-dir>` to look at.
5. `node build-players.mjs pack <work-dir>` puts the two dressed bodies back on the
   body's own skeleton and writes `players.glb`.

Shapes (hem heights, how loose the shirt hangs, sleeve lengths) are the numbers at the top
of `players-kit.py` and in each garment's function. Each vertex's colour tells the game
which part it is (`PART` there, `KIT_PAINT` in `src/render/match/players.ts`): add a part
in both places. Colours come from the clubs and `src/data/tuning/match3d.json` (`kit`).

## The town (`public/assets/stadium/scenery.glb`)

The houses, shops, flats, church, works, trees, cars and lamps round the ground are
modelled from scratch by a Blender script. Nothing is downloaded.

1. `.venv/bin/python scenery-kit.py <work-dir> --preview` models every piece and renders
   `<work-dir>/scenery.png`, all of them in a row, to look at.
2. `node build-scenery.mjs <work-dir>` packs them into `scenery.glb`.

A piece is a function in `scenery-kit.py` built from boxes, roofs, panels, cones and
blobs, listed in `PIECES`. Each face has a colour and a zone (fixed, wall tint, roof tint
or window); the game colours the tinted zones per building and lights the windows at
night. To add a piece: write its function, add it to `PIECES` there and to `PIECES` in
`src/render/stadium/town.ts`, then place it in `layoutTown`. Where things stand, how many,
and every colour are in `src/data/tuning/scenery.json`.

## Match-day sound (`public/assets/audio`)

1. Install FFmpeg (with `libmp3lame`) and NumPy.
2. Build: `python3 -I build-audio.py <source-dir>`. It downloads the CC0 Freesound
   recordings it needs into `<source-dir>/audio/` (skipping any already there), then
   cuts, fades, levels and encodes each sound.

The output is mono MP3 (the game pans the kicks itself):

| File | What it holds |
| --- | --- |
| `bed.mp3`, `swell.mp3` | The crowd murmur and the swell for attacks. Both loop without a seam (a crossfade is baked in). |
| `roar-*.mp3`, `ooh-*.mp3`, `groan.mp3`, `boo.mp3` | Crowd reactions to goals, chances, away goals, fouls and cards. |
| `whistle*.mp3` | The referee: one short blast, two for half-time, three for full-time. |
| `kick-*.mp3` | Ball kicks. |

Which sound goes where and how loud is in `src/data/tuning/atmosphere.json`. Before
adding a crowd recording, listen to it (or run it through a speech-to-text model) for
chanted club or player names: none may be audible in the game.

Add any new asset to `CREDITS.md` with its source and licence before committing it.
