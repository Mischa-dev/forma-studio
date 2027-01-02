# Cutting an interview in Forma

In Video, open **Timeline edits** or use the command palette. The three tools here leave native, editable clips. No remote transcription or render service is involved.

## Timeline selection and transform

With the Select tool, drag on empty timeline space to draw a box across clips and tracks. Hold Shift, Command or Ctrl as you start dragging to add to the current selection. Locked clips and tracks are skipped. Right away you can move the selected clips together by dragging one of them. A click on empty space still clears the selection and moves the playhead, and dragging the ruler still scrubs playback.

In **Clip → Transform**, drag a number or its label to adjust position, size, scale or rotation. Hold Shift for fine adjustments or Alt/Option for larger ones. The monitor previews the change, but the project records only the final value. Press Escape while dragging to cancel, or use Undo after release. Click the number to type; the arrow keys still adjust the focused value.

## Transcript cut

Start in Captions. Type, import or transcribe the interview, then check the timing against the recording. In **Transcript cut**, choose the words or phrases you want to remove. A timestamp shows its frame without clearing your choices. Search filters the list, not the selection. Use **Review selected** to see everything that will go.

A caption is offered by word only when it has a saved, increasing set of word times with at least one frame per word. Partially trimmed lines and captions without those times are edited as whole phrases. A word runs to the next word onset; cutting the first or last word also removes the caption's leading or trailing space. Fix timing in Captions first if you need a different boundary.

Both modes affect **all unlocked tracks**, including music. Lock an overlay or bed to keep it at its original time. Closing gaps shifts later clips and markers and removes markers within a cut. Leaving gaps preserves absolute times and markers. Unlocked, overlapping captions must be included in the edit or moved out of the way. Up to 250 separate cuts apply together. One Undo restores the edit.

## Multicam

Align each camera on its own picture track. Choose your sound mix on the original tracks before switching shots. In **Multicam**, scrub through the footage and tap the camera to use from that point. A second choice at the same frame replaces the first. Set **Program end** within the final shot and build the track. Each switch must be inside available footage and at least one frame from the next.

The editor inserts silent picture clips above the cameras, not a flattened export. Every source retains its speed, offset, grade, masks and animated transforms; new cuts have hard edges. Preview tiles show ungraded originals. Sources underneath are still part of the composition, so transparency can reveal the other cameras. Original audio remains unchanged: mute unwanted microphones on their own tracks.

## Nested sequences

Select related layers and sound, then choose **Nested sequences**. Include whole existing sequences to build a parent, up to eight levels deep. Children stay expanded across their original tracks. Edit them directly or select the sequence in this panel to move, copy or unnest it as a unit. Copies keep links to embedded source files but have new editable clip and sequence identities. Unnesting an outer sequence preserves inner sequences.

Placement does not push other clips or timeline markers. Overlaps can layer or mix; check the destination before adding another copy. Unlock all member tracks and clips before rearranging. A project update from a collaborator requires reopening the panel.

## Record your screen and camera

Choose Record above the timeline, then Screen, Camera, or both. Check the
picture and the microphone level, and press Start recording. Your browser asks
which screen or window to share. Pause and carry on as often as you like.

Stop and add puts the recording on the timeline at the playhead. Screen, camera
and voice are separate clips, so you can move the camera or cut it out later. If
the tab closes while you record, open Record again and Forma offers to add what
was kept. Browsers on phones can record the camera but not the screen.

## Mask an object

Select a clip and choose Mask an object, then click it in the picture. Add
includes more with every click, Take away leaves things out, and dragging draws
a box around what you want. After one click you can also pick a part, more, or
all of it. Edge moves the outline in or out.

Follow through clip finds the object on the rest of the frames, both ways. When
the outline slips, go to that frame, click to correct it and follow again from
there. Then choose what the mask does under Effect: blur, mosaic, spotlight,
color, a cutout and more. Titles can follow the object with Copy path to, under
Track.

Put the object on its own track cuts it out above everything else. Titles and
pictures on the tracks in between then pass behind it.

This runs on your computer. With a graphics card it checks every frame. Without
one it takes about three seconds a step, so it checks five times a second and
fills in the movement between. Quick checks less often. Trims, splits, speed
changes and crops keep the mask on the object, but a clip made longer needs to be
followed again for the new part.

## Search your footage

Choose Search inside footage in the media panel, then Look through footage. Forma
looks at the pictures and listens to the speech, on your computer. The first time
it downloads about 200 MB of recognition models. After that, type what you are
looking for: “red bus”, “two people on a beach”, or words that somebody said.
Click a result to preview that moment, or + to place it at the playhead.

It is a guess, not a promise: a few results can be wrong, and small things in the
background are easily missed. Pictures are checked every one to four seconds.

## Speed ramps

Select a clip with footage or sound and open **Clip → Speed ramp**. Pick a shape, such as Slow moment, Hero or Speed up, then drag the dots: up is faster and left or right moves the change through the footage. The same line shows on the clip in the timeline. **Point at playhead** adds a dot, and each one can ease smoothly, change evenly or hold until the next.

A ramp keeps the same footage, so the clip gets longer or shorter. Choose whether later clips on the track move with it or stay put. Splits, trims and slips leave the ramp on the same moments. Overall speed multiplies the whole ramp. Voices and music keep their pitch. Turn **Keep pitch** off under the ramp to let sound rise and fall with the speed, like tape. Clips slowed or sped up before this choice existed keep their old sound until you turn it on.

## Transitions, effects and titles

Tap the button on a cut, or press **Shift + T**, to open the transitions. Hover to see one move. Fast moves and digital looks sit on a clean cut. Dissolves, wipes and slides overlap the two clips, using spare footage beyond the cut. Without any, the later clips on that track move earlier and Forma says so.

**Clip → Effects** adds looks such as film, old tape, glow or shake to one clip. Combine several, each with its own amount. **Graphics → Animated titles** adds ready-made titles made of ordinary text and shapes, so every word, font and color can be changed. Any text can also appear by letter or word.

## Exports for apps and GIFs

In **Save or share**, choose YouTube, YouTube Shorts, TikTok, an Instagram Reel, post or Story, or GIF. Forma sets the size, frame rate and quality, and warns when the movie is longer than the app allows. If the shape differs, choose blurred edges, fill or bars; the project itself does not change. A GIF can be up to 60 seconds and has no sound.

Older copies of Forma cannot open a project that uses the newer transitions.

## Smaller files with HEVC and AV1

Under Save or share, Compression offers H.264, HEVC and AV1. H.264 plays everywhere. HEVC
and AV1 look the same in a file 40 to 50% smaller, but some older devices can't
play them, and exporting takes longer. Forma says so when your browser can't make
one of them.

## Speed and long movies

Color grading and warping run on the graphics card in Photo and Video. Computers without a usable card, and browsers without WebGL 2, use the processor and give the same picture. To rule out a graphics driver, open the browser console, run `localStorage.setItem('forma-renderer', 'processor')` and reload. Remove the item to go back.

Measured on January 2, 2027 on a MacBook with an Apple graphics chip, in Safari. Times are milliseconds per frame for one effect. Each is the middle one of nine runs. The check used the rendering code from December 21, 2026 (#65), before later changes to Photo color.

| Frame | Effect | Processor | Graphics card | Faster by |
| --- | --- | --- | --- | --- |
| 1080p | Color grade | 79 | 10.67 | 7.4 times |
| 1080p | Warp | 62 | 8.67 | 7.2 times |
| 4K | Color grade | 350 | 42.17 | 8.3 times |
| 4K | Warp | 264 | 43.67 | 6.0 times |

4K still runs at only about 23 frames a second with one effect. The targets were under 8 ms for a 1080p grade and under 16 ms for a 4K grade, and neither is met. A weaker computer hasn't been tried.

The two ways were compared on a 640 × 400 picture, as color values from 0 to 255. Graded pictures never differed by more than 1. Warped pictures differed by more than 3 in 18 of 1,024,000 values, by 64 at most.

A movie estimated above 256 MB is written to disk while it renders. Chrome and Edge ask where to save it first. Other browsers use their own storage and then download the file, so they need free space for it. The media shelf accepts movies up to 2 GB.
