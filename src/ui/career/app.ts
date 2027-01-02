/**
 * The career controller. It owns the view state, turns taps into calls to the
 * career API (src/sim/career) and the live match (src/game/matchday), saves
 * after every change, and re-renders from pure view functions. No game rules
 * live here: the sim decides everything.
 */
import {
  advanceDeadlineHour,
  answerDeadlineCall,
  closeDeadline,
  openDeadline,
  openEvents,
  C,
  acceptBid,
  acceptSponsor,
  advanceCareer,
  bidForPlayer,
  borrow,
  cancelProject,
  continueToNextSeason,
  createCareer,
  defaultCrest,
  ensureUserSelection,
  fireStaff,
  hireStaff,
  injectCash,
  loanIn,
  offerToClubs,
  orderProject,
  rejectBid,
  releasePlayer,
  renewContract,
  repayDebt,
  resetToCoach,
  sellNamingRights,
  setFormation,
  setStadiumLook,
  setStarter,
  setTactics,
  setTicketPrice,
  signFreeAgent,
  startQueuedNow,
  startUserMatch,
  toggleBench,
  upgradeAcademy,
  liveOf,
  matchLock,
  userTeam,
  type Career,
  type CrestIcon,
  type CrestPattern,
  type CrestShape,
  type MatchMode,
  type StadiumLook,
  type TierId,
  answerEvent,
  setStoryPace,
  fixtureBadge,
  userFixture,
} from '../../sim/career';
import { CLUBS, MATCH_TUNING } from '../../sim/data';
import { seedNumber } from '../../sim/league';
import type { MatchResult, Position, StaffRole, Tactics } from '../../sim/types';
import { STAFF_ROLES } from '../../sim/types';
import { coachInCharge, isBreak, liveSubstitute, liveTactics, playToEnd, setCoachInCharge, stepLive, stepLiveView, userSide } from '../../game/matchday';
import { LiveHost } from './liveHost';
import { Match3D, type PlayerCard, type ThreeChoice } from './match3d';
import { ratingSoFar } from '../../sim/match/ratings';
import { personOf, type SpatialSetup } from '../../sim/spatial/types';
import { buildStadiumSnapshot } from './stadiumSnapshot';
import { setTitleBackdrop } from './titleBackdrop';
import { findMatch } from '../model';
import { SaveError, backupSavedCareer, decodeSave, encodeSave, hasBackup, loadCareer, saveCareer, savedMark, swapBackup } from '../../game/save';
import { createMatchRunner, type MatchRunner } from '../../game/matchRunner';
import { WeekPlayer } from '../../game/week';
import { renderWeekRun, weekRunCount } from '../views/career/weekRun';
import { parseSeed, randomSeed } from '../app';
import { renderCareerTitle } from '../views/career/title';
import { loadBackupSummary, storeBackupSummary, storeTitleSummary } from './titleSummary';
import { MATCH_MODES, renderCrestPreview, renderNewCareer } from '../views/career/newCareer';
import { careerWeekLabel, renderHub } from '../views/career/hub';
import { renderLive } from '../views/career/live';
import { renderReplayScreen } from '../views/career/replay';
import { replayOf, standingText } from '../views/career/home';
import { renderReview } from '../views/career/review';
import { renderDeadline } from '../views/career/deadline';
import { renderCloud, renderGameOver, renderSaveCode, type CloudView } from '../views/career/saves';
import { renderHelp, renderTip } from '../views/career/help';
import { renderContact, renderWhatsNew } from '../views/career/contact';
import { renderCredits } from '../views/career/credits';
import { openCareerPassport, syncPassport } from './passport';
import { renderSettings, type SavesView } from '../views/career/settings';
import { buildReport, deviceSummary } from './report';
import { checkStorage, deliverBackupFile, lastBackupText, loadLastBackup, needsBackupReminder, noteBackup, readBackupFile, requestPersist, storageLine, storageState } from './saveSafety';
import { hasCrashed, setCrashOnTitle, setCrashWhere, showCrash, titleIsSafeMode } from './crash';
import { copyText } from '../clipboard';
import { goalBuzz } from './goalFeel';
import { GUIDE_MS, GUIDE_TEXT_MS, guideStep, type GuideStep } from './liveGuide';
import { loadTips, markSeen, nextTip, onScreenOf, storeTips, tipCandidates, tipsPaused, type TipId } from './tips';
import { isQualitySetting, storeQuality, type QualityTier } from '../../render/quality';
import type { HotspotId, OfficePick } from '../../render/office/types';
import { OfficeHost } from './officeHost';
import { StadiumHost } from './stadiumHost';
import { ReplayHost } from './replayHost';
import { Atmosphere, nightMatch } from './atmosphere';
import atmosphereTuning from '../../data/tuning/atmosphere.json';
import type { StadiumPart } from '../../render/stadium/types';
import { audioHub, type Bus, type Mix } from '../../render/audio/hub';
import { UiSounds } from '../../render/audio/uiSounds';
import { OfficeAudio } from '../../render/audio/officeAudio';
import { cuesFor, type CueState } from './uiSound';
import { Cloud, ago, showCloudCode } from './cloud';
import { ON_ITCH } from '../onItch';
import { STORAGE_KEY } from '../../game/save';
import { officeVisitor } from './office';
import { HUB_TABS, LIVE_SPEEDS, MARKET_PAGE, PITCH_SPEEDS, STADIUM_PICKS, initialUi, storeHighlights, storeLiveFull, storeLivePitch, storeMatch3d, storeShowFps, storeMix, storeRadio, type HubTab, type LeagueTab, type LivePanel, type MarketView, type NewCareerDraft, type Screen, type StadiumPick, type UiState, type WeekRun } from './state';
import { checkSupporter, onSupporter } from './supporter';
import { setAnalytics, track } from './analytics';
import { frameSeen, framesRest, stretchSmooth } from './smooth';
import { safeColor } from '../html';
import { reducedMotion } from '../../render/reducedMotion';
import { MAX_TRIES, dailyKey, dailyNumber, resultOf, rescueTry, scoreFor, type Rescue } from '../../game/daily';
import { dailyStreak, finishDay, loadDaily, resultWord, shareText, startDay } from './daily';

type Result = { ok: boolean; message: string };

const MARKET_VIEWS: readonly MarketView[] = ['scout', 'free', 'bids'];
const LEAGUE_TABS: readonly LeagueTab[] = ['table', 'results', 'playoffs'];
const LIVE_PANELS: readonly LivePanel[] = ['none', 'subs', 'tactics'];
/** A long gap between screen frames (tab hidden, phone locked) never plays the match on. */
const PITCH_MAX_FRAME_S = 0.1;
/** How long a break (half-time) lasts with the head coach in charge, in real ms. */
/** Taps closer together than this count as one (a double tap fires two clicks). */
const CONFIRM_GAP_MS = 450;
/** Taps that answer something or move the clock on, where the next thing to answer appears under the finger. */
const STEP_ACTIONS = new Set(['next-week', 'event-choice', 'deadline-hour', 'deadline-call', 'live-play', 'live-pause', 'live-panel']);
/** The text match waits this long at most for a finger or mouse button to come up: a minute drawn under it would swap the button and lose the click. */
const PRESS_MS = 1000;
/** Boxes in the page that scroll by themselves, each with a name of its own (aria-label). */
const SCROLL_BOXES = '.menu-sheet, .career-tabs, .lf-drawer';
const BREAK_MS = atmosphereTuning.break.coachS * 1000;
const POSITIONS: readonly Position[] = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'];
const DIAL_KEYS = ['mentality', 'pressing', 'defensiveLine', 'width', 'tempo', 'directness', 'timeWasting'] as const;
const TAKER_KEYS = ['penalties', 'freeKicks', 'corners'] as const;

/** Whether a tap landed inside `box`. */
function inBox(box: DOMRect | null, e: MouseEvent): boolean {
  return !!box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Read through a call so TypeScript does not keep the phase narrowed across advanceCareer. */
function phaseOf(career: Career): Career['phase'] {
  return career.phase;
}

function isTier(value: string | undefined): value is TierId {
  return !!value && (C.tiers.order as string[]).includes(value);
}

function isMode(value: string | undefined): value is MatchMode {
  return MATCH_MODES.some((m) => m.id === value);
}

/** A whole number of thousands from a "$k" field, or NaN. */
function thousandsField(form: HTMLFormElement, name: string): number {
  const raw = (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
  const n = Number(raw);
  return raw.trim() === '' || !Number.isFinite(n) ? NaN : Math.round(n * 1000);
}

function numberField(form: HTMLFormElement, name: string): number {
  const raw = (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  const n = Number(raw);
  return raw.trim() === '' ? NaN : n;
}

function newDraft(): NewCareerDraft {
  const order = C.tiers.order as TierId[];
  const tier = order[Math.min(1, order.length - 1)];
  const colors = { primary: '#223355', secondary: '#ffffff' };
  return {
    step: 'club',
    tier,
    teamId: null,
    branding: { name: '', shortName: '', city: '', abbr: '', ...colors },
    crest: defaultCrest(colors, ''),
    homegrown: true,
    matchMode: 'full',
    seed: randomSeed(),
  };
}

/** The user's result in this week's results, for the flash line. */
function userResultText(career: Career, results: readonly MatchResult[]): string | null {
  const r = results.find((m) => m.homeId === career.userTeamId || m.awayId === career.userTeamId);
  if (!r) return null;
  const teams = career.season.league.teams;
  const name = (id: string): string => teams.find((t) => t.id === id)?.shortName ?? id;
  const pens = r.shootout ? ` (${r.shootout.home}-${r.shootout.away} pens)` : '';
  const line = `${name(r.homeId)} ${r.homeScore}-${r.awayScore} ${name(r.awayId)}${pens}`;
  // In the league, say where that leaves the club: the table is the last tab, off a phone's screen.
  const standing = standingText(career);
  return standing ? `${line}. You are ${standing}.` : line;
}

/** A pre-season week has no result to show, so this says it was played and what came of it. */
function preseasonText(career: Career): string {
  if (career.phase !== 'preseason') return 'Pre-season is over. Round 1 is next: tap Match day when you are ready.';
  const left = C.calendar.preseasonWeeks - career.preseasonWeek + 1;
  const next = `${left} week${left === 1 ? '' : 's'} until round 1.`;
  const calls = openDeadline(career)?.calls.filter((c) => c.status === 'open').length ?? 0;
  if (openDeadline(career)) return `${next} It's deadline day${calls ? `, with ${calls} call${calls === 1 ? '' : 's'} on hold` : ''}: go to Home to answer the phones.`;
  return openEvents(career).length ? `${next} Someone is waiting to see you on Home.` : next;
}

/** Where each object in the office leads. */
const HOTSPOT_TABS: Record<Exclude<HotspotId, 'radio'>, HubTab> = {
  laptop: 'money',
  phone: 'market',
  tv: 'news',
  window: 'stadium',
  cabinet: 'club',
  whiteboard: 'lineup',
  clipboard: 'squad',
  door: 'inbox',
};

/** Screens opened over another one; Back returns to where the player came from. */
const INFO_SCREENS: readonly Screen[] = ['help', 'contact', 'whatsNew', 'credits'];

export class CareerApp {
  private ui: UiState = initialUi();
  private career: Career | null = null;
  /** Bumped to stop a running sim or live loop. */
  private runToken = 0;
  private liveTimer: number | null = null;
  private liveRaf = 0;
  /** The engine's clock at a break (half-time) that play has not come back on from yet. */
  private breakAt: number | null = null;
  /** The 3D match, shared by the live screen and the replay so a match uses one WebGL context. */
  private readonly match3d = new Match3D((text) => {
    this.ui.match3dFailed = true;
    this.ui.flash = { kind: 'error', text };
    this.render();
  });
  /** The crowd's sound and the commentary ticker, shared like the 3D view. */
  private readonly atmosphere = new Atmosphere();
  private readonly uiSounds = new UiSounds();
  /** Where Back on the Settings screen goes. */
  private settingsFrom: Screen = 'title';
  private readonly officeAudio = new OfficeAudio();
  /** What was on screen at the last render, for the menus' sounds. */
  private cues: CueState | null = null;
  private readonly pitch = new LiveHost(this.match3d, this.atmosphere);
  /** Set after one failed save so the warning shows once. */
  private saveWarned = false;
  /** A decoded save code waiting for "Replace and load" (Stage 7.8). */
  private pendingImport: Career | null = null;
  /** The last backup made on this device (code copied, file saved, code loaded), for the reminder. */
  private lastBackup = loadLastBackup();
  /** True while the Saves screen was opened from the in-career menu, so Back returns to it. */
  private savesFromMenu = false;
  /**
   * Cloud backup (./cloud.ts): off until the owner switches it on. Sends the stored ST1: save code
   * once the game goes quiet, never during a week or a live match. Its settings and cloud code
   * are the per-device key `seasonticket.cloud`, never part of the save.
   */
  private readonly cloud = new Cloud({
    url: 'https://saves.longlight.games/v1/seasonticket/',
    key: 'seasonticket.cloud',
    backup: () => {
      try {
        return localStorage.getItem(STORAGE_KEY);
      } catch {
        return null;
      }
    },
    busy: () => this.weeks.playing || !!this.career?.liveMatch,
    changed: () => this.showCloud(),
    // The itch.io copy keeps no cloud code: every itch game shares one storage area (./cloud.ts).
    restoreOnly: ON_ITCH,
  });
  /** A cloud copy being loaded: once its career is in, this phone backs up to the same cloud code. */
  private pendingCloud: { code: string; savedAt: number; backup: string } | null = null;
  /** The hub has said once this visit that cloud backup is waiting for a pick. */
  private cloudTold = false;
  /** The backup reminder shows at most once per visit. */
  private nudged = false;
  /** When a confirm button was armed, and the last form sent: see CONFIRM_GAP_MS. */
  private armedAt = 0;
  private lastForm = { name: '', at: 0 };
  /** When a story answer or the deadline clock last moved: the second tap of a double tap must not answer what replaced it. */
  private lastStepAt = 0;
  /** When a button went down, until it comes up: see PRESS_MS. */
  private pressedAt = -Infinity;
  /** When a tip card last closed: the rest of a double tap must not land on what was under it. */
  private tipClosedAt = -Infinity;
  /** Where the tip that just closed was: only a tap there can be the tail of a double tap. */
  private tipBox: DOMRect | null = null;
  private guideTimer: number | null = null;
  /** First-time tips seen on this device, and the one showing now. */
  private tips = loadTips();
  private tipShown: TipId | null = null;
  /** The 3D office sits behind the menus; the menus render into uiLayer. */
  private readonly uiLayer: HTMLElement;
  private readonly officeLayer: HTMLElement;
  private readonly office: OfficeHost;
  private readonly stadium: StadiumHost;
  private readonly replay = new ReplayHost(this.match3d, this.atmosphere);
  /** Set when a pick should also turn the 3D stadium's camera to face it. */
  private stadiumFocus = false;
  private runner: MatchRunner | null = null;
  /** Plays the weeks' matches in the background workers (17.8). */
  /** The mark of the saved career as this tab last read or wrote it (see `behind`). */
  private savedSeen: string | null = null;
  private readonly weeks = new WeekPlayer(() => (this.runner ??= createMatchRunner(2)));
  private warmTimer: number | null = null;
  /** Rescue the match is being set up (the day's fixtures tried a few at a time). */
  private dailyBusy = false;

  constructor(private readonly root: HTMLElement) {
    this.atmosphere.onGoal = (side) => {
      if (side === 0) this.match3d.celebrate();
      const live = this.ui.screen === 'live' ? this.career?.liveMatch : null;
      if (!this.career || !live) return;
      const ours = (side === 0) === (userSide(this.career, live) === 'home');
      this.ui.live.score = this.pitch.score;
      this.render();
      this.pitch.goal(side, ours);
      if (!this.ui.mix.muted) goalBuzz(ours);
    };
    const officeLayer = document.createElement('div');
    officeLayer.id = 'office-layer';
    this.officeLayer = officeLayer;
    this.uiLayer = document.createElement('div');
    this.uiLayer.id = 'ui-layer';
    root.replaceChildren(officeLayer, this.uiLayer);
    this.office = new OfficeHost(
      officeLayer,
      (p) => this.onOfficePick(p),
      (text) => {
        this.ui.inOffice = false;
        this.ui.flash = { kind: 'error', text };
        this.render();
      },
    );
    this.stadium = new StadiumHost(
      (part) => this.onStadiumPick(part),
      (text) => {
        this.ui.stadium3dFailed = true;
        this.ui.flash = { kind: 'error', text };
        this.render();
      },
    );
    this.loadStored(titleIsSafeMode());
    setCrashWhere(() => this.where());
    setCrashOnTitle(() => this.ui.screen === 'title');
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('pointerdown', () => (this.pressedAt = performance.now()));
    // The click comes right after the button is up: let it land first.
    for (const up of ['pointerup', 'pointercancel']) window.addEventListener(up, () => window.setTimeout(() => (this.pressedAt = -Infinity), 0));
    // Turning the phone changes how tall the top bar is.
    window.addEventListener('resize', () => {
      this.measureTopBar();
      this.syncOffice();
    });
    root.addEventListener('submit', (e) => this.onSubmit(e));
    root.addEventListener('input', (e) => this.onDraft(e));
    root.addEventListener('change', (e) => this.onChange(e));
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      // Without the pitch a match runs on a timer, which goes on out of sight: it waits, paused, for the owner to come back (1.18.6.0).
      if (hidden && this.ui.live.running && !this.ui.live.pitch) {
        this.livePause();
        this.render();
      }
      // A tab still on the title is not playing the career: it has nothing new to keep (1.2.5.0).
      if (hidden && this.ui.screen !== 'title') this.save();
      // Back in view: if another tab has played on since, carry on from its save.
      if (!hidden) this.catchUp();
      audioHub.sleep(hidden);
    });
    audioHub.setMix(this.ui.mix);
    this.render();
    // Longlight Supporter perks (./supporter.ts): draw again when the answer changes.
    onSupporter(() => this.render());
    void checkSupporter();
    // A save that can't be read must never go up over the good copy.
    if (this.career) this.cloud.resume();
  }

  // -------------------------------------------------------------------------
  // Saving and rendering
  // -------------------------------------------------------------------------

  /**
   * Reads the saved career. `safe` is the load after a crash on the title screen: the saved
   * career is left where it is and not opened, so the title can be used (1.2.6.0).
   */
  private loadStored(safe = false): void {
    try {
      if (safe && savedMark() !== null) {
        this.career = null;
        this.ui.title.error =
          'The game stopped on the title screen last time, so the saved career was not opened. It is still stored on this device: reload to try it again. Starting a new career or loading a save code keeps it as the backup.';
      } else {
        const career = loadCareer();
        // A dry run of what the title screen draws from the career. A save that can't get through it is
        // treated as unreadable here, where there is a message, and not later, where there was a dead end.
        if (career) {
          userTeam(career).name.trim();
          buildStadiumSnapshot(career);
        }
        this.career = career;
        this.ui.title.error = null;
      }
    } catch (err) {
      this.career = null;
      this.ui.title.error = err instanceof SaveError ? err.message : `The saved career could not be read: ${errorText(err)}`;
    }
    this.savedSeen = savedMark();
    this.refreshSummary();
    this.ui.title.hasBackup = hasBackup();
    this.ui.title.backup = this.ui.title.hasBackup ? loadBackupSummary() : null;
  }

  /** True when another tab has saved the career since this tab last read or wrote it. */
  private behind(): boolean {
    const now = savedMark();
    // No save at all (storage was cleared, or is blocked) is not a newer save: this tab's copy is the one to keep.
    return now !== null && now !== this.savedSeen;
  }

  /**
   * Two tabs share one saved career. When the other tab has saved since, this tab's copy is the
   * older one and must never be written over the newer (1.2.5.0). It takes up the newer save and
   * steps back to the title, where Continue carries on from it.
   */
  private catchUp(): void {
    // During Rescue the match the saved career isn't in memory; leaving it reads the newest save anyway.
    if (this.ui.daily || this.dailyBusy) return;
    if (!this.behind() || this.weeks.playing || hasCrashed()) return;
    // Half way through setting up a new career: keep the form. Starting it puts the saved career aside first.
    if (this.ui.screen === 'new' && this.ui.draft) return this.loadStored();
    this.stopLoops();
    this.loadStored();
    // A code waiting for "Replace and load" named the older save: ask again.
    this.pendingImport = null;
    this.ui = { ...initialUi(), title: { ...this.ui.title, confirm: null } };
    this.show('title');
  }

  /** Puts the saved career aside before a code or a new career replaces it, even one this version can't read. */
  private backupCurrent(): void {
    // What follows replaces the saved career on purpose, whichever tab wrote it last.
    this.savedSeen = savedMark();
    const saved = this.ui.title.saved;
    if (!backupSavedCareer()) return;
    storeBackupSummary(saved);
    this.ui.title.backup = saved;
    this.ui.title.hasBackup = true;
  }

  private restoreBackup(): void {
    const putAside = this.ui.title.saved;
    this.stopLoops();
    this.pendingImport = null;
    this.ui.title.confirm = null;
    if (!swapBackup()) {
      this.ui.title.error = 'The backup could not be brought back. It may be damaged, or this browser would not save.';
      return this.show('title');
    }
    this.loadStored();
    void requestPersist();
    storeBackupSummary(putAside);
    // The Continue card now names the career that came back.
    this.ui.title.backup = putAside;
    this.ui.title.hasBackup = hasBackup();
    this.show('title');
  }

  private refreshSummary(): void {
    const c = this.career;
    this.ui.title.saved = c ? { club: userTeam(c).name, season: c.season.league.season, crest: c.crest } : null;
    storeTitleSummary(this.ui.title.saved);
  }

  private save(): void {
    // Rescue the match plays on a throwaway career: nothing of it is ever kept (src/game/daily.ts).
    if (this.ui.daily) return;
    // Half way through a week the career is not in a state to keep; it saves once settled.
    if (!this.career || this.weeks.playing) return;
    // After a crash the career in memory may be half way through what broke: keep the last good save.
    if (hasCrashed()) return;
    // Another tab has saved since this one last did: its save is the newer one, so leave it be and catch up
    // (after whatever called this has finished).
    if (this.behind()) {
      window.setTimeout(() => this.catchUp(), 0);
      return;
    }
    const ok = saveCareer(this.career);
    if (ok) this.savedSeen = savedMark();
    // The Longlight Passport stamp follows every save (a per-device key, never part of the save).
    if (ok) syncPassport(this.career);
    if (ok) this.refreshSummary();
    // Now there is a career worth keeping: ask the browser not to clear it (once per page load).
    if (ok) void requestPersist();
    // Cloud backup, when switched on: a copy goes up once the game goes quiet.
    if (ok) this.cloud.soon();
    if (!ok && !this.saveWarned) {
      this.saveWarned = true;
      this.ui.flash = { kind: 'error', text: 'This browser would not save the game. Use Menu → Saves to keep your progress.' };
    }
  }

  private render(): void {
    this.dailyCheck();
    this.syncGuide();
    this.ui.tipsOn = !this.tips.off;
    this.armBackupNudge();
    const html = this.view() + (this.ui.weekRun ? renderWeekRun(this.ui.weekRun) : '');
    const tip = this.pickTip(html);
    const scrolled = this.innerScroll();
    this.uiLayer.innerHTML = tip ? html + renderTip(tip) : html;
    this.restoreScroll(scrolled);
    // Room under the page for the tip card, so it never sits on top of the last button.
    const tipH = tip ? Math.ceil(this.uiLayer.querySelector('.tip-card')?.getBoundingClientRect().height ?? 0) : 0;
    document.documentElement.style.setProperty('--tip-h', `${tipH}px`);
    this.measureTopBar();
    this.syncOffice();
    this.syncStadium();
    this.syncTitle();
    this.syncReplay();
    this.syncPitch();
    this.syncSound();
    this.syncUiSound(html);
    this.syncFullscreen();
    this.scheduleWarm();
  }

  /** Where the boxes that scroll by themselves are, by name: every render makes them new, back at the start (1.18.6.0). */
  private innerScroll(): Map<string, { top: number; left: number; tab?: string }> {
    const out = new Map<string, { top: number; left: number; tab?: string }>();
    for (const box of this.uiLayer.querySelectorAll<HTMLElement>(SCROLL_BOXES)) {
      out.set(box.getAttribute('aria-label') ?? '', { top: box.scrollTop, left: box.scrollLeft, tab: box.querySelector('.tab.active')?.textContent ?? undefined });
    }
    return out;
  }

  /** Puts them back where they were, and brings a tab that was just opened into view in its bar. */
  private restoreScroll(was: ReturnType<CareerApp['innerScroll']>): void {
    for (const box of this.uiLayer.querySelectorAll<HTMLElement>(SCROLL_BOXES)) {
      const old = was.get(box.getAttribute('aria-label') ?? '');
      if (old) box.scrollTo(old.left, old.top);
      const tab = box.querySelector('.tab.active');
      if (!tab || (old && old.tab === tab.textContent)) continue;
      const [t, b] = [tab.getBoundingClientRect(), box.getBoundingClientRect()];
      if (t.left < b.left || t.right > b.right) box.scrollLeft += t.left + t.width / 2 - (b.left + b.width / 2);
    }
  }

  /**
   * Shows the quiet "keep a backup" note on the hub, at most once per visit, when a career with
   * real progress has no recent backup here. Only at a calm moment: never during a week, a
   * match, a story scene, an open menu, a message or a tip.
   */
  private armBackupNudge(): void {
    const { ui, career } = this;
    if (this.nudged || !career || ui.screen !== 'hub' || ui.weekRun || this.weeks.playing) return;
    if (ui.flash || ui.menuOpen || ui.sceneId || this.tipShown || matchLock(career)) return;
    if (!needsBackupReminder(career, this.lastBackup)) return;
    this.nudged = true;
    ui.backupNudge = true;
  }

  /** Remembers a backup of the career, and asks the browser to keep the storage. */
  private noteBackedUp(career: Career | null = this.career): void {
    if (career) {
      noteBackup(career.seed);
      this.lastBackup = loadLastBackup() ?? { at: Date.now(), seed: career.seed };
    }
    this.ui.backupNudge = false;
    void requestPersist().then(() => this.showStorageLine());
  }

  /** Fills the storage line on the save-code screen in place (a re-render would drop the code's selection). */
  private showStorageLine(): void {
    const el = this.root.querySelector<HTMLElement>('[data-storage-line]');
    if (!el) return;
    const text = storageLine(storageState());
    el.textContent = text;
    el.hidden = !text;
    const last = this.root.querySelector<HTMLElement>('[data-last-backup]');
    const when = this.career ? lastBackupText(this.career, this.lastBackup) : null;
    if (last && when) last.textContent = `Last backup on this device: ${when}.`;
  }

  /** The first-time tip for what is on screen, if one is still unseen. */
  private pickTip(html: string): TipId | null {
    if (tipsPaused(this.ui)) return null;
    const next = nextTip(this.tips, tipCandidates(this.ui, !!this.career, onScreenOf(html)));
    // A tip that was showing and has gone (the owner moved on) counts as seen.
    if (this.tipShown && this.tipShown !== next) {
      markSeen(this.tips, this.tipShown);
      storeTips(this.tips);
    }
    this.tipShown = next;
    return next;
  }

  private closeTip(off: boolean): void {
    if (this.tipShown) markSeen(this.tips, this.tipShown);
    if (off) this.tips.off = true;
    storeTips(this.tips);
    this.tipShown = null;
    this.tipClosedAt = performance.now();
    this.tipBox = this.uiLayer.querySelector('.tip-card')?.getBoundingClientRect() ?? null;
    this.render();
  }

  /**
   * The first-match guide (liveGuide.ts): starts on the first match the owner runs without the
   * head coach, moves on as each step is done, and stops play once so a change can be made.
   */
  private syncGuide(): void {
    const { career } = this;
    const { live } = this.ui;
    const state = this.ui.screen === 'live' ? career?.liveMatch : null;
    if (!career || !state) {
      // Off to the office half way: it starts over on the way back in.
      this.setGuide(null);
      live.guided = false;
      live.score = null;
      return;
    }
    const open = !state.finished && state.period !== 'shootout' && career.delegation.matchMode === 'full' && !coachInCharge(career);
    if (!live.guide) {
      if (open && !live.running && !this.tips.off && !this.tips.seen.includes('live')) {
        live.guided = true;
        this.setGuide('play');
      }
      return;
    }
    const next = guideStep(live.guide, { running: live.running, open });
    if (next) this.setGuide(next);
    else this.endGuide();
  }

  private setGuide(step: GuideStep | null): void {
    const { live } = this.ui;
    if (step === live.guide) return;
    live.guide = step;
    if (this.guideTimer !== null) window.clearTimeout(this.guideTimer);
    this.guideTimer = null;
    const ms = step ? GUIDE_MS[step] : undefined;
    if (ms === undefined) return;
    this.guideTimer = window.setTimeout(() => {
      this.guideTimer = null;
      if (step === 'watch') this.livePause();
      else this.endGuide();
      this.save();
      this.render();
    }, step === 'watch' && !live.pitch ? GUIDE_TEXT_MS : ms);
  }

  /** Done, skipped, or nothing left to change: not shown again on this device. */
  private endGuide(): void {
    this.setGuide(null);
    markSeen(this.tips, 'live');
    storeTips(this.tips);
  }

  /** The browser's own full screen goes with the full-screen match and nothing else. */
  private syncFullscreen(): void {
    const { ui } = this;
    const want = ui.screen === 'live' && ui.live.full && ui.live.pitch && !!this.career?.liveMatch;
    if (!want && typeof document !== 'undefined' && document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
  }

  /** Moves the live match's 2D pitch into the live screen (if it is showing). */
  private syncPitch(): void {
    const { ui, career } = this;
    let m = null;
    let three: ThreeChoice | null = null;
    if (career?.liveMatch && ui.screen === 'live' && ui.live.pitch) {
      try {
        m = liveOf(career)?.m ?? null;
      } catch {
        m = null;
      }
      const setup = career.liveMatch.setup;
      three = { ...this.matchChoice(setup.homeId, setup.attendanceShare, nightMatch(setup.matchId, setup.playoff)), side: setup.homeId === career.userTeamId ? 0 : 1, card: (who) => this.liveCard(who) };
      this.pitch.sync(this.uiLayer, m, setup.matchId, three);
      return;
    }
    this.pitch.sync(this.uiLayer, m);
  }

  /**
   * Sound plays on the live and replay screens only. The pitch and replay hosts start it for
   * their match; the text-only live screen has no host, so it is started here.
   */
  private syncSound(): void {
    const { ui, career } = this;
    const live = ui.screen === 'live' && !!career?.liveMatch;
    // A derby's crowd is louder and sings more.
    const fixture = live ? career?.liveMatch?.setup : career && ui.screen === 'replay' && ui.replayId ? findMatch(career.season, ui.replayId) : null;
    if (career && fixture) {
      const badge = fixtureBadge(career, fixture);
      this.atmosphere.sound.setRivalry(badge);
      // The announcer is the home club's: his welcome, and the occasion he names.
      const id = 'matchId' in fixture ? fixture.matchId : fixture.id;
      const stage = findMatch(career.season, id)?.stage ?? 'league';
      this.atmosphere.pa.setOccasion({ homeId: fixture.homeId, stage, derby: badge === 'derby', intro: live });
    }
    if (live && !ui.live.pitch) {
      const m = career ? liveOf(career)?.m : null;
      if (m) this.atmosphere.attach(null, m);
      return;
    }
    if (!live && ui.screen !== 'replay') this.atmosphere.stop();
  }

  /** The menus' knocks, rings, pages and cameras for what just appeared, and the war room's clock. */
  private syncUiSound(html: string): void {
    const { ui, career } = this;
    const hub = !!career && ui.screen === 'hub';
    const day = career ? openDeadline(career) : null;
    const on = onScreenOf(html);
    const next: CueState = {
      visitor: on.event || (hub && ui.inOffice && !!career && officeVisitor(career) !== null),
      press: on.press,
      bids: career?.incomingBids.length ?? 0,
      calls: day ? day.calls.filter((c) => c.status === 'open').length : 0,
      news: hub && !ui.inOffice && ui.tab === 'news',
      review: !!career && ui.screen === 'review',
      trophy: !!career && (career.season.championId === career.userTeamId || career.season.shieldWinnerId === career.userTeamId),
      gameOver: ui.screen === 'gameOver',
    };
    // A week playing brings its offers in a rush; one ring at the end is enough.
    if (!this.weeks.playing) {
      for (const cue of cuesFor(this.cues, next)) {
        if (cue === 'cameras') this.uiSounds.cameras();
        else this.uiSounds.play(cue);
      }
      this.cues = next;
    }
    this.uiSounds.ticking(ui.screen === 'deadline' && !!day);
  }

  /** The card for a player tapped in the live 3D match: how he is doing so far. */
  private liveCard(who: number): PlayerCard | null {
    const career = this.career;
    const state = career?.liveMatch;
    const live = career ? liveOf(career) : null;
    if (!career || !state || !live) return null;
    const id = personOf(live.m.setup, who)?.id;
    const p = id ? career.season.league.players[id] : undefined;
    if (!id || !p) return null;
    const home = state.home.playerStats[id] || state.home.onPitch.includes(id);
    const S = home ? state.home : state.away;
    const stats = S.playerStats[id];
    const notes: string[] = [];
    if (stats?.goals) notes.push(stats.goals === 1 ? 'Scored' : `${stats.goals} goals`);
    if (stats?.assists) notes.push(stats.assists === 1 ? 'An assist' : `${stats.assists} assists`);
    if (S.sentOff.includes(id)) notes.push('Sent off');
    else if ((S.yellows[id] ?? 0) > 0) notes.push('Booked');
    if (state.injuries.some((i) => i.playerId === id)) notes.push('Hurt');
    const mine = (home ? state.setup.homeId : state.setup.awayId) === career.userTeamId;
    const canSub = mine && !state.finished && state.period !== 'shootout' && S.subsUsed < MATCH_TUNING.squad.maxSubs && S.onPitch.includes(id);
    return {
      name: `${p.firstName} ${p.lastName}`,
      detail: `${p.position} · ${p.overall}`,
      energy: S.onPitch.includes(id) ? (S.fatigue[id] ?? 1) : null,
      rating: stats ? ratingSoFar(state, live.ctx, id) : null,
      notes: notes.join(' · '),
      subId: canSub ? id : undefined,
    };
  }

  /** The card for a player tapped in a replay: his rating for the whole match. */
  private replayCard(setup: SpatialSetup, matchId: string, who: number): PlayerCard | null {
    const career = this.career;
    const sp = personOf(setup, who);
    if (!career || !sp) return null;
    const p = career.season.league.players[sp.id];
    const stats = findMatch(career.season, matchId)?.result?.playerStats[sp.id] ?? (career.lastUserMatch?.matchId === matchId ? career.lastUserMatch.playerStats[sp.id] : undefined);
    const notes: string[] = [];
    if (stats?.goals) notes.push(stats.goals === 1 ? 'Scored' : `${stats.goals} goals`);
    if (stats?.assists) notes.push(stats.assists === 1 ? 'An assist' : `${stats.assists} assists`);
    if (stats?.redCards) notes.push('Sent off');
    else if (stats?.yellowCards) notes.push('Booked');
    return {
      name: p ? `${p.firstName} ${p.lastName}` : sp.name,
      detail: `${sp.position}${p ? ` · ${p.overall}` : ''}`,
      energy: null,
      rating: stats ? stats.rating : null,
      notes: notes.join(' · '),
    };
  }

  /** What the 3D match should show for a match at `homeId`'s ground. */
  private matchChoice(homeId: string, crowd: number | undefined, night: boolean): Omit<ThreeChoice, 'side'> {
    const { ui } = this;
    const career = this.career as Career;
    const ok = ui.quality !== 'off' && !ui.match3dFailed && !!career.stadiums[homeId];
    return {
      want: ok && ui.match3d,
      highlights: ui.highlights,
      tier: ok && ui.quality !== 'off' ? ui.quality : null,
      ground: () => buildStadiumSnapshot(career, undefined, homeId, crowd),
      night,
    };
  }

  /** Moves the 2D replay into its screen (if it is showing), or stops it. */
  private syncReplay(): void {
    const { ui, career } = this;
    const replay = career && ui.screen === 'replay' && ui.replayId ? replayOf(career, ui.replayId) : null;
    if (!career || !replay || !ui.replayId) return this.replay.sync(this.uiLayer, null);
    const fixture = findMatch(career.season, ui.replayId);
    const home = fixture?.homeId ?? career.season.league.teams.find((t) => t.name === replay.record.setup.home.name)?.id ?? '';
    const id = ui.replayId;
    const setup = replay.record.setup;
    const side = (fixture ? fixture.awayId === career.userTeamId : setup.away.name === userTeam(career).name) ? 1 : 0;
    this.replay.sync(this.uiLayer, replay, id, { ...this.matchChoice(home, fixture?.result?.attendanceShare ?? setup.crowd, nightMatch(id, !!setup.extraTime)), side, card: (who) => this.replayCard(setup, id, who) });
  }

  /** Once the screen is idle, start the coming week's matches in the workers. */
  private scheduleWarm(): void {
    const career = this.career;
    // Rescue the match is one match: the rest of its week is never played.
    if (this.ui.daily) return;
    if (!career || career.phase !== 'season' || this.weeks.playing || this.warmTimer !== null) return;
    this.warmTimer = window.setTimeout(() => {
      this.warmTimer = null;
      if (this.career === career && !this.weeks.playing) this.weeks.warm(career);
    }, 400);
  }

  /** Moves the 3D stadium into the Stadium tab (if it is showing) and keeps it current. */
  private syncStadium(): void {
    const { ui } = this;
    const focus = this.stadiumFocus;
    this.stadiumFocus = false;
    this.stadium.sync(this.uiLayer, this.career, ui.quality === 'off' ? null : ui.quality, ui.stadiumPick, focus);
  }

  /**
   * The top bar's height changes with the screen and the club name. The
   * stadium's sticky ground and the message toast sit just under it.
   */
  private measureTopBar(): void {
    const bar = this.uiLayer.querySelector<HTMLElement>('.topbar');
    if (bar) document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`);
    // On an upright phone the tabs are pinned to the bottom: what else sits down there moves up by their height.
    document.documentElement.style.setProperty('--tabs-h', `${this.pinnedTabs()}px`);
  }

  /** How tall the tabs are while they are pinned to the bottom of an upright phone, else 0. */
  private pinnedTabs(): number {
    const tabs = this.uiLayer.querySelector<HTMLElement>('.career-tabs');
    return tabs && getComputedStyle(tabs).position === 'fixed' ? tabs.offsetHeight : 0;
  }

  /** A tap on the 3D stadium picks that part, like the chips do. */
  private onStadiumPick(part: StadiumPart): void {
    if (this.weeks.playing) return;
    this.ui.stadiumPick = part;
    this.render();
    this.revealPicked();
  }

  /**
   * The options for the part you tapped sit below the ground (one column) or
   * below its numbers (two columns), often off screen; bring them up so the tap
   * visibly does something. In two columns the ground stays pinned meanwhile.
   */
  private revealPicked(what = '.st-picked'): void {
    const panel = this.uiLayer.querySelector<HTMLElement>(what);
    if (!panel) return;
    if (panel.getBoundingClientRect().top > window.innerHeight * 0.6) {
      const smooth = !reducedMotion();
      panel.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }

  /** Your ground at dusk behind the title screen (a still picture when graphics are Off). */
  private syncTitle(): void {
    const { ui, career } = this;
    const on = ui.screen === 'title' || (ui.screen === 'new' && !ui.draft);
    let ground: ReturnType<typeof buildStadiumSnapshot> | null = null;
    try {
      ground = on && career ? buildStadiumSnapshot(career) : null;
    } catch {
      // The ground could not be read from this career: the title keeps its plain backdrop.
      ground = null;
    }
    setTitleBackdrop(on, on ? this.officeTier() : null, ground);
  }

  /** The tier the office runs at, or null when the plain menus are on. */
  private officeTier(): QualityTier | null {
    const q = this.ui.quality;
    return q === 'off' || this.office.failed ? null : q;
  }

  /** Where the hub lands: the office when 3D is on, else the Home tab. */
  private goHome(): void {
    this.ui.tab = 'home';
    this.ui.inOffice = this.officeTier() !== null;
  }

  private syncOffice(): void {
    const { ui, career } = this;
    if (ui.inOffice && !this.officeTier()) ui.inOffice = false;
    const on = !!career && ui.screen === 'hub' && ui.inOffice;
    if (on) {
      // The room fills what the top bar and tabs leave free, so no label hides under them.
      const above = this.uiLayer.querySelector(this.pinnedTabs() ? '.topbar' : '.career-tabs');
      this.officeLayer.style.top = above ? `${Math.round(above.getBoundingClientRect().bottom)}px` : '0';
    }
    this.office.sync(on ? career : null, on ? this.officeTier() : null, this.ui.radio);
    // The crowd drifts in through the window on a home match week.
    const f = on && career && career.phase !== 'preseason' ? userFixture(career) : null;
    this.officeAudio.set(on, !!f && f.homeId === career?.userTeamId, this.ui.radio);
  }

  private onOfficePick(p: OfficePick): void {
    if (!this.career || this.ui.screen !== 'hub' || this.weeks.playing) return;
    // The tail of a double tap on a visitor's card or a tip that just closed.
    if (performance.now() - Math.max(this.lastStepAt, this.tipClosedAt) < CONFIRM_GAP_MS) return;
    this.ui.flash = null;
    if (p.kind === 'mail') {
      const mail = this.career.inbox.find((m) => m.id === p.id);
      const ev = mail?.eventRef ? this.career.story.events.find((e) => e.id === mail.eventRef && e.answer === null) : undefined;
      if (ev && mail) {
        // The visitor's scene opens over the office.
        mail.read = true;
        this.ui.sceneId = ev.id;
        this.save();
        return this.render();
      }
      return this.openMail(p.id);
    }
    if (p.id === 'radio') {
      this.ui.radio = !this.ui.radio;
      storeRadio(this.ui.radio);
      // A muted game has nothing to play the radio through.
      if (this.ui.radio && this.ui.mix.muted) this.ui.flash = { kind: 'ok', text: 'The radio is on, but sound is muted. Turn sound on in the menu.' };
      return this.render();
    }
    // The TV is the paper; the phone is the fan feed unless a bid is waiting.
    if (p.id === 'tv') {
      this.ui.newsView = 'paper';
      this.ui.newsEdition = null;
    }
    // On deadline day the phone is the war room.
    if (p.id === 'phone' && this.career && openDeadline(this.career)) return this.show('deadline');
    if (p.id === 'phone' && this.career && this.career.incomingBids.length === 0) {
      this.ui.newsView = 'feed';
      return this.showTab('news');
    }
    this.showTab(HOTSPOT_TABS[p.id]);
  }

  private view(): string {
    const { ui, career } = this;
    switch (ui.screen) {
      case 'title':
        return renderCareerTitle(ui.title, this.savesView().places, this.dailyTitle());
      case 'new':
        return ui.draft ? renderNewCareer(ui.draft) : renderCareerTitle(ui.title, this.savesView().places);
      case 'saveCode':
        return renderSaveCode(
          ui,
          {
            storage: storageLine(storageState()),
            lastBackup: career ? lastBackupText(career, this.lastBackup) : null,
          },
          this.cloudView(),
          this.savesFromMenu ? '‹ Menu' : ui.returnTo === 'settings' ? '‹ Settings' : 'Back',
        );
      case 'gameOver':
        return renderGameOver(career);
      case 'help':
        return renderHelp();
      case 'contact':
        return this.renderContactScreen();
      case 'whatsNew':
        return renderWhatsNew();
      case 'credits':
        return renderCredits();
      case 'settings':
        return renderSettings(ui, this.savesView());
      default:
        break;
    }
    if (!career) return renderCareerTitle(ui.title, this.savesView().places);
    if (ui.screen === 'live') return renderLive(career, ui);
    if (ui.screen === 'replay') return renderReplayScreen(career, ui);
    if (ui.screen === 'review') return renderReview(career);
    if (ui.screen === 'deadline') return renderDeadline(career, ui);
    return renderHub(career, ui, this.savesView());
  }

  private show(screen: UiState['screen']): void {
    this.ui.screen = screen;
    this.ui.menuOpen = false;
    // Leaving the title drops a code still waiting for "Replace and load".
    if (screen !== 'title') {
      this.pendingImport = null;
      this.ui.title.confirm = null;
      this.ui.title.saves = false;
    }
    this.render();
    window.scrollTo(0, 0);
  }

  private flashResult(r: Result): void {
    this.ui.flash = { kind: r.ok ? 'ok' : 'error', text: r.message };
  }

  /** Sends the owner to the review or game-over screen when the career has moved on. */
  private followPhase(): boolean {
    const c = this.career;
    if (!c) return false;
    const phase = phaseOf(c);
    if (phase === 'review') {
      this.stopLoops();
      this.show('review');
      return true;
    }
    if (phase === 'gameOver') {
      this.stopLoops();
      this.show('gameOver');
      return true;
    }
    return false;
  }

  /** A new sound mix: kept for this device, and heard straight away. */
  private setMix(mix: Mix, keep = true): void {
    this.ui.mix = mix;
    if (keep) storeMix(mix);
    audioHub.setMix(mix);
    // This runs inside a tap or a slider's move, so the sound can start now.
    audioHub.unlock();
    this.atmosphere.sound.refresh();
    this.officeAudio.refresh();
  }

  /** A sound slider moved or was let go. */
  private slideMix(el: HTMLInputElement, keep: boolean): void {
    const bus = el.dataset.bus as Bus | undefined;
    if (bus !== 'crowd' && bus !== 'effects' && bus !== 'music' && bus !== 'voice') return;
    const v = Number(el.value) / 100;
    if (!Number.isFinite(v)) return;
    this.setMix({ ...this.ui.mix, [bus]: v }, keep);
  }

  private stopLoops(): void {
    this.runToken += 1;
    this.ui.simming = false;
    this.ui.live.running = false;
    if (this.liveTimer !== null) {
      window.clearTimeout(this.liveTimer);
      this.liveTimer = null;
    }
    cancelAnimationFrame(this.liveRaf);
    this.liveRaf = 0;
    this.atmosphere.pause();
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private onClick(e: MouseEvent): void {
    // Phones only let sound start inside a tap.
    audioHub.unlock();
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-action]') : null;
    if (!target || (target instanceof HTMLButtonElement && target.disabled)) return;
    this.uiSounds.play('tap');
    const action = target.dataset.action ?? '';
    const d = target.dataset;
    // While a week plays only "Stop" counts (it stops after this week).
    if (this.weeks.playing && action !== 'stop-sim') return;
    if (performance.now() - this.tipClosedAt < CONFIRM_GAP_MS && inBox(this.tipBox, e)) return;
    if (d.confirm === '1') {
      const key = `${action}:${d.id ?? ''}`;
      if (this.ui.pendingConfirm !== key) {
        this.ui.pendingConfirm = key;
        this.armedAt = performance.now();
        this.render();
        return;
      }
      // A quick double tap fires two clicks: the second must not confirm the first.
      if (performance.now() - this.armedAt < CONFIRM_GAP_MS) return;
    }
    if (STEP_ACTIONS.has(action)) {
      const now = performance.now();
      if (now - this.lastStepAt < CONFIRM_GAP_MS) return;
      this.lastStepAt = now;
    }
    this.ui.pendingConfirm = null;
    if (action !== 'dismiss-flash' && action !== 'menu') this.ui.flash = null;
    try {
      this.handleAction(action, d);
    } catch (err) {
      showCrash(err);
    }
  }

  private handleAction(action: string, d: DOMStringMap): void {
    const { ui } = this;
    // Screens without a career.
    switch (action) {
      case 'daily-start':
        return this.dailyStart();
      case 'daily-leave':
        return this.dailyLeave();
      case 'daily-again':
        return this.dailyAgain();
      case 'daily-share':
        return void this.dailyShare();
      case 'continue':
        // Another tab may have played on while this one sat on the title: carry on from the newest save.
        if (this.behind()) this.loadStored();
        if (!this.career) return this.render();
        track('game_started', { how: 'continue', first: false });
        this.goHome();
        if (!this.followPhase()) this.show('hub');
        this.tellCloudPaused();
        return;
      case 'import-confirm': {
        const pending = this.pendingImport;
        // A double tap on "Load code" must not also press the button that takes its place.
        if (!pending || performance.now() - this.armedAt < CONFIRM_GAP_MS) return;
        return this.loadImported(pending);
      }
      case 'import-cancel':
        this.pendingImport = null;
        this.pendingCloud = null;
        ui.title.confirm = null;
        return this.render();
      case 'restore-backup':
        return this.restoreBackup();
      case 'new-career':
        this.stopLoops();
        ui.draft = newDraft();
        return this.show('new');
      case 'to-title':
        this.save();
        this.stopLoops();
        this.refreshSummary();
        return this.show('title');
      case 'pick-tier':
        if (ui.draft && isTier(d.tier)) ui.draft.tier = d.tier;
        return this.render();
      case 'pick-club':
        return this.pickClub(d.team);
      case 'back-to-clubs':
        if (ui.draft) ui.draft.step = 'club';
        return this.show('new');
      case 'pick-mode':
        if (ui.draft && isMode(d.mode)) ui.draft.matchMode = d.mode;
        return this.render();
      case 'll-colours':
        // A Longlight Supporter's quick colour pair (new club screen): fills both colour fields.
        if (ui.draft) {
          const primary = safeColor(d.primary, ui.draft.branding.primary);
          const secondary = safeColor(d.secondary, ui.draft.branding.secondary);
          ui.draft.branding.primary = ui.draft.crest.primary = primary;
          ui.draft.branding.secondary = ui.draft.crest.secondary = secondary;
        }
        return this.render();
      case 'copy-code':
        return this.copyCode();
      case 'cloud-on':
      case 'cloud-off':
        return this.cloud.setOn(action === 'cloud-on');
      case 'cloud-now':
        return this.cloud.now();
      case 'cloud-get':
        return this.getOtherCloud();
      case 'cloud-keep':
        return this.cloud.keepThis();
      case 'cloud-copy':
        return this.copyCloudCode();
      case 'download-code':
        return this.downloadCode();
      case 'load-file':
        // Opens the phone's file picker; the chosen file arrives in onChange ('backup-file').
        this.root.querySelector<HTMLInputElement>('#backup-file')?.click();
        return;
      case 'dismiss-nudge':
        ui.backupNudge = false;
        return this.render();
      case 'back':
        // Settings returns to where it was opened; a page opened from Settings returns to it.
        if (ui.screen === 'settings') return this.show(this.settingsFrom);
        // The Saves screen opened from the in-career menu goes back to the menu.
        if (ui.screen === 'saveCode' && this.savesFromMenu && this.career) {
          this.savesFromMenu = false;
          this.show(ui.returnTo);
          ui.menuOpen = true;
          return this.render();
        }
        if (ui.returnTo === 'settings') return this.show('settings');
        return this.show(this.career ? ui.returnTo : 'title');
      case 'fold':
        // One fold open at a time in Settings and the menu; tapping the open one closes it.
        ui.fold = ui.fold === d.fold ? null : (d.fold ?? null);
        this.render();
        // Closing a long fold above can leave the one just opened off the screen.
        this.root.querySelector('.mfold.open')?.scrollIntoView({ block: 'nearest' });
        return;
      case 'title-saves':
      case 'title-saves-close':
        // The title's own Saves page: load a code, a file or the cloud copy, or bring back the backup.
        ui.title.saves = action === 'title-saves';
        this.render();
        window.scrollTo(0, 0);
        return;
      case 'settings':
        if (ui.screen !== 'settings') this.settingsFrom = INFO_SCREENS.includes(ui.screen) ? 'title' : ui.screen;
        return this.show('settings');
      case 'set-analytics':
        // Play counts (analytics.ts): a device setting, never part of the save.
        setAnalytics(d.on === '1');
        return this.render();
      case 'set-quality':
        // A device setting: works on the title screen too, with no career or 3D scene open.
        if (!isQualitySetting(d.quality)) return;
        ui.quality = d.quality;
        storeQuality(d.quality);
        this.office.reset();
        this.stadium.reset();
        this.match3d.reset();
        ui.stadium3dFailed = false;
        ui.match3dFailed = false;
        // Turning 3D on (or changing tier) in a career shows the office straight away.
        ui.inOffice = !!this.career && d.quality !== 'off';
        return this.render();
      case 'dismiss-flash':
        ui.flash = null;
        return this.render();
      case 'tip-ok':
        return this.closeTip(false);
      case 'tips-off':
        return this.closeTip(true);
      case 'tips-reset':
        this.tips = { off: false, seen: [] };
        storeTips(this.tips);
        this.tipShown = null;
        ui.menuOpen = false;
        ui.flash = { kind: 'ok', text: 'Tips will show again as you go.' };
        return this.render();
      case 'passport': {
        // Straight from the tap: a browser only opens a new tab from one.
        const problem = openCareerPassport(this.career);
        if (problem) {
          ui.flash = { kind: 'error', text: problem };
          return this.render();
        }
        return;
      }
      case 'help':
      case 'contact':
      case 'whats-new':
      case 'credits': {
        const screen = action === 'whats-new' ? 'whatsNew' : action;
        if (!INFO_SCREENS.includes(ui.screen)) ui.returnTo = ui.screen;
        if (screen === 'contact') this.save();
        return this.show(screen);
      }
      case 'contact-copy':
        return this.copyReport();
    }

    const career = this.career;
    if (!career) return;
    switch (action) {
      // Hub frame
      case 'tab':
        return this.showTab(d.tab);
      case 'menu':
        ui.menuOpen = !ui.menuOpen;
        return this.render();
      case 'office':
        ui.inOffice = this.officeTier() !== null;
        ui.menuOpen = false;
        return this.render();
      case 'live-sound':
        this.setMix({ ...this.ui.mix, muted: !this.ui.mix.muted });
        return this.render();
      case 'set-mode':
        if (isMode(d.mode)) career.delegation.matchMode = d.mode;
        break;
      case 'save-code':
        this.save();
        ui.saveCode = encodeSave(career);
        // From a row of the Saves card in the menu, Back returns to the menu (1.6.0.0).
        this.savesFromMenu = ui.menuOpen;
        ui.returnTo = ui.screen === 'saveCode' ? 'hub' : ui.screen;
        ui.backupNudge = false;
        this.show('saveCode');
        if (d.part === 'cloud') this.root.querySelector('[data-cloud]')?.scrollIntoView({ block: 'start' });
        void checkStorage().then(() => this.showStorageLine());
        return;
      case 'next-week':
        void this.nextWeek();
        return;
      case 'sim-end':
        void this.simToEnd();
        return;
      case 'stop-sim':
        this.stopLoops();
        if (ui.weekRun) ui.weekRun.toEnd = false;
        break;
      case 'review':
        return this.show('review');
      case 'game-over':
        return this.show('gameOver');
      case 'to-hub':
        this.goHome();
        return this.show('hub');
      case 'start-offseason':
        continueToNextSeason(career);
        this.goHome();
        ui.resultsWeek = null;
        ui.flash = { kind: 'ok', text: `Season ${career.season.league.season} pre-season. The transfer window is open.` };
        this.save();
        return this.show('hub');

      // Home and inbox
      case 'open-report':
        ui.reportOpen = true;
        ui.showAllEvents = false;
        this.render();
        return window.scrollTo(0, 0);
      case 'open-mail':
        return this.openMail(d.id);
      case 'event-choice': {
        if (!d.id || !d.choice) return;
        const res = answerEvent(career, d.id, d.choice === 'staff' ? null : d.choice);
        // A press conference stays on screen until the last question is answered.
        if (career.story.events.find((e) => e.id === d.id)?.answer !== null) {
          ui.sceneId = null;
          ui.flash = { kind: res.ok ? 'ok' : 'error', text: res.text };
        } else if (!res.ok) ui.flash = { kind: 'error', text: res.text };
        break;
      }
      case 'close-scene':
        ui.sceneId = null;
        break;

      // Deadline day
      case 'war-room':
        return this.show('deadline');
      case 'deadline-hour':
        advanceDeadlineHour(career);
        break;
      case 'deadline-call': {
        if (!d.id || (d.choice !== 'yes' && d.choice !== 'more' && d.choice !== 'no')) return;
        const res = answerDeadlineCall(career, d.id, d.choice);
        if (res.message) ui.flash = { kind: res.ok ? 'ok' : 'error', text: res.message };
        break;
      }
      case 'deadline-staff':
        closeDeadline(career);
        ui.flash = { kind: 'ok', text: 'The staff saw the day out. The window has shut.' };
        break;
      case 'set-pace':
        if (d.pace === 'calm' || d.pace === 'normal' || d.pace === 'busy') setStoryPace(career, d.pace);
        break;
      case 'read-all':
        for (const m of career.inbox) m.read = true;
        break;

      // Squad
      case 'player':
        ui.squadPlayerId = d.id || null;
        this.render();
        return window.scrollTo(0, 0);
      case 'release-player':
        if (d.id) this.flashResult(releasePlayer(career, d.id));
        ui.squadPlayerId = null;
        break;
      case 'offer-player':
        if (d.id) this.flashResult(offerToClubs(career, d.id));
        break;

      // Lineup and tactics (shared with the live screen)
      case 'set-formation':
        if (!d.id) return;
        if (ui.screen === 'live') this.flashLive(liveTactics(career, { formationId: d.id }));
        else setFormation(career, d.id);
        break;
      case 'set-dial':
        return this.setDial(d.key, Number(d.value));
      case 'slot': {
        const n = Number(d.slot);
        ui.lineupSlot = d.slot === '' || d.slot === undefined || !Number.isInteger(n) ? null : n;
        this.render();
        return this.revealPicked('.picker');
      }
      case 'pick-starter':
        if (ui.lineupSlot !== null && d.id) {
          career.delegation.autoLineup = false;
          setStarter(career, ui.lineupSlot, d.id);
        }
        ui.lineupSlot = null;
        break;
      case 'bench-toggle':
        if (d.id) {
          career.delegation.autoLineup = false;
          toggleBench(career, d.id);
        }
        break;
      case 'take-lineup':
        career.delegation.autoLineup = false;
        ensureUserSelection(career);
        ui.flash = { kind: 'ok', text: 'You pick the team now. The coach will only fill gaps for injuries and bans.' };
        break;
      case 'reset-lineup':
        resetToCoach(career);
        ui.flash = { kind: 'ok', text: 'The head coach has picked the lineup and tactics.' };
        break;

      // Market
      case 'market-view':
        if (MARKET_VIEWS.includes(d.view as MarketView)) ui.marketView = d.view as MarketView;
        ui.marketPlayerId = null;
        ui.marketLimit = MARKET_PAGE;
        return this.render();
      case 'market-pos':
        ui.marketPos = d.pos === 'all' ? 'all' : POSITIONS.includes(d.pos as Position) ? (d.pos as Position) : 'all';
        ui.marketLimit = MARKET_PAGE;
        return this.render();
      case 'market-more':
        ui.marketLimit += MARKET_PAGE;
        return this.render();
      case 'market-player':
        ui.marketPlayerId = d.id || null;
        this.render();
        return window.scrollTo(0, 0);
      case 'loan-in':
        if (d.id) this.flashResult(loanIn(career, d.id, Number(d.share)));
        break;
      case 'accept-bid':
        if (d.id) this.flashResult(acceptBid(career, d.id));
        break;
      case 'reject-bid':
        if (d.id) rejectBid(career, d.id);
        ui.flash = { kind: 'ok', text: 'Bid turned down.' };
        break;

      // Club
      case 'accept-sponsor':
        this.flashResult(acceptSponsor(career, Number(d.index)));
        break;
      case 'sell-naming':
        this.flashResult(sellNamingRights(career));
        break;
      case 'upgrade-academy':
        this.flashResult(upgradeAcademy(career));
        break;
      case 'hire-staff':
        if (d.id) this.flashResult(hireStaff(career, d.id));
        ui.staffRole = null;
        break;
      case 'fire-staff':
        if (d.id) this.flashResult(fireStaff(career, d.id));
        break;
      case 'staff-role':
        ui.staffRole = STAFF_ROLES.includes(d.role as StaffRole) ? (d.role as StaffRole) : null;
        return this.render();

      // Stadium
      case 'order-project': {
        const [key, when] = (d.id ?? '').split('|');
        if (key) {
          const r = orderProject(career, key, when === 'summer' ? 'summer' : 'now');
          this.flashResult(r);
          // The builders' hammer, for a stand or project ordered.
          if (r.ok) this.uiSounds.play('build');
        }
        break;
      }
      case 'cancel-project':
        if (d.id) this.flashResult(cancelProject(career, d.id));
        break;
      case 'start-project-now':
        if (d.id) this.flashResult(startQueuedNow(career, d.id));
        break;
      case 'stadium-pick':
        if (STADIUM_PICKS.includes(d.part as StadiumPick)) {
          ui.stadiumPick = d.part as StadiumPick;
          this.stadiumFocus = true;
        }
        return this.render();
      case 'stadium-view':
        if (d.view === 'model' || d.view === 'plan') ui.stadiumView = d.view;
        return this.render();
      case 'stadium-look':
        if (d.key) this.flashResult(setStadiumLook(career, { [d.key]: d.value } as Partial<StadiumLook>));
        break;

      // News
      case 'news-view':
        if (d.view === 'paper' || d.view === 'feed') ui.newsView = d.view;
        return this.render();
      case 'news-edition': {
        const n = Number(d.week);
        if (d.week && Number.isInteger(n)) ui.newsEdition = n;
        return this.render();
      }

      // League
      case 'league-tab':
        if (LEAGUE_TABS.includes(d.tab as LeagueTab)) ui.leagueTab = d.tab as LeagueTab;
        ui.openMatchId = null;
        return this.render();
      case 'week': {
        const n = Number(d.week);
        if (d.week && Number.isInteger(n)) ui.resultsWeek = n;
        return this.render();
      }
      case 'open-match':
        if (!d.match) return;
        ui.openMatchId = d.match;
        ui.showAllEvents = false;
        // The season review has no feed of its own: the League tab shows the match.
        if (ui.screen === 'review') {
          ui.tab = 'league';
          return this.show('hub');
        }
        this.render();
        return window.scrollTo(0, 0);
      case 'watch-2d':
        if (!d.id || !replayOf(career, d.id)) return;
        ui.replayId = d.id;
        return this.show('replay');
      case 'close-replay':
        ui.replayId = null;
        return this.show('hub');
      case 'close-match':
        if (ui.tab === 'home') ui.reportOpen = false;
        else ui.openMatchId = null;
        return this.render();
      case 'toggle-events':
        ui.showAllEvents = !ui.showAllEvents;
        return this.render();

      // Match day
      case 'match-day':
        return this.matchDay();
      case 'live-play':
        return this.livePlay();
      case 'live-pause':
        this.livePause();
        break;
      case 'live-speed': {
        const ms = Number(d.ms);
        if (LIVE_SPEEDS.some((s) => s.ms === ms)) ui.live.speed = ms;
        return this.render();
      }
      case 'live-pitch-speed': {
        const x = Number(d.x);
        if (PITCH_SPEEDS.some((s) => s.x === x)) ui.live.pitchSpeed = x;
        return this.render();
      }
      case 'live-full': {
        ui.live.full = !ui.live.full;
        storeLiveFull(ui.live.full);
        // Phones that allow it also drop the browser's bars (iPhone Safari does not; the layout fills the page either way).
        if (ui.live.full && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
        return this.render();
      }
      case 'match-3d': {
        ui.match3d = !ui.match3d;
        storeMatch3d(ui.match3d);
        return this.render();
      }
      case 'match-highlights': {
        ui.highlights = !ui.highlights;
        storeHighlights(ui.highlights);
        return this.render();
      }
      case 'live-pitch': {
        const running = ui.live.running;
        this.livePause();
        ui.live.pitch = !ui.live.pitch;
        storeLivePitch(ui.live.pitch);
        this.save();
        this.render();
        if (running) this.livePlay();
        return;
      }
      case 'live-coach':
        setCoachInCharge(career, !coachInCharge(career));
        ui.flash = { kind: 'ok', text: coachInCharge(career) ? 'The head coach is making the calls.' : 'You are back in charge.' };
        break;
      case 'guide-skip':
        this.endGuide();
        return this.render();
      case 'live-skip':
        this.livePause();
        playToEnd(career);
        this.pitch.jumped();
        ui.live.pause = null;
        ui.live.panel = 'none';
        break;
      case 'live-leave':
        if (ui.daily) return this.dailyLeave();
        this.livePause();
        ui.tab = 'home';
        this.save();
        return this.show('hub');
      case 'live-panel': {
        const panel = LIVE_PANELS.includes(d.panel as LivePanel) ? (d.panel as LivePanel) : 'none';
        ui.live.panel = panel;
        ui.live.subOut = null;
        if (panel !== 'none') this.livePause();
        return this.render();
      }
      case 'live-sub-out':
        ui.live.subOut = d.id || null;
        return this.render();
      case 'live-sub-pick':
        // "Take him off" on a player's card in the 3D view: straight to choosing who comes on.
        ui.live.panel = 'subs';
        ui.live.subOut = d.id || null;
        this.livePause();
        this.render();
        this.uiLayer.querySelector('.sub-grid')?.scrollIntoView({ block: 'nearest' });
        return;
      case 'live-sub-in':
        if (ui.live.subOut && d.id) {
          this.flashLive(liveSubstitute(career, ui.live.subOut, d.id));
          ui.live.subOut = null;
        }
        break;
      case 'live-toggle-events':
        ui.live.showAll = !ui.live.showAll;
        return this.render();
      case 'live-continue':
        if (ui.daily) return this.dailyLeave();
        void this.liveContinue();
        return;
      default:
        return;
    }
    this.save();
    this.render();
  }

  private onSubmit(e: Event): void {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || !form.dataset.form) return;
    e.preventDefault();
    if (this.weeks.playing) return;
    // The forms stay on screen after a submit, so a double tap would send the same one twice.
    const now = performance.now();
    if (form.dataset.form === this.lastForm.name && now - this.lastForm.at < CONFIRM_GAP_MS) return;
    this.lastForm = { name: form.dataset.form, at: now };
    this.ui.pendingConfirm = null;
    this.ui.flash = null;
    try {
      this.handleForm(form.dataset.form, form);
    } catch (err) {
      showCrash(err);
    }
  }

  private handleForm(name: string, form: HTMLFormElement): void {
    if (name === 'import') return this.importCode(form);
    if (name === 'cloud-import') return void this.importCloud(form);
    if (name === 'start-career') return this.startCareer();
    const career = this.career;
    if (!career) return;
    const id = form.dataset.id ?? '';
    switch (name) {
      case 'renew':
        this.flashResult(renewContract(career, id, numberField(form, 'years')));
        break;
      case 'bid': {
        const fee = thousandsField(form, 'fee');
        if (!Number.isFinite(fee) || fee < 0) {
          this.ui.flash = { kind: 'error', text: 'Enter a fee in thousands, such as 750.' };
          break;
        }
        const r = bidForPlayer(career, id, fee, numberField(form, 'years'));
        this.flashResult(r);
        if (r.ok) this.ui.marketPlayerId = null;
        break;
      }
      case 'sign-free': {
        const r = signFreeAgent(career, id, numberField(form, 'years'));
        this.flashResult(r);
        if (r.ok) this.ui.marketPlayerId = null;
        break;
      }
      case 'ticket': {
        const price = numberField(form, 'price');
        if (!Number.isFinite(price)) {
          this.ui.flash = { kind: 'error', text: 'Enter a ticket price, such as 25.' };
          break;
        }
        this.flashResult(setTicketPrice(career, price));
        break;
      }
      case 'inject':
      case 'repay':
      case 'borrow': {
        const amount = thousandsField(form, 'amount');
        if (!Number.isFinite(amount) || amount <= 0) {
          this.ui.flash = { kind: 'error', text: 'Enter an amount in thousands, such as 500.' };
          break;
        }
        const r = name === 'inject' ? injectCash(career, amount) : name === 'repay' ? repayDebt(career, id, amount) : borrow(career, id, amount);
        this.flashResult(r);
        break;
      }
      default:
        return;
    }
    this.save();
    this.render();
  }

  /** Select and checkbox changes on the lineup, tactics and menu. */
  private onChange(e: Event): void {
    const el = e.target;
    if (el instanceof HTMLElement && el.dataset.draft) return this.onDraft(e);
    if (el instanceof HTMLInputElement && el.dataset.change === 'backup-file') return this.loadBackupFile(el);
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) || this.weeks.playing) return;
    const kind = el.dataset.change;
    if (kind === 'mix-level') return this.slideMix(el as HTMLInputElement, true);
    if (kind === 'mix-on') {
      // Device settings, like the frame rate.
      this.setMix({ ...this.ui.mix, muted: !(el as HTMLInputElement).checked });
      return this.render();
    }
    if (kind === 'radio-on') {
      this.ui.radio = (el as HTMLInputElement).checked;
      storeRadio(this.ui.radio);
      return this.syncOffice();
    }
    if (kind === 'tips-on') {
      // A device setting, like the frame rate.
      this.tips.off = !(el as HTMLInputElement).checked;
      storeTips(this.tips);
      return;
    }
    if (kind === 'show-fps') {
      // A device setting, not part of the career.
      this.ui.showFps = (el as HTMLInputElement).checked;
      storeShowFps(this.ui.showFps);
      this.match3d.showFps(this.ui.showFps);
      return;
    }
    const career = this.career;
    if (!kind || !career) return;
    const live = this.ui.screen === 'live';
    const apply = (patch: Partial<Tactics>): void => {
      if (live) this.flashLive(liveTactics(career, patch));
      else setTactics(career, patch);
    };
    switch (kind) {
      case 'auto-lineup':
        career.delegation.autoLineup = (el as HTMLInputElement).checked;
        if (career.delegation.autoLineup) resetToCoach(career);
        else ensureUserSelection(career);
        break;
      case 'counter':
        apply({ counterAttack: (el as HTMLInputElement).checked });
        break;
      case 'taker': {
        const key = el.dataset.key;
        if (!TAKER_KEYS.includes(key as (typeof TAKER_KEYS)[number])) return;
        apply({ setPieceTakers: { [key as string]: el.value || null } as unknown as Tactics['setPieceTakers'] });
        break;
      }
      case 'man-mark':
        apply({ manMarkTarget: el.value || null });
        break;
      default:
        return;
    }
    this.save();
    this.render();
  }

  /** New-career fields: update the draft and the crest preview without a full re-render, so the keyboard stays up. */
  private onDraft(e: Event): void {
    const el = e.target;
    // A sound slider is heard as it moves; it is kept when let go.
    if (el instanceof HTMLInputElement && el.dataset.change === 'mix-level') return this.slideMix(el, false);
    const draft = this.ui.draft;
    if (!draft || !(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    const key = el.dataset.draft;
    if (!key) return;
    const b = draft.branding;
    const c = draft.crest;
    const value = el.value;
    switch (key) {
      case 'name':
      case 'shortName':
      case 'city':
        b[key] = value;
        break;
      case 'abbr': {
        const abbr = value.toUpperCase().slice(0, 3);
        if (c.initials === b.abbr) {
          c.initials = abbr;
          const field = el.closest('form, main, section')?.querySelector<HTMLInputElement>('[data-draft="initials"]');
          if (field) field.value = abbr;
        }
        b.abbr = abbr;
        break;
      }
      case 'primary':
        b.primary = value;
        c.primary = value;
        break;
      case 'secondary':
        b.secondary = value;
        c.secondary = value;
        break;
      case 'shape':
        c.shape = value as CrestShape;
        break;
      case 'pattern':
        c.pattern = value as CrestPattern;
        break;
      case 'icon':
        c.icon = value as CrestIcon;
        break;
      case 'initials':
        c.initials = value.toUpperCase().slice(0, 3);
        break;
      case 'homegrown':
        draft.homegrown = (el as HTMLInputElement).checked;
        break;
      case 'seed':
        draft.seed = value;
        break;
      default:
        return;
    }
    const preview = this.root.querySelector('#crest-preview');
    if (preview) preview.innerHTML = renderCrestPreview(draft);
  }

  // -------------------------------------------------------------------------
  // New career and save codes
  // -------------------------------------------------------------------------

  private pickClub(teamId: string | undefined): void {
    const draft = this.ui.draft;
    const club = CLUBS.find((c) => c.id === teamId);
    if (!draft || !club) return;
    draft.teamId = club.id;
    draft.step = 'brand';
    draft.branding = {
      name: club.name,
      shortName: club.shortName,
      city: club.city,
      abbr: club.abbr,
      primary: club.colors.primary,
      secondary: club.colors.secondary,
    };
    draft.crest = defaultCrest(club.colors, club.abbr);
    this.show('new');
  }

  private startCareer(): void {
    const draft = this.ui.draft;
    if (!draft || !draft.teamId) return;
    // For play counts: was there a career on this phone before this one?
    const first = !this.career;
    const b = draft.branding;
    const seedText = draft.seed.trim() || randomSeed();
    let career: Career;
    try {
      career = createCareer({
        seed: seedNumber(parseSeed(seedText)),
        teamId: draft.teamId,
        tier: draft.tier,
        homegrownRule: draft.homegrown,
        branding: {
          name: b.name,
          shortName: b.shortName,
          city: b.city,
          abbr: b.abbr,
          colors: { primary: b.primary, secondary: b.secondary },
        },
        crest: { ...draft.crest, initials: draft.crest.initials.trim() || b.abbr },
        matchMode: draft.matchMode,
        preseasonWeeks: C.calendar.firstPreseasonWeeks,
      });
    } catch (err) {
      this.ui.flash = null;
      this.ui.title.error = `Could not start the career: ${errorText(err)}`;
      return this.show('title');
    }
    this.stopLoops();
    this.career = career;
    this.saveWarned = false;
    this.ui = { ...initialUi(), screen: 'hub', title: this.ui.title };
    this.goHome();
    this.ui.title.error = null;
    this.ui.flash = { kind: 'ok', text: `Welcome to ${userTeam(career).name}. Round 1 is ${C.calendar.firstPreseasonWeeks} weeks away, and the transfer window is open.` };
    track('game_started', { how: 'new', first });
    this.backupCurrent();
    this.save();
    this.refreshSummary();
    this.show('hub');
  }

  private importCode(form: HTMLFormElement): void {
    const code = (form.elements.namedItem('code') as HTMLTextAreaElement | null)?.value ?? '';
    this.ui.title.importText = code;
    this.pendingCloud = null;
    this.importText(code);
  }

  /** Load from the cloud: fetch the copy kept under a cloud code, then the same check and confirm as a pasted code. */
  private async importCloud(form: HTMLFormElement): Promise<void> {
    const text = (form.elements.namedItem('cloud') as HTMLInputElement | null)?.value ?? '';
    this.ui.title.cloudText = text;
    this.pendingCloud = null;
    const found = await this.cloud.find(text);
    if (this.ui.screen !== 'title') return;
    if (!found.ok) {
      this.ui.title.error = found.reason;
      return this.showTitleError();
    }
    this.pendingCloud = { code: text, savedAt: found.savedAt, backup: found.backup };
    // Someone else's data until decodeSave and its checks pass, like any pasted code.
    this.importText(found.backup);
  }

  /** "Get that career": the copy another phone sent, through the title's check and "Replace your career?" like any cloud copy. */
  private getOtherCloud(): void {
    const { other, state } = this.cloud;
    if (!other || !state.code) return;
    this.save();
    this.stopLoops();
    this.refreshSummary();
    this.ui.title.saves = true;
    this.show('title');
    this.pendingCloud = { code: state.code, savedAt: other.savedAt, backup: other.backup };
    this.importText(other.backup);
  }

  /** "Lakehaven United, season 2, Week 14 · Round 12", for telling two careers apart. */
  private careerName(c: Career): string {
    return `${userTeam(c).name}, season ${c.season.league.season}, ${careerWeekLabel(c)}`;
  }

  /** What the Saves card at the top of Settings and the menu says (shared Longlight layout, 1.6.0.0). */
  private savesView(): SavesView {
    const career = this.career;
    const cloud = this.cloud.state;
    const status = this.cloud.status();
    const working = cloud.on && status !== 'Offline' && status !== 'Not sent' && status !== 'Paused';
    // The cloud counts as a place once a copy has gone up ("Backed up ...").
    const cloudOk = working && !!cloud.code && !!cloud.last;
    const made = career ? lastBackupText(career, this.lastBackup) : null;
    const recent = !!made && !!this.lastBackup && Date.now() - this.lastBackup.at < 30 * 86_400_000;
    return {
      phone: career ? 'Saves after every action' : null,
      code: made ? `Made ${made}` : 'Not made yet',
      codeOk: !!made,
      cloud: this.cloud.restoreOnly ? 'Restore only on itch.io' : cloud.on ? status : 'Off · keeps a free copy online',
      cloudOk: working || this.cloud.restoreOnly, // nothing to switch on there, so no warning colour
      places: 1 + (recent ? 1 : 0) + (cloudOk ? 1 : 0),
    };
  }

  private cloudView(): CloudView {
    const c = this.cloud.state;
    const view: CloudView = { on: c.on, status: this.cloud.status(), info: this.cloud.info(), code: c.code ? showCloudCode(c.code) : null, restoreOnly: this.cloud.restoreOnly };
    const other = this.cloud.other;
    if (!other) return view;
    let there = 'a career this version of the game can’t read';
    try {
      there = this.careerName(decodeSave(other.backup));
    } catch {
      // Damaged, or from a newer version: still theirs, so it is never written over without a pick.
    }
    if (other.savedAt) there += `, sent ${ago(other.savedAt)}`;
    return { ...view, pick: { there, here: this.career ? this.careerName(this.career) : 'the saved career' } };
  }

  /** Redraws the cloud part of the Saves screen in place (a re-render would drop the code's selection). */
  private showCloud(): void {
    const box = this.root.querySelector<HTMLElement>('[data-cloud]');
    if (box && this.ui.screen === 'saveCode') box.innerHTML = renderCloud(this.cloudView());
    else this.tellCloudPaused();
  }

  /** Out on the hub: said once a visit, or the owner plays on without a cloud copy and never knows. */
  private tellCloudPaused(): void {
    if (!this.cloud.other || this.cloudTold || this.ui.screen !== 'hub') return;
    this.cloudTold = true;
    this.ui.flash = { kind: 'error', text: 'Cloud backup is paused: another phone has sent a different career. Pick which one to keep under Menu, Cloud backup.' };
    this.render();
  }

  private copyCloudCode(): void {
    const code = this.cloud.state.code;
    if (!code) return;
    void copyText(showCloudCode(code), null).then((ok) => {
      this.ui.flash = ok ? { kind: 'ok', text: 'Cloud code copied. Keep it somewhere safe.' } : { kind: 'error', text: 'Copy was blocked. Write the cloud code down instead.' };
      this.flashOnly();
    });
  }

  /** A backup file from the phone: its text goes through the same check and confirm as a pasted code. */
  private loadBackupFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    // Clear the picker so choosing the same file again still counts as a change.
    input.value = '';
    if (!file || this.ui.screen !== 'title') return;
    void readBackupFile(file).then((text) => {
      if (this.ui.screen !== 'title') return;
      if (!text) {
        this.ui.title.error = 'That file could not be read. Choose the .txt backup file the game saved.';
        return this.showTitleError();
      }
      // A cloud copy that would not load may still be waiting here: this career is not it.
      this.pendingCloud = null;
      this.importText(text);
    });
  }

  /** Shows the title screen's error where the owner can see it: the Load buttons sit below the fold on a phone. */
  private showTitleError(): void {
    this.render();
    this.root.querySelector('.title-screen .error')?.scrollIntoView({ block: 'center' });
  }

  /** Checks a save code (pasted or from a file), then loads it or asks before replacing the saved career. */
  private importText(code: string): void {
    let career: Career;
    try {
      career = decodeSave(code);
    } catch (err) {
      this.ui.title.error = err instanceof SaveError ? err.message : `That code did not load: ${errorText(err)}`;
      return this.showTitleError();
    }
    this.ui.title.error = null;
    if (this.ui.title.saved) {
      this.pendingImport = career;
      this.ui.title.confirm = {
        club: userTeam(career).name,
        season: career.season.league.season,
        week: careerWeekLabel(career),
        ...(this.pendingCloud?.savedAt ? { sent: ago(this.pendingCloud.savedAt) } : {}),
        ...(this.career ? { savedWeek: careerWeekLabel(this.career) } : {}),
      };
      this.armedAt = performance.now();
      return this.render();
    }
    this.loadImported(career);
  }

  private loadImported(career: Career): void {
    this.pendingImport = null;
    this.ui.title.confirm = null;
    this.backupCurrent();
    this.stopLoops();
    this.career = career;
    this.saveWarned = false;
    this.ui = { ...initialUi(), title: this.ui.title };
    this.goHome();
    this.ui.title.error = null;
    this.ui.title.importText = '';
    const cloud = this.pendingCloud;
    this.pendingCloud = null;
    this.ui.title.cloudText = '';
    this.ui.flash = { kind: 'ok', text: cloud ? (this.cloud.restoreOnly ? 'Loaded from the cloud.' : 'Loaded from the cloud. This phone now backs up to the same cloud code.') : 'Save code loaded.' };
    this.save();
    if (cloud) this.cloud.adopt(cloud.code, cloud.savedAt, cloud.backup);
    this.refreshSummary();
    // The code came from somewhere the owner keeps it: that counts as a backup.
    this.noteBackedUp(career);
    if (!this.followPhase()) this.show('hub');
  }

  /** "Club, season 2 week 14" for problem reports, or null with no career. */
  private where(): string | null {
    const c = this.career;
    return c ? `${userTeam(c).name}, ${careerWeekLabel(c)}` : null;
  }

  private report() {
    return buildReport({ where: this.where(), device: deviceSummary() });
  }

  private renderContactScreen(): string {
    return renderContact(this.report(), !!this.career);
  }

  private copyReport(): void {
    const text = this.report();
    void copyText(text, this.root.querySelector<HTMLTextAreaElement>('#report-text')).then((ok) => {
      this.ui.flash = ok ? { kind: 'ok', text: 'Report copied. Now open the contact form and paste it in.' } : { kind: 'error', text: 'Copy was blocked. The report is selected: use your phone’s Copy.' };
      this.flashOnly();
    });
  }

  private copyCode(): void {
    const code = this.ui.saveCode;
    const done = (): void => {
      this.ui.flash = { kind: 'ok', text: 'Copied.' };
      this.flashOnly();
      this.noteBackedUp();
    };
    const fallback = (): void => {
      const area = this.root.querySelector<HTMLTextAreaElement>('#save-code');
      if (!area) return;
      area.focus();
      area.select();
      area.setSelectionRange(0, code.length);
      try {
        if (document.execCommand('copy')) return done();
      } catch {
        // Fall through: the text is selected, so the owner can copy it by hand.
      }
      this.ui.flash = { kind: 'error', text: 'Copy was blocked. The code is selected: use your phone’s Copy.' };
      this.flashOnly();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done, fallback);
    else fallback();
  }

  /** Shows the flash on the save-code screen without re-rendering (which would drop the text selection). */
  private flashOnly(): void {
    const flash = this.ui.flash;
    let el = this.root.querySelector<HTMLElement>('.code-flash');
    if (!el) {
      el = document.createElement('p');
      el.className = 'code-flash small';
      this.root.querySelector('#save-code, #report-text')?.after(el);
    }
    el.textContent = flash?.text ?? '';
    el.classList.toggle('warn', flash?.kind === 'error');
  }

  /** Save backup file: the save code as a .txt, shared to Files on a phone or downloaded. */
  private downloadCode(): void {
    const code = this.ui.saveCode;
    if (!code) return;
    void deliverBackupFile(code).then((saved) => {
      // Cancelled from the share sheet: nothing saved, nothing to say.
      if (!saved) return;
      this.ui.flash = { kind: 'ok', text: 'Backup file saved.' };
      this.flashOnly();
      this.noteBackedUp();
    });
  }

  // -------------------------------------------------------------------------
  // Hub actions
  // -------------------------------------------------------------------------

  private showTab(tab: string | undefined): void {
    if (!HUB_TABS.some((t) => t.id === tab)) return;
    const ui = this.ui;
    ui.tab = tab as HubTab;
    ui.inOffice = false;
    ui.squadPlayerId = null;
    ui.marketPlayerId = null;
    ui.openMatchId = null;
    ui.reportOpen = false;
    ui.lineupSlot = null;
    ui.staffRole = null;
    ui.newsEdition = null;
    ui.menuOpen = false;
    this.render();
    window.scrollTo(0, 0);
  }

  private openMail(id: string | undefined): void {
    const career = this.career;
    if (!career) return;
    const ui = this.ui;
    ui.inboxOpen = id || null;
    ui.inOffice = false;
    const msg = id ? career.inbox.find((m) => m.id === id) : undefined;
    if (msg) msg.read = true;
    if (ui.tab !== 'inbox' && id) {
      ui.tab = 'inbox';
      this.save();
      this.render();
      return window.scrollTo(0, 0);
    }
    this.save();
    this.render();
  }

  /**
   * Plays one week in the background workers, with "Playing the week..." over the screen.
   * Returns the results, or null if the sim failed.
   */
  private async playWeek(toEnd = false): Promise<MatchResult[] | null> {
    const career = this.career;
    if (!career || this.weeks.playing) return null;
    const run = { done: 0, total: 0, toEnd, label: careerWeekLabel(career) };
    // Playing the week is moving on: a tip still showing counts as seen, so it
    // never sits over next week's cards.
    if (this.tipShown) {
      markSeen(this.tips, this.tipShown);
      storeTips(this.tips);
      this.tipShown = null;
    }
    this.ui.weekRun = run;
    // Week after week the card stays put (so "Stop" can be tapped) and only its text changes.
    if (this.uiLayer.querySelector('.week-run')) this.showWeekProgress(run);
    else this.render();
    try {
      const phase = career.phase;
      const results = await this.weeks.playWeek(career, (done, total) => {
        run.done = done;
        run.total = total;
        this.showWeekProgress(run);
      });
      // Play counts: a week finished (pre-season or season), and whether Sim to end played it.
      // Since 1.19.1.0 also how smoothly the matches watched ran (one word, or left out) and the graphics quality.
      if (results) track('week_played', { phase, to_end: toEnd, ...stretchSmooth(), tier: this.ui.quality });
      return results;
    } catch (err) {
      this.ui.flash = { kind: 'error', text: `The sim stopped: ${errorText(err)}` };
      return null;
    } finally {
      if (this.ui.weekRun === run) this.ui.weekRun = null;
    }
  }

  /** Moves the bar without drawing the whole screen again. */
  private showWeekProgress(run: WeekRun): void {
    const el = this.uiLayer.querySelector<HTMLElement>('.week-run');
    if (!el) return;
    const bar = el.querySelector<HTMLElement>('.week-run-bar > span');
    if (bar) bar.style.width = `${run.total ? Math.round((100 * run.done) / run.total) : 0}%`;
    const count = el.querySelector<HTMLElement>('.week-run-count');
    if (count) count.textContent = weekRunCount(run);
    const label = el.querySelector<HTMLElement>('.week-run-label');
    if (label) label.textContent = run.label;
  }

  private async nextWeek(): Promise<void> {
    const career = this.career;
    if (!career || this.ui.simming || this.weeks.playing) return;
    this.ui.live = { ...this.ui.live, running: false, panel: 'none', subOut: null, pause: null };
    const preseason = career.phase === 'preseason';
    const results = await this.playWeek();
    if (this.career !== career) return;
    // The second tap of a double tap can wait in line while the week plays: the gap starts once the week is over (1.18.6.0).
    this.lastStepAt = performance.now();
    // The week failed and the career is back where it was: nothing new to save.
    if (!results) return this.render();
    this.ui.newsEdition = null;
    const line = preseason ? preseasonText(career) : userResultText(career, results);
    if (line) this.ui.flash = { kind: 'ok', text: line };
    this.ui.resultsWeek = null;
    this.save();
    if (!this.followPhase()) this.render();
  }

  /** Week after week to the end of the season; "Stop" ends it after the week being played. */
  private async simToEnd(): Promise<void> {
    const career = this.career;
    if (!career || this.ui.simming || this.weeks.playing || career.phase !== 'season') return;
    const token = ++this.runToken;
    this.ui.simming = true;
    while (token === this.runToken && this.career === career) {
      const results = await this.playWeek(true);
      if (this.career !== career) return;
      if (!results) break;
      this.save();
      if (phaseOf(career) !== 'season') break;
    }
    if (this.career !== career) return;
    this.ui.simming = false;
    this.ui.newsEdition = null;
    if (!this.followPhase()) this.render();
  }

  // -------------------------------------------------------------------------
  // Match day
  // -------------------------------------------------------------------------

  private matchDay(): void {
    const career = this.career;
    if (!career) return;
    const fresh = !career.liveMatch;
    const state = startUserMatch(career);
    if (!state) {
      this.ui.flash = { kind: 'error', text: 'No match for you this week.' };
      return this.render();
    }
    if (fresh || this.ui.screen !== 'live') {
      this.ui.live = { ...this.ui.live, running: false, panel: 'none', subOut: null, pause: null, showAll: false };
    }
    this.save();
    this.show('live');
  }

  private flashLive(r: Result): void {
    this.ui.flash = r.ok ? null : { kind: 'error', text: r.message };
    if (!r.ok) this.ui.live.pause = r.message;
    else if (this.ui.live.guide === 'change') this.setGuide('again');
  }

  private livePlay(): void {
    const career = this.career;
    const state = career?.liveMatch;
    if (!career || !state || state.finished || this.ui.live.running) return;
    const token = ++this.runToken;
    const live = this.ui.live;
    live.running = true;
    live.pause = null;
    live.panel = 'none';
    live.subOut = null;
    this.render();
    this.resumeBreak(career);
    if (live.pitch) return this.livePitchLoop(career, token);
    const tick = (): void => {
      this.liveTimer = null;
      if (token !== this.runToken || this.career !== career || this.ui.screen !== 'live') return;
      if (performance.now() - this.pressedAt < PRESS_MS) {
        this.liveTimer = window.setTimeout(tick, 30);
        return;
      }
      this.resumeBreak(career);
      let pause: string | null = null;
      let brk = false;
      try {
        const step = stepLive(career);
        pause = step.pause;
        brk = isBreak(step.events);
      } catch (err) {
        live.running = false;
        this.ui.flash = { kind: 'error', text: `The match stopped: ${errorText(err)}` };
        this.save();
        return this.render();
      }
      const engine = liveOf(career);
      if (brk && engine) this.breakAt = engine.m.clockMs;
      // A minute at a time: the minute's sounds all fall due at once, and the biggest play.
      if (engine) this.atmosphere.show(engine.m, engine.m.clockMs, true, 60, performance.now());
      const finished = !career.liveMatch || career.liveMatch.finished;
      if (pause || finished) {
        live.running = false;
        live.pause = finished ? null : pause;
        this.save();
        return this.render();
      }
      this.render();
      // With the head coach in charge, a break waits a moment before play goes on.
      this.liveTimer = window.setTimeout(tick, brk ? Math.max(live.speed, BREAK_MS) : live.speed);
    };
    this.liveTimer = window.setTimeout(tick, live.speed);
  }

  /**
   * Play on the 2D pitch: each screen frame plays as many engine steps as the speed asks
   * (a long gap, like a locked phone, never jumps the match on), and redraws. The rest of
   * the screen is rebuilt once a minute, when the minute's events come in.
   */
  private livePitchLoop(career: Career, token: number): void {
    const live = this.ui.live;
    let last = 0;
    // A break with the head coach in charge: play waits until then (real time).
    let breakUntil = 0;
    // Play counts: a fresh start never counts the wait before it as a slow second.
    framesRest();
    const frame = (now: number): void => {
      this.liveRaf = 0;
      if (token !== this.runToken || this.career !== career || this.ui.screen !== 'live') return;
      const engine = liveOf(career);
      if (!engine) return;
      frameSeen(now);
      const dt = last ? Math.min((now - last) / 1000, PITCH_MAX_FRAME_S) : 0;
      last = now;
      if (breakUntil) {
        if (now < breakUntil) {
          this.pitch.show(this.pitch.at, now, live.pitchSpeed, false);
          this.liveRaf = requestAnimationFrame(frame);
          return;
        }
        breakUntil = 0;
        this.resumeBreak(career);
      }
      // A goal replay in 3D holds the match where it is.
      const target = this.pitch.at + (this.match3d.holding ? 0 : dt * 1000 * live.pitchSpeed);
      let minute = false;
      let pause: string | null = null;
      let brk = false;
      try {
        while (engine.m.clockMs < target && !engine.state.finished) {
          this.pitch.beforeStep();
          const step = stepLiveView(career);
          if (step) {
            minute = true;
            pause = step.pause;
            brk = isBreak(step.events);
            break;
          }
        }
      } catch (err) {
        live.running = false;
        this.ui.flash = { kind: 'error', text: `The match stopped: ${errorText(err)}` };
        this.save();
        return this.render();
      }
      this.pitch.show(target, now, live.pitchSpeed);
      if (brk) {
        this.breakAt = engine.m.clockMs;
        this.pitch.breakCard(pause ? 'owner' : 'coach');
        if (!pause) breakUntil = now + BREAK_MS;
      }
      const finished = !career.liveMatch || career.liveMatch.finished;
      if (pause || finished) {
        live.running = false;
        live.pause = finished ? null : pause;
        this.save();
        this.render();
        // Let the 3D view, the sound and the ticker catch up to the moment play stopped.
        this.pitch.settle();
        return;
      }
      if (minute) this.render();
      this.liveRaf = requestAnimationFrame(frame);
    };
    this.liveRaf = requestAnimationFrame(frame);
  }

  private livePause(): void {
    if (!this.ui.live.running) return;
    this.stopLoops();
    if (this.ui.live.pitch) this.pitch.settle();
  }

  /** Play is back on after a break: the referee's whistle (the engine kicked off at the break). */
  private resumeBreak(career: Career): void {
    const engine = liveOf(career);
    if (this.breakAt === null || !engine) return;
    if (engine.m.clockMs === this.breakAt) this.atmosphere.kickOff(engine.m);
    this.breakAt = null;
  }

  private async liveContinue(): Promise<void> {
    const career = this.career;
    if (!career) return;
    this.stopLoops();
    this.ui.live = { ...this.ui.live, panel: 'none', subOut: null, pause: null };
    if (career.liveMatch?.finished) {
      const results = await this.playWeek();
      if (this.career !== career) return;
      if (results) {
        const line = userResultText(career, results);
        if (line) this.ui.flash = { kind: 'ok', text: `Full time: ${line}` };
      }
    }
    this.goHome();
    this.ui.resultsWeek = null;
    this.save();
    if (!this.followPhase()) this.show('hub');
  }

  // -------------------------------------------------------------------------
  // Rescue the match (src/game/daily.ts, ./daily.ts)
  // -------------------------------------------------------------------------

  /** The title's button: the day's number and what it holds for this phone. */
  private dailyTitle(): { n: number; line: string; busy: boolean } | undefined {
    const key = dailyKey();
    const n = dailyNumber(key);
    if (n < 1) return undefined;
    if (this.dailyBusy) return { n, line: 'Setting up today\'s match…', busy: true };
    const log = loadDaily();
    const day = log.days[key];
    const streak = dailyStreak(log, key);
    const line = day?.r && day.s
      ? `Done today: ${resultWord(day.r).toLowerCase()}, ${day.s[0]}-${day.s[1]}${streak > 1 ? ` · streak ${streak}` : ''}`
      : day
        ? 'Started today: replays are practice'
        : `Take over at the hour, behind. Turn it round${streak > 0 ? ` · streak ${streak}` : ''}`;
    return { n, line, busy: false };
  }

  /** Builds the day's match a fixture at a time (the screen draws between tries), then opens it on the live screen. */
  private dailyStart(): void {
    if (this.ui.daily || this.dailyBusy) return;
    const key = dailyKey();
    if (dailyNumber(key) < 1) {
      this.ui.title.error = 'Rescue the match starts on 12 December 2026. Check the date on this phone.';
      return this.render();
    }
    this.stopLoops();
    // The career in play is kept as it is before the daily borrows the screen.
    if (this.career) this.save();
    this.dailyBusy = true;
    this.show('title');
    // A replay starts at the fixture that held the day's match (the search gives the same one on every phone).
    let tryNo = loadDaily().days[key]?.t ?? 0;
    const next = (): void => {
      // Left the title while it set up (a new career, Settings): the daily steps aside.
      if (this.ui.screen !== 'title' || this.ui.daily) {
        this.dailyBusy = false;
        return;
      }
      let found: Rescue | null = null;
      try {
        found = rescueTry(key, tryNo);
      } catch (err) {
        this.dailyBusy = false;
        this.ui.title.error = `Today's match could not be set up: ${errorText(err)}`;
        return this.render();
      }
      tryNo += 1;
      if (!found && tryNo < MAX_TRIES) {
        window.setTimeout(next, 0);
        return;
      }
      this.dailyBusy = false;
      if (!found) {
        this.ui.title.error = 'Today\'s match could not be set up. Try again in a moment.';
        return this.render();
      }
      this.dailyOpen(found);
    };
    // Let the title draw "Setting up today's match…" first.
    window.setTimeout(next, 30);
  }

  private dailyOpen(r: Rescue): void {
    const counts = startDay(r.key, r.tryNo);
    this.career = r.career;
    this.ui.daily = { key: r.key, n: r.n, from: r.from, behind: r.behind, counts, line: '', done: null };
    this.ui.live = { ...this.ui.live, running: false, panel: 'none', subOut: null, pause: null, showAll: false };
    this.ui.title.error = null;
    this.ui.flash = null;
    track('game_started', { how: 'daily', first: counts });
    this.show('live');
  }

  /** At full time: the result, kept when this was the day's first try. */
  private dailyCheck(): void {
    const d = this.ui.daily;
    const state = this.career?.liveMatch;
    if (!d || d.done || !this.career || !state?.finished) return;
    const s = scoreFor(state, this.career.userTeamId);
    const r = resultOf(s);
    d.done = { r, s };
    if (d.counts) {
      finishDay(d.key, s, d.from, r);
      const streak = dailyStreak(loadDaily(), d.key);
      d.line = `streak ${streak}`;
    }
  }

  /**
   * Back to the title and the career in play, read again from the save (the daily never touched it).
   * Leaving the day's first try before full time lets the head coach see it out, and that counts.
   */
  private dailyLeave(again = false): void {
    const d = this.ui.daily;
    if (!d) return;
    this.stopLoops();
    const c = this.career;
    // The title's button then says how it ended ("Done today: …").
    if (d.counts && !d.done && c?.liveMatch && !c.liveMatch.finished) {
      playToEnd(c);
      this.dailyCheck();
    }
    const title = this.ui.title;
    this.ui = { ...initialUi(), title: { ...title, confirm: null, saves: false } };
    this.loadStored();
    if (again) return this.dailyStart();
    this.show('title');
  }

  /** The same day's match again, as practice. */
  private dailyAgain(): void {
    this.dailyLeave(true);
  }

  private async dailyShare(): Promise<void> {
    const d = this.ui.daily;
    if (!d) return;
    const text = shareText(loadDaily(), d.key);
    if (!text) return;
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    const ok = await copyText(text, null);
    this.ui.flash = ok ? { kind: 'ok', text: 'Copied: paste it anywhere.' } : { kind: 'error', text: 'Could not copy it here.' };
    this.render();
  }

  private setDial(key: string | undefined, value: number): void {
    const career = this.career;
    if (!career || !DIAL_KEYS.includes(key as (typeof DIAL_KEYS)[number]) || !Number.isInteger(value) || value < 1 || value > 5) return;
    const patch = { [key as string]: value } as Partial<Tactics>;
    if (this.ui.screen === 'live') this.flashLive(liveTactics(career, patch));
    else setTactics(career, patch);
    this.save();
    this.render();
  }
}
