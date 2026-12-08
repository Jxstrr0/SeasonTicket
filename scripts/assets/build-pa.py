"""Trim, level and encode the stadium announcer's lines (1.9.0.0).

Usage: python3 build-pa.py <source-dir> [line-id ...]

<source-dir> holds the ElevenLabs takes as <line-id>.mp3 (docs/ANNOUNCER.md lists the ids).
Each is cut to the speech (the quiet before and after goes, leaving a short breath),
levelled to the same loudness so no line jumps out, given a few milliseconds of fade at
each end so it never clicks, and written mono to public/assets/audio/pa/<line-id>.mp3.
The game adds the speakers' colour and the echo itself, so the files stay dry.

Needs ffmpeg (with libmp3lame) on the PATH. With ids, only those lines are rebuilt.
"""
import os
import subprocess
import sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'audio', 'pa')

# Loudness the lines are levelled to (EBU R128 integrated, LUFS) and their true-peak ceiling.
TARGET_LUFS = -16
PEAK_DB = -2
# Quiet below this (dB) counts as silence when trimming; this much of it is kept.
SILENCE_DB = -45
KEEP_S = 0.06


def measure(src: str, chain: str) -> float:
    """Integrated loudness (LUFS) of the trimmed line, before any gain."""
    out = subprocess.run(
        ['ffmpeg', '-hide_banner', '-nostats', '-i', src, '-af', f'{chain},ebur128', '-f', 'null', '-'],
        check=True, capture_output=True, text=True,
    ).stderr
    # The summary at the end holds the integrated value as "I:  -18.3 LUFS".
    lines = [l for l in out.splitlines() if l.strip().startswith('I:')]
    return float(lines[-1].split()[1])


def build(src: str, dst: str) -> None:
    trim = (
        f'silenceremove=start_periods=1:start_threshold={SILENCE_DB}dB:start_silence={KEEP_S},'
        'areverse,'
        f'silenceremove=start_periods=1:start_threshold={SILENCE_DB}dB:start_silence={KEEP_S},'
        'areverse'
    )
    fades = 'afade=t=in:d=0.008,areverse,afade=t=in:d=0.03,areverse'
    # Two steps, so short lines level as well as long ones (ffmpeg's one-pass loudnorm
    # leaves a two-second line several dB quiet): measure, apply one fixed gain, then a
    # gentle limiter holds the peaks under the ceiling.
    gain = TARGET_LUFS - measure(src, f'{trim},{fades}')
    ceiling = 10 ** (PEAK_DB / 20)
    level = f'volume={gain:.2f}dB,alimiter=limit={ceiling:.4f}:attack=2:release=60:level=false'
    subprocess.run(
        [
            'ffmpeg', '-y', '-loglevel', 'error', '-i', src,
            '-af', f'{trim},{fades},{level}',
            '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '80k', dst,
        ],
        check=True,
    )


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src_dir = sys.argv[1]
    wanted = set(sys.argv[2:])
    os.makedirs(OUT, exist_ok=True)
    names = sorted(n[:-4] for n in os.listdir(src_dir) if n.endswith('.mp3'))
    for name in names:
        if wanted and name not in wanted:
            continue
        build(os.path.join(src_dir, f'{name}.mp3'), os.path.join(OUT, f'{name}.mp3'))
        print(name)


if __name__ == '__main__':
    main()
