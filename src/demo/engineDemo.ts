/**
 * Engine demo for the studio site (longlight.games, Season Ticket's game page, "Under the
 * hood"). It plays a real Kestrel Football League match on the real spatial engine
 * (src/sim/spatial) and draws it with the game's own 2D pitch (src/ui/pitch2d.ts), so what
 * a visitor sees is exactly what runs in the game: no recording, no stand-in.
 *
 * The game never imports this file. `npm run engine-demo` bundles it on its own
 * (scripts/engine-demo/build.mjs) into one ES module that the site copies to
 * assets/demos/ and loads only when the visitor taps to watch. The site styles the
 * `engine-demo__*` classes in its own style.css, so the demo follows the site's themes.
 *
 * Everything here is display: it reads engine state and never changes a match rule.
 * Math.random only picks the fixture and the seed; the match itself is the seeded engine.
 */
import { createLeague } from '../sim/league';
import { createSpatial, matchStats, spatialFinished, stepSpatial } from '../sim/spatial/engine';
import { spatialSetupFromLeague } from '../sim/spatial/setup';
import { clockLabel } from '../sim/spatial/systems';
import type { SpatialMatch } from '../sim/spatial/state';
import type { SpatialSetup } from '../sim/spatial/types';
import { matchKits, nameOf, PitchView } from '../ui/pitch2d';

/** Match speeds the visitor can pick (match seconds per real second). */
const SPEEDS = [1, 4, 16, 64] as const;
const START_SPEED = 2; // index into SPEEDS: 16x, a whole match in about six minutes
/** A long gap between frames (tab hidden, phone locked) never fast-forwards the match. */
const MAX_FRAME_S = 0.1;
/** How often the scoreline, stats and meter text refresh, in ms. */
const READOUT_MS = 300;

export interface EngineDemo {
  /** Stop the match and remove the demo from the page. */
  destroy(): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = make('button', `button button--ghost ${cls}`, text);
  b.type = 'button';
  return b;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const grouped = (n: number): string => Math.round(n).toLocaleString('en-CA');
/** A big number rounded to two significant figures (13,657 -> 14,000), for "about" figures. */
const about = (n: number): string => {
  if (n < 100) return grouped(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return grouped(Math.round(n / step) * step);
};

/**
 * Build the demo inside `host` and start a match. The host should be an empty element;
 * the demo takes its full width and sizes its pitch to it.
 */
export function mount(host: HTMLElement): EngineDemo {
  const root = make('div', 'engine-demo');

  const board = make('div', 'engine-demo__board');
  const homeName = make('span', 'engine-demo__team');
  const score = make('strong', 'engine-demo__score');
  const awayName = make('span', 'engine-demo__team engine-demo__team--away');
  const clock = make('span', 'engine-demo__clock');
  board.append(homeName, score, awayName, clock);

  const pitchBox = make('div', 'engine-demo__pitch');
  const canvas = make('canvas');
  canvas.setAttribute('role', 'img');
  pitchBox.append(canvas);

  const stats = make('p', 'engine-demo__stats');

  const controls = make('div', 'engine-demo__controls');
  const playBtn = button('engine-demo__play', 'Pause');
  const speedBtn = button('engine-demo__speed', '');
  const stepsBtn = button('engine-demo__steps', 'Show raw steps');
  stepsBtn.setAttribute('aria-pressed', 'false');
  const newBtn = button('engine-demo__new', 'New match');
  controls.append(playBtn, speedBtn, stepsBtn, newBtn);

  const meter = make('p', 'engine-demo__meter');

  const race = make('div', 'engine-demo__race');
  const raceBtn = button('engine-demo__race-go', 'Play a whole match flat out');
  const raceOut = make('p', 'engine-demo__race-out');
  raceOut.setAttribute('aria-live', 'polite');
  race.append(raceBtn, raceOut);

  // Goals and the final whistle are read out to screen readers; nothing else is.
  const news = make('p', 'engine-demo__news');
  news.setAttribute('aria-live', 'polite');

  root.append(board, pitchBox, stats, controls, meter, race, news);
  host.replaceChildren(root);

  const league = createLeague(Math.floor(Math.random() * 1e9));

  let setup: SpatialSetup;
  let m: SpatialMatch;
  let view: PitchView | null = null;
  let viewMs = 0;
  let speed = START_SPEED;
  let playing = true;
  let onScreen = true;
  let goalsSeen = 0;
  let raf = 0;
  let lastFrame = 0;
  let lastReadout = 0;
  // Engine time against real time, over the last few seconds of play, for the meter.
  let workMs = 0;
  let wallMs = 0;
  let destroyed = false;

  function pickFixture(): [string, string] {
    const teams = league.teams;
    const a = Math.floor(Math.random() * teams.length);
    let b = Math.floor(Math.random() * (teams.length - 1));
    if (b >= a) b += 1;
    return [teams[a].id, teams[b].id];
  }

  function teamName(id: string): string {
    return league.teams.find((t) => t.id === id)?.shortName ?? id;
  }

  function newMatch(): void {
    const [homeId, awayId] = pickFixture();
    setup = spatialSetupFromLeague(league, homeId, awayId);
    m = createSpatial(setup, `demo:${Math.floor(Math.random() * 1e9)}`, 'fine');
    view ??= new PitchView(canvas, setup);
    view.kit = matchKits(setup);
    fit();
    homeName.textContent = teamName(homeId);
    awayName.textContent = teamName(awayId);
    canvas.setAttribute('aria-label', `A live top-down view of ${teamName(homeId)} against ${teamName(awayId)}, played by the match engine`);
    homeName.style.setProperty('--kit', view.kit[0].fill);
    awayName.style.setProperty('--kit', view.kit[1].fill);
    viewMs = 0;
    goalsSeen = 0;
    workMs = 0;
    wallMs = 0;
    news.textContent = '';
    view.savePrev(m);
    setPlaying(true);
    readout();
  }

  function fit(): void {
    view?.fit(pitchBox.clientWidth, pitchBox.clientHeight);
  }

  /** Step the engine to `toMs`, keeping the step before so the drawing can blend. */
  function advance(toMs: number): void {
    const t0 = performance.now();
    while (m.clockMs < toMs) {
      view?.savePrev(m);
      if (!stepSpatial(m)) break;
    }
    workMs += performance.now() - t0;
    viewMs = Math.min(toMs, m.clockMs);
  }

  function readout(): void {
    score.textContent = `${m.score[0]} – ${m.score[1]}`;
    clock.textContent = clockLabel(m);
    const [h, a] = matchStats(m);
    stats.textContent =
      `Possession ${pct(h.possession)} – ${pct(a.possession)} · ` +
      `Shots ${h.shots} – ${a.shots} · ` +
      `Passes ${h.passes} – ${a.passes}`;
    if (wallMs > 500) {
      const share = (workMs / wallMs) * 100;
      const shown = share < 0.1 ? 'under 0.1%' : `${share < 1 ? share.toFixed(1) : Math.round(share)}%`;
      meter.textContent = `Your device is running the engine right now: 22 players, ten steps a match-second, using ${shown} of its time.`;
    } else {
      meter.textContent = 'Your device is running the engine right now: 22 players, ten steps a match-second.';
    }
    speedBtn.textContent = `Speed ${SPEEDS[speed]}×`;
    speedBtn.setAttribute('aria-label', `Match speed ${SPEEDS[speed]} times real time. Tap to change.`);
  }

  function checkGoals(): void {
    if (m.goalLog.length === goalsSeen) return;
    goalsSeen = m.goalLog.length;
    const g = m.goalLog[goalsSeen - 1];
    const scorer = nameOf(m, g.scorer);
    news.textContent = `Goal! ${setup.home.short} ${m.score[0]}–${m.score[1]} ${setup.away.short}, ${scorer}${g.ownGoal ? ' (own goal)' : ''}.`;
    board.classList.remove('is-goal');
    void board.offsetWidth; // restart the flash
    board.classList.add('is-goal');
  }

  function setPlaying(on: boolean): void {
    playing = on && !spatialFinished(m);
    playBtn.textContent = spatialFinished(m) ? 'Full time' : playing ? 'Pause' : 'Play';
    playBtn.disabled = spatialFinished(m);
    wake();
  }

  /** Run frames only while there is something to animate, to spare the battery. */
  function wake(): void {
    if (!raf && !destroyed && onScreen) {
      lastFrame = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  function frame(now: number): void {
    raf = 0;
    if (destroyed) return;
    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, MAX_FRAME_S) : 0;
    lastFrame = now;
    if (playing) {
      advance(viewMs + dt * 1000 * SPEEDS[speed]);
      wallMs += dt * 1000;
      // Keep the meter about the last few seconds.
      if (wallMs > 4000) { workMs *= 0.5; wallMs *= 0.5; }
      checkGoals();
      if (spatialFinished(m)) {
        news.textContent = `Full time: ${setup.home.short} ${m.score[0]}–${m.score[1]} ${setup.away.short}.`;
        setPlaying(false);
        readout();
      }
    }
    view?.draw(m, viewMs);
    if (now - lastReadout >= READOUT_MS) {
      lastReadout = now;
      readout();
    }
    if (playing && onScreen) raf = requestAnimationFrame(frame);
  }

  /** A second match, played start to finish as fast as this device can, then timed. */
  function flatOut(): void {
    raceBtn.disabled = true;
    raceBtn.textContent = 'Playing…';
    raceOut.textContent = '';
    // Let the button repaint before the device is busy for a moment.
    setTimeout(() => {
      if (destroyed) return;
      const [homeId, awayId] = pickFixture();
      const s = spatialSetupFromLeague(league, homeId, awayId);
      const t0 = performance.now();
      const x = createSpatial(s, `flat:${Math.floor(Math.random() * 1e9)}`, 'fine');
      while (stepSpatial(x)) { /* keep stepping */ }
      const ms = Math.max(1, performance.now() - t0);
      const times = x.clockMs / ms;
      const secs = ms < 1000 ? `${(ms / 1000).toFixed(2)} seconds` : `${(ms / 1000).toFixed(1)} seconds`;
      raceOut.textContent =
        `${teamName(homeId)} ${x.score[0]}–${x.score[1]} ${teamName(awayId)}. ` +
        `A full ${Math.round(x.clockMs / 60000)} minutes at full detail, ${grouped(x.steps)} engine steps, ` +
        `in ${secs} on this device: about ${about(times)} times faster than real time.`;
      raceBtn.disabled = false;
      raceBtn.textContent = 'Play another flat out';
    }, 40);
  }

  playBtn.addEventListener('click', () => setPlaying(!playing));
  speedBtn.addEventListener('click', () => {
    speed = (speed + 1) % SPEEDS.length;
    readout();
  });
  // The engine moves everyone ten times a match second; the game draws a smooth curve through
  // those steps. This shows the steps on their own, best seen at 1x.
  stepsBtn.addEventListener('click', () => {
    if (!view) return;
    view.rawSteps = !view.rawSteps;
    stepsBtn.textContent = view.rawSteps ? 'Show smooth motion' : 'Show raw steps';
    stepsBtn.setAttribute('aria-pressed', String(view.rawSteps));
    if (view.rawSteps && speed > 1) {
      speed = 0;
      readout();
    }
    view.draw(m, viewMs);
  });
  newBtn.addEventListener('click', () => newMatch());
  raceBtn.addEventListener('click', () => flatOut());

  const resize = new ResizeObserver(() => {
    fit();
    if (view && m) view.draw(m, viewMs);
  });
  resize.observe(pitchBox);

  // Off screen, the match waits; back on screen, it carries on.
  const seen = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    if (onScreen) wake();
  });
  seen.observe(root);

  newMatch();

  return {
    destroy(): void {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      root.remove();
    },
  };
}
