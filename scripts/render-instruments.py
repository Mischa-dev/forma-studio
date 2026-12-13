"""Create the Forma multisamples from FluidR3_GM.sf2. See INSTRUMENTS.md."""
import ctypes as c
import ctypes.util
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

os.environ.setdefault('OMP_NUM_THREADS', '1')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np
from scipy.signal import correlate

RATE = 32000
SOURCE = '74594e8f4250680adf590507a306655a299935343583256f3b722c48a1bc1cb0'
TARGET = Path(__file__).resolve().parents[1] / 'public/instruments'
LIB = c.CDLL(c.util.find_library('fluidsynth'))
P = c.c_void_p
I = c.c_int
S = c.c_char_p


def bind(name, result, *args):
    f = getattr(LIB, name)
    f.restype, f.argtypes = result, args
    return f


def synth(source, bank_number=0):
    settings = bind('new_fluid_settings', P)()
    for option in (b'synth.chorus.active', b'synth.reverb.active', b'synth.lock-memory'):
        bind('fluid_settings_setint', I, P, S, I)(settings, option, 0)
    bind('fluid_settings_setnum', I, P, S, c.c_double)(settings, b'synth.sample-rate', RATE)
    engine = bind('new_fluid_synth', P, P)(settings)
    bank = bind('fluid_synth_sfload', I, P, S, I)(engine, os.fsencode(source), 1)
    assert bank >= 0
    select = bind('fluid_synth_program_select', I, P, I, I, I, I)
    on = bind('fluid_synth_noteon', I, P, I, I, I)
    stop = bind('fluid_synth_all_sounds_off', I, P, I)
    write = bind('fluid_synth_write_float', I, P, I, P, I, I, P, I, I)

    def render(program, key, velocity, seconds):
        frames = int(seconds * RATE)
        out = np.zeros((frames+256, 2), dtype='float32')
        ptr = out.ctypes.data
        stop(engine, 0)
        write(engine, 256, ptr, 0, 2, ptr, 1, 2)
        assert select(engine, 0, bank, bank_number, program) == 0
        on(engine, 0, key, velocity)
        write(engine, frames, ptr, 0, 2, ptr, 1, 2)
        return out[:frames]

    return render


def configuration(p):
    # MIDI root tones, velocity layers, seconds per tone, stereo, loop behaviour.
    # Melodic outliers beyond each range are played by pitching the nearest zone.
    layers = [64, 108] if p in [0, 1, 4, 24, 25, 33, 40] else [104]
    keys = range(30, 91, 5)
    duration = 1.85
    if p <= 7:
        keys = range(21, 109, 3 if p in [0, 1, 4] else 4)
        duration = 3.6 if not p else 2.8
    elif p <= 15:
        keys, duration = range(36, 97, 4), 2.15
    elif 24 <= p <= 31:
        keys, duration = range(39, 91, 3), 2.8
    elif 32 <= p <= 39:
        keys, duration = range(21, 70, 3), 2.45
    elif 40 <= p <= 43:
        low = [51, 45, 33, 24][p-40]
        keys, duration = range(low, low+45, 3), 2.2
    elif 44 <= p <= 55:
        keys, duration = range(32, 97, 4), 2.45
    elif 56 <= p <= 79:
        keys, duration = range(36, 97, 4), 1.85
    elif 80 <= p <= 87:
        keys, duration = range(30, 91, 6), 1.45
    elif 88 <= p <= 103:
        keys, duration = range(30, 91, 6), 2.7
    elif p >= 112:
        keys, duration = range(36, 85, 6), 2.2 if p < 120 else 3.5
    stereo = p in [0, 1, 2, 3, 4, 24, 25, 40, 42, 46, 48, 49, 52]
    one_shot = p in [13, 28, 45, 47, 55, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 123, 124, 127]
    return keys, layers, duration, stereo, one_shot


def normalize(data, target):
    # Normalize to short-window loudness while protecting sharp transients.
    blocks = data.reshape(len(data)//1600, -1)
    rms = np.sqrt((blocks**2).mean(axis=1))
    peak = rms.max()
    if peak < 0.000001:
        return None, 0
    data *= min(target / peak, .76 / np.abs(data).max())
    return data, rms[-4:].mean() / peak


def make_loop(data):
    # Find a phase-aligned sustain segment by correlating the tail with an
    # earlier window. Crossfade to make the sample before loopStart adjacent
    # to the first sample in the loop. This also works for evolving textures.
    width = round(.155*RATE)
    length = round(.62*RATE)
    scan = round(.038*RATE)
    tail = data[-width:]
    first = len(data)-length-width-scan
    zone = data[first:first+width+2*scan]
    scores = sum(correlate(zone[:,c], tail[:,c], mode='valid', method='fft') for c in range(data.shape[1]))
    match = first+int(scores.argmax())
    mix = np.linspace(0, 1, width)[:,None]
    data[-width:] = tail*(1-mix) + data[match:match+width]*mix
    return match+width


def encode(render, program):
    keys, layers, duration, stereo, one_shot = configuration(program)
    channels = 2 if stereo else 1
    silence = np.zeros((2048, channels), dtype='float32')
    stream = [silence]
    zones = []
    offset = len(silence)
    target = .167 if 40 <= program <= 55 or 88 <= program <= 103 else .208
    for velocity in layers:
        for key in keys:
            data = render(program, key, velocity, duration)
            if not stereo:
                data = data.mean(axis=1, keepdims=True)
            data, remaining = normalize(data, target)
            if data is None:
                continue
            loop = 0
            decay = 0
            if not one_shot and remaining > .03:
                loop = make_loop(data)
                if remaining < .55:
                    decay = round(float(-np.log(remaining)) / duration, 3)
            else:
                data[-1600:] *= np.linspace(1, 0, 1600)[:,None]
            data[:24] *= np.linspace(0, 1, 24)[:,None]
            zones.append([key, velocity, offset, len(data), loop, decay])
            stream += [data, silence]
            offset += len(data) + len(silence)
    if not zones:
        raise ValueError(f'No samples for program {program}')
    samples = np.concatenate(stream)
    target = TARGET / f'{program:03}'
    # One gapless MP3 per program means one request and one decode.
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-nostdin', '-y', '-f', 'f32le', '-ar', str(RATE),
                    '-ac', str(channels), '-i', '-', '-codec:a', 'libmp3lame', '-b:a',
                    '96k' if stereo else '64k', str(target)+'.mp3'], input=samples.tobytes(), check=True)
    return {'length':len(samples), 'zones':zones}


if __name__ == '__main__':
    source = Path(sys.argv[1])
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE:
        raise ValueError('Expected the FluidR3 GM soundfont listed in INSTRUMENTS.md')
    TARGET.mkdir(exist_ok=True, parents=True)
    sample = synth(source)
    programs = []
    for i in range(128):
        entry = encode(sample, i)
        programs.append(entry)
        print(i, len(entry['zones']), int(entry['length']/RATE), flush=True)
    (TARGET/'zones.json').write_text(json.dumps(programs, separators=(',', ':'))+'\n')
