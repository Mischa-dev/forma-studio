# MIDI FX

Select a clip with notes in the arrangement, then open **MIDI FX** below it. These tools write editable notes. They work with a recorded take, a piano-roll part, an imported MIDI file, or a generated pattern.

## Try it in Neon Drift

1. Select **Glass Hook** on Glass Lead. Choose **Arpeggiator** with Auto, Up & down and 1/16. The preview turns 26 notes into 55.
2. Click **Original**, then **Preview** to compare the two versions. The track color shows the source notes and lime shows the proposed notes. Click the grid to audition a particular passage. You can also focus the grid and use the arrow keys, Shift plus an arrow for whole bars, or Home to return to the start.
3. Click **Apply** to update the notes in place, or **Save copy** to leave the original intact and place the variation in the next free space on the same track. Apply keeps notes hidden beyond a trimmed edge, so you can reveal them by extending the clip. Save copy contains only the variation you previewed. Both actions take one Undo. The copy becomes the selected clip.
4. Open the **Piano Roll** to adjust individual pitches, velocities or lengths. You can also apply another MIDI effect to the result.

Preview plays just the selected clip using its instrument, track effects and project tempo. It pauses local arrangement playback. A preview stays on your device. Applying or saving the result shares the changed notes in an active collaboration session. Changes to the settings stop the preview. Click Preview again to hear the new settings.

## Double a phrase in the piano roll

Shift-click notes or Shift-drag around a phrase, then choose **Octave layer**. Without a selection it uses every visible note in the clip. Start with **Below** and 70% velocity for a quieter bass line, or choose **Above** for a higher voice. The layer is a set of editable notes on the same instrument.

**As played** keeps your timing. Choose 50% or 100% to pull both voices toward the piano-roll grid. In Free mode only As played is available. Compare **Original** and **Layered** privately, then click **Apply layer** to share the edit. One Undo removes the layer and restores the original timing. If alignment would merge repeated attacks, choose As played or a finer grid. Existing pitches on the same MIDI tick and notes outside the MIDI range are skipped. Drum kits and sliced samplers use their own pitch mappings, so the tool is hidden there.

## Choose a tool

| Tool | What it does | Try this |
| --- | --- | --- |
| Arpeggiator | Plays chord tones in sequence. Auto uses the existing chord or builds a triad from one note in the project key. Played uses only the pitches you supplied. | Set Octaves to 2, Gate to 55% and Rate to 1/16 for a bright synth pulse. |
| Chord Trigger | Builds a chord on the lowest note in each group. In-key choices follow the project key. Other choices apply a fixed chord shape. Inversion moves lower tones up an octave. | Use In key · 7th on a piano melody, then try Open or Drop 2 to spread out the notes. |
| Scale Snap | Moves out-of-scale pitches up, down or to the nearest scale tone. Degrees shifts the result within that scale. It leaves the project key alone. | Pick Minor pentatonic to simplify a lead. Set Degrees to +2 for a harmony two scale steps higher. |
| Strum | Orders nearby notes into a stroke. Group is the window for treating loose attacks as one chord. Spacing is the delay between successive notes. Accent changes the strength of later notes. | On a guitar chord, try Alternate, 18 ms spacing, 32 ms grouping and −10% accent. |
| Humanize | Varies onset, velocity and length. Swing delays every other step of the selected grid. The dice button generates another variation. | Set Swing to 58% on eighth notes. Set the three variation sliders to zero to hear just the swing. |
| Note Repeat | Echo repeats hits at a chosen interval. Ratchet divides each note into a burst. Feedback controls how much velocity each new hit retains. Pitch step is the semitone change per hit. | Try Ratchet with three repeats, 70% gate and 80% feedback on closed hats. |

Arpeggiator and Chord Trigger group attacks within 18 ms. An arpeggio restarts with each new group and stops when the group ends. Use sustained chords for longer patterns. The dice button also changes random arpeggio and strum order. Your chosen variation stays consistent between audition and apply.

Drum kits and sliced samples offer Humanize and Note Repeat because each pitch selects a different sound. Leave Pitch step at zero to repeat the same hit. Notes stay inside the clip, and simultaneous notes that land on the same pitch merge into a single hit. A clip can hold up to 32,768 notes.
