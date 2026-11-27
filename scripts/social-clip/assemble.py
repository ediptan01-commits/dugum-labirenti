"""Builds the final MP4 from frames captured by record.cjs and a synthesized soundtrack.

Usage: python3 scripts/social-clip/assemble.py <clipDir> <output.mp4>
Everything (music + sfx) is generated here with numpy; no external audio assets.
"""
import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
clip = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
meta = json.loads((clip / "frames.json").read_text())
events = json.loads((clip / "events.json").read_text())
t0, frames = meta["t0"], meta["frames"]
END = next(e["t"] for e in events if e["type"] == "end")
FADE_OUT = 0.6

# ---------------------------------------------------------------- video
lines = ["ffconcat version 1.0"]
kept = [f for f in frames if f["t"] - t0 < END]
start = [f for f in frames if f["t"] <= t0]
seq = ([start[-1]] if start else []) + [f for f in kept if f["t"] > t0]
for i, f in enumerate(seq):
    t = max(f["t"] - t0, 0)
    nxt = (seq[i + 1]["t"] - t0) if i + 1 < len(seq) else END
    lines.append(f"file 'frames/{f['file']}'")
    lines.append(f"duration {max(nxt - t, 0.001):.4f}")
lines.append(f"file 'frames/{seq[-1]['file']}'")
(clip / "frames.ffconcat").write_text("\n".join(lines) + "\n")


# ---------------------------------------------------------------- audio helpers
def env(n, a=0.005, d=0.2, curve=4.0):
    t = np.arange(n) / SR
    e = np.exp(-t / d * curve / 4)
    na = max(1, int(a * SR))
    e[:na] *= np.linspace(0, 1, na)
    return e


def tone(freq, dur, shape="sine", a=0.005, d=None, detune=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = np.atleast_1d(freq)
    ph = 2 * np.pi * np.cumsum(np.broadcast_to(f, (n,))) / SR if f.size > 1 else 2 * np.pi * f[0] * t
    if shape == "sine":
        w = np.sin(ph)
    elif shape == "tri":
        w = 2 / np.pi * np.arcsin(np.sin(ph))
    elif shape == "saw":
        w = sum(np.sin(k * ph) / k for k in range(1, 12)) * 0.6
    elif shape == "square":
        w = sum(np.sin(k * ph) / k for k in range(1, 12, 2)) * 0.8
    if detune:
        w = 0.5 * w + 0.5 * np.sin(ph * (1 + detune))
    return w * env(n, a, d or dur)


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):  # small buffers only
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


rng = np.random.default_rng(7)
total = int((END + 0.05) * SR)
music = np.zeros(total)
sfx = np.zeros(total)


def add(buf, sig, t, gain=1.0):
    i = int(t * SR)
    if i >= len(buf):
        return
    sig = sig[: len(buf) - i]
    buf[i : i + len(sig)] += sig * gain


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


# ---------------------------------------------------------------- music
drop_times = [e["t"] for e in events if e["type"] == "drop"]
music_start = drop_times[0]
BPM = 124
beat = 60 / BPM
# A minor → F → C → G
prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
bass = [45, 41, 48, 43]

kick_n = int(0.35 * SR)
kt = np.arange(kick_n) / SR
kick = np.sin(2 * np.pi * (45 + 110 * np.exp(-kt * 28)) * kt) * np.exp(-kt * 9)
hat = rng.standard_normal(int(0.05 * SR))
hat = np.diff(hat, prepend=0) * env(len(hat), 0.001, 0.03)
clap = rng.standard_normal(int(0.18 * SR))
clap = lowpass(clap, 3500) - lowpass(clap, 900)
clap *= env(len(clap), 0.002, 0.09)

t = music_start
b = 0
while t < END:
    bar, pos = divmod(b, 4)
    chord = prog[bar % 4]
    speed_section = len(drop_times) > 1 and t >= drop_times[1]
    add(music, kick, t, 0.9)
    add(music, hat, t + beat / 2, 0.25)
    if speed_section:
        add(music, hat, t + beat / 4, 0.12)
        add(music, hat, t + 3 * beat / 4, 0.12)
    if pos in (1, 3):
        add(music, clap, t, 0.35)
    # bass: offbeat pumping eighths
    for k in (0, 1):
        add(music, tone(midi(bass[bar % 4] - 12 + (12 if k else 0)), beat / 2 * 0.9, "saw", d=0.12), t + k * beat / 2, 0.16)
    # pluck arpeggio sixteenths
    arp = chord + [chord[0] + 12]
    for k in range(4 if not speed_section else 4):
        note = arp[(pos * 4 + k) % 4] + 12
        add(music, tone(midi(note), 0.22, "tri", d=0.1), t + k * beat / 4, 0.09)
    if pos == 0:  # soft pad on every bar
        pad = sum(tone(midi(m), beat * 4, "saw", a=0.25, d=beat * 6, detune=0.004) for m in chord)
        add(music, pad, t, 0.03)
    t += beat
    b += 1

# riser under the hook
hook_len = music_start
n = int(hook_len * SR)
tt = np.arange(n) / SR
riser = rng.standard_normal(n) * (tt / hook_len) ** 2
riser = lowpass(riser, 2500) * 0.6 + np.sin(2 * np.pi * np.cumsum(200 + 600 * (tt / hook_len) ** 2) / SR) * 0.12 * (tt / hook_len)
add(music, riser, 0.0, 0.35)

# music sidechain-ish fade in/out
mfade = np.ones(total)
fo = int(FADE_OUT * SR)
mfade[-fo:] = np.linspace(1, 0, fo)

# ---------------------------------------------------------------- sfx
penta = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103]
for e in events:
    k, t = e["type"], e["t"]
    if k == "pop":
        m = penta[min(e.get("i", 0), len(penta) - 1)]
        add(sfx, tone(midi(m), 0.12, "sine", a=0.002, d=0.05), t, 0.18)
        add(sfx, tone(midi(m + 12), 0.08, "sine", d=0.03), t, 0.055)
    elif k == "chime":
        for j, m in enumerate([84, 88, 91, 96]):
            add(sfx, tone(midi(m), 0.6, "sine", d=0.35), t + j * 0.045, 0.16)
            add(sfx, tone(midi(m) * 2.76, 0.3, "sine", d=0.1), t + j * 0.045, 0.032)
    elif k == "win":
        for j, m in enumerate([72, 76, 79, 84, 88]):
            add(sfx, tone(midi(m), 0.5, "square", d=0.3), t + j * 0.07, 0.07)
        add(sfx, sum(tone(midi(m), 1.2, "saw", a=0.01, d=0.8, detune=0.005) for m in [72, 76, 79, 84]), t + 0.35, 0.05)
    elif k == "whoosh":
        n = int(0.45 * SR)
        w = rng.standard_normal(n)
        w = lowpass(w, 4000) * np.sin(np.linspace(0, np.pi, n)) ** 2
        add(sfx, w, t, 0.35)
    elif k == "drop":
        n = int(0.6 * SR)
        tt = np.arange(n) / SR
        boom = np.sin(2 * np.pi * (35 + 80 * np.exp(-tt * 12)) * tt) * np.exp(-tt * 5)
        add(sfx, boom, t, 0.7)
    elif k == "rise":
        n = int(0.7 * SR)
        tt = np.arange(n) / SR
        f = 300 + 1400 * (tt / 0.7) ** 2
        add(sfx, np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.05, 0.7), t, 0.12)

mix = music * mfade + sfx
mix = np.tanh(mix * 1.4) / np.tanh(1.4)
mix /= max(1e-9, np.max(np.abs(mix))) / 0.89
stereo = np.stack([mix, mix], axis=1)
pcm = (np.clip(stereo, -1, 1) * 32767).astype(np.int16)
with wave.open(str(clip / "audio.wav"), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

# ---------------------------------------------------------------- mux
vf = f"fps=30,scale=1080:1920:flags=lanczos,format=yuv420p,fade=t=out:st={END - FADE_OUT:.2f}:d={FADE_OUT}"
cmd = [
    "ffmpeg", "-y", "-loglevel", "error",
    "-f", "concat", "-safe", "0", "-i", str(clip / "frames.ffconcat"),
    "-i", str(clip / "audio.wav"),
    "-vf", vf, "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high",
    "-c:a", "aac", "-b:a", "192k", "-t", f"{END:.3f}", "-movflags", "+faststart", "-shortest",
    str(out),
]
subprocess.run(cmd, check=True)
print(f"wrote {out} ({END:.1f}s)")
