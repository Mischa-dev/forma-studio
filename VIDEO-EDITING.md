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

## Speed ramps

Select a clip with footage or sound and open **Clip → Speed ramp**. Pick a shape, such as Slow moment, Hero or Speed up, then drag the dots: up is faster and left or right moves the change through the footage. The same line shows on the clip in the timeline. **Point at playhead** adds a dot, and each one can ease smoothly, change evenly or hold until the next.

A ramp keeps the same footage, so the clip gets longer or shorter. Choose whether later clips on the track move with it or stay put. Splits, trims and slips leave the ramp on the same moments. Overall speed multiplies the whole ramp. Sound changes pitch with the picture.

## Transitions, effects and titles

Tap the button on a cut, or press **Shift + T**, to open the transitions. Hover to see one move. Fast moves and digital looks sit on a clean cut. Dissolves, wipes and slides overlap the two clips, using spare footage beyond the cut. Without any, the later clips on that track move earlier and Forma says so.

**Clip → Effects** adds looks such as film, old tape, glow or shake to one clip. Combine several, each with its own amount. **Graphics → Animated titles** adds ready-made titles made of ordinary text and shapes, so every word, font and color can be changed. Any text can also appear by letter or word.

## Exports for apps and GIFs

In **Export**, choose YouTube, YouTube Shorts, TikTok, an Instagram Reel, post or Story, or GIF. Forma sets the size, frame rate and quality, and warns when the movie is longer than the app allows. If the shape differs, choose blurred edges, fill or bars; the project itself does not change. A GIF can be up to 60 seconds and has no sound.

Older copies of Forma cannot open a project that uses the newer transitions.

## Speed and long movies

Color grading and warping run on the graphics card in Photo and Video. Computers without a usable card, and browsers without WebGL 2, use the processor and give the same picture. To rule out a graphics driver, open the browser console, run `localStorage.setItem('forma-renderer', 'processor')` and reload. Remove the item to go back.

A movie estimated above 256 MB is written to disk while it renders. Chrome and Edge ask where to save it first. Other browsers use their own storage and then download the file, so they need free space for it. The media shelf accepts movies up to 2 GB.
