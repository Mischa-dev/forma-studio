# Finishing motion in Video

**Stabilize a shot.** Select an unlocked clip, open Masks & tracking and choose Track only if you don't want a visible effect. Put the mask on a textured part of the scene. Use the Track tab to follow it across the shot, working in either direction. Check the path before choosing Stabilize.

- **Smooth camera** corrects short excursions relative to a weighted neighborhood of roughly a quarter-second on either side. **Pin to first frame** holds the feature at the first tracked position. They compensate translation, not rolling shutter or perspective.
- Set the correction and extra zoom. Apply writes editable X/Y keys, not a new video file. The last correction holds after the end of the path. Track the whole shot or split it first. Extra zoom applies to the clip and can still leave exposed edges on large moves. Inspect playback and undo once to revise.
- Existing X/Y keys are protected. If scale is already animated, set extra zoom to zero. A moving subject will stabilize the subject rather than the background. Path copying and stabilization are separate operations.

**Optical flow.** In the Clip tab, reduce Playback speed, then enable Optical flow. The frame and movie exporters use a worker to estimate movement in both directions between neighboring decoded source frames. They warp and blend full-resolution samples without changing audio, edits, timing or embedded media. Ordinary monitor playback and proxies still use the recorded frames. Use a frame export or a short in/out movie to check the result.

This option needs WebCodecs, a consistent source resolution up to 2.5 megapixels, and enough memory for two decoded frames plus interpolation buffers. It ignores the next frame past a cut and falls back to a recorded frame on strong scene changes or large timestamp gaps. It is CPU intensive. Pans, occlusions, fine lettering and fast turns can cause smearing. Compare against the original before delivery.

**Procedural titles.** On a text clip choose Title reveal → Letters or Words. The reveal follows the first 80% of the clip's duration; the final portion holds the complete title. Letters use grapheme boundaries. Text stays editable. Doors opens from the center, while Blinds uncovers horizontal strips. Both transitions can be used on any visual clip.
