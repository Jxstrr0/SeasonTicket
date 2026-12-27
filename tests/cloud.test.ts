import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cloud, cleanCloudCode, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/ui/career/cloud';
import { renderCloud, renderSaveCode } from '../src/ui/views/career/saves';
import { renderCareerTitle } from '../src/ui/views/career/title';
import { initialUi } from '../src/ui/career/state';
import { defaultCrest } from '../src/sim/career';

// Cloud backup (src/ui/career/cloud.ts): off until switched on; its cloud code is a per-device
// setting (seasonticket.cloud), never part of the save, and every copy that comes back goes through
// the same decodeSave checks as a pasted code.
describe('cloud backup', () => {
  it('makes 16-character codes that are easy to read and type', () => {
    for (let i = 0; i < 50; i++) expect(newCloudCode()).toMatch(/^[2-9A-HJKMNP-Z]{16}$/);
    expect(showCloudCode('K7QF2MXP9WCDHT4R')).toBe('K7QF-2MXP-9WCD-HT4R');
    expect(cleanCloudCode('k7qf-2mxp 9wcd-ht4r')).toBe('K7QF2MXP9WCDHT4R');
    expect(cleanCloudCode('K7QF2MXP9WCDHT4')).toBeNull();
    expect(cleanCloudCode('K7QF2MXP9WCDHT4O')).toBeNull();
    // An object with a bent toString used to throw and stop the game at launch (red-team round, 9 Dec 2026).
    expect(cleanCloudCode({ toString: 1 })).toBeNull();
    expect(readCloudState(JSON.stringify({ on: true, code: { toString: 1 } })).code).toBeNull();
  });

  it('reads its per-device settings safely: anything odd is off', () => {
    const off = { code: null, on: false, last: 0, fp: '' };
    expect(readCloudState(null)).toEqual(off);
    expect(readCloudState('{nope')).toEqual(off);
    expect(readCloudState('{"code":"<img>","on":1,"last":"x","fp":"<b>"}')).toEqual({ ...off, fp: 'b' });
    expect(readCloudState('{"code":"K7QF2MXP9WCDHT4R","on":true,"last":9,"fp":"ab"}')).toEqual({ code: 'K7QF2MXP9WCDHT4R', on: true, last: 9, fp: 'ab' });
  });

  it('spots a change by fingerprint', () => {
    expect(fingerprint('ST1:abc')).toBe(fingerprint('ST1:abc'));
    expect(fingerprint('ST1:abc')).not.toBe(fingerprint('ST1:abd'));
  });

  it('shows its state on the Saves screen, as text only', () => {
    const view = { on: true, status: 'Backed up just now', info: 'Keep <b>it</b> safe.', code: 'K7QF-2MXP-9WCD-HT4R' };
    const html = renderCloud(view);
    expect(html).toContain('K7QF-2MXP-9WCD-HT4R');
    expect(html).toContain('data-action="cloud-now"');
    expect(html).not.toContain('<b>it</b>');
    const off = renderCloud({ on: false, status: 'Off', info: 'Off.', code: null });
    expect(off).not.toContain('cloud-now');
    expect(off).not.toContain('cloud-copy');
    const ui = initialUi();
    ui.saveCode = 'ST1:abc';
    expect(renderSaveCode(ui, { storage: '', lastBackup: null }, view)).toContain('data-cloud');
  });

  it('puts Load from the cloud on the title screen\'s Saves page', () => {
    const ui = initialUi();
    const html = renderCareerTitle({ ...ui.title, saves: true, cloudText: '"><script>' });
    expect(html).toContain('data-form="cloud-import"');
    expect(html).not.toContain('"><script>');
  });
});

// The itch.io copy (1.13.1.1): every itch game shares one storage area, so another itch game
// could read a cloud code kept there, or plant its own so the save went to a copy it could read.
describe('cloud backup in the itch.io copy (restore only)', () => {
  const PLANTED = '{"code":"K7QF2MXP9WCDHT4R","on":true,"last":5,"fp":"ab"}';
  function world(): { store: Map<string, string>; sent: string[] } {
    const store = new Map<string, string>([['seasonticket.cloud', PLANTED]]);
    const sent: string[] = [];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal('fetch', (url: string, init?: { method?: string }) => {
      sent.push(`${init?.method ?? 'GET'} ${url}`);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ savedAt: 9, code: 'ST1:abc' }) });
    });
    return { store, sent };
  }
  const make = (restoreOnly: boolean): Cloud => new Cloud({ url: 'https://saves.longlight.games/v1/seasonticket/', key: 'seasonticket.cloud', backup: () => 'ST1:abc', wait: 1, restoreOnly });
  afterEach(() => vi.unstubAllGlobals());

  it('never reads, writes or sends with a planted cloud key', async () => {
    const { store, sent } = world();
    const cloud = make(true);
    expect(cloud.state).toEqual({ code: null, on: false, last: 0, fp: '' });
    cloud.setOn(true);
    cloud.soon();
    cloud.now();
    await cloud.send(false);
    await cloud.send(true);
    expect(cloud.fresh(14)).toBe(false);
    expect(sent).toEqual([]);
    expect(store.get('seasonticket.cloud')).toBe(PLANTED);
    expect(cloud.status()).toBe('Restore only');
    expect(cloud.info()).toContain('keeps no cloud code');
  });

  it('still fetches a copy for the restore, and keeps no code afterwards', async () => {
    const { store, sent } = world();
    const cloud = make(true);
    const found = await cloud.find('k7qf-2mxp-9wcd-ht4r');
    expect(found).toEqual({ ok: true, backup: 'ST1:abc', savedAt: 9 });
    cloud.adopt('K7QF2MXP9WCDHT4R', 9, 'ST1:abc');
    expect(cloud.state.code).toBeNull();
    expect(cloud.state.on).toBe(false);
    expect(sent).toEqual(['GET https://saves.longlight.games/v1/seasonticket/K7QF2MXP9WCDHT4R']);
    expect(store.get('seasonticket.cloud')).toBe(PLANTED);
  });

  it('shows no switch, no code and no Back up now on the Saves screen', () => {
    const html = renderCloud({ on: false, status: 'Restore only', info: 'No cloud code here.', code: null, restoreOnly: true });
    expect(html).toContain('Restore only');
    expect(html).toContain('Load from the cloud');
    for (const gone of ['cloud-on', 'cloud-off', 'cloud-now', 'cloud-copy']) expect(html).not.toContain(gone);
  });

  it('leaves the game on its own address as it was: the same key reads, sends and is kept', async () => {
    const { store, sent } = world();
    const cloud = make(false);
    expect(cloud.state.code).toBe('K7QF2MXP9WCDHT4R');
    // The copy up there is the one this phone sent last, so a new one may take its place.
    cloud.state.fp = fingerprint('ST1:abc');
    cloud.now();
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual(['GET https://saves.longlight.games/v1/seasonticket/K7QF2MXP9WCDHT4R', 'PUT https://saves.longlight.games/v1/seasonticket/K7QF2MXP9WCDHT4R']);
    expect(JSON.parse(store.get('seasonticket.cloud') ?? '{}').last).toBeGreaterThan(5);
  });
});

// Two phones on one cloud code (1.18.6.0): the older phone used to write over the newer career.
describe('cloud backup with two phones on one code', () => {
  /** One pretend cloud, and a phone with storage of its own. */
  function phones(): { up: { code: string; savedAt: number } | null; phone: (career: string) => { cloud: Cloud; play: (career: string) => Promise<void> } } {
    const world: ReturnType<typeof phones> = { up: null, phone: () => { throw new Error('set below'); } };
    vi.stubGlobal('fetch', (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT') world.up = JSON.parse(init.body ?? '') as { code: string; savedAt: number };
      return Promise.resolve({ ok: !!world.up, status: world.up ? 200 : 404, json: () => Promise.resolve(world.up) });
    });
    let made = 0;
    const store = new Map<string, string>(); // each phone has a key of its own in it
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    world.phone = (career) => {
      let now = career;
      const cloud = new Cloud({ url: 'https://saves.example/', key: `k${++made}`, backup: () => now, wait: 1 });
      void cloud.state;
      return {
        cloud,
        play: async (next) => {
          now = next;
          cloud.soon();
          await cloud.send(false);
        },
      };
    };
    return world;
  }
  afterEach(() => vi.unstubAllGlobals());
  const CODE = 'K7QF2MXP9WCDHT4R';

  it('never writes over a career another phone has sent, until the player picks', async () => {
    const world = phones();
    const a = world.phone('ST1:week1');
    a.cloud.adopt(CODE, 1, 'ST1:week1');
    const b = world.phone('ST1:week1');
    b.cloud.adopt(CODE, 1, 'ST1:week1');
    world.up = { code: 'ST1:week1', savedAt: 1 };
    await b.play('ST1:week9');
    expect(world.up.code).toBe('ST1:week9');

    await a.play('ST1:week2');
    expect(world.up.code).toBe('ST1:week9');
    expect(a.cloud.status()).toBe('Paused');
    expect(a.cloud.other?.backup).toBe('ST1:week9');
    expect(a.cloud.fresh(14)).toBe(false);
    // Playing on does not send either, and neither does closing the page.
    await a.play('ST1:week3');
    await a.cloud.send(true);
    expect(world.up.code).toBe('ST1:week9');

    a.cloud.keepThis();
    await vi.waitFor(() => expect(world.up?.code).toBe('ST1:week3'));
    expect(a.cloud.other).toBeNull();
    // And the other phone is asked in its turn.
    await b.play('ST1:week10');
    expect(world.up.code).toBe('ST1:week3');
    expect(b.cloud.status()).toBe('Paused');
    b.cloud.adopt(CODE, 2, 'ST1:week3');
    await b.play('ST1:week4');
    expect(world.up.code).toBe('ST1:week4');
  });

  it('knows its own copy when the answer to a send was lost, and holds back when the cloud does not answer', async () => {
    const world = phones();
    const a = world.phone('ST1:week1');
    a.cloud.adopt(CODE, 1, 'ST1:week1');
    a.cloud.state.tried = fingerprint('ST1:week2');
    world.up = { code: 'ST1:week2', savedAt: 1 };
    await a.play('ST1:week3');
    expect(world.up.code).toBe('ST1:week3');
    const sent: string[] = [];
    vi.stubGlobal('fetch', (_u: string, init?: { method?: string }) => {
      sent.push(init?.method ?? 'GET');
      return Promise.reject(new Error('no answer'));
    });
    await a.play('ST1:week4');
    expect(sent).toEqual(['GET']);
    expect(a.cloud.status()).toBe('Not sent');
    a.cloud.setOn(false);
  });

  it('sends at start-up what the last visit never got to send, and only that', async () => {
    const world = phones();
    const a = world.phone('ST1:week1');
    a.cloud.adopt(CODE, 1, 'ST1:week1');
    world.up = { code: 'ST1:week1', savedAt: 1 };
    a.cloud.resume();
    await new Promise((r) => setTimeout(r, 20));
    expect(world.up.code).toBe('ST1:week1');
    const b = world.phone('ST1:week2');
    b.cloud.adopt(CODE, 1, 'ST1:week1');
    b.cloud.resume();
    await vi.waitFor(() => expect(world.up?.code).toBe('ST1:week2'));
  });

  it('names both careers and offers a button for each, as text only', () => {
    const html = renderCloud({ on: true, status: 'Paused', info: 'Paused.', code: 'K7QF-2MXP-9WCD-HT4R', pick: { there: '<b>Lakehaven</b>, season 2', here: 'Lakehaven, season 1' } });
    expect(html).toContain('data-action="cloud-get"');
    expect(html).toContain('data-action="cloud-keep"');
    expect(html).not.toContain('cloud-now');
    expect(html).not.toContain('<b>Lakehaven');
    const ui = initialUi();
    const saved = { club: 'Lakehaven', season: 2, crest: defaultCrest({ primary: '#123456', secondary: '#ffffff' }, 'LU') };
    const ask = renderCareerTitle({ ...ui.title, saved, confirm: { club: 'Lakehaven', season: 2, week: 'Week 9', sent: '3 min ago', savedWeek: 'Week 4' } });
    expect(ask).toContain('season 2, Week 9 (sent 3 min ago)');
    expect(ask).toContain('season 2, Week 4.');
  });
});
