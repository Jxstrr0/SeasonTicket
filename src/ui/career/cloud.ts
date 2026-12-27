// Cloud backup: a copy of this game's own backup code kept online, so a
// career survives a lost phone or a cleared browser. Off until the player
// switches it on. Adapted from On the Record game/ui/cloud.ts (8 December
// 2026); the same in every Longlight game. Season Ticket sends its stored
// ST1: save code, the same text as the copy-and-paste save code.
//
// Server: Longlight's cloud saves Worker at saves.longlight.games (source
// and tests in Jxstrr0/Kelbo.Website, .github/worker/saves.js).
// PUT /v1/<game>/<cloud code> with { savedAt, code }; GET the same address
// brings it back. The Worker only checks the copy looks like this game's
// code: the game runs it through its own restore, with every save check,
// before using it.
//
// Two phones, one code (1.18.6.0): before a copy goes up, the one up there is
// looked at. If it isn't the one this phone sent, another phone has played on,
// so nothing is sent until the player picks a career ("Get that career" or
// "Keep this one"). A send as the page closes can't wait for an answer, so it
// only goes if a look a moment ago was clear.
//
// Two phones in the same second (1.18.6.1): every copy also says which copy it
// means to replace (`over`: the service's own time on the one the look found,
// or 0 for none). If another has arrived since, the service keeps that one and
// answers 409. Nothing is lost: the cloud is looked at again, and the player is
// asked if the new copy is another phone's.
//
// The cloud code: 16 letters and numbers made on this phone (about 79 bits,
// so nobody can guess one). It is the only key to the copy, so it lives in
// its own storage key on this phone only, like the Passport stamp: never in
// a backup code or the save, and never sent in a body (the Worker files
// copies under a hash). Every storage call is wrapped: private windows and
// full storage never stop the game.
//
// The itch.io copy (1.13.1.1, `restoreOnly`): on itch every game runs from
// one shared address, so another itch game can read this one's storage, and
// could plant a cloud key of its own to have the save sent to a code it
// knows. There the key is never read or written and nothing is ever sent;
// `find` still fetches a copy for the game's own restore, and the code typed
// is not kept.

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0, 1, I, L or O to misread
const KEEPALIVE_MAX = 60_000; // a keepalive request may carry about 64 KB at most
const LOOKED_MS = 60_000; // how long one look at the cloud is trusted when the page closes
const MAX_TIME = 8.64e15;
const TRIED_MAX = 8; // unanswered sends remembered; more than one is already rare

export interface CloudState {
  code: string | null;
  on: boolean;
  last: number;
  /** The fingerprint of the copy in the cloud, as this phone last sent or loaded it. */
  fp: string;
  /** The same for sends that never got an answer: any of them may be the copy up there. Newest first, a space between. */
  tried?: string;
}

/** A copy in the cloud that this phone didn't send. */
export interface CloudOther {
  backup: string;
  savedAt: number;
}

export interface CloudOptions {
  /** e.g. 'https://saves.longlight.games/v1/ontherecord/' */
  url: string;
  /** this phone's storage key for the cloud settings */
  key: string;
  /** the game's backup code as it stands, or null when there is nothing worth keeping */
  backup: () => string | null;
  /** what to fingerprint for "has anything changed"; the backup code itself by default */
  fingerprintOf?: () => string | null;
  /** true while the game is mid-moment (a fight, a run) and a send should wait */
  busy?: () => boolean;
  /** told after every change of state, so an open screen can redraw */
  changed?: () => void;
  /** quiet time before a copy goes up, ms */
  wait?: number;
  /** The itch.io copy: never read or write the key, never send; `find` only. */
  restoreOnly?: boolean;
}

export type CloudFind = { ok: true; backup: string; savedAt: number } | { ok: false; reason: string };

export function cleanCloudCode(text: unknown): string | null {
  // Text only: String() on an object with a bent toString threw and stopped the game at launch (red-team round, 9 Dec 2026).
  if (typeof text !== 'string') return null;
  const c = text.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === 16 && [...c].every((ch) => ABC.includes(ch)) ? c : null;
}

/** "K7QF2MXP9WCDHT4R" -> "K7QF-2MXP-9WCD-HT4R" */
export const showCloudCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-');

export function newCloudCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let out = '';
  while (out.length < 16) {
    for (const b of random(24)) if (b < 248 && out.length < 16) out += ABC[b % 31]; // 248 = 8 x 31: every letter equally likely
  }
  return out;
}

/** cyrb128: spots a change, nothing more (the Worker checks every copy on its own). */
export function fingerprint(str: string): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

/** The service's time on a copy, from its answer; null when it has none (then a send goes without `over`). */
const stamp = (d: { receivedAt?: unknown } | null): number | null => (num(d?.receivedAt) && Number.isInteger(d.receivedAt) ? d.receivedAt : null);

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TIME;

/** This phone's cloud settings from storage text; anything odd reads as "off, no code". */
export function readCloudState(raw: string | null): CloudState {
  let o: unknown;
  try {
    o = JSON.parse(raw ?? 'null');
  } catch {
    o = null;
  }
  const r = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
  const print = (v: unknown): string => (typeof v === 'string' ? v.replace(/[^0-9a-f]/g, '').slice(0, 32) : '');
  const tried = typeof r.tried === 'string' ? (r.tried.match(/[0-9a-f]{32}/g) ?? []).slice(0, TRIED_MAX).join(' ') : '';
  return {
    code: cleanCloudCode(r.code),
    on: r.on === true,
    last: num(r.last) ? r.last : 0,
    fp: print(r.fp),
    ...(tried ? { tried } : {}),
  };
}

export const ago = (t: number): string => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
};

export class Cloud {
  private s: CloudState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private dirty = false;
  private force = false;
  /** When the copy in the cloud was last known to be this phone's own. */
  private clearAt = 0;
  /** The service's time on that copy: what the next send may replace. 0: there is none. null: the service didn't say. */
  private over: number | null = null;
  /** '', 'offline', 'failed', 'big' or 'other' (another phone's career is up there: see `other`) */
  error = '';
  /** The career another phone sent, while the player is asked which one to keep. */
  other: CloudOther | null = null;
  /** An open screen that shows the cloud's state sets this to redraw itself. */
  onChange: (() => void) | null = null;

  private readonly o: CloudOptions;
  /** True in the itch.io copy: Restore from the cloud only, and no cloud code is kept. */
  readonly restoreOnly: boolean;

  constructor(o: CloudOptions) {
    this.o = o;
    this.restoreOnly = o.restoreOnly === true;
    if (typeof window !== 'undefined' && !this.restoreOnly) {
      window.addEventListener('pagehide', () => {
        if (this.dirty) void this.send(true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.dirty) void this.send(true);
      });
      window.addEventListener('online', () => {
        if (this.dirty) void this.send(false);
      });
    }
  }

  get state(): CloudState {
    // Restore only: whatever sits under the key (another itch game could have put it there) is never read.
    if (this.restoreOnly) return { code: null, on: false, last: 0, fp: '' };
    if (!this.s) {
      let raw: string | null;
      try {
        raw = localStorage.getItem(this.o.key);
      } catch {
        raw = null;
      }
      try {
        this.s = readCloudState(raw);
      } catch {
        this.s = { code: null, on: false, last: 0, fp: '' };
      }
    }
    return this.s;
  }

  /** Every fingerprint this phone may have up there. A second tab keeps its own list, so what is stored counts too. */
  private own(c: CloudState): string[] {
    let raw: string | null;
    try {
      raw = localStorage.getItem(this.o.key);
    } catch {
      raw = null;
    }
    const stored = readCloudState(raw);
    const lists = stored.code === c.code ? [c, stored] : [c];
    return lists.flatMap((l) => [...(l.tried ?? '').split(' '), l.fp]).filter((fp) => fp);
  }

  /** `settled`: the copy up there is known to be `fp`, so older sends are forgotten. */
  private store(settled = false): void {
    if (this.restoreOnly) return;
    const c = this.state;
    const tried = settled ? '' : [...new Set(this.own(c))].filter((fp) => fp !== c.fp).slice(0, TRIED_MAX).join(' ');
    if (tried) c.tried = tried;
    else delete c.tried;
    try {
      localStorage.setItem(this.o.key, JSON.stringify(this.state));
    } catch {
      // Storage full or blocked: the switch still works for this visit.
    }
  }

  private tell(): void {
    try {
      this.o.changed?.();
      this.onChange?.();
    } catch {
      // A screen that can't redraw never stops a backup.
    }
  }

  /** True when cloud backup is on and its last copy is newer than `days`. */
  fresh(days: number): boolean {
    const c = this.state;
    return c.on && !this.other && !!c.code && c.last > 0 && Date.now() - c.last < days * 864e5;
  }

  /** The game just saved: a copy goes up once things go quiet. */
  soon(): void {
    if (this.restoreOnly || !this.state.on) return;
    this.dirty = true;
    if (this.other) return; // waiting for the player to pick a career
    if (this.timer === undefined) this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000);
  }

  /** At start-up: the game was closed before its last play went up (a save is too big to send as the page closes), so it goes now. */
  resume(): void {
    const c = this.state;
    if (this.restoreOnly || !c.on) return;
    let code: string | null;
    try {
      code = this.o.fingerprintOf ? this.o.fingerprintOf() : this.o.backup();
    } catch {
      code = null;
    }
    if (code && fingerprint(code) !== c.fp) this.soon();
  }

  setOn(on: boolean): void {
    if (this.restoreOnly) return;
    this.state.on = on;
    this.error = '';
    this.other = null;
    this.store();
    if (on) {
      this.dirty = true;
      void this.send(false);
    }
    this.tell();
  }

  /** "Back up now": send even an unchanged game. */
  now(): void {
    if (this.restoreOnly) return;
    this.force = true;
    this.dirty = true;
    void this.send(false);
  }

  /** "Keep this one": the other phone's copy has been seen, and this phone's career takes its place. */
  keepThis(): void {
    if (this.restoreOnly || !this.other) return;
    this.state.fp = fingerprint(this.other.backup);
    this.other = null;
    this.error = '';
    this.store();
    this.now();
  }

  /** Is the copy up there one this phone sent, or the very one it is about to send (`next`), or is there none? If not, it is kept in `other`. Throws when the cloud doesn't answer. */
  private async look(c: CloudState, next: string): Promise<boolean> {
    const r = await fetch(this.o.url + c.code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    let over: number | null = 0;
    if (r.status !== 404) {
      if (!r.ok) throw new Error(`cloud ${r.status}`);
      const d = (await r.json()) as { code?: unknown; savedAt?: unknown; receivedAt?: unknown } | null;
      over = stamp(d);
      if (typeof d?.code === 'string' && d.code) {
        const fp = fingerprint(d.code);
        if (fp !== c.fp && [next, ...this.own(c)].includes(fp)) {
          // A send whose answer was lost, or another tab's: the last copy known to be up there is now this one.
          c.tried = `${c.fp} ${c.tried ?? ''}`;
          c.fp = fp;
        } else if (fp !== c.fp) {
          this.other = { backup: d.code, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : 0 };
          return false;
        }
      }
    }
    if (this.s !== c) return true; // another code was loaded meanwhile: this answer is about the old one
    this.over = over;
    this.clearAt = Date.now();
    return true;
  }

  /** Looks at the cloud before a send, and pauses if another phone's career is there. True when this phone may go on. */
  private async mayGo(c: CloudState, next: string): Promise<boolean> {
    const mine = await this.look(c, next);
    // Switched off, or another code loaded, while the cloud was answering: nothing to send under this one.
    if (this.s !== c || !c.on) {
      this.other = null;
      return false;
    }
    if (mine) return true;
    this.dirty = true;
    this.error = 'other';
    return false;
  }

  async send(leaving: boolean): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const c = this.state;
    if (this.restoreOnly || !c.on || this.other || (!this.dirty && !this.force)) return;
    const busy = this.o.busy?.() ?? false;
    if (!leaving && (this.sending || busy)) {
      this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000);
      return;
    }
    if (leaving && (busy || this.sending)) return;
    let code: string | null;
    let fpOf: string | null = null;
    try {
      code = this.o.backup();
      fpOf = this.o.fingerprintOf ? this.o.fingerprintOf() : code;
    } catch {
      code = null;
    }
    if (!code) {
      this.dirty = false;
      return;
    }
    const fp = fingerprint(fpOf ?? code);
    if (fp === c.fp && !this.force) {
      this.dirty = false;
      return;
    }
    if (leaving && code.length > KEEPALIVE_MAX) return; // too big to go as the page closes: it goes next time
    if (leaving && c.code && Date.now() - this.clearAt > LOOKED_MS) return; // not sure whose copy is up there: it goes next time
    if (!c.code) {
      c.code = newCloudCode();
      this.over = 0; // just made, so nothing can be under it
      this.store();
    }
    this.dirty = false;
    this.sending = true;
    const was = this.force;
    this.force = false;
    try {
      if (!leaving && !(await this.mayGo(c, fp))) return;
      c.tried = `${fp} ${c.tried ?? ''}`;
      this.store();
      const r = await fetch(this.o.url + c.code, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedAt: Date.now(), code, ...(this.over === null ? {} : { over: this.over }) }),
        keepalive: leaving,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (this.s !== c) return; // another code was loaded meanwhile: this answer is about the old one
      if (r.status === 413) this.error = 'big';
      else if (r.status === 409) {
        // Another copy arrived first and was kept. Look at it: another phone's stops here for the player, this
        // phone's own (a second tab, a send just before a reload) is replaced on the next quiet moment.
        this.dirty = true;
        this.force = was;
        this.clearAt = 0;
        if (await this.mayGo(c, fp)) this.timer ??= setTimeout(() => void this.send(false), this.o.wait ?? 15000);
      } else if (!r.ok) throw new Error(`cloud ${r.status}`);
      else {
        c.last = Date.now();
        c.fp = fp;
        this.clearAt = c.last;
        this.error = '';
        this.store(true);
        this.over = null;
        this.over = stamp((await r.json().catch(() => null)) as { receivedAt?: unknown } | null);
      }
    } catch {
      this.dirty = true;
      this.force = was;
      this.error = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed';
      if (!leaving) this.timer = setTimeout(() => void this.send(false), 60000);
    } finally {
      this.sending = false;
      this.tell();
    }
  }

  /** Fetch the copy filed under a typed cloud code. The backup text is
   *  someone else's data until the game's own restore has checked it. */
  async find(text: string): Promise<CloudFind> {
    const code = cleanCloudCode(text);
    if (!code) return { ok: false, reason: 'A cloud code has 16 letters and numbers, like K7QF-2MXP-9WCD-HT4R.' };
    try {
      const r = await fetch(this.o.url + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 404) return { ok: false, reason: 'No game is saved under that code. Check it against the other phone.' };
      if (!r.ok) throw new Error(`cloud ${r.status}`);
      const data: unknown = await r.json();
      const d = (data && typeof data === 'object' && !Array.isArray(data) ? data : {}) as Record<string, unknown>;
      if (typeof d.code !== 'string' || !d.code) return { ok: false, reason: 'The copy under that code couldn’t be read.' };
      return { ok: true, backup: d.code, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : Date.now() };
    } catch {
      return {
        ok: false,
        reason: typeof navigator !== 'undefined' && navigator.onLine === false ? 'You’re offline. Connect and try again.' : 'The cloud didn’t answer. Try again in a minute.',
      };
    }
  }

  /** After a cloud copy (`backup`) has been checked and restored: this phone backs up to that code from now on. */
  adopt(text: string, savedAt: number, backup: string): void {
    const code = cleanCloudCode(text);
    if (!code || this.restoreOnly) return; // the itch copy forgets the code: nothing to keep in shared storage
    // The game on this phone is now the copy in the cloud: nothing to send until it changes.
    this.s = { code, on: true, last: savedAt, fp: fingerprint(backup) };
    this.other = null;
    this.clearAt = 0; // the last look was at another code, or at an older copy
    this.dirty = false;
    this.error = '';
    this.store(true);
    this.tell();
  }

  /** One short word or two for the heading: "Off", "Backed up 3 min ago". */
  status(): string {
    const c = this.state;
    if (this.restoreOnly) return 'Restore only';
    if (!c.on) return 'Off';
    if (this.error === 'offline') return 'Offline';
    if (this.other) return 'Paused';
    if (this.error) return 'Not sent';
    return c.last ? `Backed up ${ago(c.last)}` : 'On';
  }

  /** The line under the heading. */
  info(): string {
    const c = this.state;
    if (this.restoreOnly)
      return 'On itch.io every game shares one storage area, so this copy keeps no cloud code and never backs up by itself. To take this career to seasonticket.longlight.games, use the backup code above.';
    if (!c.on)
      return c.code
        ? 'Off. Your cloud code below still holds the last copy that went up.'
        : 'Keeps a copy of your backup code online, so it survives a lost phone. Only the game is sent, under a private cloud code, with nothing about you.';
    if (this.error === 'offline') return 'Offline. It backs up once you’re connected again.';
    if (this.other) return 'Paused. Another phone or browser has sent a different career to this cloud code. Which one do you want to keep?';
    if (this.error === 'big') return 'This game is too big for cloud backup. Use a backup file instead.';
    if (this.error) return 'The last copy didn’t go through. It tries again by itself.';
    if (c.code) return 'Keep your cloud code somewhere safe, like a note or a screenshot. It’s the only way to bring this game back on a new phone.';
    return 'It starts with your next save.';
  }
}
