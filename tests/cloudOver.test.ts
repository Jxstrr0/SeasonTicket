import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cloud, fingerprint, readCloudState } from '../src/ui/career/cloud';

// Two phones saving in the same second (1.18.6.1): every copy says which one it means to replace
// (`over`), and the cloud service refuses it when another has arrived since. The service here keeps
// the same rules as the real one (Kelbo.Website .github/worker/saves.js). To run these against the
// real one, set SAVES_SERVICE to a module whose default export makes a `Service`.
const CODE = 'K7QF2MXP9WCDHT4R';
const URL_BASE = 'https://saves.longlight.games/v1/seasonticket/';
interface Sent {
  method: string;
  over?: unknown;
}
type Service = (url: string, init?: RequestInit) => Promise<Response>;

function pretendService(): Service {
  let row: { savedAt: number; receivedAt: number; code: string } | null = null;
  const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
  return async (_url, init) => {
    if (init?.method !== 'PUT') return row ? reply(row) : reply({ error: 'no save for this code' }, 404);
    const d = JSON.parse(String(init.body)) as { savedAt: number; code: string; over?: number };
    if (row?.code === d.code) return reply({ ok: true, savedAt: d.savedAt, receivedAt: row.receivedAt, unchanged: true });
    if (d.over !== undefined && d.over !== (row?.receivedAt ?? 0)) return reply({ error: 'another copy is there', receivedAt: row?.receivedAt ?? 0 }, 409);
    row = { savedAt: d.savedAt, receivedAt: Date.now(), code: d.code };
    return reply({ ok: true, savedAt: d.savedAt, receivedAt: row.receivedAt });
  };
}

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const makeService: () => Service = env.SAVES_SERVICE ? ((await import(/* @vite-ignore */ env.SAVES_SERVICE)) as { default: () => Service }).default : pretendService;

let service: Service;
/** What the phones asked for, in order. */
let sent: Sent[];
/** Set to change what happens to the next requests: lose an answer, hold one back, be offline. */
let line: (send: () => Promise<Response>, method: string) => Promise<Response>;
const straight: typeof line = (send) => send();

beforeEach(() => {
  service = makeService();
  sent = [];
  line = straight;
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => ++now); // no two copies in the same millisecond
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = method === 'PUT' ? (JSON.parse(String(init?.body)) as { over?: unknown }) : {};
    sent.push({ method, ...('over' in body ? { over: body.over } : {}) });
    return line(() => service(url, init), method);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const up = async (): Promise<string | null> => {
  const r = await service(URL_BASE + CODE);
  return r.status === 404 ? null : ((await r.json()) as { code: string }).code;
};

/** Every phone's storage, each under a key of its own. */
let store: Map<string, string>;
let phonesMade = 0;
/** A phone; `tab()` opens the game on it (again, or in a second tab). */
function phone(career: string) {
  const key = `phone${++phonesMade}`;
  const me = {
    career,
    key,
    tab(): Cloud {
      const cloud = new Cloud({ url: URL_BASE, key, backup: () => me.career, wait: 100_000 });
      void cloud.state;
      return cloud;
    },
    /** Plays on, and the quiet moment comes. */
    async play(cloud: Cloud, next: string): Promise<void> {
      me.career = next;
      cloud.soon();
      await cloud.send(false);
    },
    /** Plays on and closes the page straight away. */
    async close(cloud: Cloud, next: string): Promise<void> {
      me.career = next;
      cloud.soon();
      await cloud.send(true);
    },
  };
  return me;
}

/** Two phones that both hold week 1, which is also in the cloud. */
async function pair() {
  await service(URL_BASE + CODE, { method: 'PUT', body: JSON.stringify({ savedAt: 1, code: 'ST1:week1' }) });
  const [a, b] = [phone('ST1:week1'), phone('ST1:week1')];
  const [ca, cb] = [a.tab(), b.tab()];
  ca.adopt(CODE, 1, 'ST1:week1');
  cb.adopt(CODE, 1, 'ST1:week1');
  return { a, b, ca, cb };
}

const lost: typeof line = async (send, method) => {
  const r = await send();
  if (method === 'PUT') throw new Error('the answer never came');
  return r;
};

describe('cloud backup: a copy never replaces one it has not seen', () => {
  it('two phones in the same second: the first copy stays, and the other phone is asked', async () => {
    const { a, b, ca, cb } = await pair();
    // Both look before either sends.
    const waiting: (() => void)[] = [];
    line = async (send, method) => {
      const r = await send();
      if (method === 'GET' && waiting.length < 2)
        await new Promise<void>((go) => {
          waiting.push(go);
          if (waiting.length === 2) waiting.forEach((g) => g());
        });
      return r;
    };
    await Promise.all([a.play(ca, 'ST1:a2'), b.play(cb, 'ST1:b2')]);
    const [winner, loser] = ca.other ? [cb, ca] : [ca, cb];
    const kept = winner === ca ? 'ST1:a2' : 'ST1:b2';
    expect(await up()).toBe(kept);
    expect(winner.status()).toBe('Backed up just now');
    expect(loser.status()).toBe('Paused');
    expect(loser.other?.backup).toBe(kept);
    expect(sent.filter((s) => s.method === 'PUT')).toHaveLength(2); // refused once, never pushed through
    // "Keep this one" puts the other career up after all.
    loser.keepThis();
    await vi.waitFor(async () => expect(await up()).toBe(winner === ca ? 'ST1:b2' : 'ST1:a2'));
  });

  it('two phones that both start under one empty code: the second is refused too', async () => {
    const { a, b, ca, cb } = await pair();
    service = makeService(); // the copy up there is gone
    let first = true;
    line = async (send, method) => {
      const r = await send();
      if (method === 'GET' && first) {
        first = false;
        await b.play(cb, 'ST1:b2');
      }
      return r;
    };
    await a.play(ca, 'ST1:a2');
    expect(await up()).toBe('ST1:b2');
    expect(ca.other?.backup).toBe('ST1:b2');
    expect(sent.filter((s) => s.method === 'PUT').map((s) => s.over)).toEqual([0, 0]);
  });

  it('asks for nothing extra in normal play, and names the copy the look found', async () => {
    const { a, ca } = await pair();
    await a.play(ca, 'ST1:a2');
    await a.play(ca, 'ST1:a3');
    expect(await up()).toBe('ST1:a3');
    expect(sent.map((s) => s.method)).toEqual(['GET', 'PUT', 'GET', 'PUT']);
    for (const s of sent) if (s.method === 'PUT') expect(s.over).toBeGreaterThan(0);
    // The settings hold the code and fingerprints only: nothing new to keep.
    expect(Object.keys(JSON.parse(store.get(a.key) ?? '{}') as object).sort()).toEqual(['code', 'fp', 'last', 'on']);
  });

  it('switching backup on starts under a new code with "there was none"', async () => {
    const cloud = phone('ST1:week1').tab();
    cloud.setOn(true);
    await vi.waitFor(() => expect(cloud.status()).toBe('Backed up just now'));
    expect(sent).toEqual([{ method: 'GET' }, { method: 'PUT', over: 0 }]);
    cloud.setOn(false);
    cloud.soon();
    cloud.now();
    await cloud.send(true);
    expect(sent).toHaveLength(2);
  });

  it('"Keep this one" replaces only the copy that was shown', async () => {
    const { a, b, ca, cb } = await pair();
    await b.play(cb, 'ST1:b2');
    await a.play(ca, 'ST1:a2');
    expect(ca.other?.backup).toBe('ST1:b2');
    // Yet another copy arrives between the look and the send.
    let first = true;
    line = async (send, method) => {
      const r = await send();
      if (method === 'GET' && first) {
        first = false;
        await b.play(cb, 'ST1:b3');
      }
      return r;
    };
    ca.keepThis();
    await vi.waitFor(() => expect(ca.other?.backup).toBe('ST1:b3'));
    expect(await up()).toBe('ST1:b3');
    ca.keepThis();
    await vi.waitFor(async () => expect(await up()).toBe('ST1:a2'));
  });

  it('a closing page names the copy it last knew of, so a newer one stays', async () => {
    const { a, b, ca, cb } = await pair();
    await a.play(ca, 'ST1:a2');
    await b.play(cb, 'ST1:b2');
    cb.keepThis();
    await vi.waitFor(async () => expect(await up()).toBe('ST1:b2'));
    line = lost; // closed: the answer has nobody to read it
    await a.close(ca, 'ST1:a3');
    expect(await up()).toBe('ST1:b2');
    line = straight;
    const again = a.tab();
    again.resume();
    await again.send(false);
    expect(again.other?.backup).toBe('ST1:b2');
  });

  it('a closing page whose copy did go up sorts itself out on the next open', async () => {
    const { a, ca } = await pair();
    await a.play(ca, 'ST1:a2');
    line = lost;
    await a.close(ca, 'ST1:a3');
    expect(await up()).toBe('ST1:a3');
    // Shown again and closed again, still without an answer: this one is refused, and nobody hears it.
    await a.close(ca, 'ST1:a4');
    expect(await up()).toBe('ST1:a3');
    line = straight;
    const again = a.tab();
    again.resume();
    await again.send(false);
    expect(again.other).toBeNull();
    expect(await up()).toBe('ST1:a4');
  });

  it('a lost answer, then a send that never arrives, is still this phone alone', async () => {
    const { a, ca } = await pair();
    line = lost;
    await a.play(ca, 'ST1:a2'); // stored, but the phone never heard
    line = async (send, method) => (method === 'PUT' ? Promise.reject(new Error('offline')) : send());
    await a.play(ca, 'ST1:a3'); // never arrived
    expect(ca.status()).toBe('Not sent');
    line = () => Promise.reject(new Error('offline'));
    await a.play(ca, 'ST1:a4');
    line = straight;
    const again = a.tab();
    await a.play(again, 'ST1:a5');
    expect(again.other).toBeNull();
    expect(await up()).toBe('ST1:a5');
  });

  it('a late copy from the page before a reload is refused or replaced, never blamed on another phone', async () => {
    const { a, ca } = await pair();
    // The old page's copy is still on its way when the game opens again and looks.
    let land = (): void => {};
    line = async (send, method) => {
      if (method === 'PUT') await new Promise<void>((go) => (land = go));
      return send();
    };
    const slow = a.play(ca, 'ST1:a2');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const again = a.tab();
    line = async (send, method) => {
      const r = await send();
      if (method === 'GET') {
        line = straight;
        land();
        await slow;
      }
      return r;
    };
    await a.play(again, 'ST1:a3');
    expect(again.other).toBeNull();
    expect(await up()).toBe('ST1:a2');
    await again.send(false); // the next quiet moment
    expect(await up()).toBe('ST1:a3');
    expect(again.status()).toBe('Backed up just now');
  });

  it('a second tab is not another phone', async () => {
    const { a, ca } = await pair();
    const two = a.tab();
    await a.play(ca, 'ST1:a2');
    await a.play(two, 'ST1:a3');
    expect(two.other).toBeNull();
    await a.play(ca, 'ST1:a4');
    expect(ca.other).toBeNull();
    expect(await up()).toBe('ST1:a4');
  });

  it('a double tap on Back up now is one phone', async () => {
    const { ca } = await pair();
    ca.now();
    ca.now();
    await vi.waitFor(() => expect(ca.status()).toBe('Backed up just now'));
    await ca.send(false);
    expect(ca.other).toBeNull();
  });

  it('an answer without the service\'s time sends the old way', async () => {
    const { a, ca } = await pair();
    const real = service;
    service = async (url, init) => {
      const r = await real(url, init);
      const { receivedAt: _gone, ...rest } = (await r.json()) as Record<string, unknown>;
      return new Response(JSON.stringify(rest), { status: r.status });
    };
    await a.play(ca, 'ST1:a2');
    await a.close(ca, 'ST1:a3');
    expect(await up()).toBe('ST1:a3');
    expect(sent.filter((s) => s.method === 'PUT')).toEqual([{ method: 'PUT' }, { method: 'PUT' }]);
  });

  it('a career loaded from another code never sends on the old look', async () => {
    const { a, b, ca, cb } = await pair();
    await a.play(ca, 'ST1:a2');
    await cb.find(CODE);
    ca.adopt(CODE, 1, 'ST1:a2');
    cb.adopt(CODE, 1, 'ST1:a2');
    await b.play(cb, 'ST1:b3');
    await a.close(ca, 'ST1:a4');
    expect(await up()).toBe('ST1:b3');
  });

  it('reads settings from before: one unanswered send, and odd text as none', () => {
    const one = fingerprint('ST1:x');
    expect(readCloudState(JSON.stringify({ tried: one })).tried).toBe(one);
    expect(readCloudState(JSON.stringify({ tried: `${one} <b> ${fingerprint('ST1:y')}` })).tried).toBe(`${one} ${fingerprint('ST1:y')}`);
    expect(readCloudState('{"tried":["x"]}').tried).toBeUndefined();
    expect(readCloudState(JSON.stringify({ tried: Array(50).fill(one).join(' ') })).tried).toHaveLength(8 * 33 - 1);
  });
});
