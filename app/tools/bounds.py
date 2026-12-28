"""Exact start and end of every sound in book.json, from its very first to its very last vibration.

    python bounds.py app/public/audio/abdullah app/public/data/book.json

The recordings have an almost perfect silence between two sounds, so the borders are found by level. Some sentences are read
with a short pause or none at all: PAUSES gives a moment inside the pause, STARTS the place where the next word begins. They
were read on spectrograms against the printed text, then checked by transcribing both sides. Running it again changes nothing."""
import json, math, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np

RATE, HOP, WIDTH = 24000, 48, 120   # a level every 2 ms, over 5 ms
STEP, SPAN = HOP / RATE, WIDTH / RATE
SILENCE = -70                       # dB; the voice is around -20, the silences under -79
PAUSES = {6: [107.6], 7: [45.05, 137.6, 141.4, 144.74], 8: [50.4], 11: [11.98], 14: [76.28, 89.36, 90.7], 20: [65.5], 36: [12.48, 14.93], 44: [151.8],
          52: [108.33, 114.38, 118.28, 132.8, 147.3, 151.72, 155.4, 164.15, 176.05, 182.55, 189.35, 193.05, 204.45], 62: [92.47], 78: [146.57, 149.85, 162.37],
          82: [62.45, 64.95, 111.7, 114.2, 117.8, 119.7, 122.0, 124.0, 127.1, 128.54, 136.3, 138.75, 142.7, 145.3, 147.0, 149.2, 159.7, 162.1, 163.45, 164.85, 167.85, 172.3, 175.2, 181.5, 183.4, 184.55],
          90: [143.85]}
STARTS = {6: [71.455], 14: [87.145], 22: [182.755], 66: [40.43, 43.975], 82: [150.905, 170.42], 90: [146.305]}

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-threads', '1', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)

def level(sound):
    total = np.concatenate([[0], np.cumsum(sound.astype(np.float64) ** 2)]); at = np.arange(0, len(sound) - WIDTH, HOP)
    return 10 * np.log10((total[at + WIDTH] - total[at]) / WIDTH + 1e-10)

def silences(quiet, shortest=25):
    """Runs of at least 50 ms: [first, last + 1]"""
    at = np.nonzero(quiet)[0]
    return [(r[0], r[-1] + 1) for r in np.split(at, np.nonzero(np.diff(at) > 1)[0] + 1) if len(r) and r[-1] + 1 - r[0] >= shortest]

def between(levels, end, start, first, last):
    """End of a sound and start of the next one. A faint noise close to one of them, like the release of a consonant, goes with it."""
    lo = 0 if first else max(0, int((end - .05) / STEP)); hi = len(levels) if last else int((start + .05) / STEP)
    quiet = silences(levels[lo:hi] <= SILENCE)
    if not quiet: raise SystemExit(f'No silence between {end} and {start}: add this place to PAUSES or STARTS')
    moment = lambda i: (lo + i) * STEP
    noises = [(moment(a[1]), moment(b[0] - 1) + SPAN, levels[lo + a[1]:lo + b[0]].max()) for a, b in zip(quiet, quiet[1:])]
    end, start = moment(quiet[0][0] - 1) + SPAN, moment(quiet[-1][1])
    if not last:
        for a, b, loud in reversed(noises):
            if start - b > .12 or (b - a < .022 and loud <= -50): break
            start = a
    if not first:
        for a, b, loud in noises:
            if a - end > .3 or loud <= -62 or b >= start or not (last or a - end < start - b): break
            end = b
    return end, start

def high(sound):
    """Above 2 kHz: consonants such as ث or ف show there long before the full level rises."""
    k = np.arange(-30, 31); f = 2000 / RATE; h = -2 * f * np.sinc(2 * f * k) * np.hamming(61); h[30] += 1
    return np.convolve(sound, h, 'same').astype(np.float32)

def pause(sound, moment):
    """Borders of the pause around a moment, in a sentence where the room is still heard during the pauses."""
    begin = max(0, int((moment - 1.2) * RATE)); part = sound[begin:int((moment + 1.2) * RATE)]; origin = begin / RATE; ends, starts = [], []
    for s in (part, high(part)):
        e = np.convolve(level(s), np.ones(9) / 9, 'same'); a = b = int((moment - origin) / STEP); limit = max(e[a - 25:a + 25].max() + 4, SILENCE - 2)
        while a > 0 and e[a] < limit: a -= 1
        while b < len(e) - 1 and e[b] < limit: b += 1
        ends.append(origin + a * STEP + SPAN); starts.append(origin + b * STEP)
    return round(max(ends), 3), round(min(starts) - .012, 3)

def bounds(page, folder):
    spans = sorted((s, e, i, j) for i, u in enumerate(page['u']) for j, (s, e) in enumerate(u['a'])); n = page['n']
    sound = decode(f'{folder}/{n:03d}.mp3'); levels = level(sound); nearest = lambda t: min(range(1, len(spans)), key=lambda k: abs(spans[k][0] - t))
    known = {nearest(t): pause(sound, t) for t in PAUSES.get(n, [])} | {nearest(t): (t, t) for t in STARTS.get(n, [])}
    borders = [known.get(k) or between(levels, spans[k - 1][1] if k else 0, spans[k][0] if k < len(spans) else 0, k == 0, k == len(spans)) for k in range(len(spans) + 1)]
    found = [(i, j, math.floor(a[1] * 1000 + 1e-6) / 1000, math.ceil(b[0] * 1000 - 1e-6) / 1000) for (_, _, i, j), a, b in zip(spans, borders, borders[1:])]
    assert all(s < e for *_, s, e in found) and all(a[3] <= b[2] for a, b in zip(found, found[1:])), n
    return found

if __name__ == '__main__':
    folder, path = sys.argv[1:]; book = json.load(open(path, encoding='utf-8')); pages = [p for p in book['pages'] if p['sound']]
    with ThreadPoolExecutor(4) as pool:
        for page, found in zip(pages, pool.map(lambda p: bounds(p, folder), pages)):
            for i, j, start, end in found: page['u'][i]['a'][j] = [start, end]
    open(path, 'w', encoding='utf-8', newline='').write(json.dumps(book, ensure_ascii=False, separators=(',', ':')))
    print(sum(len(u['a']) for p in pages for u in p['u']), 'sounds')
