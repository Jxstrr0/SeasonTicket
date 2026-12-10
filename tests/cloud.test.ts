import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cloud, cleanCloudCode, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/ui/career/cloud';
import { renderCloud, renderSaveCode } from '../src/ui/views/career/saves';
import { renderCareerTitle } from '../src/ui/views/career/title';
import { initialUi } from '../src/ui/career/state';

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
    cloud.adopt('K7QF2MXP9WCDHT4R', 9);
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
    cloud.now();
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual(['PUT https://saves.longlight.games/v1/seasonticket/K7QF2MXP9WCDHT4R']);
    expect(JSON.parse(store.get('seasonticket.cloud') ?? '{}').last).toBeGreaterThan(5);
  });
});
