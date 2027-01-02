# The demo that saves only in the browser

A separate build of Forma for people who want to try it. It is a folder of plain files with no server behind it. A visitor needs no account, their projects are saved in their own browser, and nothing they make is sent anywhere.

```sh
npm run build:demo   # writes dist-demo/
npm run demo         # shows it at http://127.0.0.1:3100, on this computer only
```

`npm run build` and `npm start` are unchanged. The two builds share their code, and `src/demo/flag.ts` is the only switch between them. It is set while building, not by the visitor.

## What a visitor sees

1. The front page asks for the stems of a BandLab song. It takes sounds, MIDI, a ZIP or a folder, and hands them to the ordinary stem import. People with no stems can mix an example, which is Forma's own *Front Porch* as six files in `demo/`. Run `npm run demo-stems` to record them again.
2. The front page and every open project say that the work is saved only in this browser and that clearing browsing data deletes it, next to a download button. **Got it** hides the reminder for 20 minutes and a download hides it for an hour, in that tab.
3. **Download everything** packs all projects into one `.forma` file. Dropping it on the front page, or opening it in any copy of Forma, brings them back.

## What isn't in it

Sharing and live sessions, accounts, problem reports, the backup folder, the offline download, Claude and other models, plugins from the computer, Freesound and Wikimedia Commons, titles and pictures for web links, speech captions and searching footage. The last two download models from another site. Buttons for these are left out, and the front page lists them.

## How nothing is sent

- `src/demo/guard.ts` refuses every request that isn't a plain read of the demo's own files, before it leaves the page.
- `scripts/demo.mjs` writes a content security policy into the page, and the same policy into `dist-demo/_headers` for the web host. The browser then blocks any other address, including from background workers.
- `tests/demo.e2e.mjs` uses the demo from the front page to a restored backup, and fails if any request leaves it.

A web host still sees which files a browser asks for, and its own logs may keep addresses. The demo can't change that.

## What a public launch still needs

**Hosting**

- Its own address at the top level, such as a subdomain of its own. Files are requested from `/`, and browsers keep projects per address, so moving the demo later leaves visitors' projects behind.
- HTTPS, for microphones, MIDI and storage.
- A host that applies `_headers`, or the same headers set by hand. Without them the page's own policy still applies, but background workers are no longer held to it, and song splitting uses one processor core.
- Room for about 430 MB in 3,200 files. Four files are over 25 MB: the three models in `vision/`, and the engine in `assets/` that runs them. Cloudflare Pages refuses files over 25 MB.

**Rights to settle first**

| Ships with the demo | Terms | Before launch |
| --- | --- | --- |
| Hair and fine edges, `vision/edges.onnx` (ViTMatte) | Published as Apache 2.0, but trained on Adobe's Composition-1k pictures. Another publisher of this model reads those terms as noncommercial only | Ask, replace it or leave it out |
| Song splitting, `models/scnet.onnx` (SCNet) | The author released the weights as MIT, but they were trained on MUSDB18-HQ, which is provided for educational use and not for commercial purposes | Ask, replace it or leave it out |
| Finding the subject, `vision/subject.onnx` (BiRefNet lite) | MIT. Check what it was trained on: the DIS5K pictures are free for commercial use, but only after signing the authors' agreement | Check |
| Object recognition (EdgeTAM) and filling gaps (LaMa) | Apache 2.0 | Keep the credits |
| Print color profiles, `print/` | Free to use and share unaltered, and not to be sold | Fine in a free demo. Check before charging |
| AAC encoder (FFmpeg) | LGPL 2.1. The source must stay available. AAC may also need a patent license | Check |
| Camera RAW (LibRaw) | LGPL 2.1 or CDDL 1.0 | Keep the source links |
| iPhone photos (libheif and libde265) | LGPL 3.0. The source must stay available. HEIC uses HEVC, which may also need a patent license | Check |
| Sounds and drum kits, 2,059 files and more | CC0 | Nothing required. Some recordings are of voices and named drum machines, and CC0 leaves those other rights alone |
| Recorded instruments | CC0 | Nothing required |
| General MIDI sounds (FluidR3) | MIT | Keep the notice |
| Fonts, icons and libraries | Listed in `/credits.txt` | Keep the page |

These notes are a reading of the published terms, not legal advice. The same files are in the full version of Forma.

**Words and people**

- The front page uses BandLab's name to say what the demo is for, with no logo, and says that Forma isn't connected with it. Have someone check that before launch.
- A short privacy page, and a way for visitors to report problems, since the demo leaves reports out.
- Check the BandLab steps again. They come from its help pages as of January 2027, and BandLab is changing its plans.
- Try it with stems from a real BandLab song, in Safari and Firefox, and on a phone. The tests use Chromium.
