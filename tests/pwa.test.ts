import { describe, expect, it } from 'vitest';
import { coreFiles, serviceWorkerSource } from '../src/pwa/serviceWorker';

describe('offline cache (Stage 7.5)', () => {
  it('stores the game code but leaves heavy 3D and sound files to load when needed', () => {
    const files = coreFiles([
      'index.html',
      'assets/index-abc.js',
      'assets/index-abc.css',
      'assets/office/desk.glb',
      'assets/match/player.glb',
      'assets/audio/crowd.ogg',
      'icons/icon-192.png',
      'manifest.webmanifest',
      'assets/worker-xyz.js',
    ]);
    expect(files).toContain('assets/index-abc.js');
    expect(files).toContain('assets/worker-xyz.js');
    expect(files).toContain('icons/icon-192.png');
    expect(files).toContain('manifest.webmanifest');
    expect(files.some((f) => /office|match\/|audio/.test(f))).toBe(false);
  });

  it('writes a worker that names its build and the files to store', () => {
    const src = serviceWorkerSource('b42', ['assets/index-abc.js']);
    expect(src).toContain("'st-b42'");
    expect(src).toContain('"./","assets/index-abc.js"');
    expect(src).toContain("'skip-waiting'");
    // The source parses as a script.
    expect(() => new Function(src)).not.toThrow();
  });

  it('downloads only what changed on an update, and keeps the models and sounds (1.18.6.0)', async () => {
    const scope = 'https://game.example/';
    const stores = new Map<string, Map<string, string>>();
    const fetched: string[] = [];
    const at = (r: string | { url: string }): string => new URL(typeof r === 'string' ? r : r.url, scope).href;
    const open = async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      return {
        match: async (r: string | { url: string }) => m.get(at(r)),
        put: async (r: string | { url: string }, v: string) => void m.set(at(r), v),
        keys: async () => [...m.keys()].map((url) => ({ url })),
        add: async (r: { url: string }) => {
          fetched.push(at(r).slice(scope.length));
          m.set(at(r), 'new');
        },
      };
    };
    const caches = { open, keys: async () => [...stores.keys()], delete: async (k: string) => stores.delete(k) };
    /** Runs one build's worker through install and activate. */
    const update = async (build: string, files: string[]): Promise<void> => {
      const on: Record<string, (e: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
      const self = { registration: { scope }, addEventListener: (k: string, f: (typeof on)[string]) => (on[k] = f), clients: { claim: async () => {} } };
      new Function('self', 'caches', 'Request', serviceWorkerSource(build, files))(self, caches, class { constructor(readonly url: string) {} });
      for (const k of ['install', 'activate']) {
        let done: Promise<unknown> = Promise.resolve();
        on[k]({ waitUntil: (p) => (done = p) });
        await done;
      }
    };
    await update('one', ['index.html', 'assets/same-AbCd_-12.js', 'assets/index-aaaaaaaa.js', 'icons/icon-192.png']);
    const first = stores.get('st-one')!;
    for (const k of ['assets/office/desk.glb', 'assets/audio/crowd.mp3']) first.set(scope + k, 'old');
    stores.set('other-game', new Map([['x', 'y']]));
    fetched.length = 0;
    await update('two', ['index.html', 'assets/same-AbCd_-12.js', 'assets/index-bbbbbbbb.js', 'icons/icon-192.png']);
    expect(fetched.sort()).toEqual(['', 'assets/index-bbbbbbbb.js', 'icons/icon-192.png', 'index.html']);
    expect([...stores.keys()].sort()).toEqual(['other-game', 'st-two']);
    const now = [...stores.get('st-two')!.keys()].map((k) => k.slice(scope.length)).sort();
    expect(now).toEqual(['', 'assets/audio/crowd.mp3', 'assets/index-bbbbbbbb.js', 'assets/office/desk.glb', 'assets/same-AbCd_-12.js', 'icons/icon-192.png', 'index.html']);
  });
});
