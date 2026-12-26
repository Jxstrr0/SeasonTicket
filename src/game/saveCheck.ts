/**
 * Checks a loaded career has the shape the game reads (Stage 7.8). A save code can unpack and
 * parse yet be hand-edited or come from a damaged copy: a word where a number should be, a
 * player missing from his club, a club with no books. Any of those would crash a screen later
 * or turn the money into NaN, so the code is refused at the door instead.
 *
 * Not every field is checked: the ones money, squads, the table and the fixtures hang on are.
 */
import { C, type Career } from '../sim/career';
import { CORNER_IDS, STAND_IDS, UPGRADE_IDS, type InboxKind } from '../sim/career/types';
import { POSITIONS } from '../sim/types';
import { MAX_CORNER_LEVEL, MAX_ROOF_LEVEL, MAX_STAND_LEVEL } from '../sim/career/stadium';
import { crestProblem } from './crestCheck';

const PHASES = new Set(['preseason', 'season', 'review', 'gameOver']);

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function num(v: unknown): boolean {
  return typeof v === 'number' && Number.isFinite(v);
}

function nums(v: unknown, keys?: readonly string[]): boolean {
  if (!isObj(v)) return false;
  return (keys ?? Object.keys(v)).every((k) => num(v[k]));
}

function strings(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((s) => typeof s === 'string');
}

/** Counts the screens print as they are (goals, points, games): whole numbers only (1.3.0.1). */
/** A list whose entries are all parts with names (no null, no number). */
function objs(v: unknown): boolean {
  return Array.isArray(v) && v.every(isObj);
}

/** A part whose every value is a real number (moods, rivalry heat). */
function numRec(v: unknown): boolean {
  return isObj(v) && Object.values(v).every(num);
}

/** A whole number from 0 to max (a stand, roof or corner level indexes a tuning table). */
function level(v: unknown, max: number): boolean {
  return whole(v) && (v as number) >= 0 && (v as number) <= max;
}

function whole(v: unknown): boolean {
  return Number.isInteger(v);
}

function wholes(v: unknown, keys: readonly string[]): boolean {
  return isObj(v) && keys.every((k) => whole(v[k]));
}

/** Every kind of inbox message; the inbox turns the kind into a class name and a label. */
const INBOX_KINDS: Record<InboxKind, true> = {
  info: true, finance: true, transfer: true, bid: true, staff: true, youth: true,
  ladder: true, match: true, season: true, stadium: true, decision: true,
};

const TABLE_NUMBERS = ['played', 'won', 'drawn', 'lost', 'goalsFor', 'goalsAgainst', 'goalDifference', 'points'] as const;

/** A played match's score, as the results, the match report and Continue print it. */
function resultProblem(v: unknown): boolean {
  if (!isObj(v) || !wholes(v, ['homeScore', 'awayScore']) || !wholes(v.halfTimeScore, ['home', 'away'])) return true;
  return v.shootout !== null && v.shootout !== undefined && !wholes(v.shootout, ['home', 'away']);
}

/** The match in progress, as the match screen reads it: two clubs of this league, a score, a clock and what happened so far (1.18.6.0). */
function liveProblem(v: unknown, teamIds: Set<string>): boolean {
  if (!isObj(v) || !isObj(v.setup) || !teamIds.has(v.setup.homeId as string) || !teamIds.has(v.setup.awayId as string)) return true;
  if (!wholes(v, ['homeScore', 'awayScore', 'minute', 'added']) || !objs(v.events)) return true;
  if (![v.home, v.away].every((side) => isObj(side) && isObj(side.stats) && num(side.stats.xg))) return true;
  return v.shootout !== null && v.shootout !== undefined && !wholes(v.shootout, ['home', 'away']);
}

const LEDGER_PARTS = ['income', 'spending', 'financing'] as const;

function ledgerOk(v: unknown): boolean {
  return isObj(v) && LEDGER_PARTS.every((k) => nums(v[k]));
}

function booksProblem(id: string, v: unknown): string | null {
  if (!isObj(v)) return `no books for ${id}`;
  if (!nums(v, ['cash', 'payrollAccum', 'payrollWeeks', 'overCapSeasons', 'academyLevel', 'ticketPrice', 'baseFanMood'])) return `books for ${id} have a bad number`;
  if (!ledgerOk(v.ledger) || (v.lastLedger !== null && !ledgerOk(v.lastLedger))) return `ledger for ${id}`;
  if (!Array.isArray(v.debts) || !v.debts.every((d) => nums(d, ['balance', 'rate', 'weeklyPayment', 'weeksLeft', 'minCash']))) return `debts for ${id}`;
  return null;
}

function playerProblem(id: string, v: unknown): string | null {
  if (!isObj(v) || v.id !== id) return `player ${id}`;
  if (typeof v.firstName !== 'string' || typeof v.lastName !== 'string') return `player ${id} name`;
  if (!POSITIONS.includes(v.position as never) || !strings(v.secondaryPositions)) return `player ${id} position`;
  if (!nums(v, ['age', 'overall', 'potential', 'injuryWeeks', 'suspensionMatches', 'seasonYellows', 'condition', 'jersey', 'value'])) return `player ${id} has a bad number`;
  if (!nums(v.attributes) || !nums(v.contract, ['wage', 'years'])) return `player ${id} attributes or contract`;
  if (!Array.isArray(v.form) || !v.form.every(num)) return `player ${id} form`;
  if (v.teamId !== null && typeof v.teamId !== 'string') return `player ${id} club`;
  return null;
}

/** A ground is drawn behind the title screen too, so its parts are checked the same way. */
function stadiumProblem(id: string, v: unknown): string | null {
  if (!isObj(v) || !isObj(v.stands) || !isObj(v.look)) return `stadium for ${id}`;
  const stands = v.stands;
  if (!STAND_IDS.every((side) => nums(stands[side], ['level', 'roof', 'boxRows']))) return `stands for ${id}`;
  if (!STAND_IDS.every((side) => level((stands[side] as Obj).level, MAX_STAND_LEVEL) && level((stands[side] as Obj).roof, MAX_ROOF_LEVEL))) return `stand levels for ${id}`;
  if (!isObj(v.corners) || !CORNER_IDS.every((k) => level((v.corners as Obj)[k], MAX_CORNER_LEVEL))) return `corner levels for ${id}`;
  if (!nums(v.corners, CORNER_IDS) || !nums(v.upgrades, UPGRADE_IDS) || !nums(v, ['demand', 'startDemand'])) return `stadium for ${id} has a bad number`;
  if (typeof v.look.seats !== 'string' || typeof v.look.mow !== 'string' || typeof v.look.roof !== 'string') return `stadium look for ${id}`;
  if (!Array.isArray(v.projects)) return `stadium projects for ${id}`;
  for (const p of v.projects as unknown[]) {
    if (!isObj(p) || typeof p.id !== 'string' || typeof p.kind !== 'string' || typeof p.target !== 'string' || !nums(p, ['toLevel', 'weeks', 'weeksLeft', 'cost'])) return `stadium project for ${id}`;
  }
  return null;
}

/** The first thing wrong with the career, or null if it looks whole. */
export function careerProblem(career: Career): string | null {
  const c = career as unknown as Obj;
  if (!num(c.seed) || !num(c.weekIndex) || !num(c.preseasonWeek) || !num(c.counter)) return 'top-level numbers';
  if (typeof c.userTeamId !== 'string' || !(C.tiers.order as string[]).includes(c.tier as string) || !PHASES.has(c.phase as string)) return 'club, difficulty or phase';
  if (!nums(c.owner, ['fortune', 'injected'])) return 'owner';
  if (!nums(c.ladder, ['level', 'goodWeeks'])) return 'lender ladder';
  if (!isObj(c.crest) || !isObj(c.delegation) || !isObj(c.story) || !isObj(c.news) || !isObj(c.replays)) return 'missing part';
  const crestBad = crestProblem(c.crest);
  if (crestBad) return crestBad;
  // The lists the story and the paper are read from on the first screens of a career.
  // Red-team round, 9 Dec 2026: a null entry in one of these, or a missing heat or claims, crashed the hub after Continue.
  for (const k of ['events', 'timers', 'decisions', 'claims'] as const) if (!objs(c.story[k])) return `story ${k}`;
  if (!numRec(c.story.heat) || !numRec(c.story.mood) || !num(c.story.goodwill)) return 'story moods';
  for (const k of ['items', 'posts', 'wire'] as const) if (!objs(c.news[k])) return `news ${k}`;
  if (!isObj(c.replays.club) || !isObj(c.replays.round)) return 'replays';
  const pick = c.userSelection;
  if (pick !== null && pick !== undefined && (!isObj(pick) || !isObj(pick.tactics) || !isObj(pick.lineup) || !strings(pick.lineup.starters) || !strings(pick.lineup.bench))) return 'your line-up';
  for (const k of ['loansIn', 'incomingBids', 'sponsorOffers', 'inbox', 'history'] as const) if (!objs(c[k])) return k;
  if (!strings(c.staffPool)) return 'staffPool';
  for (const m of c.inbox as unknown[]) {
    if (!isObj(m) || typeof m.id !== 'string' || typeof m.title !== 'string' || typeof m.body !== 'string' || !nums(m, ['weekIndex', 'season'])) return 'inbox message';
    if (!Object.hasOwn(INBOX_KINDS, m.kind as string)) return 'inbox message kind';
  }
  if (c.lastUserMatch !== null && c.lastUserMatch !== undefined && resultProblem(c.lastUserMatch)) return 'last match';
  if (!isObj(c.counters) || !Object.values(c.counters).every(num)) return 'counters';
  if (!isObj(c.playerSeason) || !isObj(c.books) || !isObj(c.stadiums) || !isObj(c.owners)) return 'club records';

  const season = c.season;
  if (!isObj(season) || !num(season.week) || !isObj(season.schedule) || !Array.isArray(season.standings)) return 'season';
  const league = season.league;
  if (!isObj(league) || !Array.isArray(league.teams) || !isObj(league.players) || !isObj(league.staff) || !strings(league.freeAgentIds)) return 'league';
  if (!num(league.season) || !num(league.nextId)) return 'league numbers';

  const players = league.players;
  for (const [id, p] of Object.entries(players)) {
    const bad = playerProblem(id, p);
    if (bad) return bad;
  }
  const teamIds = new Set<string>();
  for (const t of league.teams as unknown[]) {
    if (!isObj(t) || typeof t.id !== 'string' || teamIds.has(t.id)) return 'club list';
    const id = t.id;
    teamIds.add(id);
    if (typeof t.name !== 'string' || typeof t.shortName !== 'string' || typeof t.abbr !== 'string' || !isObj(t.colors) || !isObj(t.selection)) return `club ${id}`;
    if (!nums(t, ['stadiumCapacity', 'marketSize', 'fanMood', 'squadQuality', 'staffQuality'])) return `club ${id} has a bad number`;
    if (!strings(t.playerIds) || !strings(t.staffIds)) return `club ${id} squad`;
    for (const pid of t.playerIds) if ((players[pid] as Obj | undefined)?.teamId !== id) return `club ${id} player ${pid}`;
    for (const sid of t.staffIds) if (!isObj(league.staff[sid])) return `club ${id} staff ${sid}`;
    const bad = booksProblem(id, (c.books as Obj)[id]);
    if (bad) return bad;
    const groundBad = stadiumProblem(id, (c.stadiums as Obj)[id]);
    if (groundBad) return groundBad;
  }
  if (!teamIds.has(c.userTeamId)) return 'your club is missing';
  if (c.liveMatch !== null && c.liveMatch !== undefined && liveProblem(c.liveMatch, teamIds)) return 'match in progress';
  const last = c.lastUserMatch;
  if (isObj(last) && (!teamIds.has(last.homeId as string) || !teamIds.has(last.awayId as string))) return 'last match clubs';
  for (const pid of league.freeAgentIds as string[]) if (!isObj(players[pid])) return `free agent ${pid}`;
  const b = season.bracket;
  if (b !== null && b !== undefined && (!isObj(b) || !strings(b.seeds) || !objs(b.quarterFinals) || !objs(b.semiFinals) || !(b.final === null || isObj(b.final)) || !(b.championId === null || typeof b.championId === 'string'))) return 'play-off bracket';
  for (const row of season.standings as unknown[]) {
    if (!isObj(row) || !teamIds.has(row.teamId as string) || !wholes(row, TABLE_NUMBERS) || !strings(row.form)) return 'league table';
  }

  const matches = season.schedule.matches;
  if (!Array.isArray(matches)) return 'fixtures';
  for (const m of matches as unknown[]) {
    if (!isObj(m) || typeof m.id !== 'string' || !num(m.week) || !teamIds.has(m.homeId as string) || !teamIds.has(m.awayId as string)) return 'fixture';
    if (m.result !== undefined && resultProblem(m.result)) return `result ${m.id}`;
  }
  return null;
}
