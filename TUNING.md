# Vocal pitch correction

Use a single dry voice, whistle or solo instrument. For a duet, record each person on a separate audio track. Background music, reverb, doubled vocals and strong room noise make it harder to identify a single pitch.

## Correct a take

1. Select an audio clip and open **Pitch**. Forma measures the original take locally. The track-colored line follows the detected pitch. Lime shows the proposed correction, even with the power switch off. Gaps are unvoiced or uncertain passages.
2. Check the key. The initial setting follows the project key. Choose **Chromatic** to allow all twelve notes. The project key and other clips stay unchanged.
3. Choose **Natural** for 78% strength with a 55 ms response, or **Hard tune** for 100% strength and an immediate response. Either preset enables correction on this clip. Lower strength keeps some of the singer's original intonation. Longer retune times preserve more bends and vibrato.
4. Compare **Original** and **Tuned**. These solo previews skip the mixer and effects. The **Pitch correction** power switch controls what you hear on the timeline and what gets exported. Turning it off keeps your edits.
5. Drag a detected note vertically to change its target. You can also select a note and use the arrows. Hover to inspect the detected pitch and confidence. Double-click the note to return it to the scale. **Reset all** removes all manual targets on this clip.

The editor works on the original recording before the Audio tab's transpose and tempo changes. Manual targets use time in the source recording. Splitting or moving the region keeps them aligned. Audition each edit in context before exporting. Large shifts and unstable pitches can sound artificial.

## Hear the effect while singing

**Use headphones and start with the volume low.** Set the desired key and correction style, choose **Monitor mic**, confirm that headphones are on, and grant microphone access. The red stop button and level control replace the monitor button. Sing a held note to see the detected and target notes. Stop with the red button. Switching clips, closing the panel or hiding the page also turns off monitoring.

Monitoring runs locally through an AudioWorklet using the current key, strength and retune time. The live algorithm adds about 25 ms of delay plus browser and hardware latency. Wired headphones are best. The monitor does not apply manual note edits or send mic audio to collaborators. The separate **Record** control captures the unprocessed performance. Enable pitch correction on the recorded clip to include it when you play, share or export the song.

## Technical notes

The editor estimates one fundamental frequency per 10 ms with normalized waveform correlation and fractional-period refinement. It ignores weak pitches and short unstable jumps. The practical detection range is about 62–1,200 Hz. The renderer uses pitch-synchronous overlap-add, with linked stereo timing and unprocessed consonants. The monitor uses a causal dual read head and can sound different from the rendered take. Playback, WAV and stem export use the same cached offline processing. The tuning worker accepts up to 64 million samples across the source's channels, roughly 12 minutes of stereo at 44.1 kHz. Use a shorter source file for larger recordings.

## Split a recording into sustain and attacks

In Music or Video, open audio repair, choose the full recording and all channels, then add **Separate · sustained**. Listen to the result and **Difference** before applying. To keep both parts as files, export a WAV at 100% strength with zero edge fade. Remove that step, add **Separate · attacks** at 100% to the same unedited source and export a second WAV. Keep the files aligned. A partial selection changes only that range: outside it, both files contain the original. Do not stack the two effects or double those unprocessed regions.

This optional local worker uses short overlapping Fourier windows with median power across time and frequency. The transient channel is the residual after the sustained estimate. The pair reconstructs the original selected samples before file quantization or clipping. It often separates drums from pads, but consonants, vibrato and room tails can leak. It is not a neural vocal or individual-instrument separator. It sends no audio to a provider.

For voice work, use pitch correction on an isolated monophonic take rather than a chord or mix. The formant effect shapes resonances; it is not an independent vocal-tract model. For final level, see MASTERING.md: normalization uses estimated true peak, while the insert limiter controls sample peaks. Check the rendered file after your own processing and coding.
