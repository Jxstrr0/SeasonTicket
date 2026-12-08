import { describe, expect, it } from 'vitest';
import { cleanCloudCode, fingerprint, newCloudCode, readCloudState, showCloudCode } from '../src/ui/career/cloud';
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
