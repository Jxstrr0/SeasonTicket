/**
 * Bundle the engine demo (src/demo/engineDemo.ts) into one ES module for the studio site:
 *
 *   npm run engine-demo
 *
 * writes dist-demo/season-ticket-engine.js (git-ignored). Copy it to the site repo
 * (Jxstrr0/Kelbo.Website) as assets/demos/season-ticket-engine.js. The first line of the
 * file names the game version, the engine revision and the commit it was built from, so
 * the site's copy always says which engine it is.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = `${root}dist-demo`;
const version = JSON.parse(readFileSync(`${root}src/data/meta/version.json`, 'utf8')).version;
const rev = JSON.parse(readFileSync(`${root}src/data/tuning/spatial.json`, 'utf8')).engineRev;
let commit = 'unknown';
try { commit = execSync('git rev-parse --short=7 HEAD', { cwd: root }).toString().trim(); } catch { /* not a git checkout */ }

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  build: {
    lib: { entry: `${root}src/demo/engineDemo.ts`, formats: ['es'], fileName: () => 'season-ticket-engine.js' },
    outDir: out,
    emptyOutDir: true,
    copyPublicDir: false,
    minify: true,
    target: 'es2020',
    // Lib mode leaves spaces in an ES module; ask the bundler to squeeze those too.
    rolldownOptions: { output: { minify: true } },
  },
});

const file = `${out}/season-ticket-engine.js`;
const banner = `/* Season Ticket match engine demo, game ${version}, engine revision ${rev}, built from Jxstrr0/SeasonTicket ${commit}. Source: src/demo/engineDemo.ts. Do not edit; rebuild with npm run engine-demo. */\n`;
const code = readFileSync(file, 'utf8');
writeFileSync(file, banner + code);
console.log(`Wrote ${file} (${Math.round((banner.length + code.length) / 1024)} KB)`);
