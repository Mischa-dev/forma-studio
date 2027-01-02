# Mastering and export

## Finish a song in one step

Open **Save or share** and choose **Master the song first**, or **Master the song** in the File menu or on the Master channel. Forma listens to your mix, then you choose:

- **Style**: Balanced, Warm, Bright, Punchy or Wide.
- **Strength**: how much the style changes, and how far the loudest hits may be turned down.
- **Loudness**: Streaming (−14 LUFS), Loud (−11) or Very loud (−9).

**Listen** plays from the loudest part. Switch between **Before** and **Mastered** while it plays. **Equally loud** is on, because the louder of two versions nearly always seems better. Turn it off to hear the real difference in level.

**Use this master** adds the mastering to the end of the Master effects, where a musician can adjust every setting: tone, compressor, width and limiter. It switches the Master to **Clean** and its fader to the top, so nothing after the limiter can push a peak over the ceiling. Undo takes it back in one step. **Take mastering off**, in the same window, also brings back the Master mode and fader you had. So does removing its last effect from the rack. Mastering again replaces the last one.

Songs you don't master never change. If you change the mix afterwards, open the window again so the levels fit the new mix. Effects added after the limiter can go over the ceiling. Mastering again puts them in front of it.

If a song can't reach the loudness you chose without flattening its drums, Forma stops earlier and says so. Peaks stay under −1 dB, measured between samples too. The styles are fixed recipes with levels fitted to your mix. They don't match a reference song or repair a mix.

## Choosing a WAV export

For a first listen, choose **16-bit** and **−14 LUFS**. If you mastered the song, leave it on **Keep mix level**. For a session you plan to edit in a second DAW, choose **24-bit** or **32-bit float** and select **Keep mix level**. Changing these export settings leaves the project and mixer untouched.

| Format | Useful for | Size per minute at 44.1 kHz |
| --- | --- | --- |
| 16-bit PCM | Listening copies and broad compatibility | 10.6 MB |
| 24-bit PCM | A high-resolution master or a handoff to another engineer | 15.9 MB |
| 32-bit float | Further gain changes and processing in a compatible DAW | 21.2 MB |

Integer exports use deterministic triangular dither to reduce quantization distortion. Identical input samples produce identical dithered files. Exact digital silence stays silent. Float export preserves the rendered samples directly, including any headroom in the render. It cannot recover dynamics already lost to clipping or limiting earlier in the chain.

Choose **44.1 kHz** for general listening or **48 kHz** when matching a video session. **Song + tails** lets reverb and repeats ring out after the last clip. **Loop only** produces the exact loop length, including any silence in that range. Check the seam before repeating it.

### Loudness and peak levels

LUFS measures perceived loudness across the song. A less negative value means a louder result. Choose −16 for a quieter target, −14 for a general listening copy or −10 for a louder one. These are starting points. Distribution services can apply their own playback adjustments.

With normalization enabled, Forma changes the gain of the entire mix by one fixed amount. It limits that change to keep the estimated peak below −1 dBTP. If your mix has a prominent kick or snare, it can reach this ceiling before it reaches your loudness target. For example, a −10 LUFS export might measure −11.8 LUFS. To get closer to the target, try controlling just the sharpest transients with a compressor, then listen again. Leaving normalization off preserves the rendered level and disables this export ceiling.

### How Forma measures the mix

- Integrated loudness uses a BS.1770-style K-weighting filter on each channel and 400 ms windows stepped by 100 ms. The meter excludes windows below −70 LUFS and applies a second gate 10 LU below the first average. A clip shorter than 400 ms uses its available frames. A silent or fully gated signal receives no loudness boost.
- A four-times oversampled peak estimate checks for peaks between samples with a 24-tap windowed-sinc interpolator. The report describes the signal just before file quantization. A small guard allowance covers integer dither. Different meters can disagree slightly, particularly near the upper end of the frequency range.
- Forma uses these estimates for practical mixing. For a delivery contract that specifies a certified meter, check the exported file with that meter.
- A stems ZIP uses the selected sample rate and bit depth without individual normalization to preserve relative levels. Choose 32-bit float for additional headroom. See [FX.md](FX.md) for how track and master effects affect stems.
