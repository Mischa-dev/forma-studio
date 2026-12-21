# Finding sounds in Forma

See [source terms and the media shelf](SOURCES.md) for keeping credits with project copies and releases.

Open **Sounds** and press the play button beside a result to listen. Drag the name to a track or press **+** to add it on its own track. Click the name once to see credits and the **Source** link. **Play as instrument** lets you try a sound across your keyboard. Use the heart to keep a favorite handy.

- For a hyperpop beat, search for `808 kick`, try a House Core clap, then layer a short Digital FX sound or a Vocal Cues countdown on the pickup.
- For an acoustic texture, try `concert harp`, `shaker` or `tabla`. Look for adjacent numbered takes and alternate them to vary repeated notes.
- Turn on **Sync** to match project tempo for loops with known BPM. Forma can transpose material with a marked pitch or key to the project's root. This preserves the intervals of a chord. Listen for major and minor differences. Turn Sync off to keep the original timing and pitch.

## What works offline

The CC0 catalog in `public/sounds` contains **2,059 files** across 23 packs and 19 categories. It includes 2,007 one-shots and 52 audio loops. All are served from the studio host. Browsing and previewing the bundled library work without internet access or an account. The separate instrument bank is covered in [INSTRUMENTS.md](INSTRUMENTS.md).

| Collection | Sounds | Try |
| --- | ---: | --- |
| Versilian Community Sample Library | 781 | World percussion, winds, plucked strings, FM keys |
| Kenney | 579 | Impact sounds, vocal cues, sci-fi effects, arcade stings |
| Stargate DAW sample pack | 337 | Live drums, electronic kits, distorted guitar, odd-meter grooves |
| Sonic Pi | 202 | Glitch, ambient sounds, tabla and beats from Arovane |
| Michael Fischer / Technopolis | 116 | Drum machine recordings with different tuning and decay settings |
| Octal Music | 44 | House Core kicks, hats and claps |

The source collections dedicate these recordings under [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/), which allows copying, modifying and redistributing them, including in commercial music. Rights in trademarks, likenesses and other third-party material may still apply. Other studio libraries and files you import have their own terms.

In the packaged studio, read `Licenses/sounds/CREDITS.txt` and `Licenses/sounds/CC0-1.0.txt`. In a source build these are in `public/sounds`. The studio also serves [sample credits](/sounds/CREDITS.txt) and the [CC0 text](/sounds/CC0-1.0.txt). The source and contributor for each file are in `sounds/catalog.json` alongside the audio. Forma uses compressed MP3 and Ogg Vorbis copies, with some gain adjustments and short fades. Treat notes and tempos as musical starting points. The Source link can help you locate the full recording.

## More sources

Nine [layered drum kits](INSTRUMENTS.md#drum-kits) add CC0 studio recordings and Forma's own synthesized machines. Search for a kit name, such as `Big Studio`, to use its hits as one-shots.

The 101 [FluidR3 drum samples](INSTRUMENTS.md) carry the MIT license. Find them with a search like `Fluid Standard open`. Keep the accompanying instrument license with redistributed samples.

The **Media shelf → Discover** browser is available across the suite. Audition sounds, search by pack and add files to your device or the selected account folder. **Commons** uses an external Wikimedia search only when you submit it. It imports an image preview, generally up to 1280 pixels wide. **Source** opens the original. Save the credit file, check the source terms and include any required attribution and change notices with your work. CC BY-SA adaptations may require the same license. Freesound appears when configured below.

## Optional Freesound search

Online search starts **off**. The local library never needs a Freesound account. Freesound offers [free API access for non-commercial use](https://freesound.org/docs/api/terms_of_use.html). The [API terms](https://freesound.org/help/tos_api/) are separate from the individual sounds' CC0 licenses. Contact [Freesound](https://freesound.org/contact/) about commercial API use.

An adult hosting a private studio can [request an API credential](https://freesound.org/apiv2/apply) for this application and set the **server** environment variable `FORMA_FREESOUND_TOKEN` to the API key. Keep the key out of project files, messages and the browser. Only enable this on a trusted network. Anyone who can reach this server can use its search quota.

For the unpacked release, open a terminal in **Forma Studio** and use one of these examples. The prompt hides the key while you type. Replace `node studio.mjs` with `npm start` for a built source checkout.

**Mac or Linux, in Bash**

```bash
read -rsp 'Freesound API key: ' token
echo
FORMA_FREESOUND_TOKEN="$token" node studio.mjs
unset token
```

**Windows, in PowerShell**

```powershell
$secure = Read-Host 'Freesound API key' -AsSecureString
$env:FORMA_FREESOUND_TOKEN = [System.Net.NetworkCredential]::new('', $secure).Password
try { node studio.mjs } finally { Remove-Item Env:FORMA_FREESOUND_TOKEN }
```

To disable online search again, stop the server with Ctrl+C and launch it normally in a fresh terminal.

### What leaves the studio

- **Sounds** checks with the studio host whether the feature is configured. That check makes no request to Freesound.
- Select **Online** and type at least two characters. After a short pause, the host sends the search terms to Freesound. Leave personal details out of searches. The host sends no project audio, MIDI, chat or session names.
- The host filters for CC0 files between 0.03 and 30 seconds that Freesound marks as non-explicit. It checks the returned license and content flag again. Names, tags and recordings are user contributions. The labels can be wrong. Use adult supervision for online browsing. The bundled library is a good choice for independent practice.
- Previewing or adding an online result requests the provider's [high-quality MP3 preview](https://freesound.org/docs/api/resources_apiv2.html) through the host, typically around 128 kbps. Added audio clips keep a copy of that audio and source information in the project. The provider requires OAuth for original uploads. Forma uses only preview access.
- The host retains up to 1,024 permitted preview addresses in memory and accepts them for 20 minutes. If a preview expires, search again. Per host, Forma allows 45 searches per minute and 1,800 per day. Freesound can apply additional limits. Following a Source link opens the external site directly in your browser.

## Checking a source build

After restoring any packaged public assets and installing dependencies, run `npm test` to check the catalog, credits, file signatures, uniqueness and provider integration with a simulated upstream. To decode every bundled recording and check levels and loop timing in a real browser, set `CHROMIUM_PATH` to an installed Chromium executable and run `node scripts/check-sounds.mjs`.
