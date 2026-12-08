/**
 * The stadium announcer's voice (1.9.0.0): plays one recorded PA line at a time through a
 * made speaker system (a band-limited, compressed voice with two echoes off the far stands)
 * on the Voice slider. It knows nothing about football: the UI (src/ui/career/announcer.ts)
 * picks the line and the moment. Lines load only when a match screen asks for them.
 */
import tuning from '../../data/tuning/atmosphere.json';
import { audioHub, firstSound } from './hub';

const A = tuning.announcer;
const S = A.speaker;
/** A line that failed to load (offline, say) is tried again after this long. */
const RETRY_MS = 30_000;

/** A line that is playing: when it ends (context seconds) and how to cut it short. */
export interface PaLine {
  id: string;
  endsAt: number;
  cut(): void;
}

export class PaAudio {
  private input: GainNode | null = null;
  private chainCtx: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly asked = new Set<string>();
  /** Lines that failed to load, and when (real ms): tried again only after a while. */
  private readonly failed = new Map<string, number>();

  /** Whether the announcer would be heard at all. */
  get on(): boolean {
    return audioHub.audible('voice');
  }

  /** Fetch these lines (once each) so they are ready when their moment comes. */
  load(ids: readonly string[]): void {
    if (!this.on || !audioHub.context()) return;
    const now = Date.now();
    for (const id of ids) {
      if (this.asked.has(id) || now - (this.failed.get(id) ?? -Infinity) < RETRY_MS) continue;
      this.asked.add(id);
      audioHub.load(`${A.folder}${id}.mp3`).then(
        (buf) => void this.buffers.set(id, buf),
        () => {
          this.asked.delete(id);
          this.failed.set(id, Date.now());
        },
      );
    }
  }

  /** Whether a line is loaded and could play now. */
  ready(id: string): boolean {
    return this.buffers.has(id);
  }

  /** The context's clock (seconds), or 0 with no sound. */
  get now(): number {
    return audioHub.context()?.currentTime ?? 0;
  }

  /** Play a line now; null if it can't (not loaded, muted, or the context is asleep). */
  say(id: string): PaLine | null {
    const ctx = audioHub.context();
    const buf = this.buffers.get(id);
    if (!ctx || !buf || ctx.state !== 'running' || !this.on) return null;
    const input = this.speaker(ctx);
    if (!input) return null;
    audioHub.touch();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = A.gain;
    src.connect(gain);
    gain.connect(input);
    const start = firstSound(buf);
    src.start(ctx.currentTime, start);
    const endsAt = ctx.currentTime + buf.duration - start;
    let done = false;
    return {
      id,
      endsAt,
      cut: () => {
        if (done) return;
        done = true;
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + A.cutS);
        try {
          src.stop(t + A.cutS + 0.02);
        } catch {
          // Already stopped.
        }
      },
    };
  }

  /** The speaker system, built once per context: filters, a compressor and the echoes. */
  private speaker(ctx: AudioContext): GainNode | null {
    if (this.input && this.chainCtx === ctx) return this.input;
    const out = audioHub.bus('voice');
    if (!out) return null;
    const input = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = S.highpassHz;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = S.presenceHz;
    presence.Q.value = 0.9;
    presence.gain.value = S.presenceDb;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = S.lowpassHz;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    input.connect(hp);
    hp.connect(presence);
    presence.connect(lp);
    lp.connect(comp);
    comp.connect(out);
    // The far stands answer: each echo is darker and fed back a little.
    for (const [delayS, level] of S.echoes) {
      const d = ctx.createDelay(1);
      d.delayTime.value = delayS;
      const g = ctx.createGain();
      g.gain.value = level;
      const fb = ctx.createGain();
      fb.gain.value = S.feedback;
      const dark = ctx.createBiquadFilter();
      dark.type = 'lowpass';
      dark.frequency.value = S.echoLowpassHz;
      comp.connect(d);
      d.connect(dark);
      dark.connect(g);
      g.connect(out);
      dark.connect(fb);
      fb.connect(d);
    }
    this.input = input;
    this.chainCtx = ctx;
    return input;
  }
}
