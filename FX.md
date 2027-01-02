# Forma effects

Click **FX** beside a track name on the left. The channel strip has transport, mute, solo and level controls. Search by name, family or description. Choose a device to append it, or press **Replace** to swap just the selected slot. Choose **Chains** from the family menu to append a preset while keeping earlier inserts. Toggle its power button to bypass it. Use **Save A**, tweak the knobs, then **Swap A/B** to compare the two settings until you close the strip. Choose **Rack** for spectrum, automation and chain presets. The 58 devices run in the browser. Desktop AU and VST plug-ins require a native host.

For the full rack, select a track and open **Effects**. Start playback and try **Hyperpop lead** on a synth, **Vocal polish** on a mic take or **Acoustic room** on a guitar. Start with your speakers or headphones turned down. Some effects increase level considerably.

## Building a chain

1. Choose the track name to process one part or **Master** to process the whole song.
2. Choose an effect from the browser or load a chain from **Presets**. A preset replaces the current chain. Undo restores the previous settings.
3. Use **Add effect** to append another insert. The numbered list shows processing order, first to last. Drag a row or select it and use the up and down arrows. Each rack holds up to 16 effects.
4. Drag a knob vertically. Hold Shift for fine control or use the arrow keys. Click its value to type a number in the displayed unit, using Hz for frequency controls. Double-click the knob to reset it. **Mix** blends the original signal at that stage with the processed signal.
5. Click the power icon on a row to hear the chain without that effect. **Bypass** switches the entire rack. The toolbar also lets you duplicate, reset or remove the selected device.
6. Open **Presets** and choose a name to save a custom chain in this browser. Projects and live sessions include the settings you apply. Your saved preset library stays on this device.

The fine line in the display illustrates the effect's shape. The moving bars show the actual output spectrum of the selected insert. On narrow screens, drag the chain sideways and use the crosshair button to open the XY pad.

## Sound design with the XY pad

The X and Y menus can target any two different knobs in the chain, even on separate devices. Their numbers match the insert list. Drag in the pad or use its arrow keys. Moving changes the underlying settings, so you can exchange the resulting sound in a session or a project. Selecting another device gives the pad a fresh pair of targets.

- **Digital breakdown** — load Hyperpop lead and assign X to the Bitcrusher's bit depth and Y to Ping pong's feedback. Move left and up to make the repeats rougher and longer.
- **Move a voice into the distance** — put Dual filter before Hall reverb. Assign X to High cut and Y to the reverb Mix. Move left and up.
- **Wide chorus** — put Stereo chorus after Tape. Assign X to Tape's Wow and Y to the chorus Depth. Keep both low for subtle movement.
- **Make a beat skip** — use Beat repeat and set Division to 1/16. Every group of four sixteenth notes starts with a captured slice, followed by three repeats. Raise Fade to soften the repeats. T indicates a triplet and D a dotted note.

## Built-in effects

| Group | Devices | Where to start |
| --- | --- | --- |
| Tone | Parametric EQ, Dual filter, Tilt EQ, Exciter, Bass enhancer, Notch, Rumble filter, Air shelf, Loudness contour | Try Notch to remove a narrow ring or Tilt EQ to balance a whole recording. |
| Dynamics | Compressor, Limiter, Noise gate, De-esser, Parallel crush, Transient shaper, Beat pump | Try Parallel crush for drum density or a de-esser for bright consonants. |
| Drive | Overdrive, Octave fuzz, Bitcrusher, Wavefolder, Tape, Hard clip, Diode drive, Valve preamp, Full rectifier, Sine warp, Crossover grit, Mid boost pedal, Open back amp | Bitcrusher reduces amplitude precision. Wavefolder bends peaks into new harmonics. |
| Motion | Stereo chorus, Flanger, Phaser, Tremolo, Vibrato, Auto pan, Stereo width, Envelope wah, Rotary horn, Square chop | Chorus adds detuned voices. Stereo width adjusts mid and side balance with optional right-channel delay. |
| Space | Tempo delay, Ping pong, Slapback, Hall reverb, Plate reverb, Reverse reverb, Shimmer, Ducking echo, Stereo taps, Micro double | Hall uses a diffuse feedback network. Plate has a quicker onset. Shimmer sends an octave-up signal through a hall. |
| Creative | Ring mod, Pitch shifter, Resonator, Telephone, Robot, Wobble, Beat repeat, Vowel resonator, Pocket radio | Blend a pitched harmony, excite a tuned delay, or synchronize a filter sweep to the beat. |

## Compressor, limiter and Parallel crush

These follow their settings. Sound under the threshold passes through unchanged. Above it, the level rises by 1 dB for every *Ratio* dB that goes in, with the corner rounded off over 4 dB around the threshold. Attack and Release are the time the gain takes to get 63% of the way to where it's going. Both sides are always turned down together. The compressor and Parallel crush add no delay.

Before January 2027, all three ran on the browser's built-in compressor, which changed quiet sound too, took too little off loud peaks and let the limiter go past its ceiling. Songs, saved chains and effects from before then keep that sound, so nothing you've finished changes. To move one over, open the effect and choose **Use the corrected version**, then check its level by ear. Effects you add now, in any song, always use the corrected version. In a browser without audio worklets, such as one on a plain HTTP address, the built-in compressor stands in while you play, and exporting asks you to bypass these effects first.

## Routing and export

Track inserts run after the channel filter, drive and three-band EQ, before panning, track volume and the shared reverb and delay sends. **Channel** opens these other controls. **Inserts** brings the rack back. The master rack receives the summed tracks and returns before the output compressor, master volume and safety ceiling. Sessions without inserts retain the original signal path.

A stereo WAV includes master processing. Stem exports are taken before master effects and normalization. Choose dry sources for edited audio and instruments before the channel strip. Processed tracks include EQ, inserts, sidechain, fader and pan. Choose groups and returns to include shared buses and send effects. Dynamics on the master can make a stereo export sound different from the sum of the stems.

The engine reserves time for effect tails on export, up to 12 seconds per tempo echo and 18 seconds per insert rack. Very long feedback trails can fade beyond that window. Changing effect order crossfades into a new graph and discards the old delay history. The pitch shifter uses overlapping delay windows and can add texture to vocals or chords. The limiter looks 6 ms ahead and keeps the peaks between samples under its ceiling too, aiming 0.2 dB below it to be safe. Large racks use more CPU, especially those with many stereo delays and reverbs.
