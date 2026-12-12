# Flex timing

Select an audio clip and open **Flex**. This editor fits loops and performances to the project tempo and moves individual attacks onto the beat. It preserves the source recording and pitch. The settings are a draft until you click **Apply timing**. Apply before switching clips or closing the tab to keep the draft.

## Match a loop to your song

1. Click the **Detected** tempo to use the estimate, or type a value into **Source BPM**. This is the tempo of the recorded performance. The project BPM stays the same.
2. Listen with **Preview**. A drum loop may suggest a half-time or double-time pulse. Use **÷2** or **×2** to change the interpretation.
3. For a loop with a known length, type the count into **Fit to bars** instead. For example, if a sample contains four bars, enter 4. The editor calculates the source tempo needed to fit those bars at your project's BPM.
4. If a longer region needs space, turn on **Move later clips**. This shifts later clips on the same track by the length change. It leaves the other tracks alone. If you shorten a clip with this option off, the resulting gap stays open.
5. Click **Apply timing**. The arrangement, shared session and export now use the new timing.

## Move individual attacks

Short ticks under the waveform mark detected transients. Click near one to pin it. Click anywhere else to insert a marker by hand. Surround the hit you want to move with two pins if the audio on either side needs to stay fixed. Drag the middle marker left or right.

- **Pin hits** adds markers at the strongest attacks. A longer recording allows fewer markers to limit memory use.
- The magnet snaps marker drags to the chosen grid. Hold Shift to move freely.
- **Quantize** nudges markers toward the nearest grid point. Without pins, it first uses detected hits. A lower percentage keeps some of the original groove.
- The arrow keys nudge a selected marker. Double-click it to remove it. **Reset** discards the entire draft.
- **Normalize** aims for a source peak of −1 dBFS. It sets clip gain with a maximum boost of about 6 dB. Check the master level again after adding effects or mixing with other tracks.

Applying pins splits the region at those points. Each part has its own timing and still references the original audio. Select any part for further edits. One **Undo** reverses the apply operation.

## Limits

A steady drum pulse gives the most reliable tempo estimate. Sustained sounds and short clips may have no clear pulse. Each segment needs a source tempo from 20 to 400 BPM. Pins stay ordered and cannot cross. Up to 32 pins are available on short takes. Analysis accepts 64 million samples across all channels. Memory limits can reduce the number of distinct stretches on longer files.

Very large shifts can blur attacks or change vocal texture. Compare the solo preview with the original and listen again in the mix. The normal timeline adds track and master effects. Those effects are outside the Flex preview.
