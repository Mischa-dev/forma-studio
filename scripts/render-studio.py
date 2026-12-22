"""Build the Studio Instruments from CC0 recordings. See INSTRUMENTS.md for the pinned sources.

  python3 scripts/render-studio.py SOURCES --list      list the recordings to fetch
  python3 scripts/render-studio.py SOURCES [NAME ...]  render every instrument, or only some
SOURCES holds one checkout per collection, named as in the paths below.
"""
import os
os.environ.setdefault('OMP_NUM_THREADS', '1')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path
import json, re, subprocess, sys
import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import correlate, resample, sosfilt

RATE = 44100
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/instruments'
SRC = Path(sys.argv[1])
FIRST = 128  # The General MIDI bank uses programs 0-127.

# ------------------------------------------------------------------ sources
# folder, file pattern, octave correction, soft-to-loud layer names, takes.
# The orchestral library names notes an octave below where they sound.
V = 'VSCO-2-CE/'
K = 'karoryfer.'
def source(folder, pattern, layers, octave=0, takes=('',), tune=True):
    return dict(folder=folder, pattern=pattern, layers=layers, octave=octave, takes=takes, tune=tune)
two = ('1', '2')
S = {
    'grand': source('VCSL/Chordophones/Zithers/Grand Piano, Steinway B/Sus', 'JHPiano_Sus_Close_{n}_vl{v}_rr1', '234', tune=False),
    'upright': source('VCSL/Chordophones/Zithers/Upright Piano, Knight/Sustains', 'Player_vl{v}_rr1_{n}', '12', 1, tune=False),
    'harp': source('VCSL/Chordophones/Composite Chordophones/Concert Harp', 'KSHarp_{n}_{v}1', ['f']),
    'violins': source(V+'Strings/Violin Section/susVib', 'VlnEns_susVib_{n}_v{v}', '12', 1),
    'violas': source(V+'Strings/Viola Section/susvib', 'ViolaEns_susvib_{n}_v{v}_1', '12', 1),
    'cellos': source(V+'Strings/Cello Section/susvib', 'susvib_{n}_v{v}_1', '13', 1),
    'basses': source(V+'Strings/Solo Contrabass/SusVib', 'BKCtbss_SusVib_{n}_v{v}_rr1', '13', 1),
    'violins short': source(V+'Strings/Violin Section/Spic', 'VlnEns_Spic_{n}_v{v}_rr{r}', '12', 1, two),
    'violas short': source(V+'Strings/Viola Section/spic', 'Violas_spic_{n}_v{v}_rr{r}', '12', 1, two),
    'cellos short': source(V+'Strings/Cello Section/spic', 'spic_{n}_v{v}_RR{r}', '12', 1, two),
    'basses short': source(V+'Strings/Solo Contrabass/Spic', 'BKCtbss_Spic_{n}_v{v}_rr{r}', '13', 1, two),
    'violins pizz': source(V+'Strings/Violin Section/Pizz', 'VlnEns_Pizz_{n}_v{v}_rr{r}', '12', 1, two),
    'violas pizz': source(V+'Strings/Viola Section/pizz', 'ViolaEns_pizz_{n}_v{v}_rr{r}', '12', 1, two),
    'cellos pizz': source(V+'Strings/Cello Section/pizzT', 'pizzT_{n}_v{v}_RR{r}', '12', 1, two),
    'basses pizz': source(V+'Strings/Solo Contrabass/Pizz', 'BKCtbss_Pizz_{n}_v{v}_rr{r}', '13', 1, two),
    'violins trem': source(V+'Strings/Violin Section/Trem', 'VlnEns_Trem_{n}_v{v}', '12', 1),
    'violas trem': source(V+'Strings/Viola Section/trem', '*_{n}_v{v}*', '12', 1),
    'cellos trem': source(V+'Strings/Cello Section/trem', '*_{n}_v{v}*', '12', 1),
    'solo violin': source(V+'Strings/Solo Violin/Arco Vib', 'LLVln_ArcoVib_{n}_{v}', 'pf'),
    'trumpet': source(V+'Brass/Trumpet/susvib', 'Sum_SHTrumpet_susvib_{n}_v{v}_rr1', '12', 1),
    'trombone': source(V+'Brass/Tenor Trombone/sus', 'tenortbn_sus_{n}_v{v}_1', '23', 1),
    'tuba': source(V+'Brass/Tuba/sus', 'Tuba3_sus_{n}_v{v}_rr1_Mid', '13', 1),
    'horn': source(V+'Brass/F Horn/sus', 'MOHorn_sus_{n}_v{v}_1', '13', 1),
    'trumpet short': source(V+'Brass/Trumpet/stac', 'Sum_SHTrumpet_stac_{n}_v{v}_rr{r}', '23', 1, two),
    'trombone short': source(V+'Brass/Tenor Trombone/stac', 'tenortbn_stac_{n}_v{v}_rr{r}', '24', 1, two),
    'tuba short': source(V+'Brass/Tuba/stac', 'Tuba3_stac_{n}_v{v}_rr{r}_Sum', '12', 1, two),
    'horn short': source(V+'Brass/F Horn/stac', 'MOHorn_stac_{n}_v{v}_rr{r}', '13', 1, two),
    'nylon': source('SpanishClassicalGuitar/samples', '{n}', ['']),
    'archtop': source(K+'shinyguitar/Samples/acoustic', '{n}_vl{v}_rr{r}_1', '134', takes=two),
    'clean': source(K+'emilyguitar/notes', '{n}_{v}_rr{r}', ['p', 'mf', 'f'], takes=two),
    'gretsch': source(K+'black-and-green-guitars/Samples/green/ord', '*_{n}_{v}_rr{r}', ['mf', 'f'], -1, two),
    'finger bass': source(K+'black-and-blue-basses/Samples/darkblack/reg', 'darkblack_{n}_{v}_rr{r}', ['p', 'mf', 'f'], -1, two),
    'picked bass': source(K+'black-and-blue-basses/Samples/babyblue/reg', 'babyblue_{n}_{v}_rr{r}', ['f', 'ff'], -1, two),
    'double bass': source(K+'meatbass/Samples/pizz', '{n}_vl{v}_rr{r}', '124', takes=two),
}

# ------------------------------------------------------------------ patches
# name: roots, seconds of recording to keep (low note, high note), behaviour,
# sections of (source, lowest, highest, level, pan), General MIDI counterpart.
def patch(roots, seconds, kind, parts, gm, level=1):
    parts = [(p, 0, 127, 1, 0) if isinstance(p, str) else p for p in parts]
    return dict(roots=list(roots), seconds=seconds, kind=kind, parts=parts, gm=gm, level=level)
def orchestra(style=''):
    s = ' ' + style if style else ''
    low = [('basses' + s, 28, 47, 0.9, 0.25)] if style != 'trem' else []
    return low + [('cellos' + s, 36, 68, 1, 0.3), ('violas' + s, 52, 82, 0.8, 0.05), ('violins' + s, 58, 90, 1, -0.3)]
def band(style=''):
    s = ' ' + style if style else ''
    return [('tuba' + s, 28, 48, 1, 0.1), ('trombone' + s, 36, 66, 1, 0.3), ('horn' + s, 45, 78, 0.8, -0.3), ('trumpet' + s, 56, 88, 0.9, -0.05)]
PATCHES = {
    'Studio Grand Piano': patch(range(24, 106, 4), (6, 1.8), 'decay', ['grand'], 0),
    'Studio Upright Piano': patch(range(21, 109, 4), (5.5, 1.5), 'decay', ['upright'], 0),
    'Studio String Section': patch(range(28, 90, 4), (5.5, 5), 'sustain', orchestra(), 48, 0.85),
    'Studio Short Strings': patch(range(28, 90, 4), (1.1, 0.7), 'short', orchestra('short'), 48),
    'Studio Plucked Strings': patch(range(28, 90, 4), (1.6, 0.8), 'short', orchestra('pizz'), 45),
    'Studio Tremolo Strings': patch(range(36, 90, 4), (5, 4.5), 'sustain', orchestra('trem'), 44, 0.85),
    'Studio Violins': patch(range(55, 88, 4), (5.5, 5), 'sustain', ['violins'], 48, 0.8),
    'Studio Violas': patch(range(48, 88, 4), (5.5, 5), 'sustain', ['violas'], 48, 0.85),
    'Studio Cellos': patch(range(36, 78, 4), (5.5, 5), 'sustain', ['cellos'], 48, 0.7),
    'Studio Double Bass': patch(range(30, 60, 4), (5.5, 5), 'sustain', ['basses'], 43, 0.85),
    'Studio Solo Violin': patch(range(55, 98, 4), (6, 5.5), 'sustain', ['solo violin'], 40),
    'Studio Harp': patch(range(28, 102, 3), (4, 1.2), 'decay', ['harp'], 46),
    'Studio Nylon Guitar': patch(range(39, 85, 3), (4, 1.6), 'decay', ['nylon'], 24),
    'Studio Acoustic Guitar': patch(range(37, 85, 3), (4, 1.6), 'decay', ['archtop'], 25),
    'Studio Clean Guitar': patch(range(37, 87, 3), (4, 1.6), 'decay', ['clean'], 27),
    'Studio Jazz Guitar': patch(range(40, 87, 3), (4, 1.6), 'decay', ['gretsch'], 26),
    'Studio Finger Bass': patch(range(23, 63, 3), (4, 2), 'decay', ['finger bass'], 33),
    'Studio Picked Bass': patch(range(23, 63, 3), (4, 2), 'decay', ['picked bass'], 34),
    'Studio Upright Bass': patch(range(21, 61, 3), (3, 1.5), 'decay', ['double bass'], 32),
    'Studio Brass Section': patch(range(30, 88, 4), (4.5, 3.6), 'sustain', band(), 61),
    'Studio Brass Stabs': patch(range(30, 88, 4), (0.9, 0.7), 'short', band('short'), 61),
    'Studio Trumpet': patch(range(53, 86, 4), (4.2, 3.6), 'sustain', ['trumpet'], 56),
    'Studio Trombone': patch(range(34, 68, 4), (4.5, 4), 'sustain', ['trombone'], 57),
    'Studio French Horn': patch(range(36, 78, 4), (4.5, 4), 'sustain', ['horn'], 60),
    'Studio Tuba': patch(range(29, 62, 4), (4.2, 3.6), 'sustain', ['tuba'], 58),
}

STEPS = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}
def midi(name):
    step, sharp, octave = re.fullmatch(r'([A-Ga-g])(#|b)?(-?\d)', name).groups()
    return STEPS[step.lower()] + {'#': 1, 'b': -1, None: 0}[sharp] + 12 * (int(octave) + 1)

@lru_cache(None)
def recordings(name):
    """{(note, layer, take): path} for one source."""
    s = S[name]
    found = {}
    paths = sorted((SRC / s['folder']).iterdir())
    for layer in s['layers']:
        for take in s['takes']:
            text = re.escape(s['pattern']).replace(r'\{n\}', '(?P<n>[A-Ga-g][#b]?-?[0-9])')
            text = text.replace(r'\{v\}', layer).replace(r'\{r\}', take).replace(r'\*', '.*')
            for path in paths:
                m = re.fullmatch(text, path.stem)
                if m and path.suffix in ('.wav', '.flac'):
                    found.setdefault((midi(m['n']) + 12 * s['octave'], layer, take), path)
    assert found, 'No recordings for ' + name
    return found

def nearest(name, root, level, take):
    """The closest recording. level runs from 0 (soft) to 1 (loud)."""
    s, files = S[name], recordings(name)
    layer = s['layers'][round(level * (len(s['layers']) - 1))]
    wanted = [k for k in files if k[1] == layer and k[2] == s['takes'][take % len(s['takes'])]]
    # Prefer a neighbouring layer to a long stretch when a note is missing.
    best = min(wanted, key=lambda k: abs(k[0] - root))
    if abs(best[0] - root) > 4:
        best = min(files, key=lambda k: (abs(k[0] - root), k[1] != layer, k[2] != best[2]))
    return best[0], files[best]

# ------------------------------------------------------------------ audio
def cents(x, note):
    """How far a recording is from its written note."""
    m = x.mean(axis=1)
    a = int(np.argmax(np.abs(m) > 0.2 * np.abs(m).max())) + int(0.12 * RATE)
    s = m[a:a + RATE // 2]
    if len(s) < RATE // 8: s = m[max(0, a - RATE // 10):][:RATE // 3]
    s = s - s.mean()
    n = len(s)
    ac = np.fft.irfft(np.abs(np.fft.rfft(s, 4 * n)) ** 2)[:n]
    ac = ac / (ac[0] + 1e-12) / (1 - 0.98 * np.arange(n) / n)
    period = RATE / (440 * 2 ** ((note - 69) / 12))
    lo, hi = max(1, int(period / 1.04)), int(np.ceil(period * 1.04)) + 1
    if hi > n * 0.7: return 0
    k = lo + int(np.argmax(ac[lo:hi]))
    a, b, c = ac[k - 1:k + 2]
    curve = a - 2 * b + c
    k += float(np.clip((a - c) / (2 * curve), -0.5, 0.5)) if curve < 0 else 0
    value = 1200 * np.log2(period / k)
    return value if b > 0.8 and abs(value) < 60 else 0

def stretch(x, note):
    """Pianos are tuned a little sharp at the top. Only pull back notes that have drifted past that."""
    if note < 84: return 0
    m = x.mean(axis=1)
    a = int(np.argmax(np.abs(m) > 0.2 * np.abs(m).max())) + int(0.03 * RATE)
    s = m[a:a + RATE]
    size = 1 << 19
    spectrum = np.abs(np.fft.rfft(s * np.hanning(len(s)), size))
    f = 440 * 2 ** ((note - 69) / 12)
    lo, hi = int(f / 1.05 * size / RATE), int(f * 1.05 * size / RATE)
    value = 1200 * np.log2((lo + int(np.argmax(spectrum[lo:hi]))) * RATE / size / f)
    return max(0, value - 15)

def envelope(x, step=256, width=0.05):
    power = (x ** 2).mean(axis=1)
    total = np.concatenate([[0], np.cumsum(power)])
    n = int(width * RATE)
    at = np.arange(0, len(x), step)
    a, b = np.maximum(0, at - n // 2), np.minimum(len(x), at + n // 2)
    return np.sqrt((total[b] - total[a]) / (b - a)), step

# ITU-R BS.1770 weighting at 44.1 kHz, so bass and treble notes are levelled by ear.
WEIGHT = np.array([[1.5308412300, -2.6509799952, 1.1690790799, 1, -1.6636551133, 0.7125954281],
                   [1, -2, 1, 1, -1.9891696736, 0.9891990357]])
def loudness(x):
    env, _ = envelope(sosfilt(WEIGHT, x, axis=0), width=0.3)
    return env.max()

@lru_cache(8)
def load(path):
    x, rate = sf.read(path, always_2d=True, dtype='float64')
    assert rate == RATE
    return x - x.mean(axis=0)

def tone(name, root, level, take, seconds, kind):
    """One recorded note, cut to its start and tuned to the root."""
    note, path = nearest(name, root, level, take)
    x = load(path)
    shift = note - root + (cents if S[name]['tune'] else stretch)(x, note) / 100
    env, step = envelope(x, 64, 0.004)
    # Slow bows start where they can be heard, so parts stay in time.
    gate = 0.14 if kind == 'sustain' else 0.03
    start = max(0, int(np.argmax(env > gate * env[:int(1.5 * RATE / step)].max())) * step - int(0.004 * RATE))
    speed = 2 ** (shift / 12)
    size = int((seconds + 0.6) * RATE / speed)
    x = x[start:start + size]
    return resample(x, round(len(x) * speed), axis=0) if abs(shift) > 0.01 else x

def steady(x):
    """Take the slow swell out of a held note, so it speaks when the key goes down."""
    env, step = envelope(x, width=0.2)
    at = np.arange(len(env)) * step
    body = np.median(env[int(0.5 * RATE / step):]) if len(x) > RATE else env.max()
    fix = np.clip((body / (env + 1e-9)) ** 0.85, 0.4, 4)
    t = np.arange(len(x)) / RATE
    # Keep the first moments of the bow or the breath.
    return x * (np.interp(np.arange(len(x)), at, fix) * (0.35 + 0.65 * (1 - np.exp(-t / 0.05))))[:, None]

def limit(x, top):
    """Round off the first instant of a hard pluck, so it isn't quieter than a soft one."""
    peaks = np.abs(x).max(axis=1)
    x = x * min(1, 2 * top / peaks.max())
    n = int(0.003 * RATE)
    need = np.minimum(1, top / (maximum_filter1d(np.abs(x).max(axis=1), 2 * n + 1) + 1e-9))
    return x * uniform_filter1d(need, n)[:, None]

def balance(x, pan):
    if x.shape[1] == 1: x = np.repeat(x, 2, axis=1)
    return x * [min(1, 1 - pan), min(1, 1 + pan)]

def tail(x):
    """Where the note has faded into the room."""
    env, step = envelope(x)
    quiet = np.nonzero(env > env.max() * 0.004)[0]
    return min(len(x), int(quiet[-1] + 1) * step)

def make_loop(x, seconds, width):
    """Even out the end of a note, then crossfade it into an earlier moment
    that lines up. Returns the loop's start and the decay it replaces."""
    n, w = int(seconds * RATE), int(width * RATE)
    scan = min(int(0.05 * RATE), (len(x) - n - w) // 2)
    first = len(x) - n - w
    env, step = envelope(x, width=0.2)
    at = np.arange(len(env)) * step
    part = (at >= first - scan) & (at <= len(x) - int(0.1 * RATE))
    slope = np.polyfit(at[part] / RATE, np.log(env[part] + 1e-9), 1)[0]
    decay = max(0, -slope)
    # Flatten the decay and any swell inside the loop. The player adds the decay back.
    start = first + w
    level = np.interp(np.arange(len(x)), at, env)
    t = np.maximum(0, np.arange(len(x)) - start) / RATE
    ref = np.interp(start, at, env)
    fix = np.clip(ref / (level + 1e-9), 0.25, 60)
    blend = np.clip((np.arange(len(x)) - (start - w)) / w, 0, 1)
    fix = np.where(np.arange(len(x)) > len(x) - int(0.1 * RATE), fix[-int(0.1 * RATE)], fix)
    x *= (1 + (fix - 1) * blend)[:, None]
    end = x[-w:]
    zone = x[first - scan:first + scan + w]
    score = sum(correlate(zone[:, c], end[:, c], mode='valid', method='fft') for c in range(x.shape[1]))
    match = first - scan + int(score.argmax())
    other = x[match:match + w]
    same = float((end * other).sum() / (np.sqrt((end ** 2).sum() * (other ** 2).sum()) + 1e-12))
    up = np.linspace(0, 1, w)
    # Ensembles are never in phase with themselves, so hold their power steady.
    power = np.sqrt(up ** 2 + (1 - up) ** 2 + 2 * max(0, same) * up * (1 - up))
    x[-w:] = (end * (1 - up)[:, None] + other * up[:, None]) / power[:, None]
    # The compensated decay only starts inside the loop.
    return match + w, decay

@lru_cache(None)
def reference(program):
    """How loud the General MIDI version of an instrument is, so swapping sounds keeps a mix."""
    data = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(OUT / f'{program:03}.mp3'), '-ar', str(RATE),
                           '-ac', '1', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(data, 'float32').astype('float64')[:, None]
    zones = json.loads((OUT / 'zones.json').read_text())[program]['zones']
    k = RATE / 32000
    return {z[0]: loudness(x[int(z[2] * k):int((z[2] + z[3]) * k)]) for z in zones}

def render(item):
    number, (name, p) = item
    kind = p['kind']
    first = p['parts'][0][0]
    count = max(len(S[q[0]]['layers']) for q in p['parts'])
    takes = max(len(S[q[0]]['takes']) for q in p['parts'])
    speeds = {1: [100], 2: [58, 108], 3: [42, 82, 116]}[count]
    levels = reference(p['gm'])
    notes = []
    for i, velocity in enumerate(speeds):
        level = i / max(1, count - 1)
        for root in p['roots']:
            place = (root - p['roots'][0]) / (p['roots'][-1] - p['roots'][0])
            seconds = p['seconds'][0] + (p['seconds'][1] - p['seconds'][0]) * place
            for take in range(takes):
                parts = []
                for q, low, high, gain, pan in p['parts']:
                    if not low <= root <= high: continue
                    x = tone(q, root, level, take, seconds, kind)
                    if kind == 'sustain': x = steady(x)
                    if len(p['parts']) > 1: x = balance(x, pan)
                    parts.append(x * gain / loudness(x))
                size = min(max(len(x) for x in parts), int(seconds * RATE))
                x = np.zeros((size, parts[0].shape[1]))
                for y in parts: x[:min(size, len(y))] += y[:size]
                x = x[:tail(x)].copy()
                loop = decay = 0
                if kind != 'short' and len(x) > int(0.9 * seconds * RATE):
                    long, fade = (min(2.6, seconds * 0.5), 0.4) if kind == 'sustain' else (min(0.8, seconds * 0.25), 0.15)
                    loop, decay = make_loop(x, long, fade)
                    if kind == 'sustain': decay = 0
                else:
                    end = min(len(x), int(0.12 * RATE))
                    x[-end:] *= np.cos(np.linspace(0, np.pi / 2, end))[:, None] ** 2
                x[:128] *= np.linspace(0, 1, 128)[:, None]
                near = min(levels, key=lambda k: abs(k - root))
                aim = 0.6 * levels[near] + 0.4 * float(np.median(list(levels.values())))
                x *= p['level'] * aim / loudness(x)
                x = limit(x, 0.86)
                notes.append((root, velocity, x, loop, round(float(decay), 3)))
    channels = notes[0][2].shape[1]
    silence = np.zeros((2304, channels))
    stream, zones, offset = [silence], [], len(silence)
    for root, velocity, x, loop, decay in notes:
        zones.append([root, velocity, offset, len(x), loop, decay])
        stream += [x, silence]
        offset += len(x) + len(silence)
    pcm = np.concatenate(stream).astype('float32')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-nostdin', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', str(channels),
                    '-i', '-', '-codec:a', 'libmp3lame', '-b:a', '160k' if channels > 1 else '96k',
                    str(OUT / f'{number:03}.mp3')], input=pcm.tobytes(), check=True)
    print(f'{number} {name}: {len(zones)} notes, {len(pcm) / RATE:.0f} s, {pcm.nbytes / 2**20:.0f} MB decoded', flush=True)
    return number, {'length': len(pcm), 'zones': zones}

if __name__ == '__main__':
    if '--list' in sys.argv:
        files = {str(path.relative_to(SRC)) for p in PATCHES.values() for q in p['parts'] for path in recordings(q[0]).values()}
        print('\n'.join(sorted(files)))
        sys.exit()
    only = sys.argv[2:]
    table = OUT / 'studio.json'
    entries = json.loads(table.read_text()) if table.exists() else [None] * len(PATCHES)
    jobs = [(FIRST + i, item) for i, item in enumerate(PATCHES.items()) if not only or item[0] in only]
    with ProcessPoolExecutor() as pool:
        for number, entry in pool.map(render, jobs):
            entries[number - FIRST] = entry
    table.write_text(json.dumps(entries, separators=(',', ':')) + '\n')
