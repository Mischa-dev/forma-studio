"""Build the sampled pads from the licensed FluidR3 bank. See INSTRUMENTS.md."""
from pathlib import Path
import runpy, sys, hashlib, subprocess, json
lib = runpy.run_path(str(Path(__file__).with_name('render-instruments.py')))
np, rate = lib['np'], lib['RATE']
root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1])
assert hashlib.sha256(src.read_bytes()).hexdigest() == lib['SOURCE']
render = lib['synth'](src, 128)
hits = 'Kick|Side stick|Snare|Clap|Electric snare|Low floor tom|Closed hi-hat|High floor tom|Pedal hi-hat|Low tom|Open hi-hat|Low-mid tom|Hi-mid tom|Crash|High tom|Ride|China|Ride bell|Tambourine|Splash|Cowbell|Crash 2|Vibraslap|Ride 2|High bongo|Low bongo|Muted high conga|Open high conga|Low conga|High timbale|Low timbale|High agogo|Low agogo|Cabasa|Maracas|Short whistle|Long whistle|Short guiro|Long guiro|Claves|High woodblock|Low woodblock|Mute cuica|Open cuica|Mute triangle|Open triangle'.split('|')
packs = {}
for program, label in [(0,'Standard'),(8,'Room'),(16,'Power'),(24,'Electronic'),(25,'TR-808'),(32,'Jazz'),(40,'Brush')]:
    rows = {}
    for n, name in enumerate(hits,36):
        if program and n>59: break
        x = render(program,n,111,5)
        peak = abs(x).max()
        if peak<0.00001: continue
        x *= 0.84 / peak
        nz = np.where(abs(x).max(axis=1)>0.00065)[0]
        x = x[max(0,nz[0]-80):nz[-1]+1600]
        x[-320:] *= np.linspace(1,0,min(320,len(x)))[:,None]
        sound = (x*32767).astype('<i2').tobytes()
        key = 'r3-'+hashlib.sha256(sound).hexdigest()[:16]
        path = root/'public/sounds'/f'{key}.mp3'
        if not path.exists():
            subprocess.run(['ffmpeg','-loglevel','error','-f','s16le','-ar',str(rate),'-ac','2','-i','-','-q:a','2',str(path)],input=sound,check=True)
        rows[n] = [key,name]
    packs['Fluid '+label] = rows
    print(label,len(rows),flush=True)
(root/'src/drumBank.json').write_text(json.dumps(packs,indent=2)+'\n')

# Read the trimmed encoded files so the sampler and waveform use matching bounds.
metadata = {}
for entries in packs.values():
    for key, name in entries.values():
        if key in metadata:
            continue
        path = root/'public/sounds'/f'{key}.mp3'
        pcm = subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(path),'-ar',str(rate),'-ac','1','-f','f32le','-'])
        frames = abs(np.frombuffer(pcm, dtype='<f4'))
        metadata[key] = [len(frames)/rate, [min(100, round(float(b.max())*100)) for b in np.array_split(frames, 48)]]
(root/'src/drumPeaks.json').write_text(json.dumps(metadata, separators=(',', ':'))+'\n')
