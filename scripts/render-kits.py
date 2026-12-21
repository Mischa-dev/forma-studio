"""Build the layered drum kits from CC0 recordings and Forma's own synthesis.

See INSTRUMENTS.md for the pinned sources. Usage:
  python3 scripts/render-kits.py SOURCES --list   list the recordings to fetch
  python3 scripts/render-kits.py SOURCES          render the kits
SOURCES holds one checkout per collection, named as in REPOS.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib, json, subprocess, sys
import numpy as np
from scipy.signal import butter, resample_poly, sosfilt

RATE = 44100
root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1])
REPOS = {
    'rusty': 'karoryfer.big-rusty-drums',
    'swirly': 'karoryfer.swirly-drums',
    'virt': 'virtuosity_drums',
    't808': 't808',
}

# A recorded hit: weighted microphones, quiet-to-loud layers and alternate takes.
def rec(title, mics, layers, takes=(1, 2), tune=0, seconds=1.0):
    return dict(title=title, mics=mics, layers=layers, takes=takes, tune=tune, seconds=seconds)

def rusty(title, path, name, layers, close='cl', takes=(1, 2), tune=0, seconds=1.0, room=0.8, extra=()):
    mics = [('rusty', f'Samples/{path}/{close}/{name}_vl{{v}}_rr{{r}}.flac', 1)]
    mics += [('rusty', f'Samples/{path}/{m}/{name}_vl{{v}}_rr{{r}}.flac', g) for m, g in (('oh', room), *extra)]
    return rec(title, mics, layers, takes, tune, seconds)

def swirly(title, folder, name, layers, ends=('',), takes=(1, 2), tune=0, seconds=1.0):
    mics = [('swirly', f'Samples/{folder}/{name}_vl{{v}}_rr{{r}}{e}.wav', g) for e, g in
            [(e, 1 if i == 0 else 0.6) for i, e in enumerate(ends)]]
    return rec(title, mics, layers, takes, tune, seconds)

def virt(title, folder, name, layers, takes=(1, 2), tune=0, seconds=1.0, close='snaremic', mics=None):
    end = '_rr{r}' if takes != (0,) else ''
    mics = mics or [(close, 1), ('oh', 0.9), ('mid', 0.4)]
    return rec(title, [('virt', f'Samples/{m}/{folder}/{m}_{name}_vl{{v}}{end}.flac', g) for m, g in mics],
               layers, takes, tune, seconds)

def local(title, ids, seconds=0.6):
    return dict(title=title, files=ids, seconds=seconds)

claps = local('Clap', ['vc-ef49c4cd5aa3', 'vc-3050e4ce7f21', 'vc-49f0b1448343'])
splash = swirly('Splash', 'splash', 'splash', (4, 11), takes=(1,), seconds=1.8)
cowbell = swirly('Cowbell', 'cowbell', 'cowbell', (3, 8), takes=(1,), seconds=0.7)

rock = {
    36: rusty('Kick', 'kick_24_nodamp/kick', 'k_nodamp', (2, 4, 6), 'kick', seconds=0.9, room=0.6),
    37: rusty('Side stick', 'snare_14/sidestick', 'sn_ss', (2, 4), 'top', seconds=0.5),
    38: rusty('Snare', 'snare_14/center', 'sn_center', (3, 6, 10), 'top', seconds=0.8, extra=[('btm', 0.45)]),
    39: claps,
    40: rusty('Electric snare · Rimshot', 'snare_14/rimshot', 'sn_rims', (2, 4, 6), 'top', seconds=0.8, extra=[('btm', 0.4)]),
    41: rusty('Low floor tom', 'tom_22/center', 't22', (3, 7), takes=(1,), seconds=1.4),
    42: rusty('Closed hi-hat', 'hihat_14/tc', 'ht_tc', (2, 5, 8), seconds=0.45),
    43: rusty('High floor tom', 'tom_18/center', 't18', (3, 7), takes=(1,), seconds=1.3),
    44: rusty('Pedal hi-hat', 'hihat_14/chik', 'ht_chik', (2, 5), takes=(1,), seconds=0.5),
    45: rusty('Low tom', 'tom_15/center', 't15', (3, 7), takes=(1,), seconds=1.1),
    46: rusty('Open hi-hat', 'hihat_14/open', 'ht_open', (2, 4, 6), takes=(1,), seconds=1.8),
    47: rusty('Low-mid tom', 'tom_15/center', 't15', (3, 7), takes=(2,), tune=2, seconds=1.0),
    48: rusty('Hi-mid tom', 'tom_14/center', 't14', (2, 6), takes=(1,), seconds=1.0),
    49: rusty('Crash', 'crash_17/cr', 'cr', (2, 5), takes=(1,), seconds=3.2),
    50: rusty('High tom', 'tom_14/center', 't14', (2, 6), takes=(2,), tune=3, seconds=0.9),
    51: rusty('Ride', 'ride_22/rd', 'rd', (3, 6, 9), takes=(1,), seconds=2.4),
    52: rusty('China', 'china_18/cn', 'cn', (2, 5), takes=(1,), seconds=2.4),
    53: rusty('Ride bell', 'ride_22/bl', 'rd_bl', (2, 4), takes=(1,), seconds=2.2),
    55: splash,
    56: cowbell,
    57: rusty('Crash 2 · Sizzle', 'crash_sizzle_17/cr', 'crs', (2, 6), takes=(1,), seconds=3.2),
    59: rusty('Ride 2 · Sizzle', 'ride_sizzle_19/rd', 'rds', (3, 8), takes=(1,), seconds=2.4),
}
jazz = {
    36: virt('Kick', 'kick', 'kick_snon', (1, 3, 4), close='kickmic', seconds=0.9),
    37: virt('Side stick', 'snare', 'snare_crossstick', (6, 14), takes=(0,), seconds=0.5),
    38: virt('Snare', 'snare', 'snare_center', (10, 22, 34), takes=(0,), seconds=0.8),
    39: claps,
    40: virt('Electric snare · Rimshot', 'snare', 'snare_rimshot', (3, 7, 11), takes=(0,), seconds=0.8),
    41: virt('Low floor tom', 'ltom', 'ltom_center', (6, 14), takes=(0,), tune=-3, seconds=1.4),
    42: virt('Closed hi-hat', 'hh', 'hh_closed', (1, 3, 4), seconds=0.45),
    43: virt('High floor tom', 'ltom', 'ltom_center', (7, 15), takes=(0,), seconds=1.2),
    44: virt('Pedal hi-hat', 'hh', 'hh_pedal', (1, 3), takes=(1,), seconds=0.5),
    45: virt('Low tom', 'ltom', 'ltom_offcenter', (5, 11), takes=(0,), tune=2, seconds=1.1),
    46: virt('Open hi-hat', 'hh', 'hh_open', (1, 3, 4), takes=(1,), seconds=1.8),
    47: virt('Low-mid tom', 'htom', 'htom_center', (5, 13), takes=(0,), tune=-2, seconds=1.0),
    48: virt('Hi-mid tom', 'htom', 'htom_center', (6, 14), takes=(0,), seconds=0.9),
    49: virt('Crash', 'crash', 'crash_crash', (1, 3), takes=(1,), seconds=3.2),
    50: virt('High tom', 'htom', 'htom_offcenter', (6, 14), takes=(0,), tune=3, seconds=0.8),
    51: virt('Ride', 'ride', 'ride_ride', (1, 2, 3), seconds=2.4),
    52: swirly('China', 'china', 'china', (4, 11), takes=(1,), seconds=2.2),
    53: virt('Ride bell', 'ride', 'ride_bell', (1, 3), takes=(1,), seconds=2.2),
    55: splash,
    56: rec('Cowbell', [('virt', 'Samples/perc/oh/cowbell/Cowbell1_Normal_v{v}_rr{r}_Overhead.wav', 1)], (1, 3), (1,), 0, 0.7),
    57: virt('Crash 2 · Sizzle', 'crash', 'crash_sizzle', (1, 3), takes=(1,), seconds=3.2),
    59: virt('Ride 2 · Flat', 'flatride', 'flatride_ride', (1, 3), takes=(1,), seconds=2.2),
}
indie = {
    **rock,
    36: swirly('Kick', 'marching_kick', 'marching_kick', (7, 14, 21), ('_beater', '_reso'), seconds=0.9),
    38: swirly('Snare', 'snare_main', 'snare_hit', (4, 8, 12), ('_top', '_btm'), seconds=0.7),
    40: swirly('Electric snare · Edge', 'snare_edge', 'snare_edge', (4, 7, 10), ('_top', '_btm'), seconds=0.7),
    41: swirly('Low floor tom', 'tom_floor', 'tom_floor', (5, 11), takes=(1,), seconds=1.3),
    42: swirly('Closed hi-hat', 'hat_closed', 'hh_closed', (4, 8, 12), seconds=0.45),
    43: swirly('High floor tom', 'tom_mlow', 'tom_mlow', (5, 11), takes=(1,), seconds=1.2),
    44: swirly('Pedal hi-hat', 'hat_foot', 'hh_foot', (3, 8), takes=(1,), seconds=0.5),
    45: swirly('Low tom', 'tom_xmed', 'tom_xmed', (4, 9), takes=(1,), seconds=1.0),
    46: swirly('Open hi-hat', 'hat_open', 'hh_open', (4, 9, 13), takes=(1,), seconds=1.8),
    47: swirly('Low-mid tom', 'tom_mhi', 'tom_mhi', (4, 9), takes=(1,), seconds=1.0),
    48: swirly('Hi-mid tom', 'tom_mhi', 'tom_mhi', (4, 9), takes=(2,), tune=2, seconds=0.9),
    49: swirly('Crash', 'crash', 'crash', (4, 11), takes=(1,), seconds=3.0),
    50: swirly('High tom', 'tom_vhi', 'tom_vhi', (3, 8), takes=(1,), seconds=0.8),
    51: swirly('Ride', 'ride', 'ride', (5, 9, 14), takes=(1,), seconds=2.4),
    52: swirly('China', 'china', 'china', (4, 11), takes=(1,), seconds=2.2),
    57: swirly('Crash 2 · Broken', 'crash_broken', 'crash', (4, 11), takes=(1,), seconds=2.4),
}
brush = {
    **rock,
    36: rusty('Kick', 'kick_24/kick', 'k', (2, 5, 8), 'kick', seconds=0.9, room=0.7),
    38: rusty('Snare · Brush', 'snare_14/brush', 'sn_b', (2, 5, 8), 'top', seconds=0.7, extra=[('btm', 0.4)]),
    40: rusty('Electric snare · Brush dig', 'snare_14/bdig', 'sn_bdig', (2, 4), 'top', seconds=0.7, extra=[('btm', 0.4)]),
    41: rusty('Low floor tom', 'tom_22/brush', 't22_b', (2, 5), takes=(1,), seconds=1.2),
    42: rusty('Closed hi-hat', 'hihat_14/tc_brush', 'ht_tc_b', (1, 3, 5), seconds=0.45),
    43: rusty('High floor tom', 'tom_18/brush', 't18_b', (2, 5), takes=(1,), seconds=1.1),
    45: rusty('Low tom', 'tom_15/brush', 't15_b', (2, 5), takes=(1,), seconds=1.0),
    46: rusty('Open hi-hat', 'hihat_14/open_brush', 'ht_open_b', (1, 4), takes=(1,), seconds=1.6),
    47: rusty('Low-mid tom', 'tom_15/brush', 't15_b', (2, 5), takes=(2,), tune=2, seconds=0.9),
    48: rusty('Hi-mid tom', 'tom_14/brush', 't14_b', (2, 5), takes=(1,), seconds=0.9),
    49: rusty('Crash', 'crash_17/brush', 'cr_b', (1, 4), takes=(1,), seconds=2.6),
    50: rusty('High tom', 'tom_14/brush', 't14_b', (2, 5), takes=(2,), tune=3, seconds=0.8),
    51: rusty('Ride', 'ride_22/brush', 'rd_b', (1, 3, 4), takes=(1,), seconds=2.0),
    52: rusty('China', 'china_18/brush', 'cn_b', (1, 4), takes=(1,), seconds=2.0),
    57: rusty('Crash 2 · Sizzle', 'crash_sizzle_17/brush', 'crs_b', (1, 4), takes=(1,), seconds=2.6),
    59: rusty('Ride 2 · Sizzle', 'ride_sizzle_19/brush', 'rds_b', (1, 4), takes=(1,), seconds=2.0),
}
# The upstream lo-fi microphone, slowed a little, darkened and run through a 12-bit sampler.
dusty = {}
for row, hit in jazz.items():
    hit = {**hit, 'dust': True, 'tune': hit.get('tune', 0) - 1.5, 'seconds': min(hit['seconds'], 2)}
    if 'mics' in hit and hit['mics'][0][1].startswith('Samples/') and len(hit['mics']) == 3:
        lo = hit['mics'][1][1].replace('/oh/', '/lofi/').replace('oh_', 'lofi_')
        hit['mics'] = [('virt', lo, 1), (*hit['mics'][0][:2], 0.7)]
        hit['takes'] = hit['takes'][:1]
        hit['layers'] = hit['layers'][-2:]
    dusty[row] = hit
def machine(title, path, tune=0, seconds=2.0):
    return rec(title, [('t808', path + '.WAV', 1)], (0,), (0,), tune, seconds)
eight = {
    36: machine('Kick', 'bd8/BD5050'),
    37: machine('Side stick', 'rs8/RS'),
    38: machine('Snare', 'sd8/SD5050'),
    39: machine('Clap', 'cp8/CP'),
    40: machine('Electric snare · Snappy', 'sd8/SD7575'),
    41: machine('Low floor tom', 'lt8/LT25'),
    42: machine('Closed hi-hat', 'ch8/CH'),
    43: machine('High floor tom', 'lt8/LT75'),
    44: machine('Pedal hi-hat', 'oh8/OH00', seconds=0.2),
    45: machine('Low tom', 'mt8/MT25'),
    46: machine('Open hi-hat', 'oh8/OH50'),
    47: machine('Low-mid tom', 'mt8/MT75'),
    48: machine('Hi-mid tom', 'ht8/HT25'),
    49: machine('Crash', 'cy8/CY5075', seconds=2.6),
    50: machine('High tom', 'ht8/HT75'),
    51: machine('Ride', 'cy8/CY7525', seconds=1.8),
    52: machine('China', 'cy8/CY0050', tune=-3, seconds=2.2),
    53: machine('Ride bell', 'cl8/CL', tune=-7),
    55: machine('Splash', 'cy8/CY7500', tune=4, seconds=1.2),
    56: machine('Cowbell', 'cb8/CB'),
    57: machine('Crash 2', 'cy8/CY2575', seconds=2.6),
    59: machine('Ride 2', 'cy8/CY1025', tune=2, seconds=1.8),
}

# ---------------------------------------------------------------- synthesis
rng = np.random.default_rng(808)
def time(s): return np.arange(int(s * RATE)) / RATE
def band(x, lo=None, hi=None, order=2):
    if lo: x = sosfilt(butter(order, lo, 'high', fs=RATE, output='sos'), x)
    if hi: x = sosfilt(butter(order, hi, 'low', fs=RATE, output='sos'), x)
    return x
def noise(t): return rng.uniform(-1, 1, len(t))
def fall(t, tau): return np.exp(-t / tau)
def tone(t, f, shape='sine'):
    p = np.cumsum(np.broadcast_to(f, t.shape)) / RATE
    if shape == 'sine': return np.sin(2 * np.pi * p)
    if shape == 'tri': return 2 * abs(2 * (p % 1) - 1) - 1
    # Sum harmonics below Nyquist so bright machine hats do not alias.
    top = int(18000 / np.max(f))
    return sum(np.sin(2 * np.pi * p * k) / k for k in range(1, max(2, top + 1), 2))
def drive(x, k): return np.tanh(x * k) / np.tanh(k)
def crush(x, bits, hold):
    y = np.repeat(x[::hold], hold)[: len(x)]
    return np.round(y * 2 ** (bits - 1)) / 2 ** (bits - 1)
def wide(x, y): return np.stack([x + 0.35 * y, x - 0.35 * y], 1)

def kick(base, sweep, tau, seconds, push=1.6, click=0.25):
    t = time(seconds)
    f = base + sweep * fall(t, 0.012) + sweep * 0.22 * fall(t, 0.05)
    x = tone(t, f) * fall(t, tau) + click * band(noise(t), 2500, 11000) * fall(t, 0.0025)
    return drive(x, push)
def snare(body, ring, sizzle, bright=9500, push=1.4, seconds=0.5):
    t = time(seconds)
    x = 0.75 * tone(t, body * (1 + 0.55 * fall(t, 0.012))) * fall(t, ring)
    x += 0.4 * tone(t, body * 1.78, 'tri') * fall(t, ring * 0.6)
    x += 0.95 * band(noise(t), 1400, bright) * fall(t, sizzle)
    x += 0.35 * band(noise(t), 4500) * fall(t, 0.012)
    return drive(x, push)
def clap(tail, lo=900, hi=5200, seconds=0.5):
    t = time(seconds)
    def side():
        x = np.zeros_like(t)
        for i, at in enumerate((0, 0.0105, 0.0205, 0.031)):
            d = np.clip(t - at, 0, None)
            x += (t >= at) * fall(d, 0.006 if i < 3 else tail) * noise(t) * (1 if i < 3 else 0.8)
        return band(x, lo, hi)
    return wide(side(), side())
METAL = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)
def metal(t, k=1.0): return sum(tone(t, f * k, 'square') for f in METAL) / 5
def hat(tau, k=1.6, lo=7000, seconds=0.3, air=0.7):
    t = time(seconds)
    env = fall(t, tau) * np.minimum(1, t / 0.0004)
    return band(metal(t, k) + air * noise(t), lo, None, 3) * env
def cymbal(tau, k=1.9, lo=3500, seconds=2.6, air=1.0, ping=0.0):
    t = time(seconds)
    env = 0.55 * fall(t, tau * 0.18) + 0.45 * fall(t, tau)
    def side(d): return band(metal(t, k * d) + air * noise(t), lo, 15500) * env
    x = wide(side(1), side(1.013) - side(0.991))
    if ping:
        x += (ping * sum(tone(t, f) * fall(t, tau * g) for f, g in ((2870, 0.5), (4310, 0.35), (6120, 0.25))))[:, None]
    return x
def tom(f, tau=0.2, sweep=0.9, seconds=0.9, push=1.3):
    t = time(seconds)
    x = tone(t, f * (1 + sweep * fall(t, 0.022))) * fall(t, tau) + 0.12 * band(noise(t), 1000, 6000) * fall(t, 0.008)
    return drive(x, push)
def rim(f=1720, seconds=0.12):
    t = time(seconds)
    return drive((tone(t, f, 'tri') + 0.8 * tone(t, f * 0.29, 'tri')) * fall(t, 0.009) + 0.3 * noise(t) * fall(t, 0.002), 2)
def bell(a, b, tau, seconds=0.6):
    t = time(seconds)
    return band((tone(t, a, 'square') + tone(t, b, 'square')) * (0.4 * fall(t, 0.012) + 0.6 * fall(t, tau)), 420, 5200)
def fm(f, ratio, depth, tau, seconds):
    t = time(seconds)
    return np.sin(2 * np.pi * f * t + depth * fall(t, tau * 0.5) * np.sin(2 * np.pi * f * ratio * t)) * fall(t, tau)

def machine_kit(parts, toms, cym):
    lo, hi = toms
    steps = [41, 43, 45, 47, 48, 50]
    parts.update({n: tom(lo * (hi / lo) ** (i / 5), **cym.get('tom', {})) for i, n in enumerate(steps)})
    k = cym.get('k', 1.9)
    air = cym.get('air', 1)
    parts.update({
        49: cymbal(0.85, k, 3800, 2.8, air), 57: cymbal(1.05, k * 0.9, 3000, 3.0, air),
        51: cymbal(0.7, k * 1.25, 5200, 2.2, air * 0.45, 0.35), 59: cymbal(0.55, k * 1.1, 4200, 1.8, air * 0.55, 0.22),
        53: cymbal(0.6, k * 1.3, 5600, 1.8, 0.1, 0.9),
        52: np.tanh(2.4 * cymbal(0.5, k * 0.72, 1700, 1.8, air * 1.4)), 55: cymbal(0.26, k * 1.35, 4600, 1.1, air),
    })
    titles = {36: 'Kick', 37: 'Side stick', 38: 'Snare', 39: 'Clap', 40: 'Electric snare', 41: 'Low floor tom',
              42: 'Closed hi-hat', 43: 'High floor tom', 44: 'Pedal hi-hat', 45: 'Low tom', 46: 'Open hi-hat',
              47: 'Low-mid tom', 48: 'Hi-mid tom', 49: 'Crash', 50: 'High tom', 51: 'Ride', 52: 'China',
              53: 'Ride bell', 55: 'Splash', 56: 'Cowbell', 57: 'Crash 2', 59: 'Ride 2'}
    return {n: dict(title=titles[n], pcm=parts[n]) for n in titles}

def club():
    return machine_kit({
        36: kick(49, 210, 0.2, 0.7, 1.9, 0.35), 37: rim(), 38: snare(188, 0.075, 0.12), 39: clap(0.11),
        40: snare(224, 0.06, 0.19, 11000), 42: hat(0.036), 44: hat(0.06, 1.5), 46: hat(0.24, 1.6, seconds=1.0),
        56: bell(562, 845, 0.09),
    }, (82, 196), dict(tom=dict(tau=0.21, sweep=0.7)))
def trap():
    t = time(0.35)
    snap = snare(205, 0.05, 0.085, 13000, 2.2, 0.35)
    snap += 0.5 * band(noise(t), 2600, 8000) * fall(t, 0.05)
    return machine_kit({
        36: kick(49, 260, 0.62, 2.2, 2.7, 0.3), 37: rim(2100), 38: snap, 39: clap(0.075, 1200, 8500),
        40: snare(330, 0.04, 0.13, 14000, 2.0, 0.4), 42: hat(0.021, 1.9, 8200, 0.16), 44: hat(0.04, 1.8, 7800, 0.25),
        46: hat(0.17, 1.9, 7600, 0.8), 56: bell(587, 880, 0.14),
    }, (58, 150), dict(tom=dict(tau=0.42, sweep=1.4, seconds=1.5, push=2), k=2.1))
def pop():
    t = time(0.42)
    ring = fm(523.25, 1.41, 5, 0.09, 0.42)
    crack = drive(snare(262, 0.05, 0.1, 15000, 3, 0.42) + 0.45 * ring + 0.5 * band(noise(t), 6000) * (t < 0.13), 2.5)
    return machine_kit({
        36: drive(kick(55, 420, 0.16, 0.5, 5, 0.6), 2.5), 37: fm(1864, 2.76, 3, 0.02, 0.15), 38: crack,
        39: drive(clap(0.09, 1500, 11000), 2.5), 40: drive(fm(349.23, 2.51, 9, 0.12, 0.45) + 0.7 * band(noise(time(0.45)), 3000) * fall(time(0.45), 0.09), 2),
        42: crush(hat(0.024, 2.4, 6500, 0.18), 6, 3), 44: crush(hat(0.05, 2.2, 6000, 0.25), 5, 4),
        46: crush(hat(0.19, 2.4, 6000, 0.9), 6, 3), 56: fm(1046.5, 1.5, 2.5, 0.16, 0.7),
    }, (110, 440), dict(tom=dict(tau=0.17, sweep=5.5, seconds=0.6, push=2.6), k=2.5, air=0.7))

COLLECTIONS = {
    'rusty': ('Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.big-rusty-drums'),
    'swirly': ('Karoryfer Samples', 'https://github.com/sfzinstruments/karoryfer.swirly-drums'),
    'virt': ('Versilian Studios & Austin McMahon', 'https://github.com/sfzinstruments/virtuosity_drums'),
    't808': ('Michael Fischer / Technopolis', 'https://github.com/tidalcycles/sounds-tr808-fischer'),
    'local': ('Versilian Studios', 'https://github.com/sgossner/VCSL'),
    'synth': ('Forma', 'https://github.com/Mischa-dev/forma-studio'),
}
for kit, amount in ((rock, 0.45), (indie, 0.45), (jazz, 0.25), (brush, 0.25)):
    for n in (36, 38, 40, 41, 43, 45, 47, 48, 50):
        kit[n] = {**kit[n], 'press': amount}
for kit in (rock, indie, jazz, brush, dusty):
    for n in kit:
        kit[n] = {**kit[n], 'floor': 26 if n in (36, 41, 43) else 45 if n in (45, 47, 48, 50) else 70 if n in (37, 38, 39, 40) else 170}
KITS = {'Big Studio': rock, 'Jazz Club': jazz, 'Indie Garage': indie, 'Soft Brushes': brush, 'Dusty Tape': dusty, 'Studio 808': eight}

def takes(hit):
    """Yield the microphone paths for every layer, soft first."""
    return [[[(r, p.format(v=v, r=k), g) for r, p, g in hit['mics']] for k in hit['takes']] for v in hit['layers']]
if '--list' in sys.argv:
    paths = {(r, p) for kit in KITS.values() for hit in kit.values() if 'mics' in hit
             for layer in takes(hit) for take in layer for r, p, _ in take}
    for r, p in sorted(paths): print(REPOS[r], p)
    sys.exit()

def load(path):
    if not path.exists(): raise SystemExit(f'Missing source {path}')
    count = int(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels',
                                '-of', 'csv=p=0', path], check=True, capture_output=True, text=True).stdout.strip().strip(','))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ar', str(RATE), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    data = np.frombuffer(raw, '<f4').reshape(-1, count).astype(float)
    return np.repeat(data, 2, 1) if count == 1 else data[:, :2]
def punch(x, amount):
    """Even out a drum's first few milliseconds and its body, as a console compressor would."""
    x = x / abs(x).max()
    level = abs(x).max(1)
    env = np.empty_like(level)
    up, down, e = 1 - np.exp(-1 / (0.004 * RATE)), 1 - np.exp(-1 / (0.09 * RATE)), 0.0
    for i, v in enumerate(level):
        e += (v - e) * (up if v > e else down)
        env[i] = e
    gain = (np.maximum(env, 0.06) / 0.06) ** -amount
    x = x * gain[:, None]
    x /= abs(x).max()
    return np.tanh(1.8 * x) / np.tanh(1.8)
def finish(x, seconds, tune=0, dust=False, press=0, synth=False, floor=0):
    if x.ndim == 1: x = x[:, None]
    # Keep pedal thumps and stand rumble out of hats and cymbals.
    if floor: x = np.stack([band(ch, floor) for ch in x.T], 1)
    if synth: x = np.stack([band(ch, None, 16000, 4) for ch in x.T], 1)
    if tune:
        step = 2 ** (-tune / 12)
        x = resample_poly(x, round(step * 1000), 1000, axis=0)
    if dust:
        x = np.stack([band(ch, 45, 7200) for ch in x.T], 1)
        x = np.tanh(2.2 * x / (abs(x).max() or 1)) / np.tanh(2.2)
        x = np.stack([band(crush(ch, 10, 2), None, 9500) for ch in x.T], 1)
    level = abs(x).max(1)
    peak = level.max()
    onset = np.argmax(level > peak * 0.06)
    x = x[max(0, onset - 66):][: int(seconds * RATE)]
    x[:33] *= np.linspace(0, 1, 33)[: len(x), None]
    if press:
        x = punch(x, press)
        peak = abs(x).max()
    quiet = np.nonzero(abs(x).max(1) > peak * 0.0025)[0]
    x = x[: quiet[-1] + 1].copy()
    tail = min(len(x), max(400, int(len(x) * 0.3)))
    x[-tail:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, tail)))[:, None]
    x *= 0.84 / abs(x).max()
    if x.shape[1] == 2 and abs(x[:, 0] - x[:, 1]).max() < 0.002: x = x[:, :1]
    return x
def loudness(x):
    """Loudest 60 ms, weighted towards the range ears favor."""
    y = np.stack([band(ch, 38) + 0.58 * band(ch, 1500) for ch in x.T], 1)
    power = (y ** 2).mean(1)
    n = min(len(power), int(0.06 * RATE))
    return float(np.sqrt(np.convolve(power, np.ones(n) / n, 'valid').max()))
def match(layers):
    """Velocity sets the volume, so layers change the tone and keep one loudness."""
    want = loudness(layers[-1][0])
    return [[x * min(want / loudness(x), 0.95 / abs(x).max()) for x in layer] for layer in layers]
# Balance pads by ear-weighted loudness, relative to the snare.
MIX = {36: 1.3, 37: 0.5, 38: 1.0, 39: 0.85, 40: 1.0, 42: 0.42, 44: 0.34, 46: 0.5, 51: 0.42, 53: 0.42, 59: 0.42, 56: 0.45}
def balance(row, hit):
    return round(min(1.25, max(0.12, 0.3 * MIX.get(int(row), 0.62 if int(row) in (49, 52, 55, 57) else 0.9) / hit)), 2)
def encode(x):
    pcm = (x * 32767).astype('<i2').tobytes()
    key = 'k4-' + hashlib.sha256(pcm).hexdigest()[:16]
    path = root / 'public/sounds' / f'{key}.mp3'
    if not path.exists():
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(RATE), '-ac', str(x.shape[1]), '-i', '-',
                        '-map_metadata', '-1', '-fflags', '+bitexact', '-q:a', '3', path], input=pcm, check=True)
    data = load(path)
    level = abs(data).max(1)
    return key, [round(len(data) / RATE, 6), [min(100, round(float(b.max()) * 100)) for b in np.array_split(level, 48)]]

def export(layers):
    layers = match(layers)
    return [[encode(x) for x in layer] for layer in layers], loudness(layers[-1][0])
def build(hit):
    if 'pcm' in hit: return export([[finish(hit['pcm'], 4, synth=True)]]), 'synth'
    if 'files' in hit:
        out = [finish(load(root / 'public/sounds' / f'{i}.mp3'), hit['seconds'], hit.get('tune', 0), hit.get('dust'))
               for i in hit['files']]
        return export([out]), 'local'
    layers = []
    for layer in takes(hit):
        row = []
        for take in layer:
            mics = [(load(src / REPOS[r] / p), g) for r, p, g in take]
            x = np.zeros((max(len(m) for m, _ in mics), 2))
            for m, g in mics: x[: len(m)] += g * m
            row.append(finish(x, hit['seconds'], hit['tune'], hit.get('dust'), hit.get('press', 0), floor=hit.get('floor', 0)))
        layers.append(row)
    return export(layers), hit['mics'][0][0]

KITS.update({'Club 909': club(), 'Trap Night': trap(), 'Hyperpop': pop()})
bank, peaks = {}, {}
with ThreadPoolExecutor(4) as pool:
    for name, kit in KITS.items():
        rows = {}
        for (row, hit), ((layers, loud), origin) in zip(kit.items(), pool.map(build, kit.values())):
            rows[str(row)] = [hit['title'], origin, balance(row, loud), [[key for key, _ in layer] for layer in layers]]
            for i, layer in enumerate(layers):
                for j, (key, (length, shape)) in enumerate(layer):
                    # The loudest first take is the pad's own sample, so it needs a waveform.
                    main = i == len(layers) - 1 and j == 0
                    peaks[key] = [length, shape] if main or len(peaks.get(key, [])) == 2 else [length]
        bank[name] = rows
        ids = {k for r in rows.values() for layer in r[3] for k in layer}
        print(name, len(rows), 'pads', len(ids), 'files', round(sum(peaks[k][0] for k in ids)), 's', flush=True)
credits = {k: list(v) for k, v in COLLECTIONS.items()}
(root / 'src/kitBank.json').write_text(json.dumps({'credits': credits, 'kits': bank}, separators=(',', ':'), ensure_ascii=False) + '\n')
(root / 'src/kitPeaks.json').write_text(json.dumps(peaks, separators=(',', ':')) + '\n')
